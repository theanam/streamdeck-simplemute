import { describe, expect, it, vi } from "vitest";

import type { Bridge } from "../src/bridge";
import { press } from "../src/controls";
import type { SystemMic } from "../src/system-mic";

function fakeBridge(inMeeting: boolean) {
	return {
		status: { connected: true, inMeeting, site: null, mic: "unknown", camera: "unknown", share: "unknown" },
		toggle: vi.fn(async () => true),
		leave: vi.fn(async () => true),
	};
}

function fakeMic(muted: boolean | null, supported = true) {
	return { supported, getMuted: vi.fn(async () => muted), setMuted: vi.fn(async () => true) } satisfies SystemMic;
}

describe("press", () => {
	it("toggles the meeting's device while in a meeting, even with a system mic available", async () => {
		const bridge = fakeBridge(true);
		const mic = fakeMic(false);
		expect(await press("mic", bridge as unknown as Bridge, mic)).toBe(true);
		expect(await press("camera", bridge as unknown as Bridge, mic)).toBe(true);
		expect(bridge.toggle.mock.calls).toEqual([["mic"], ["camera"]]);
		expect(mic.setMuted).not.toHaveBeenCalled();
	});

	it("flips the system input for mic when no meeting is running", async () => {
		const bridge = fakeBridge(false);
		const mic = fakeMic(false);
		expect(await press("mic", bridge as unknown as Bridge, mic)).toBe(true);
		expect(mic.setMuted).toHaveBeenCalledWith(true);
		expect(bridge.toggle).not.toHaveBeenCalled();
	});

	it("fails when the system input cannot be read", async () => {
		expect(await press("mic", fakeBridge(false) as unknown as Bridge, fakeMic(null))).toBe(false);
	});

	it("hands mic to the bridge when the platform has no system mute", async () => {
		const bridge = fakeBridge(false);
		await press("mic", bridge as unknown as Bridge, fakeMic(null, false));
		expect(bridge.toggle).toHaveBeenCalledWith("mic");
	});

	it("routes leave to the bridge", async () => {
		const bridge = fakeBridge(true);
		expect(await press("leave", bridge as unknown as Bridge)).toBe(true);
		expect(bridge.leave).toHaveBeenCalledOnce();
	});
});
