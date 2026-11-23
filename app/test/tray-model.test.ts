import { describe, expect, it } from "vitest";

import type { BridgeStatus } from "../../plugin/src/bridge";
import { trayModel } from "../src/tray-model";

const base: BridgeStatus = { connected: false, inMeeting: false, site: null, mic: "unknown", camera: "unknown", share: "unknown" };
const noSystem = { supported: false, muted: null };

describe("trayModel", () => {
	it("follows the meeting's mic and words each entry as the next action", () => {
		const model = trayModel({ connected: true, inMeeting: true, site: "meet", mic: "on", camera: "off", share: "on" }, { supported: true, muted: true });
		expect(model.icon).toBe("on");
		expect(model.headline).toBe("Google Meet");
		expect(model.tooltip).toBe("SimpleMute: Google Meet, mic on, camera off");
		expect(model.items.map((i) => i.label)).toEqual(["Mute microphone", "Turn camera on", "Stop sharing screen", "Leave meeting"]);
		expect(model.items.every((i) => i.enabled)).toBe(true);
	});

	it("shows the muted icon and an unmute entry", () => {
		const model = trayModel({ connected: true, inMeeting: true, site: "zoom", mic: "off", camera: "on", share: "off" }, noSystem);
		expect(model.icon).toBe("off");
		expect(model.items[0].label).toBe("Unmute microphone");
	});

	it("falls back to the system mic with no meeting, and disables the meeting-only entries", () => {
		const model = trayModel({ ...base, connected: true }, { supported: true, muted: true });
		expect(model.icon).toBe("off");
		expect(model.headline).toBe("No meeting open");
		expect(model.items.map((i) => [i.kind, i.enabled])).toEqual([["mic", true], ["camera", false], ["share", false], ["leave", false]]);
		expect(model.items[0].label).toBe("Unmute system microphone");
	});

	it("is idle with no meeting where there is no system mute", () => {
		const model = trayModel({ ...base, connected: true }, noSystem);
		expect(model.icon).toBe("idle");
		expect(model.items.every((i) => !i.enabled)).toBe(true);
	});

	it("says so when no browser extension is connected", () => {
		expect(trayModel(base, noSystem)).toMatchObject({ icon: "disconnected", headline: "Browser extension not connected" });
		expect(trayModel(base, { supported: true, muted: false })).toMatchObject({ icon: "on", headline: "Browser extension not connected" });
	});

	it("is idle while the meeting's mic state is unknown", () => {
		expect(trayModel({ ...base, connected: true, inMeeting: true, site: null }, noSystem)).toMatchObject({ icon: "idle", headline: "Meeting" });
	});
});
