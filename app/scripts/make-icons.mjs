/**
 * Renders the tray icons from inline SVG into assets/tray (committed).
 *
 *   npm run icons
 *
 *   on / off / idle / disconnected (.png 16 px, @2x.png 32 px)   coloured, used on Windows and Linux
 *   idleTemplate / disconnectedTemplate (+ @2x)                    black with alpha; macOS tints them for the menu bar
 *
 * The mic matches the one on the Stream Deck keys (plugin/scripts/make-icons.mjs).
 */
import { Resvg } from "@resvg/resvg-js";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "assets", "tray");

function mic(color) {
	return `
		<rect x="58" y="22" width="28" height="50" rx="14" fill="${color}"/>
		<path d="M44 60 a28 28 0 0 0 56 0" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"/>
		<path d="M72 88 v14 M54 102 h36" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"/>`;
}

/** Mic in a square crop of the 144 box; `slash` cuts a gap through it and draws the bar in it. */
function svg(color, { slash = false, opacity = 1, dot = false } = {}) {
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="22 12 100 100">
		<mask id="cut"><rect x="0" y="0" width="144" height="144" fill="#fff"/>${slash ? `<path d="M36 26 L108 100" stroke="#000" stroke-width="26" stroke-linecap="round"/>` : ""}</mask>
		<g opacity="${opacity}">
			<g mask="url(#cut)">${mic(color)}</g>
			${slash ? `<path d="M36 26 L108 100" stroke="${color}" stroke-width="10" stroke-linecap="round"/>` : ""}
		</g>
		${dot ? `<circle cx="104" cy="30" r="15" fill="#f97316"/>` : ""}
	</svg>`;
}

const ICONS = {
	on: svg("#22c55e"),
	off: svg("#ef4444", { slash: true }),
	idle: svg("#9ca3af"),
	disconnected: svg("#9ca3af", { dot: true }),
	idleTemplate: svg("#000000"),
	disconnectedTemplate: svg("#000000", { opacity: 0.4 }),
};

mkdirSync(out, { recursive: true });
for (const [name, source] of Object.entries(ICONS)) {
	for (const [suffix, size] of [["", 16], ["@2x", 32]]) {
		const file = path.join(out, `${name}${suffix}.png`);
		writeFileSync(file, new Resvg(source, { fitTo: { mode: "width", value: size } }).render().asPng());
		console.log(`assets/tray/${name}${suffix}.png (${size}px)`);
	}
}
