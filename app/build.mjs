/**
 * Bundles the app with esbuild:
 *   dist/main.js      Electron main process (includes the bridge shared with the Stream Deck plugin)
 *   dist/preload.js   settings window preload
 *   dist/settings.js  settings window script
 */
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const common = { bundle: true, logLevel: "info", absWorkingDir: here, target: "es2022", legalComments: "none" };

await build({
	...common,
	entryPoints: { main: "src/main.ts", preload: "src/preload.ts" },
	outdir: "dist",
	platform: "node",
	format: "cjs",
	// `ws` speeds itself up with these when they are installed; it works without them.
	external: ["electron", "bufferutil", "utf-8-validate"],
	// The shared sources live under plugin/src; resolve their imports from this package too.
	nodePaths: [path.join(here, "node_modules")],
});

await build({
	...common,
	entryPoints: { settings: "src/ui/settings.ts" },
	outdir: "dist",
	platform: "browser",
	format: "iife",
});
