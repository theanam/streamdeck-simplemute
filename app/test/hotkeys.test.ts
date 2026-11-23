import { describe, expect, it } from "vitest";

import { acceleratorFromEvent, formatAccelerator, isValidAccelerator, type KeyInput } from "../src/hotkeys";

const key = (code: string, mods: Partial<KeyInput> = {}): KeyInput => ({ code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

describe("acceleratorFromEvent", () => {
	it("builds an accelerator from modifiers and a key, by physical key rather than typed character", () => {
		expect(acceleratorFromEvent(key("KeyM", { ctrlKey: true, shiftKey: true }), "win32")).toBe("Control+Shift+M");
		expect(acceleratorFromEvent(key("Digit1", { altKey: true }), "linux")).toBe("Alt+1");
		expect(acceleratorFromEvent(key("Slash", { ctrlKey: true, altKey: true }), "win32")).toBe("Control+Alt+/");
		expect(acceleratorFromEvent(key("Numpad0", { ctrlKey: true }), "win32")).toBe("Control+num0");
	});

	it("names the meta key per platform", () => {
		expect(acceleratorFromEvent(key("KeyM", { metaKey: true, shiftKey: true }), "darwin")).toBe("Command+Shift+M");
		expect(acceleratorFromEvent(key("KeyM", { metaKey: true }), "win32")).toBe("Super+M");
	});

	it("waits while only modifiers are held", () => {
		expect(acceleratorFromEvent(key("ShiftLeft", { shiftKey: true }), "darwin")).toBeNull();
		expect(acceleratorFromEvent(key("MetaLeft", { metaKey: true }), "darwin")).toBeNull();
	});

	it("refuses keys that would capture plain typing", () => {
		expect(acceleratorFromEvent(key("KeyM"), "darwin")).toBeNull();
		expect(acceleratorFromEvent(key("KeyM", { shiftKey: true }), "darwin")).toBeNull();
		expect(acceleratorFromEvent(key("Space"), "win32")).toBeNull();
	});

	it("allows a function key on its own", () => {
		expect(acceleratorFromEvent(key("F13"), "darwin")).toBe("F13");
		expect(acceleratorFromEvent(key("F8", { shiftKey: true }), "win32")).toBe("Shift+F8");
		expect(acceleratorFromEvent(key("F25"), "win32")).toBeNull();
	});
});

describe("isValidAccelerator", () => {
	it("accepts what acceleratorFromEvent produces", () => {
		for (const value of ["Control+Shift+M", "Command+Alt+Up", "F13", "Shift+F8", "Alt+`", "Super+num5", "Control+\\"]) {
			expect(isValidAccelerator(value), value).toBe(true);
		}
	});

	it("rejects anything else", () => {
		for (const value of ["", "M", "Shift+M", "Control+", "Control+Control+M", "Hyper+M", "Control+Shift", "Control+Escape", "Control+m", null, 5]) {
			expect(isValidAccelerator(value), String(value)).toBe(false);
		}
	});
});

describe("formatAccelerator", () => {
	it("uses symbols in macOS order", () => {
		expect(formatAccelerator("Command+Shift+M", "darwin")).toBe("⇧⌘M");
		expect(formatAccelerator("Control+Alt+Up", "darwin")).toBe("⌃⌥↑");
		expect(formatAccelerator("F13", "darwin")).toBe("F13");
	});

	it("uses words elsewhere", () => {
		expect(formatAccelerator("Control+Shift+M", "win32")).toBe("Ctrl+Shift+M");
		expect(formatAccelerator("Super+num5", "win32")).toBe("Win+Num 5");
		expect(formatAccelerator("Super+Return", "linux")).toBe("Super+Enter");
	});
});
