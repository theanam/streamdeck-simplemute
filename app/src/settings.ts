/**
 * The app's settings: a small JSON file in the user-data folder. Reading never throws; anything
 * missing or malformed falls back to the default. No Electron imports.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Kind } from "../../plugin/src/bridge";
import { isValidAccelerator } from "./hotkeys";

export const KINDS: readonly Kind[] = ["mic", "camera", "share", "leave"];

export type Hotkeys = Record<Kind, string | null>;

export type Settings = {
	/** Global hotkey per control, as an Electron accelerator; null when unset. */
	hotkeys: Hotkeys;
	/** False until the settings window has been shown once, so a first launch is not just a silent tray icon. */
	welcomed: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
	// No hotkeys out of the box: a global hotkey takes its combination away from every other app.
	hotkeys: { mic: null, camera: null, share: null, leave: null },
	welcomed: false,
};

export function parseSettings(raw: unknown): Settings {
	const source = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
	const keys = typeof source.hotkeys === "object" && source.hotkeys !== null ? (source.hotkeys as Record<string, unknown>) : {};
	const hotkeys: Hotkeys = { ...DEFAULT_SETTINGS.hotkeys };
	const seen = new Set<string>();
	for (const kind of KINDS) {
		const value = keys[kind];
		if (isValidAccelerator(value) && !seen.has(value)) {
			hotkeys[kind] = value;
			seen.add(value);
		}
	}
	return { hotkeys, welcomed: source.welcomed === true };
}

export function loadSettings(file: string): Settings {
	try {
		return parseSettings(JSON.parse(readFileSync(file, "utf8")));
	} catch {
		return parseSettings(null);
	}
}

/** Writes through a temporary file so a crash mid-write cannot leave half a settings file. */
export function saveSettings(file: string, settings: Settings): void {
	mkdirSync(path.dirname(file), { recursive: true });
	const tmp = `${file}.tmp`;
	writeFileSync(tmp, JSON.stringify(settings, null, "\t") + "\n");
	renameSync(tmp, file);
}

/**
 * Settings with `kind` set to `accelerator` (null clears it). A combination can drive one control
 * only, so any other control that had it is cleared.
 */
export function withHotkey(settings: Settings, kind: Kind, accelerator: string | null): Settings {
	const hotkeys: Hotkeys = { ...settings.hotkeys };
	if (accelerator !== null) {
		for (const other of KINDS) if (hotkeys[other] === accelerator) hotkeys[other] = null;
	}
	hotkeys[kind] = accelerator;
	return { ...settings, hotkeys };
}
