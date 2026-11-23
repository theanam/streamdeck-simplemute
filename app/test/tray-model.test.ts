import { describe, expect, it } from "vitest";

import type { BridgeStatus } from "../../plugin/src/bridge";
import { existsSync } from "node:fs";
import path from "node:path";

import { iconFile, type Light, trayModel } from "../src/tray-model";

const base: BridgeStatus = { connected: false, inMeeting: false, site: null, mic: "unknown", camera: "unknown", share: "unknown" };
const noSystem = { supported: false, muted: null };

describe("trayModel", () => {
	it("follows the meeting's mic and words each entry as the next action", () => {
		const model = trayModel({ connected: true, inMeeting: true, site: "meet", mic: "on", camera: "off", share: "on" }, { supported: true, muted: true });
		expect(model.icon).toEqual({ mic: "on", camera: "off", connected: true });
		expect(model.headline).toBe("Google Meet");
		expect(model.tooltip).toBe("SimpleMute: Google Meet, mic on, camera off");
		expect(model.items.map((i) => i.label)).toEqual(["Mute microphone", "Turn camera on", "Stop sharing screen", "Leave meeting"]);
		expect(model.items.every((i) => i.enabled)).toBe(true);
	});

	it("shows the muted icon and an unmute entry", () => {
		const model = trayModel({ connected: true, inMeeting: true, site: "zoom", mic: "off", camera: "on", share: "off" }, noSystem);
		expect(model.icon).toEqual({ mic: "off", camera: "on", connected: true });
		expect(model.items[0].label).toBe("Unmute microphone");
	});

	it("falls back to the system mic with no meeting, and disables the meeting-only entries", () => {
		const model = trayModel({ ...base, connected: true }, { supported: true, muted: true });
		expect(model.icon).toEqual({ mic: "off", camera: "idle", connected: true });
		expect(model.headline).toBe("No meeting open");
		expect(model.items.map((i) => [i.kind, i.enabled])).toEqual([["mic", true], ["camera", false], ["share", false], ["leave", false]]);
		expect(model.items[0].label).toBe("Unmute system microphone");
	});

	it("is idle with no meeting where there is no system mute", () => {
		const model = trayModel({ ...base, connected: true }, noSystem);
		expect(model.icon).toEqual({ mic: "idle", camera: "idle", connected: true });
		expect(model.items.every((i) => !i.enabled)).toBe(true);
	});

	it("says so when no browser extension is connected", () => {
		expect(trayModel(base, noSystem)).toMatchObject({ icon: { mic: "idle", camera: "idle", connected: false }, headline: "Browser extension not connected" });
		expect(trayModel(base, { supported: true, muted: false })).toMatchObject({ icon: { mic: "on", camera: "idle" }, headline: "Browser extension not connected" });
	});

	it("is idle while the meeting's mic state is unknown", () => {
		expect(trayModel({ ...base, connected: true, inMeeting: true, site: null }, noSystem)).toMatchObject({ icon: { mic: "idle", camera: "idle" }, headline: "Meeting" });
	});
});

describe("iconFile", () => {
	it("uses the wide layout and template images on macOS", () => {
		expect(iconFile({ mic: "off", camera: "on", connected: true }, "darwin")).toBe("wide/mic-off_cam-on");
		expect(iconFile({ mic: "idle", camera: "idle", connected: true }, "darwin")).toBe("wide/idleTemplate");
		expect(iconFile({ mic: "idle", camera: "idle", connected: false }, "darwin")).toBe("wide/disconnectedTemplate");
	});

	it("uses the square layout elsewhere", () => {
		expect(iconFile({ mic: "on", camera: "idle", connected: false }, "win32")).toBe("square/mic-on_cam-idle");
		expect(iconFile({ mic: "idle", camera: "idle", connected: false }, "linux")).toBe("square/disconnected");
	});

	it("has a rendered image, with its @2x, for every state on every platform", () => {
		const lights: Light[] = ["on", "off", "idle"];
		const assets = path.resolve(__dirname, "..", "assets", "tray");
		for (const platform of ["darwin", "win32", "linux"]) {
			for (const mic of lights) {
				for (const camera of lights) {
					for (const connected of [true, false]) {
						const file = iconFile({ mic, camera, connected }, platform);
						expect(existsSync(path.join(assets, `${file}.png`)), file).toBe(true);
						expect(existsSync(path.join(assets, `${file}@2x.png`)), file).toBe(true);
					}
				}
			}
		}
	});
});
