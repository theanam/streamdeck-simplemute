/**
 * Hotkey helpers shared by the main process and the settings window. A hotkey is stored as an
 * Electron accelerator string such as "Control+Shift+M". No Electron imports.
 */

export type Platform = "darwin" | "win32" | "linux" | (string & {});

/** The parts of a DOM KeyboardEvent this module reads. */
export type KeyInput = { code: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

const MODIFIERS = ["Control", "Command", "Super", "Alt", "Shift"] as const;
/** A hotkey must hold one of these unless its key is a function key, so plain typing is never captured. */
const STRONG_MODIFIERS: readonly string[] = ["Control", "Command", "Super", "Alt"];

/** KeyboardEvent.code → accelerator key, for keys that are not letters, digits or function keys. */
const CODES: Record<string, string> = {
	Space: "Space",
	Tab: "Tab",
	Enter: "Return",
	ArrowUp: "Up",
	ArrowDown: "Down",
	ArrowLeft: "Left",
	ArrowRight: "Right",
	Home: "Home",
	End: "End",
	PageUp: "PageUp",
	PageDown: "PageDown",
	Insert: "Insert",
	Delete: "Delete",
	Minus: "-",
	Equal: "=",
	BracketLeft: "[",
	BracketRight: "]",
	Backslash: "\\",
	Semicolon: ";",
	Quote: "'",
	Comma: ",",
	Period: ".",
	Slash: "/",
	Backquote: "`",
	NumpadAdd: "numadd",
	NumpadSubtract: "numsub",
	NumpadMultiply: "nummult",
	NumpadDivide: "numdiv",
	NumpadDecimal: "numdec",
};

const NAMED_KEYS = new Set(Object.values(CODES));

function keyFromCode(code: string): string | null {
	let m = /^Key([A-Z])$/.exec(code);
	if (m) return m[1];
	m = /^Digit(\d)$/.exec(code);
	if (m) return m[1];
	m = /^Numpad(\d)$/.exec(code);
	if (m) return `num${m[1]}`;
	if (isFunctionKey(code)) return code;
	return CODES[code] ?? null;
}

function isFunctionKey(key: string): boolean {
	const m = /^F(\d{1,2})$/.exec(key);
	return !!m && Number(m[1]) >= 1 && Number(m[1]) <= 24;
}

function isKey(key: string): boolean {
	return /^[A-Z0-9]$/.test(key) || /^num\d$/.test(key) || isFunctionKey(key) || NAMED_KEYS.has(key);
}

/** Modifiers held in `input`, in accelerator order. */
export function modifiersOf(input: KeyInput, platform: Platform): string[] {
	const mods: string[] = [];
	if (input.ctrlKey) mods.push("Control");
	if (input.metaKey) mods.push(platform === "darwin" ? "Command" : "Super");
	if (input.altKey) mods.push("Alt");
	if (input.shiftKey) mods.push("Shift");
	return mods;
}

/**
 * The accelerator for a key press, or null when the press is not a usable hotkey yet: only
 * modifiers are held, the key is not supported, or there is no Control, Command, Alt or Super with
 * a key that is not a function key.
 */
export function acceleratorFromEvent(input: KeyInput, platform: Platform): string | null {
	const key = keyFromCode(input.code);
	if (!key) return null;
	const mods = modifiersOf(input, platform);
	if (!isFunctionKey(key) && !mods.some((m) => STRONG_MODIFIERS.includes(m))) return null;
	return [...mods, key].join("+");
}

/** True for accelerators this app would have produced itself; guards the settings file against hand edits. */
export function isValidAccelerator(value: unknown): value is string {
	if (typeof value !== "string" || !value) return false;
	// The key "+" does not exist here (it is Shift+=), so splitting on "+" is safe.
	const parts = value.split("+");
	const key = parts.pop() as string;
	if (!isKey(key)) return false;
	if (new Set(parts).size !== parts.length) return false;
	if (!parts.every((p) => (MODIFIERS as readonly string[]).includes(p))) return false;
	return isFunctionKey(key) || parts.some((p) => STRONG_MODIFIERS.includes(p));
}

const MAC_SYMBOLS: Record<string, string> = {
	Control: "⌃",
	Alt: "⌥",
	Shift: "⇧",
	Command: "⌘",
	Super: "⌘",
	Up: "↑",
	Down: "↓",
	Left: "←",
	Right: "→",
	Return: "↩",
	Tab: "⇥",
};
const PC_NAMES: Record<string, string> = { Control: "Ctrl", Super: "Win", Command: "Win", Return: "Enter" };
const LINUX_NAMES: Record<string, string> = { ...PC_NAMES, Super: "Super", Command: "Super" };
const KEY_NAMES: Record<string, string> = { numadd: "Num +", numsub: "Num -", nummult: "Num *", numdiv: "Num /", numdec: "Num ." };

/** How a hotkey is shown to the user: "⌃⇧M" on macOS, "Ctrl+Shift+M" elsewhere. */
export function formatAccelerator(accelerator: string, platform: Platform): string {
	const parts = accelerator.split("+").map((part) => {
		const numpad = /^num(\d)$/.exec(part);
		if (numpad) return `Num ${numpad[1]}`;
		return KEY_NAMES[part] ?? part;
	});
	if (platform === "darwin") {
		// macOS lists modifiers as ⌃⌥⇧⌘ and writes them without separators.
		const order = ["Control", "Alt", "Shift", "Command", "Super"];
		const mods = parts.slice(0, -1).sort((a, b) => order.indexOf(a) - order.indexOf(b));
		const key = parts[parts.length - 1];
		return mods.map((m) => MAC_SYMBOLS[m] ?? m).join("") + (MAC_SYMBOLS[key] ?? key);
	}
	const names = platform === "linux" ? LINUX_NAMES : PC_NAMES;
	return parts.map((p) => names[p] ?? p).join("+");
}
