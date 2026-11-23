import { contextBridge, ipcRenderer } from "electron";

import { type Api, type AppState, CHANNELS } from "./ipc";

const api: Api = {
	getState: () => ipcRenderer.invoke(CHANNELS.getState),
	onState: (listener) => void ipcRenderer.on(CHANNELS.state, (_event, state: AppState) => listener(state)),
	setHotkey: (kind, accelerator) => ipcRenderer.invoke(CHANNELS.setHotkey, kind, accelerator),
	pauseHotkeys: (paused) => ipcRenderer.invoke(CHANNELS.pauseHotkeys, paused),
	setOpenAtLogin: (open) => ipcRenderer.invoke(CHANNELS.setOpenAtLogin, open),
	openExtensionPage: () => ipcRenderer.invoke(CHANNELS.openExtensionPage),
};

contextBridge.exposeInMainWorld("simplemute", api);
