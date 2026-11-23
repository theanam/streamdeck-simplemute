<p align="center">
  <img src="store/elgato/thumbnail-1920x960.png" alt="SimpleMute: one mute key for every browser meeting" width="800">
</p>

# SimpleMute

One mute key for every browser meeting. SimpleMute lets a Stream Deck key mute your microphone, toggle your camera, stop a screen share or leave the call in whatever meeting is running in your browser. The keys show live state and a small label naming the app they control.

Works with **Google Meet**, the **Zoom web client** and **Microsoft Teams web**, in Chrome, Edge, Brave and Arc, across any number of browser profiles. Everything runs on your computer: no account, no cloud, no data collection.

## Install

SimpleMute is two parts that talk to each other over localhost. Install both, then drag the Mute key onto your Stream Deck.

<p align="center">
  <img src="docs/install.png" alt="1. Install the Stream Deck plugin into the Stream Deck app. 2. Add the browser extension to Chrome." width="800">
</p>

<table align="center">
  <tr>
    <td align="center"><strong>1. Stream Deck plugin</strong></td>
    <td align="center"><strong>2. Browser extension</strong></td>
  </tr>
  <tr>
    <td align="center">
      <a href="https://marketplace.elgato.com/product/simplemute-3e505bc6-2650-4048-8475-f86d27ca9adc"><img src="docs/badge-elgato-marketplace.png" alt="Get it on Elgato Marketplace" height="58"></a>
    </td>
    <td align="center">
      <a href="https://chromewebstore.google.com/detail/simplemute-for-stream-dec/aioaipbckipbgkgmhagngbchpcbhoemm"><img src="docs/badge-chrome-web-store.png" alt="Available in the Chrome Web Store" height="58"></a>
    </td>
  </tr>
  <tr>
    <td align="center">Click <strong>Get</strong>; the Stream Deck app installs it.</td>
    <td align="center">Click <strong>Add to Chrome</strong>, once per browser profile.</td>
  </tr>
</table>

**Requirements:** Stream Deck app 7.1 or newer on macOS 12+ or Windows 10+; Chrome 116 or newer (Edge, Brave and Arc work too; the same store listing serves them).

**Then add a key.** In the Stream Deck app, drag **Mute** from the SimpleMute category onto a key. Join a meeting and the key turns green or red within a second. Add **Camera**, **Share Screen** and **Leave Meeting** the same way if you want them.

The extension's toolbar icon shows a red `!` until it reaches the plugin, which takes a second or two with the Stream Deck app running. Click the icon for a status panel: it says what the keys are controlling, or, when the plugin is not reachable, what to do about it.

<sub><b>Without the stores.</b> Plugin: download <a href="https://github.com/theanam/streamdeck-simplemute/releases/latest/download/co.anam.simplemute.streamDeckPlugin">co.anam.simplemute.streamDeckPlugin</a> and double-click it. Extension: download <a href="https://github.com/theanam/streamdeck-simplemute/releases/latest/download/simplemute-extension.zip">simplemute-extension.zip</a>, unzip it somewhere permanent, open <code>chrome://extensions</code>, turn on <b>Developer mode</b>, click <b>Load unpacked</b> and choose the unzipped folder. Chrome loads it from that folder on every start, so don't move or delete it; updates on this path are manual (unzip the new version over the old folder and press the reload arrow on the extension's card).</sub>

### Updating

