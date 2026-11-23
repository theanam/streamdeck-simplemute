/**
 * Localhost WebSocket bridge between a SimpleMute host and the Chrome extension(s).
 *
 * The host (the Stream Deck plugin or the desktop tray app) is the server; each Chrome profile running
 * the extension connects as one client. This module deliberately has no Stream Deck SDK or Electron
 * imports, so both hosts share it and it can be unit-tested in plain Node.
 */
import { EventEmitter } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { WebSocket, WebSocketServer } from "ws";

import { PeerLinks } from "./peers";

import {
	BRIDGE_HOST,
	BRIDGE_PORTS,
	COMMAND_TIMEOUT_MS,
	HEARTBEAT_INTERVAL_MS,
	MAX_PAYLOAD_BYTES,
	PLUGIN_UUID,
	SERVER_RETRY_MS,
	isAllowedOrigin,
} from "./config";

/** Controls a key can act on. `mic`, `camera` and `share` toggle; `leave` ends the meeting. */
export type Kind = "mic" | "camera" | "share" | "leave";
export type ToggleKind = Exclude<Kind, "leave">;
export type DeviceState = "on" | "off" | "unknown";
export type Site = "meet" | "zoom" | "teams" | null;

/** The `state` message body sent by the extension; always describes the one meeting it would act on. */
export type MeetingState = {
	inMeeting: boolean;
	site: Site;
	mic: DeviceState;
	camera: DeviceState;
	share: DeviceState;
	focused: boolean;
};

/** What the keys render from: whether any extension is connected, plus the target client's meeting. */
export type BridgeStatus = {
	connected: boolean;
	inMeeting: boolean;
	site: Site;
	mic: DeviceState;
	camera: DeviceState;
	share: DeviceState;
};

/** Which program is hosting the bridge; sent in `welcome` so the extension can name what it reached. */
export type HostKind = "streamdeck" | "desktop";

/** Minimal logger so the bridge can take the SDK logger without importing it. */
export type BridgeLogger = {
	debug(...data: unknown[]): unknown;
	info(...data: unknown[]): unknown;
	warn(...data: unknown[]): unknown;
	error(...data: unknown[]): unknown;
};

export type BridgeOptions = {
	host?: string;
	/** Single port (0 for a random free one). Overrides `ports`. */
	port?: number;
	/** Ports to try in order; the first that binds is used. */
	ports?: number[];
	/** Reported to clients in the `welcome` message. */
	version?: string;
	/** Reported to clients in the `welcome` message; defaults to the Stream Deck plugin. */
	hostKind?: HostKind;
	commandTimeoutMs?: number;
	heartbeatIntervalMs?: number;
	retryMs?: number;
	/**
	 * Ports on which another SimpleMute host may be running (see `peers.ts`). Defaults to the port
	 * list, and to none when a single `port` is given.
	 */
	peerPorts?: number[];
	peerScanMs?: number;
	logger?: BridgeLogger;
};

type Client = {
	socket: WebSocket;
	clientId: string | null;
	/** True for another SimpleMute host relaying its own extension, false for an extension. */
	peer: boolean;
	state: MeetingState;
	/** Monotonic sequence bumped when the client enters a meeting or reports focus while in one. */
	lastActive: number;
	alive: boolean;
};

type Pending = {
	client: Client;
	resolve: (ok: boolean) => void;
	timer: NodeJS.Timeout;
};

const NO_MEETING: MeetingState = { inMeeting: false, site: null, mic: "unknown", camera: "unknown", share: "unknown", focused: false };
const DISCONNECTED: BridgeStatus = { connected: false, inMeeting: false, site: null, mic: "unknown", camera: "unknown", share: "unknown" };

const silentLogger: BridgeLogger = { debug() {}, info() {}, warn() {}, error() {} };

