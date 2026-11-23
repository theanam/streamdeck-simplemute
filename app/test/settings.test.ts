import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, loadSettings, parseSettings, saveSettings, withHotkey } from "../src/settings";

let dir: string;
beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), "simplemute-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("settings", () => {
	it("start with no hotkeys", () => {
		expect(loadSettings(path.join(dir, "missing.json"))).toEqual(DEFAULT_SETTINGS);
	});

	it("survive a corrupt file", () => {
		const file = path.join(dir, "settings.json");
		writeFileSync(file, "{ not json");
		expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS);
	});

	it("round-trip through the file, creating the folder", () => {
		const file = path.join(dir, "nested", "settings.json");
		const settings = { hotkeys: { mic: "Control+Shift+M", camera: null, share: "F13", leave: null }, welcomed: true };
		saveSettings(file, settings);
		expect(loadSettings(file)).toEqual(settings);
		expect(readFileSync(file, "utf8").endsWith("\n")).toBe(true);
	});

	it("drop invalid and duplicate hotkeys from a hand-edited file", () => {
		const parsed = parseSettings({ hotkeys: { mic: "Control+Shift+M", camera: "Control+Shift+M", share: "M", leave: 7, extra: "F1" }, welcomed: "yes" });
		expect(parsed).toEqual({ hotkeys: { mic: "Control+Shift+M", camera: null, share: null, leave: null }, welcomed: false });
	});
});

describe("withHotkey", () => {
	it("sets and clears one control without touching the input", () => {
		const next = withHotkey(DEFAULT_SETTINGS, "mic", "F13");
		expect(next.hotkeys.mic).toBe("F13");
		expect(DEFAULT_SETTINGS.hotkeys.mic).toBeNull();
		expect(withHotkey(next, "mic", null).hotkeys.mic).toBeNull();
	});

	it("moves a combination that another control already had", () => {
		const one = withHotkey(DEFAULT_SETTINGS, "mic", "F13");
		const two = withHotkey(one, "camera", "F13");
		expect(two.hotkeys).toMatchObject({ mic: null, camera: "F13" });
	});
});