Both stores update automatically: the Stream Deck app updates Marketplace plugins and Chrome updates store extensions. If you installed from the files instead, new versions are on the [Releases page](https://github.com/theanam/streamdeck-simplemute/releases).

## Desktop app

No Stream Deck? The SimpleMute desktop app does the same job from the system tray (the menu bar on macOS). Its icon shows the microphone and the camera, each green when on, red with a slash when off and grey when there is nothing to report. Its menu toggles the microphone, camera and screen share or leaves the meeting, and you can give each of those a global hotkey that works in every app.

1. Add the [browser extension](https://chromewebstore.google.com/detail/simplemute-for-stream-dec/aioaipbckipbgkgmhagngbchpcbhoemm), the same one the Stream Deck plugin uses.
2. Start the app. The first launch opens its settings window; later it is under **Hotkeys and settings…** in the tray menu.
3. Click a hotkey field and press the combination you want. Escape cancels; Backspace removes the hotkey. A hotkey needs Ctrl, Alt or Cmd/Win unless it is a function key, and a note appears under it if another app already holds the combination.

The app runs on macOS, Windows and Linux. It does not need a Stream Deck or the plugin, and the plugin does not need the app. Run both and they find each other: keys, tray icon and hotkeys all follow the same meeting.

There is no packaged download yet; until there is, build it as described under [Development](#development).

## Keys

| Key | What it does |
| --- | --- |
| **Mute** | Toggles the microphone of the meeting running in your browser. With no meeting open, it mutes or unmutes the operating system's default input instead (macOS only). |
| **Camera** | Toggles the meeting's camera. |
| **Share Screen** | Stops an active screen share. When not sharing, it clicks the site's share control. |
| **Leave Meeting** | Leaves the meeting with a single press. |

### What the colors mean

| Key looks like | Meaning |
| --- | --- |
| Green with a MEET, ZOOM or TEAMS label | Device is live in that meeting. Press to mute or turn off. |
| Red, slashed, with a label | Device is muted or off. Press to unmute or turn on. |
| Red handset with a label | Leave key while in a meeting. |
| Green or red with a SYSTEM label | No meeting open; the Mute key shows the state of your Mac's microphone. An orange dot means the extension is not connected. |
| Grey, slashed | Extension connected but no meeting open. Pressing shows an alert. |
| Dark grey with an orange dot | No extension connected: the browser is closed, the extension is disabled, or the plugin's port is taken. |

A custom image set on the key in the Stream Deck app overrides these; remove it to get live state back.

### Several meetings or profiles

A key press always acts on exactly one meeting: the one you focused or joined most recently. That holds across tabs and across browser profiles, each of which keeps its own connection to the plugin. Hotkeys and the tray menu of the desktop app follow the same rule.

## How it works

```
Stream Deck key
   │ key press
   ▼
Stream Deck app ──launches──▶ SimpleMute plugin (Node.js, @elgato/streamdeck)
                                │  WebSocket server on ws://127.0.0.1:51234
                                │
              command ▼         ▲ state / result
                                │
                    Browser extension service worker
                                │
                      message ▼         ▲ state
                                │
            Content script in the Meet / Zoom / Teams tab
                (site adapter reads and clicks the buttons)
```

The content script polls the meeting's mute, camera and share buttons a few times a second and reports changes. The plugin draws the key from that state and sends a command when you press it. Nothing touches your audio or video streams; the extension only clicks the buttons the site already shows, so the meeting always displays the truth.

The plugin accepts connections only from a browser extension origin, so web pages cannot reach it.

The desktop app runs the same server as the plugin, on port 51235 so that the plugin keeps 51234. The extension connects to the first SimpleMute server it finds, which is the plugin when both run. Whichever of the two has the extension also connects to the other and relays state and commands, so both stay in step with one extension connection.

## Privacy

SimpleMute collects nothing. The only network traffic is between the plugin, the desktop app and the extension on `127.0.0.1`. See [PRIVACY.md](PRIVACY.md) for the full policy and the reason behind each browser permission.

## Limitations

- **Starting a screen share** depends on the site. Browsers only open the screen picker from a click inside the page, so the key clicks the share control and the site decides what happens. Stopping a share always works.
- **System microphone fallback** is macOS only. It uses the system input volume (mute sets it to 0 and unmute restores the previous level), which affects every app. Windows shows the idle icon when no meeting is running.
- **Zoom** button labels are matched in English only. Meet works in any language. Teams support is experimental.
- Native desktop apps (Zoom desktop, Teams desktop) are not supported.
- No raise hand, no Stream Deck+ dials.
- **Desktop app next to the plugin** needs a plugin version newer than 0.2.0. With 0.2.0 the Stream Deck keys work as before, but the app only sees the meeting if the extension happened to connect to the app first.
- **Global hotkeys on Linux** depend on the desktop: they work under X11, and under Wayland only where the compositor lets apps register them.

## Troubleshooting

**Key stays dark grey.** The extension cannot reach the plugin. Click the extension's toolbar icon: the panel says whether it is connected. Check that the Stream Deck app is running and the plugin is installed. If another program holds port 51234, the plugin moves to 51235, 51236 or 51237 and the extension finds it there; the plugin's `logs/` folder inside the plugin directory says which port it took.

**Key stays grey in a meeting.** The extension did not find the meeting's buttons. Open the meeting tab's DevTools console, select the extension's context in the dropdown, and look for `[SimpleMute] state` lines. `inMeeting: false` during a live call means a selector needs updating; see [Fixing a selector](#fixing-a-selector).

**Pressing a key shows an alert.** No meeting is open, the button was not found, or the content script did not answer within 2 seconds. Reload the meeting tab.

**After updating the extension.** Reload it on `chrome://extensions`. Open meeting tabs get the new script automatically.

## Development

To work on the code instead of using the packaged builds:

```sh
git clone https://github.com/theanam/streamdeck-simplemute.git
cd streamdeck-simplemute
npm install                                   # test harness for the extension
cd plugin && npm install && npm run build
npx streamdeck link co.anam.simplemute.sdPlugin   # run the plugin from this folder
npx streamdeck dev                            # Stream Deck developer mode; needed for restart/stop
```

Quit and reopen the Stream Deck app after the first `link`. Load `extension/` unpacked in the browser as described under [Install](#install).

The desktop app is in `app/` and shares the bridge with the plugin, so install the plugin's dependencies first:

```sh
cd plugin && npm install
cd ../app && npm install
npm start          # build and run from source
npm run dist       # installer for the current OS under app/release/ (dmg, NSIS or AppImage)
```

Useful scripts:

| Where | Script | What it does |
| --- | --- | --- |
| `plugin/` | `npm run build` | bundle to `bin/plugin.js` |
| `plugin/` | `npm run watch` | rebuild and restart the plugin on every change |
| `plugin/` | `npm run typecheck`, `npm run validate` | TypeScript and manifest checks |
| `plugin/` | `npm run icons` | regenerate every key image and icon from SVG |
| `app/` | `npm start`, `npm run dist` | run the desktop app from source; build its installer |
| `app/` | `npm run typecheck`, `npm run icons` | TypeScript check; regenerate the tray icons from SVG |
| root | `npm test` | syntax check, extension tests (jsdom), worker integration test, bridge and peer-link tests, app tests |
| root | `npm run pack` | build the `.streamDeckPlugin` and the extension zip under `store/` |
| root | `npm run assets:store` | regenerate store listing images |

Tests bind to random ports, so they run with the Stream Deck app and the extension active.

### Repository layout

```
plugin/                       Stream Deck plugin (TypeScript, @elgato/streamdeck 3)
  src/plugin.ts               entry point
  src/config.ts               port, origin allowlist, timeouts, plugin UUID
  src/bridge.ts               WebSocket server and client tracking (no SDK imports, unit-tested)
  src/peers.ts                links between the plugin and the desktop app when both run
  src/controls.ts             what a key press or hotkey does
  src/system-mic.ts           macOS default-input mute
  src/actions/media-toggle.ts Mute, Camera, Share Screen, Leave Meeting keys
  scripts/make-icons.mjs      renders all PNGs from SVG
  co.anam.simplemute.sdPlugin/   manifest, built bin/plugin.js, generated imgs/
app/                          Desktop tray app (Electron, TypeScript); uses plugin/src bridge, peers, controls, system-mic
  src/main.ts                 tray, menu, global hotkeys, settings window
  src/tray-model.ts           status → icon, tooltip and menu (unit-tested)
  src/hotkeys.ts              key press → hotkey, validation and display (unit-tested)
  src/settings.ts             settings file (unit-tested)
  src/ui/settings.ts, ui/     settings window
  scripts/make-icons.mjs      renders the tray icons from SVG
extension/                    Browser extension (Manifest V3, plain JavaScript, no build step)
  background.js               service worker: connection, meeting registry, focus tracking, command relay
  content/common.js           shared content-script runtime
  content/meet.js, zoom.js, teams.js   one adapter per site
  test/                       jsdom adapter tests and the worker integration test
store/                        listing copy, images and packaged builds for both stores
scripts/                      packaging and asset generation
```

### Protocol

JSON text frames over `ws://127.0.0.1:<port>`, where the port is the first free one of 51234, 51235, 51236 and 51237 (the desktop app starts at 51235). The extension is the client. "Plugin" below means either host, the Stream Deck plugin or the desktop app. Unknown message types are ignored on both sides.

| Direction | Type | Fields |
| --- | --- | --- |
| ext → plugin | `hello` | `version`, `clientId` (random UUID per browser profile) |
| plugin → ext | `welcome` | `plugin` (`"co.anam.simplemute"`), `host` (`"streamdeck"` or `"desktop"`), `version`, `port`; sent in reply to `hello` so the extension can tell SimpleMute from anything else on a fallback port |
| ext → plugin | `state` | `inMeeting`, `site`, `mic`, `camera`, `share` (`"on"`, `"off"`, `"unknown"`), `focused` |
| ext → plugin | `ping` | keep-alive every 20 s |
| plugin → ext | `command` | `id`, `action` (`"toggle"` or `"leave"`), `kind` (`"mic"`, `"camera"`, `"share"`, `"leave"`) |
| ext → plugin | `result` | `id`, `ok`, optional `error` |

Before opening a WebSocket, the extension probes each port with a plain HTTP request, which the plugin answers with `426 Upgrade Required`. This keeps the browser's error console clean while the Stream Deck app is closed. A port that answers the probe but sends no `welcome` within two seconds is skipped.

**Host links.** A host with at least one extension connected also connects to every other SimpleMute host on the port list and speaks this same protocol as a client: `hello` with `peer: true`, then `state` for its own extension's meeting, answering `command` with `result`. The receiving host treats it like another browser profile. Only state from real extensions is relayed, and the link closes when the last extension disconnects.

### Fixing a selector

Meeting sites change their markup from time to time. Each site is one file under `extension/content/`, and nothing else needs to change for a selector fix.

1. In the meeting tab, use DevTools' element picker on the mic button and note a stable attribute. Meet uses `data-is-muted` plus an `aria-label` ending in the keyboard shortcut; Zoom uses class names such as `join-audio-container__btn`; Teams uses element ids and `data-state`.
2. Edit `meet.js`, `zoom.js` or `teams.js`. Each adapter exposes `mic()`, `camera()` and `share()` returning `{ button, on }` or `null`, and `leave()` returning `{ button, confirm? }` or `null`. Use `util.visible()` to skip hidden duplicates and `util.label()` to read the accessible label.
3. Add a fixture to `extension/test/<site>.test.js`, run `npm test`, reload the extension.

Pull requests with selector fixes or new site adapters are welcome.

### Customizing

- **Ports:** `BRIDGE_PORTS` in `plugin/src/config.ts` and `PORTS` in `extension/background.js`. Change both. The desktop app's list (`DESKTOP_PORTS`) is derived from `BRIDGE_PORTS`.
- **Plugin UUID:** `co.anam.simplemute` appears in `plugin/src/config.ts`, the plugin manifest, the plugin folder name, `plugin/package.json`, `plugin/rollup.config.mjs` and `plugin/scripts/make-icons.mjs`.
- **Lock the bridge to one extension ID:** pin the extension ID with a `key` in `extension/manifest.json`, then replace the pattern in `isAllowedOrigin()` in `plugin/src/config.ts` with an exact match.

## Distribution

`npm run pack` builds `store/elgato/co.anam.simplemute.streamDeckPlugin` (installs by double-click, or upload to the Elgato Marketplace through Maker Console) and `store/chrome/simplemute-extension.zip` (upload to the Chrome Web Store). Listing copy, image assets and the upload checklist for both stores are in [store/LISTING.md](store/LISTING.md).