export class Bridge extends EventEmitter {
	readonly #host: string;
	readonly #ports: number[];
	readonly #version: string;
	readonly #hostKind: HostKind;
	/** Index into #ports of the next port to try. */
	#portIndex = 0;
	readonly #commandTimeoutMs: number;
	readonly #heartbeatIntervalMs: number;
	readonly #retryMs: number;
	readonly #log: BridgeLogger;

	#server: WebSocketServer | null = null;
	#http: Server | null = null;
	#clients = new Map<WebSocket, Client>();
	#pending = new Map<string, Pending>();
	#heartbeat: NodeJS.Timeout | null = null;
	#retry: NodeJS.Timeout | null = null;
	#stopped = false;
	#seq = 0;
	#commandSeq = 0;
	#status: BridgeStatus = DISCONNECTED;
	#localState: MeetingState | null = null;
	readonly #peers: PeerLinks;

	constructor(options: BridgeOptions = {}) {
		super();
		this.#host = options.host ?? BRIDGE_HOST;
		this.#ports = options.port !== undefined ? [options.port] : (options.ports ?? BRIDGE_PORTS);
		this.#version = options.version ?? "0.0.0";
		this.#hostKind = options.hostKind ?? "streamdeck";
		this.#commandTimeoutMs = options.commandTimeoutMs ?? COMMAND_TIMEOUT_MS;
		this.#heartbeatIntervalMs = options.heartbeatIntervalMs ?? HEARTBEAT_INTERVAL_MS;
		this.#retryMs = options.retryMs ?? SERVER_RETRY_MS;
		this.#log = options.logger ?? silentLogger;
		this.#peers = new PeerLinks({
			ports: options.peerPorts ?? (options.port !== undefined ? [] : this.#ports),
			ownPort: () => (this.#http?.listening ? this.port : null),
			localState: () => this.#localState,
			run: (action, kind) => this.#command(action, kind, true),
			clientId: () => `peer:${this.#hostKind}:${this.port}`,
			version: this.#version,
			scanMs: options.peerScanMs,
			logger: this.#log,
		});
	}

	/** Current status; `connected` is true when any client is connected, the rest describes the target client. */
	get status(): BridgeStatus {
		return this.#status;
	}

	/** Port the server is listening on (useful when constructed with port 0 in tests). */
	get port(): number {
		const address = this.#http?.address();
		return typeof address === "object" && address ? address.port : this.#ports[0];
	}

	/** Number of currently connected clients, extensions and peer hosts alike. */
	get clientCount(): number {
		return this.#clients.size;
	}

