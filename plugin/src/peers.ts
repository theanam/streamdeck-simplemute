/**
 * Links between SimpleMute hosts, so the Stream Deck plugin and the desktop app work side by side.
 *
 * The browser extension connects to one host only: the first SimpleMute server it finds on the port
 * list. A second host on the same computer would see nothing. To fix that without touching the
 * extension, a host that has an extension connected also connects to every other host as a client
 * and plays the extension's part there: it says hello, relays its extension's meeting state, and
 * runs the commands it is sent against its own extension. The other host needs no special handling
 * and treats the link like one more browser profile.
 *
 * A link is only kept while this host has an extension of its own. When the last one disconnects the
 * links are closed, so the other host shows "not connected" exactly when no browser is reachable.
 * Only state from real extensions is relayed, never state learned from a peer, so two hosts linked
 * in both directions cannot echo each other.
 *
 * No Stream Deck SDK or Electron imports.
 */
import { WebSocket } from "ws";

import type { BridgeLogger, Kind, MeetingState } from "./bridge";
import { BRIDGE_HOST, PEER_ORIGIN, PEER_SCAN_MS, PLUGIN_UUID } from "./config";

export type PeerLinksOptions = {
	/** Ports another host may be listening on; this host's own port is skipped. */
	ports: number[];
	/** Port this host listens on, or null while it is not listening. */
	ownPort: () => number | null;
	/** State of this host's own extension target, or null when no extension is connected. */
	localState: () => MeetingState | null;
	/** Runs a command against this host's own extension. */
	run: (action: "toggle" | "leave", kind: Kind) => Promise<boolean>;
	clientId: () => string;
	version: string;
	host?: string;
	scanMs?: number;
	welcomeTimeoutMs?: number;
	logger: BridgeLogger;
};

type Link = {
	socket: WebSocket;
	/** True once the other side answered hello with a SimpleMute welcome. */
	ready: boolean;
	lastSent: string | null;
	welcomeTimer: NodeJS.Timeout | null;
};

const KINDS: readonly string[] = ["mic", "camera", "share", "leave"];
/** How long a port that answered without a SimpleMute welcome is left alone. */
const STRANGER_RETRY_MS = 60_000;

export class PeerLinks {
	readonly #options: PeerLinksOptions;
	readonly #links = new Map<number, Link>();
	readonly #strangers = new Map<number, number>();
	#timer: NodeJS.Timeout | null = null;

	constructor(options: PeerLinksOptions) {
		this.#options = options;
	}

	/** Number of hosts this host is currently relaying to. */
	get count(): number {
		let n = 0;
		for (const link of this.#links.values()) if (link.ready) n += 1;
		return n;
	}

	/** Call whenever the local state may have changed: opens, updates or closes links to match. */
	sync(): void {
		if (this.#options.ports.length === 0) return;
		const state = this.#options.localState();
		if (state === null) {
			this.stop();
			return;
		}
		if (!this.#timer) {
			this.#timer = setInterval(() => this.#scan(), this.#options.scanMs ?? PEER_SCAN_MS);
			this.#timer.unref();
			this.#scan();
		}
		for (const link of this.#links.values()) this.#sendState(link, state);
	}

	/** Closes every link and stops looking for hosts. */
	stop(): void {
		if (this.#timer) {
			clearInterval(this.#timer);
			this.#timer = null;
		}
		for (const link of this.#links.values()) {
			if (link.welcomeTimer) clearTimeout(link.welcomeTimer);
			link.socket.terminate();
		}
		this.#links.clear();
	}

	#scan(): void {
		const own = this.#options.ownPort();
		if (own === null) return;
		const now = Date.now();
		for (const port of this.#options.ports) {
			if (port === own || this.#links.has(port) || (this.#strangers.get(port) ?? 0) > now) continue;
			this.#open(port);
		}
	}

	#open(port: number): void {
		const log = this.#options.logger;
		const socket = new WebSocket(`ws://${this.#options.host ?? BRIDGE_HOST}:${port}`, { origin: PEER_ORIGIN, handshakeTimeout: 1_500 });
		const link: Link = { socket, ready: false, lastSent: null, welcomeTimer: null };
		this.#links.set(port, link);

		const giveUp = (stranger: boolean): void => {
			if (stranger) this.#strangers.set(port, Date.now() + STRANGER_RETRY_MS);
			socket.terminate();
		};

		socket.on("open", () => {
			// Never keep the process alive for a peer link.
			(socket as unknown as { _socket?: { unref(): void } })._socket?.unref();
			socket.send(JSON.stringify({ type: "hello", peer: true, version: this.#options.version, clientId: this.#options.clientId() }));
			link.welcomeTimer = setTimeout(() => {
				log.debug(`Port ${port} sent no welcome; not a SimpleMute host`);
				giveUp(true);
			}, this.#options.welcomeTimeoutMs ?? 2_000);
			link.welcomeTimer.unref();
		});

		socket.on("message", (data) => {
			let msg: unknown;
			try {
				msg = JSON.parse(data.toString());
			} catch {
				return;
			}
			if (typeof msg !== "object" || msg === null) return;
			const m = msg as Record<string, unknown>;

			if (m.type === "welcome" && !link.ready) {
				if (link.welcomeTimer) clearTimeout(link.welcomeTimer);
				link.welcomeTimer = null;
				if (m.plugin !== PLUGIN_UUID) {
					giveUp(true);
					return;
				}
				link.ready = true;
				log.info(`Linked to the SimpleMute host on port ${port} (${typeof m.host === "string" ? m.host : "streamdeck"})`);
				const state = this.#options.localState();
				if (state) this.#sendState(link, state);
				else socket.close();
				return;
			}

			if (m.type === "command" && link.ready) {
				const id = m.id;
				const action = m.action === "leave" ? "leave" : m.action === "toggle" ? "toggle" : null;
				if (action === null || typeof m.kind !== "string" || !KINDS.includes(m.kind)) {
					this.#send(link, { type: "result", id, ok: false, error: "bad command" });
					return;
				}
				void this.#options
					.run(action, m.kind as Kind)
					.catch(() => false)
					.then((ok) => this.#send(link, ok ? { type: "result", id, ok } : { type: "result", id, ok, error: "relay failed" }));
			}
		});

		// A closed port is the normal case while no other host runs; "close" follows every error.
		socket.on("error", () => {});
		socket.on("close", () => {
			if (link.welcomeTimer) clearTimeout(link.welcomeTimer);
			if (this.#links.get(port) === link) {
				this.#links.delete(port);
				if (link.ready) log.info(`Link to the SimpleMute host on port ${port} closed`);
			}
		});
	}

	#sendState(link: Link, state: MeetingState): void {
		if (!link.ready) return;
		const encoded = JSON.stringify({ type: "state", ...state });
		if (encoded === link.lastSent) return;
		link.lastSent = encoded;
		link.socket.send(encoded);
	}

	#send(link: Link, payload: Record<string, unknown>): void {
		if (link.socket.readyState === WebSocket.OPEN) link.socket.send(JSON.stringify(payload));
	}
}
