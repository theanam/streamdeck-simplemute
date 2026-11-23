/** Types shared by the main process, the preload script and the settings window. */
import type { BridgeStatus, Kind } from "../../plugin/src/bridge";
import type { Hotkeys } from "./settings";
import type { SystemMicState } from "./tray-model";

export type AppState = {
	platform: string;
	version: string;
	status: BridgeStatus;
	system: SystemMicState;
	/** What the app is controlling, as the tray menu words it. */
	headline: string;
	/** Port the app listens on. */
	port: number;
	hotkeys: Hotkeys;
	/** Controls whose hotkey the operating system refused, usually because another app holds it. */
	failed: Kind[];
	/** Null where the platform has no launch-at-login setting. */
	openAtLogin: boolean | null;
	extensionUrl: string;
};

export type Api = {
	getState(): Promise<AppState>;
	onState(listener: (state: AppState) => void): void;
	setHotkey(kind: Kind, accelerator: string | null): Promise<AppState>;
	/** Suspends every hotkey while one is being recorded, so pressing an existing one does not fire it. */
	pauseHotkeys(paused: boolean): Promise<void>;
	setOpenAtLogin(open: boolean): Promise<AppState>;
	openExtensionPage(): Promise<void>;
};

export const CHANNELS = {
	getState: "simplemute:get-state",
	state: "simplemute:state",
	setHotkey: "simplemute:set-hotkey",
	pauseHotkeys: "simplemute:pause-hotkeys",
	setOpenAtLogin: "simplemute:set-open-at-login",
	openExtensionPage: "simplemute:open-extension-page",
} as const;