	/** Number of browser extensions connected directly to this host. */
	get extensionCount(): number {
		let n = 0;
		for (const client of this.#clients.values()) if (!client.peer) n += 1;
		return n;
	}

	/**
	 * Starts listening; resolves once the server is up. If the port is taken it moves to the next one in
	 * the list; once the list is exhausted it waits `retryMs` and starts over from the first port.
	 *
	 * Everything the bridge owns (listener, client sockets, timers) is `unref`ed so it never keeps the
	 * process alive on its own. Stream Deck stops a plugin by closing its socket and expecting the
	 * process to exit; without this the plugin would linger as a zombie holding the port.
	 */
	start(): Promise<void> {
		this.#stopped = false;
		return new Promise((resolve) => {
			const http = createServer((req, res) => this.#onHttpRequest(req, res));
			http.unref();
			this.#http = http;

			const server = new WebSocketServer({
				server: http,
				maxPayload: MAX_PAYLOAD_BYTES,
				verifyClient: (info: { origin: string; secure: boolean; req: IncomingMessage }) =>
					this.#verifyClient(info.origin, info.req.socket.remoteAddress),
			});
			this.#server = server;

			const port = this.#ports[this.#portIndex];

			http.once("listening", () => {
				this.#log.info(`Bridge listening on ws://${this.#host}:${this.port}` + (this.#portIndex > 0 ? ` (fallback; ${this.#ports[0]} was taken)` : ""));
				this.#startHeartbeat();
				resolve();
			});

			server.on("connection", (socket, req) => {
				req.socket.unref();
				this.#onConnection(socket);
			});

			// `ws` re-emits the HTTP server's error on the WebSocketServer, so this can fire twice per attempt.
			let handled = false;
			const onError = (err: NodeJS.ErrnoException): void => {
				if (handled) return;
				handled = true;
				this.#stopHeartbeat();
				server.close();
				http.close();
				this.#server = null;
				this.#http = null;
				if (this.#stopped) return;

				const inUse = err.code === "EADDRINUSE";
				const hasNext = this.#portIndex + 1 < this.#ports.length;
				if (inUse && hasNext) {
					this.#portIndex += 1;
					this.#log.warn(`Port ${port} is in use; trying ${this.#ports[this.#portIndex]}`);
					void this.start().then(resolve);
					return;
				}
				this.#log.error(`Bridge server error on port ${port} (${err.code ?? "unknown"}): ${err.message}; retrying in ${this.#retryMs} ms`);
				this.#portIndex = 0;
				this.#retry = setTimeout(() => {
					this.#retry = null;
					void this.start().then(resolve);
				}, this.#retryMs);
				this.#retry.unref();
			};
			http.on("error", onError);
			server.on("error", onError);

			http.listen(port, this.#host);
		});
	}

	/** Plain HTTP requests (the extension's reachability probe) get a 426 like `ws` itself would send. */
	#onHttpRequest(_req: IncomingMessage, res: ServerResponse): void {
		const body = "Upgrade Required";
		res.writeHead(426, { "Content-Type": "text/plain", "Content-Length": body.length, Connection: "close" });
		res.end(body);
	}

	/** Closes the server and every client socket. */
	async stop(): Promise<void> {
		this.#stopped = true;
		if (this.#retry) {
			clearTimeout(this.#retry);
			this.#retry = null;
		}
		this.#stopHeartbeat();
		this.#peers.stop();
		for (const pending of this.#pending.values()) {
			clearTimeout(pending.timer);
			pending.resolve(false);
		}
		this.#pending.clear();
		for (const client of this.#clients.keys()) {
			client.terminate();
		}
		this.#clients.clear();
		const server = this.#server;
		const http = this.#http;
		this.#server = null;
		this.#http = null;
		await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
		await new Promise<void>((resolve) => {
			if (!http) return resolve();
			http.closeAllConnections();
			http.close(() => resolve());
		});
		this.#updateStatus();
	}

	/**
	 * Sends a toggle command to the target client. Resolves `false` immediately when there is no client
	 * or no meeting, with the client's `result.ok` otherwise, or `false` after the command timeout.
	 */
	toggle(kind: ToggleKind): Promise<boolean> {
		return this.#command("toggle", kind);
	}

	/** Asks the target client to leave its meeting. Same resolution rules as {@link toggle}. */
	leave(): Promise<boolean> {
		return this.#command("leave", "leave");
	}

	/** `localOnly` restricts the target to this host's own extensions; commands relayed from a peer use it. */
	#command(action: "toggle" | "leave", kind: Kind, localOnly = false): Promise<boolean> {
		const target = this.#pickTarget(localOnly);
		if (!target || !target.state.inMeeting) {
			this.#log.info(`${action} ${kind}: no target meeting (clients: ${this.#clients.size})`);
			return Promise.resolve(false);
		}

		const id = String(++this.#commandSeq);
		this.#log.info(`${action} ${kind}: command ${id} -> client ${describe(target)}`);

		return new Promise<boolean>((resolve) => {
			const timer = setTimeout(() => {
				this.#pending.delete(id);
				this.#log.warn(`command ${id} timed out after ${this.#commandTimeoutMs} ms`);
				resolve(false);
			}, this.#commandTimeoutMs);
			timer.unref();
			this.#pending.set(id, { client: target, resolve, timer });
			this.#send(target, { type: "command", id, action, kind });
		});
	}

	// ---- connections -----------------------------------------------------------------------------

	#verifyClient(origin: string | undefined, remote: string | undefined): boolean {
		if (isAllowedOrigin(origin)) {
			return true;
		}
		this.#log.warn(`Rejected WebSocket connection from origin ${JSON.stringify(origin ?? null)} (${remote ?? "?"})`);
		return false;
	}

	#onConnection(socket: WebSocket): void {
		const client: Client = { socket, clientId: null, peer: false, state: NO_MEETING, lastActive: 0, alive: true };
		this.#clients.set(socket, client);
		this.#log.info(`Client connected (${this.#clients.size} total)`);

		socket.on("pong", () => (client.alive = true));
		socket.on("message", (data) => this.#onMessage(client, data.toString()));
		socket.on("error", (err) => this.#log.warn(`Client ${describe(client)} socket error: ${err.message}`));
		socket.on("close", () => this.#onClose(client));

		this.#updateStatus();
	}

	#onClose(client: Client): void {
		if (this.#clients.get(client.socket) !== client) {
			return;
		}
		this.#clients.delete(client.socket);
		for (const [id, pending] of this.#pending) {
			if (pending.client === client) {
				clearTimeout(pending.timer);
				this.#pending.delete(id);
				pending.resolve(false);
			}
		}
		this.#log.info(`Client ${describe(client)} disconnected (${this.#clients.size} left)`);
		this.#updateStatus();
	}

	#onMessage(client: Client, raw: string): void {
		let msg: unknown;
		try {
			msg = JSON.parse(raw);
		} catch {
			this.#log.debug(`Ignoring malformed JSON from ${describe(client)}`);
			return;
		}
		if (!isRecord(msg) || typeof msg.type !== "string") {
			return;
		}

		switch (msg.type) {
			case "hello":
				this.#onHello(client, msg);
				break;
			case "state":
				this.#onState(client, msg);
				break;
			case "result":
				this.#onResult(client, msg);
				break;
			case "ping":
				client.alive = true;
				break;
			default:
				this.#log.debug(`Ignoring unknown message type ${JSON.stringify(msg.type)}`);
		}
	}

	#onHello(client: Client, msg: Record<string, unknown>): void {
		const clientId = typeof msg.clientId === "string" && msg.clientId ? msg.clientId : null;
		const version = typeof msg.version === "string" ? msg.version : "?";

		if (clientId) {
			for (const other of this.#clients.values()) {
				if (other !== client && other.clientId === clientId) {
					this.#log.info(`Client ${clientId} reconnected; terminating its stale socket`);
					this.#clients.delete(other.socket);
					other.socket.terminate();
				}
			}
		}

		client.clientId = clientId;
		client.peer = msg.peer === true;
		this.#log.info(`hello from ${client.peer ? "peer host" : "client"} ${clientId ?? "(no id)"} v${version}`);
		// Identifies this server as SimpleMute, so the extension can tell it apart from whatever else
		// might answer on a fallback port.
		this.#send(client, { type: "welcome", plugin: PLUGIN_UUID, host: this.#hostKind, version: this.#version, port: this.port });
		this.#updateStatus();
	}

	#onState(client: Client, msg: Record<string, unknown>): void {
		const next = parseState(msg);
		const enteredMeeting = next.inMeeting && !client.state.inMeeting;
		client.state = next;

		if (enteredMeeting || (next.inMeeting && next.focused)) {
			client.lastActive = ++this.#seq;
		}

		this.#log.debug(
			`state from ${describe(client)}: inMeeting=${next.inMeeting} site=${next.site} mic=${next.mic} camera=${next.camera} share=${next.share} focused=${next.focused}`,
		);
		this.#updateStatus();
	}

