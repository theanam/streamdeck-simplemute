/** Settings window: status at the top, one recordable hotkey per control, launch at login. */
import type { Kind } from "../../../plugin/src/bridge";
import { acceleratorFromEvent, formatAccelerator, modifiersOf } from "../hotkeys";
import type { Api, AppState } from "../ipc";

declare global {
	interface Window {
		simplemute: Api;
	}
}

const api = window.simplemute;
const ROWS: { kind: Kind; label: string }[] = [
	{ kind: "mic", label: "Mute / unmute microphone" },
	{ kind: "camera", label: "Camera on / off" },
	{ kind: "share", label: "Share screen / stop sharing" },
	{ kind: "leave", label: "Leave meeting" },
];
const WORD = { on: "on", off: "off", unknown: "unknown" } as const;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let state: AppState;
/** The control whose hotkey is being recorded, and what is held so far. */
let recording: Kind | null = null;
let held = "";

function render(): void {
	const { status, system } = state;
	const systemKnown = system.supported && system.muted !== null;
	const mic = status.inMeeting ? status.mic : systemKnown ? (system.muted ? "off" : "on") : "unknown";
	$("dot").className = `dot ${mic === "unknown" ? (status.connected ? "" : "disconnected") : mic}`;
	$("headline").textContent = state.headline;
	$("detail").textContent = status.inMeeting
		? `Microphone ${WORD[status.mic]} · Camera ${WORD[status.camera]} · Screen share ${WORD[status.share]}`
		: systemKnown
			? `System microphone ${system.muted ? "muted" : "on"}`
			: status.connected
				? "Join a meeting in your browser and SimpleMute follows it."
				: "";
	$("setup").hidden = status.connected;

	const list = $("hotkeys");
	list.replaceChildren(
		...ROWS.map(({ kind, label }) => {
			const row = document.createElement("div");
			row.className = "row";
			const name = document.createElement("span");
			name.textContent = label;

			const accelerator = state.hotkeys[kind];
			const keys = document.createElement("button");
			keys.type = "button";
			keys.className = "keys";
			keys.dataset.kind = kind;
			if (recording === kind) {
				keys.classList.add("recording");
				keys.textContent = held || "Press keys…";
			} else if (accelerator) {
				keys.textContent = formatAccelerator(accelerator, state.platform);
			} else {
				keys.classList.add("unset");
				keys.textContent = "Click to set";
			}
			keys.setAttribute("aria-label", `${label}: ${accelerator ? formatAccelerator(accelerator, state.platform) : "no hotkey"}`);
			keys.addEventListener("click", () => void startRecording(kind));

			const clear = document.createElement("button");
			clear.type = "button";
			clear.className = "clear";
			clear.textContent = "✕";
			clear.title = "Remove hotkey";
			clear.setAttribute("aria-label", `Remove hotkey for ${label}`);
			clear.hidden = !accelerator || recording === kind;
			clear.addEventListener("click", () => void save(kind, null));

			row.append(name, keys, clear);
			if (state.failed.includes(kind) && recording !== kind) {
				const error = document.createElement("p");
				error.className = "error";
				error.textContent = "Not active: another app or the system already uses this combination.";
				row.append(error);
			}
			return row;
		}),
	);
	if (recording) list.querySelector<HTMLElement>(`[data-kind="${recording}"]`)?.focus();

	$("login-section").hidden = state.openAtLogin === null;
	$<HTMLInputElement>("login").checked = state.openAtLogin === true;

	const browsers = status.connected ? "Browser connected" : "No browser connected";
	$("footer").textContent = `SimpleMute ${state.version} · ${browsers} · Port ${state.port}`;
}

async function startRecording(kind: Kind): Promise<void> {
	if (recording === kind) return;
	recording = kind;
	held = "";
	render();
	await api.pauseHotkeys(true);
}

async function stopRecording(): Promise<void> {
	if (!recording) return;
	recording = null;
	render();
	await api.pauseHotkeys(false);
}

async function save(kind: Kind, accelerator: string | null): Promise<void> {
	recording = null;
	state = await api.setHotkey(kind, accelerator); // also resumes the hotkeys
	render();
}

window.addEventListener(
	"keydown",
	(event) => {
		if (!recording) {
			// With no application menu, give the window its usual close shortcut back.
			if (event.code === "KeyW" && (event.metaKey || event.ctrlKey)) window.close();
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		const bare = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
		if (bare && event.code === "Escape") return void stopRecording();
		if (bare && (event.code === "Backspace" || event.code === "Delete")) return void save(recording, null);

		const accelerator = acceleratorFromEvent(event, state.platform);
		if (accelerator) return void save(recording, accelerator);
		// Only modifiers so far, or a key that cannot be a hotkey: show what is held and keep waiting.
		const mods = modifiersOf(event, state.platform);
		held = mods.length ? `${formatAccelerator([...mods, ""].join("+"), state.platform).replace(/\+$/, "")}…` : "";
		render();
	},
	true,
);
window.addEventListener("keyup", () => {
	if (!recording || !held) return;
	held = "";
	render();
});
window.addEventListener("blur", () => void stopRecording());
document.addEventListener("mousedown", (event) => {
	if (recording && !(event.target as HTMLElement).closest(".keys")) void stopRecording();
});

$("get-extension").addEventListener("click", () => void api.openExtensionPage());
$<HTMLInputElement>("login").addEventListener("change", async (event) => {
	state = await api.setOpenAtLogin((event.target as HTMLInputElement).checked);
	render();
});

api.onState((next) => {
	state = next;
	render();
});
void api.getState().then((first) => {
	state = first;
	render();
});
