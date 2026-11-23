import { createServer } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";

import { Bridge } from "../src/bridge";

const EXT_ORIGIN = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

/** Reserves a free port by binding and releasing it. */
async function freePort(): Promise<number> {
	const server = createServer();
	await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
	const { port } = server.address() as { port: number };
	await new Promise((r) => server.close(r));
	return port;
}

async function waitFor(predicate: () => boolean, label: string): Promise<void> {
	const until = Date.now() + 3000;
	while (!predicate()) {
		if (Date.now() > until) throw new Error(`Timed out waiting for ${label}`);
		await new Promise((r) => setTimeout(r, 5));
	}
}

type Ext = { socket: WebSocket; commands: Record<string, unknown>[]; send(msg: Record<string, unknown>): void; close(): Promise<void> };

/** A stand-in for the browser extension: says hello, records commands and answers them with `ok`. */
async function extension(port: number, id: string, ok = true): Promise<Ext> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: EXT_ORIGIN });
	const commands: Record<string, unknown>[] = [];
	socket.on("message", (data) => {
		const msg = JSON.parse(data.toString());
		if (msg.type !== "command") return;
		commands.push(msg);
		socket.send(JSON.stringify({ type: "result", id: msg.id, ok }));
	});
	await new Promise<void>((resolve, reject) => {
		socket.once("open", resolve);
		socket.once("error", reject);
	});
	socket.send(JSON.stringify({ type: "hello", version: "0.2.0", clientId: id }));
	sockets.push(socket);
	return {
		socket,
		commands,
		send: (msg) => socket.send(JSON.stringify(msg)),
		close: () =>
			new Promise((resolve) => {
				socket.once("close", () => resolve());
				socket.close();
			}),
	};
}

const MEETING = { type: "state", inMeeting: true, site: "meet", mic: "on", camera: "off", share: "off", focused: true };

let bridges: Bridge[] = [];
let sockets: WebSocket[] = [];

/** Two hosts that know about each other's port, like the plugin and the desktop app on one computer. */
async function pair(options: { pluginPeers?: boolean } = {}): Promise<{ plugin: Bridge; app: Bridge }> {
	const [a, b] = [await freePort(), await freePort()];
	const common = { commandTimeoutMs: 500, peerScanMs: 20 };
	const plugin = new Bridge({ ...common, port: a, peerPorts: options.pluginPeers === false ? [] : [a, b], hostKind: "streamdeck" });
	const app = new Bridge({ ...common, port: b, peerPorts: [a, b], hostKind: "desktop" });
	bridges.push(plugin, app);
	await plugin.start();
	await app.start();
	return { plugin, app };
}

afterEach(async () => {
	for (const s of sockets) s.terminate();
	sockets = [];
	await Promise.all(bridges.map((b) => b.stop()));
	bridges = [];
});

describe("peer links between hosts", () => {
	it("stay closed while neither host has an extension", async () => {
		const { plugin, app } = await pair();
		await new Promise((r) => setTimeout(r, 100));
		expect(plugin.clientCount).toBe(0);
		expect(app.clientCount).toBe(0);
		expect(app.status.connected).toBe(false);
	});

	it("relay the extension's state from the plugin to the app", async () => {
		const { plugin, app } = await pair();
		const ext = await extension(plugin.port, "profile-1");
		ext.send(MEETING);
		await waitFor(() => app.status.inMeeting, "app to see the meeting");
		expect(app.status).toEqual(plugin.status);
		expect(app.extensionCount).toBe(0);
		expect(plugin.clientCount).toBe(1); // the app has no extension, so it opens no link back

		ext.send({ ...MEETING, mic: "off" });
		await waitFor(() => app.status.mic === "off", "app to see the mute");
	});

	it("run a hotkey from the app on the extension connected to the plugin", async () => {
		const { plugin, app } = await pair();
		const ext = await extension(plugin.port, "profile-1");
		ext.send(MEETING);
		await waitFor(() => app.status.inMeeting, "app to see the meeting");

		expect(await app.toggle("mic")).toBe(true);
		expect(await app.leave()).toBe(true);
		expect(ext.commands.map((c) => [c.action, c.kind])).toEqual([
			["toggle", "mic"],
			["leave", "leave"],
		]);
	});

	it("report a failed command back through the link", async () => {
		const { plugin, app } = await pair();
		const ext = await extension(plugin.port, "profile-1", false);
		ext.send(MEETING);
		await waitFor(() => app.status.inMeeting, "app to see the meeting");
		expect(await app.toggle("camera")).toBe(false);
	});

	it("show the other host as disconnected once the extension goes away", async () => {
		const { plugin, app } = await pair();
		const ext = await extension(plugin.port, "profile-1");
		ext.send(MEETING);
		await waitFor(() => app.status.inMeeting, "app to see the meeting");
		await ext.close();
		await waitFor(() => !app.status.connected, "app to drop to disconnected");
		expect(plugin.status.connected).toBe(false);
	});

	it("work in the other direction, including toward a plugin that predates peering", async () => {
		const { plugin, app } = await pair({ pluginPeers: false });
		const ext = await extension(app.port, "profile-1");
		ext.send(MEETING);
		await waitFor(() => plugin.status.inMeeting, "plugin to see the meeting");
		expect(await plugin.toggle("share")).toBe(true);
		expect(ext.commands).toHaveLength(1);
	});

	it("do not echo state between two hosts that each have an extension", async () => {
		const { plugin, app } = await pair();
		const one = await extension(plugin.port, "profile-1");
		const two = await extension(app.port, "profile-2");
		one.send({ ...MEETING, focused: false });
		two.send({ type: "state", inMeeting: false });
		await waitFor(() => app.status.inMeeting && plugin.clientCount === 2 && app.clientCount === 2, "both links up");

		one.send({ type: "state", inMeeting: false });
		await waitFor(() => !app.status.inMeeting && !plugin.status.inMeeting, "meeting to end on both hosts");
		await new Promise((r) => setTimeout(r, 100));
		expect(plugin.status).toMatchObject({ connected: true, inMeeting: false });
		expect(app.status).toMatchObject({ connected: true, inMeeting: false });
	});

	it("skip a port held by something that is not SimpleMute", async () => {
		const strangerPort = await freePort();
		const stranger = (await import("ws")).WebSocketServer;
		const server = new stranger({ host: "127.0.0.1", port: strangerPort });
		await new Promise((r) => server.once("listening", r));
		const own = await freePort();
		const app = new Bridge({ port: own, peerPorts: [strangerPort, own], peerScanMs: 20, commandTimeoutMs: 500 });
		bridges.push(app);
		await app.start();
		const ext = await extension(app.port, "profile-1");
		ext.send(MEETING);
		await waitFor(() => app.status.inMeeting, "app to see its own extension");
		expect(app.clientCount).toBe(1);
		for (const c of server.clients) c.terminate();
		await new Promise((r) => server.close(r));
	});
});
