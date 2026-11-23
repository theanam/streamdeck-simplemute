/**
 * What the tray shows for a given status: which icon, the tooltip, and the menu entries. Pure, so it
 * is tested without Electron.
 */
import type { BridgeStatus, DeviceState, Kind } from "../../plugin/src/bridge";

/** One device in the tray icon: green, red with a slash, or grey when there is nothing to report. */
export type Light = "on" | "off" | "idle";

/** The tray icon shows the microphone and the camera side by side. */
export type TrayIcon = { mic: Light; camera: Light; connected: boolean };

/** The OS default input, used for the mic when no meeting is running (see plugin/src/system-mic.ts). */
export type SystemMicState = { supported: boolean; muted: boolean | null };

export type TrayItem = { kind: Kind; label: string; enabled: boolean };

export type TrayModel = {
	icon: TrayIcon;
	/** First, greyed-out menu line: what the app is controlling. */
	headline: string;
	tooltip: string;
	items: TrayItem[];
};

export const SITE_NAMES: Record<string, string> = { meet: "Google Meet", zoom: "Zoom", teams: "Microsoft Teams" };

const MIC_LABEL: Record<DeviceState, string> = { on: "Mute microphone", off: "Unmute microphone", unknown: "Toggle microphone" };
const CAMERA_LABEL: Record<DeviceState, string> = { on: "Turn camera off", off: "Turn camera on", unknown: "Toggle camera" };
const SHARE_LABEL: Record<DeviceState, string> = { on: "Stop sharing screen", off: "Share screen", unknown: "Share screen" };
const WORD: Record<DeviceState, string> = { on: "on", off: "off", unknown: "unknown" };
const LIGHT: Record<DeviceState, Light> = { on: "on", off: "off", unknown: "idle" };

/**
 * Path of the image for `icon` under assets/tray, without the ".png" (see scripts/make-icons.mjs).
 * macOS gets the wide layout, and template images where neither device has a colour; Windows and
 * Linux trays only take a square.
 */
export function iconFile(icon: TrayIcon, platform: string): string {
	const dir = platform === "darwin" ? "wide" : "square";
	if (icon.mic === "idle" && icon.camera === "idle") {
		const name = icon.connected ? "idle" : "disconnected";
		return `${dir}/${platform === "darwin" ? `${name}Template` : name}`;
	}
	return `${dir}/mic-${icon.mic}_cam-${icon.camera}`;
}

export function trayModel(status: BridgeStatus, system: SystemMicState): TrayModel {
	if (status.inMeeting) {
		const site = (status.site && SITE_NAMES[status.site]) || "Meeting";
		return {
			icon: { mic: LIGHT[status.mic], camera: LIGHT[status.camera], connected: true },
			headline: site,
			tooltip: `SimpleMute: ${site}, mic ${WORD[status.mic]}, camera ${WORD[status.camera]}`,
			items: [
				{ kind: "mic", label: MIC_LABEL[status.mic], enabled: true },
				{ kind: "camera", label: CAMERA_LABEL[status.camera], enabled: true },
				{ kind: "share", label: SHARE_LABEL[status.share], enabled: true },
				{ kind: "leave", label: "Leave meeting", enabled: true },
			],
		};
	}

	const systemKnown = system.supported && system.muted !== null;
	const headline = status.connected ? "No meeting open" : "Browser extension not connected";
	return {
		// No meeting: the mic shows the system input where that can be read; there is no camera to show.
		icon: { mic: systemKnown ? (system.muted ? "off" : "on") : "idle", camera: "idle", connected: status.connected },
		headline,
		tooltip: `SimpleMute: ${headline.toLowerCase()}` + (systemKnown ? `, system mic ${system.muted ? "muted" : "on"}` : ""),
		items: [
			{ kind: "mic", label: systemKnown ? (system.muted ? "Unmute system microphone" : "Mute system microphone") : MIC_LABEL.unknown, enabled: systemKnown },
			{ kind: "camera", label: CAMERA_LABEL.unknown, enabled: false },
			{ kind: "share", label: SHARE_LABEL.unknown, enabled: false },
			{ kind: "leave", label: "Leave meeting", enabled: false },
		],
	};
}
