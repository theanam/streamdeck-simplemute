/**
 * SimpleMute desktop app: a tray icon that shows the meeting's mic state, a menu and global hotkeys
 * for mic, camera, screen share and leave, and a small settings window.
 *
 * It hosts the same bridge as the Stream Deck plugin (plugin/src/bridge.ts), so the browser
 * extension talks to it exactly as it talks to the plugin. Neither needs the other: the app works
 * with no Stream Deck, and when both run the two bridges link up (plugin/src/peers.ts).
 */
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, type MenuItemConstructorOptions, nativeImage, shell, Tray } from "electron";
import path from "node:path";

import { Bridge, type Kind } from "../../plugin/src/bridge";
import { BRIDGE_PORTS, DESKTOP_PORTS } from "../../plugin/src/config";
import { press } from "../../plugin/src/controls";
import { createSystemMic } from "../../plugin/src/system-mic";
import { formatAccelerator, isValidAccelerator } from "./hotkeys";
import { type AppState, CHANNELS } from "./ipc";
import { KINDS, loadSettings, saveSettings, type Settings, withHotkey } from "./settings";
import { iconFile, type SystemMicState, trayModel } from "./tray-model";

const EXTENSION_URL = "https://chromewebstore.google.com/detail/simplemute-for-stream-dec/aioaipbckipbgkgmhagngbchpcbhoemm";
const SYSTEM_POLL_MS = 2_000;
const isMac = process.platform === "darwin";
/** Launch at login is an Electron feature on macOS and Windows only. */
const loginSupported = isMac || process.platform === "win32";

const log = {
	debug() {},
	info: (...data: unknown[]) => console.log("[bridge]", ...data),
	warn: (...data: unknown[]) => console.warn("[bridge]", ...data),
	error: (...data: unknown[]) => console.error("[bridge]", ...data),
};

let settingsFile = "";
let settings: Settings;
let bridge: Bridge;
const systemMic = createSystemMic();
let system: SystemMicState = { supported: systemMic.supported, muted: null };
let tray: Tray | null = null;
/** File of the icon the tray currently shows, so it is only swapped when it changes. */
let shownIcon: string | null = null;
let window: BrowserWindow | null = null;
let hotkeysPaused = false;
let failedHotkeys: Kind[] = [];

// ---- actions ----------------------------------------------------------------------------------------

/** A hotkey or menu click. A press that could not be applied beeps, like the alert on a Stream Deck key. */
async function act(kind: Kind): Promise<void> {
	const ok = await press(kind, bridge, systemMic).catch(() => false);
	if (!ok) shell.beep();
	if (kind === "mic" && !bridge.status.inMeeting) await refreshSystem();
}

async function refreshSystem(): Promise<void> {
	if (!systemMic.supported || bridge.status.inMeeting) return; // the OS state is irrelevant while a meeting shows
	const muted = await systemMic.getMuted();
	if (muted === system.muted) return;
	system = { ...system, muted };
	render();
}

// ---- hotkeys ----------------------------------------------------------------------------------------

/** Registers every configured hotkey afresh and records the ones the OS refused. */
function applyHotkeys(): void {
	globalShortcut.unregisterAll();
	failedHotkeys = [];
	if (hotkeysPaused) return;
	for (const kind of KINDS) {
		const accelerator = settings.hotkeys[kind];
		if (!accelerator) continue;
		let ok = false;
		try {
			ok = globalShortcut.register(accelerator, () => void act(kind));
		} catch {
			ok = false;
		}
		if (!ok) failedHotkeys.push(kind);
	}
}

// ---- tray -------------------------------------------------------------------------------------------

function loadIcon(file: string) {
	// Linux trays do not pick the @2x file themselves; hand them the large one to scale down.
	const suffix = process.platform === "linux" ? "@2x.png" : ".png";
	const image = nativeImage.createFromPath(path.join(__dirname, "..", "assets", "tray", file + suffix));
	// macOS: the icons without a colour of their own are template images, which follow the menu bar.
	if (file.endsWith("Template")) image.setTemplateImage(true);
	return image;
}

function buildMenu(): Menu {
	const model = trayModel(bridge.status, system);
	const items: MenuItemConstructorOptions[] = [
		{ label: model.headline, enabled: false },
		{ type: "separator" },
		...model.items.map((item): MenuItemConstructorOptions => {
			const accelerator = settings.hotkeys[item.kind];
			return {
				// Shown as text: a menu accelerator would be a second, window-local binding of the same keys.
				label: accelerator && !failedHotkeys.includes(item.kind) ? `${item.label}\t${formatAccelerator(accelerator, process.platform)}` : item.label,
				enabled: item.enabled,
				click: () => void act(item.kind),
			};
		}),
		{ type: "separator" },
	];
	if (!bridge.status.connected) {
		items.push({ label: "Get the browser extension…", click: () => void shell.openExternal(EXTENSION_URL) });
	}
	items.push({ label: "Hotkeys and settings…", click: openSettings }, { type: "separator" }, { label: "Quit SimpleMute", click: () => app.quit() });
	return Menu.buildFromTemplate(items);
}

