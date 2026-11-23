/**
 * Renders the tray icons from inline SVG into assets/tray (committed; the folder is wiped first).
 *
 *   npm run icons
 *
 * Every icon shows the microphone and the camera. File names are produced by `iconFile()` in
 * src/tray-model.ts.
 *
 *   wide/    macOS menu bar, 35 × 18 pt (+ @2x): mic and camera side by side as template images
 *            (black with alpha, tinted by macOS like every other menu bar icon). State is carried by
 *            shape, not colour: solid = on, slashed = off, faint = nothing to report.
 *            mic-<state>_cam-<state>Template.png
 *   square/  Windows and Linux trays, 16 px (+ @2x). They take a square only and are not tinted by
 *            the system, so the mic is drawn in colour (green on, red slashed off, grey idle) with
 *            the camera as a corner badge. mic-<state>_cam-<state>.png
 *
 * Glyphs are drawn in points on the icon's own grid, so strokes land where they should at 1x and 2x.
 */
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "tray");

const STATES = ["on", "off", "idle"];
const COLOR = { on: "#30d158", off: "#ff453a", idle: "#98989d" };
const FAINT = 0.36;
const STROKE = 1.35;

/** Glyphs on the wide icon's grid: the mic occupies x 2–11, the camera x 16.5–33. */
const GLYPH = {
	mic: (c) => `
		<rect x="4" y="1.4" width="5" height="8.6" rx="2.5" fill="${c}"/>
		<path d="M2.2 7.9 v0.6 a4.3 4.3 0 0 0 8.6 0 v-0.6 M6.5 12.9 v2.5 M4.1 15.6 h4.8" fill="none" stroke="${c}" stroke-width="${STROKE}" stroke-linecap="round"/>`,
	camera: (c) => `
		<rect x="16.5" y="4.6" width="11.2" height="8.8" rx="2.3" fill="${c}"/>
		<path d="M29.5 8 L32.3 6.1 V11.9 L29.5 10 Z" fill="${c}" stroke="${c}" stroke-width="1.4" stroke-linejoin="round"/>`,
};
const SLASH = { mic: "M1.9 2.4 L11.1 15.2", camera: "M18.6 3 L31.2 15" };

let maskId = 0;

/** One glyph in `color`; with `slash`, a gap is cut through it and the bar drawn in the gap. */
function glyph(kind, color, slash) {
	if (!slash) return GLYPH[kind](color);
	const id = `cut${++maskId}`;
	return `
		<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="35" height="18">
			<rect width="35" height="18" fill="#fff"/>
			<path d="${SLASH[kind]}" stroke="#000" stroke-width="${STROKE * 2.7}" stroke-linecap="round"/>
		</mask>
		<g mask="url(#${id})">${GLYPH[kind](color)}</g>
		<path d="${SLASH[kind]}" stroke="${color}" stroke-width="${STROKE}" stroke-linecap="round"/>`;
}

/** macOS template: both glyphs in black, the idle ones faint. */
function wide(mic, camera) {
	const part = (kind, state) => `<g opacity="${state === "idle" ? FAINT : 1}">${glyph(kind, "#000", state === "off")}</g>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 35 18">${part("mic", mic)}${part("camera", camera)}</svg>`;
}

/** Windows and Linux: the mic in colour on a 16 × 16 grid, the camera as a badge in the corner. */
function square(mic, camera) {
	// The mic keeps the top-left, slightly reduced; the camera sits clear of it in the bottom-right.
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">
		<mask id="badge" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16">
			<rect width="16" height="16" fill="#fff"/>
			<rect x="6.4" y="9.2" width="10" height="7" rx="1.6" fill="#000"/>
		</mask>
		<g mask="url(#badge)"><g transform="translate(-1.3 -1) scale(0.9)">${glyph("mic", COLOR[mic], mic === "off")}</g></g>
		<g transform="translate(-1.2 7.6) scale(0.52)">${GLYPH.camera(COLOR[camera])}</g>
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
		write("wide", `mic-${mic}_cam-${camera}Template`, wide(mic, camera), 18);
		write("square", `mic-${mic}_cam-${camera}`, square(mic, camera), 16);
	}
}
