/**
 * Renders the tray icons from inline SVG into assets/tray (committed; the folder is wiped first).
 *
 *   npm run icons
 *
 * Every icon shows the microphone and the camera, each green (on), red with a slash (off) or grey
 * (nothing to report). File names are produced by `iconFile()` in src/tray-model.ts.
 *
 *   wide/    macOS menu bar: mic and camera side by side, 18 pt tall (+ @2x)
 *            mic-<state>_cam-<state>.png, plus idleTemplate / disconnectedTemplate, which are black
 *            with alpha so macOS tints them for the menu bar
 *   square/  Windows and Linux trays, which only take a square: the mic with the camera as a
 *            corner badge, 16 px (+ @2x); mic-<state>_cam-<state>.png, idle.png, disconnected.png
 *
 * The glyphs match the ones on the Stream Deck keys (plugin/scripts/make-icons.mjs).
 */
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "tray");

const STATES = ["on", "off", "idle"];
const COLOR = { on: "#30d158", off: "#ff453a", idle: "#8e8e93" };
const ORANGE = "#ff9f0a";

/** Glyphs in the 144-unit box the key images use. */
const GLYPH = {
	mic: (c) => `
		<rect x="58" y="22" width="28" height="50" rx="14" fill="${c}"/>
		<path d="M44 60 a28 28 0 0 0 56 0" fill="none" stroke="${c}" stroke-width="10" stroke-linecap="round"/>
		<path d="M72 88 v14 M54 102 h36" fill="none" stroke="${c}" stroke-width="10" stroke-linecap="round"/>`,
	camera: (c) => `
		<rect x="26" y="38" width="66" height="52" rx="13" fill="${c}"/>
		<path d="M96 58 L118 44 L118 84 L96 70 Z" fill="${c}" stroke="${c}" stroke-width="6" stroke-linejoin="round"/>`,
};
const SLASH = { mic: "M38 26 L106 98", camera: "M36 28 L108 100" };

let maskId = 0;

/** One glyph in `color`; with `slash`, a gap is cut through it and the bar drawn in the gap. */
function glyph(kind, color, slash) {
	if (!slash) return GLYPH[kind](color);
	const id = `cut${++maskId}`;
	return `
		<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="144" height="144">
			<rect width="144" height="144" fill="#fff"/>
			<path d="${SLASH[kind]}" stroke="#000" stroke-width="27" stroke-linecap="round"/>
		</mask>
		<g mask="url(#${id})">${GLYPH[kind](color)}</g>
		<path d="${SLASH[kind]}" stroke="${color}" stroke-width="10" stroke-linecap="round"/>`;
}

/** Mic and camera side by side on a 176 × 100 canvas. */
function wide(mic, camera, { color = null, opacity = 1 } = {}) {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 176 100">
		<g opacity="${opacity}">
			<g transform="translate(-38 -12)">${glyph("mic", color ?? COLOR[mic], mic === "off")}</g>
			<g transform="translate(52 -14)">${glyph("camera", color ?? COLOR[camera], camera === "off")}</g>
		</g>
	</svg>`;
}

/** The mic on a 100 × 100 canvas with the camera as a badge in the bottom-right corner. */
function square(mic, camera, { dot = false } = {}) {
	// The badge sits in a gap cut out of the mic so the two never touch.
	const badge = `translate(48 52) scale(0.4)`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
		<mask id="badge" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
			<rect width="100" height="100" fill="#fff"/>
			<g transform="${badge}"><rect x="12" y="24" width="120" height="80" rx="22" fill="#000"/></g>
		</mask>
		<g mask="url(#badge)"><g transform="translate(-30 -12)">${glyph("mic", COLOR[mic], mic === "off")}</g></g>
		<g transform="${badge}">${GLYPH.camera(COLOR[camera])}</g>
		${dot ? `<circle cx="84" cy="16" r="14" fill="${ORANGE}"/>` : ""}
	</svg>`;
}

function write(dir, name, source, height) {
	for (const [suffix, scale] of [["", 1], ["@2x", 2]]) {
		const file = path.join(out, dir, `${name}${suffix}.png`);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, new Resvg(source, { fitTo: { mode: "height", value: height * scale } }).render().asPng());
	}
	console.log(`assets/tray/${dir}/${name}.png (+@2x)`);
}

rmSync(out, { recursive: true, force: true });
for (const mic of STATES) {
	for (const camera of STATES) {
		if (mic === "idle" && camera === "idle") continue; // drawn below, per platform
		write("wide", `mic-${mic}_cam-${camera}`, wide(mic, camera), 18);
		write("square", `mic-${mic}_cam-${camera}`, square(mic, camera), 16);
	}
}
write("wide", "idleTemplate", wide("idle", "idle", { color: "#000000" }), 18);
write("wide", "disconnectedTemplate", wide("idle", "idle", { color: "#000000", opacity: 0.38 }), 18);
write("square", "idle", square("idle", "idle"), 16);
write("square", "disconnected", square("idle", "idle", { dot: true }), 16);
