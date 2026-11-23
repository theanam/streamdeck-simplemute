/**
 * What pressing a control does, shared by every SimpleMute host: a Stream Deck key and a desktop
 * hotkey go through the same function. No Stream Deck SDK or Electron imports.
 */
import type { Bridge, Kind } from "./bridge";
import type { SystemMic } from "./system-mic";

/**
 * Performs the action for `kind`; resolves `true` when it was applied.
 *
 * In a meeting every control acts on the meeting. With no meeting running, `mic` falls back to the
 * operating system's default input when `systemMic` supports it; the other controls resolve `false`.
 */
export async function press(kind: Kind, bridge: Bridge, systemMic?: SystemMic): Promise<boolean> {
	if (kind === "leave") {
		return bridge.leave();
	}
	if (kind === "mic" && !bridge.status.inMeeting && systemMic?.supported) {
		const muted = await systemMic.getMuted();
		if (muted === null) return false;
		return systemMic.setMuted(!muted);
	}
	return bridge.toggle(kind);
}