	#onResult(client: Client, msg: Record<string, unknown>): void {
		const id = typeof msg.id === "string" ? msg.id : typeof msg.id === "number" ? String(msg.id) : null;
		if (id === null) {
			return;
		}
		const pending = this.#pending.get(id);
		if (!pending || pending.client !== client) {
			return;
		}
		clearTimeout(pending.timer);
		this.#pending.delete(id);
		const ok = msg.ok === true;
		if (!ok) {
			this.#log.warn(`command ${id} failed: ${typeof msg.error === "string" ? msg.error : "unknown error"}`);
		}
		pending.resolve(ok);
	}

	#send(client: Client, payload: Record<string, unknown>): void {
		if (client.socket.readyState === WebSocket.OPEN) {
			client.socket.send(JSON.stringify(payload));
		}
	}

	// ---- target selection and status --------------------------------------------------------------

	/** Prefer clients in a meeting; among those, the one most recently active. */
	#pickTarget(localOnly = false): Client | null {
		let best: Client | null = null;
		for (const client of this.#clients.values()) {
			if (localOnly && client.peer) continue;
			if (!best) {
				best = client;
				continue;
			}
			if (client.state.inMeeting !== best.state.inMeeting) {
				if (client.state.inMeeting) best = client;
				continue;
			}
			if (client.lastActive > best.lastActive) {
				best = client;
			}
		}
		return best;
	}

	#computeStatus(): BridgeStatus {
		const target = this.#pickTarget();
		if (!target) {
			return DISCONNECTED;
		}
		const { inMeeting, site, mic, camera, share } = target.state;
		return inMeeting ? { connected: true, inMeeting, site, mic, camera, share } : { ...DISCONNECTED, connected: true };
	}

	#updateStatus(): void {
		// What this host's own extensions report goes to peer hosts; null while it has none.
		const local = this.#pickTarget(true);
		this.#localState = local ? local.state : null;
		this.#peers.sync();

		const next = this.#computeStatus();
		if (sameStatus(next, this.#status)) {
			return;
		}
		this.#status = next;
		const target = this.#pickTarget();
		this.#log.info(
			`status: connected=${next.connected} inMeeting=${next.inMeeting} site=${next.site} mic=${next.mic} camera=${next.camera} share=${next.share}` +
				(target ? ` target=${describe(target)}` : ""),
		);
		this.emit("change", next);
	}

	// ---- liveness ---------------------------------------------------------------------------------

	#startHeartbeat(): void {
		this.#stopHeartbeat();
		this.#heartbeat = setInterval(() => {
			for (const client of this.#clients.values()) {
				if (!client.alive) {
					this.#log.warn(`Client ${describe(client)} missed a pong; terminating`);
					client.socket.terminate();
					continue;
				}
				client.alive = false;
				client.socket.ping();
			}
		}, this.#heartbeatIntervalMs);
		this.#heartbeat.unref();
	}

	#stopHeartbeat(): void {
		if (this.#heartbeat) {
			clearInterval(this.#heartbeat);
			this.#heartbeat = null;
		}
	}
}

// ---- helpers --------------------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseDevice(value: unknown): DeviceState {
	return value === "on" || value === "off" ? value : "unknown";
}

function parseSite(value: unknown): Site {
	return value === "meet" || value === "zoom" || value === "teams" ? value : null;
}

/** Validates every field of an incoming `state`; anything unexpected degrades to a safe value. */
export function parseState(msg: Record<string, unknown>): MeetingState {
	const inMeeting = msg.inMeeting === true;
	return {
		inMeeting,
		site: inMeeting ? parseSite(msg.site) : null,
		mic: inMeeting ? parseDevice(msg.mic) : "unknown",
		camera: inMeeting ? parseDevice(msg.camera) : "unknown",
		share: inMeeting ? parseDevice(msg.share) : "unknown",
		focused: msg.focused === true,
	};
}

function sameStatus(a: BridgeStatus, b: BridgeStatus): boolean {
	return (
		a.connected === b.connected &&
		a.inMeeting === b.inMeeting &&
		a.site === b.site &&
		a.mic === b.mic &&
		a.camera === b.camera &&
		a.share === b.share
	);
}

function describe(client: Client): string {
	return `${client.clientId ?? "(no id)"}${client.state.site ? `/${client.state.site}` : ""}`;
}