/** Brings the tray icon, tooltip, menu and settings window in line with the current status. */
function render(): void {
	if (!tray) return;
	const model = trayModel(bridge.status, system);
	const file = iconFile(model.icon, process.platform);
	if (file !== shownIcon) {
		shownIcon = file;
		tray.setImage(loadIcon(file));
	}
	tray.setToolTip(model.tooltip);
	tray.setContextMenu(buildMenu());
	if (window && !window.isDestroyed()) window.webContents.send(CHANNELS.state, appState());
}

// ---- settings window --------------------------------------------------------------------------------

function appState(): AppState {
	return {
		platform: process.platform,
		version: app.getVersion(),
		status: bridge.status,
		system,
		headline: trayModel(bridge.status, system).headline,
		port: bridge.port,
		hotkeys: settings.hotkeys,
		failed: failedHotkeys,
		openAtLogin: loginSupported ? app.getLoginItemSettings().openAtLogin : null,
		extensionUrl: EXTENSION_URL,
	};
}

function openSettings(): void {
	if (window && !window.isDestroyed()) {
		window.show();
		window.focus();
		return;
	}
	window = new BrowserWindow({
		width: 440,
		height: 500,
		useContentSize: true,
		resizable: false,
		maximizable: false,
		fullscreenable: false,
		title: "SimpleMute",
		show: false,
		autoHideMenuBar: true,
		webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true, nodeIntegration: false },
	});
	const opened = window;
	// The window only ever shows its own page; links open in the browser.
	opened.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
	opened.webContents.on("will-navigate", (event) => event.preventDefault());
	opened.once("ready-to-show", () => {
		opened.show();
		if (isMac) app.focus({ steal: true });
	});
	opened.on("closed", () => {
		if (window === opened) window = null;
		// A window closed mid-recording must not leave the hotkeys suspended.
		if (hotkeysPaused) {
			hotkeysPaused = false;
			applyHotkeys();
			render();
		}
	});
	void opened.loadFile(path.join(__dirname, "..", "ui", "settings.html"));
}

function registerIpc(): void {
	ipcMain.handle(CHANNELS.getState, () => appState());
	ipcMain.handle(CHANNELS.setHotkey, (_event, kind: unknown, accelerator: unknown) => {
		if (typeof kind === "string" && (KINDS as readonly string[]).includes(kind) && (accelerator === null || isValidAccelerator(accelerator))) {
			settings = withHotkey(settings, kind as Kind, accelerator);
			saveSettings(settingsFile, settings);
		}
		hotkeysPaused = false;
		applyHotkeys();
		render();
		return appState();
	});
	ipcMain.handle(CHANNELS.pauseHotkeys, (_event, paused: unknown) => {
		hotkeysPaused = paused === true;
		applyHotkeys();
	});
	ipcMain.handle(CHANNELS.setOpenAtLogin, (_event, open: unknown) => {
		if (loginSupported) app.setLoginItemSettings({ openAtLogin: open === true });
		return appState();
	});
	ipcMain.handle(CHANNELS.openExtensionPage, () => shell.openExternal(EXTENSION_URL));
}

// ---- lifecycle --------------------------------------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
	app.quit();
} else {
	app.on("second-instance", () => {
		if (app.isReady()) openSettings();
	});
	// A tray app has no windows most of the time; closing the settings window must not quit it.
	app.on("window-all-closed", () => {});
	app.on("will-quit", () => {
		globalShortcut.unregisterAll();
		void bridge?.stop();
	});

	void app.whenReady().then(() => {
		if (isMac) app.dock?.hide();
		// No application menu: its shortcuts (Cmd+Q, Cmd+M…) would swallow keys while a hotkey is recorded.
		Menu.setApplicationMenu(null);

		settingsFile = path.join(app.getPath("userData"), "settings.json");
		settings = loadSettings(settingsFile);

		bridge = new Bridge({ ports: DESKTOP_PORTS, peerPorts: BRIDGE_PORTS, hostKind: "desktop", version: app.getVersion(), logger: log });
		bridge.on("change", () => {
			render();
			void refreshSystem();
		});
		void bridge.start().then(render);

		registerIpc();
		applyHotkeys();

		shownIcon = iconFile({ mic: "idle", camera: "idle", connected: false }, process.platform);
		tray = new Tray(loadIcon(shownIcon));
		// Windows opens the menu on right-click only; make the usual left-click work too.
		if (process.platform === "win32") tray.on("click", () => tray?.popUpContextMenu());
		render();

		if (systemMic.supported) {
			void refreshSystem();
			setInterval(() => void refreshSystem(), SYSTEM_POLL_MS).unref();
		}

		if (!settings.welcomed) {
			settings = { ...settings, welcomed: true };
			saveSettings(settingsFile, settings);
			openSettings();
		}
	});
}
