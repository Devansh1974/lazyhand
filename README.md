# LazyHand

**Hands-free Chrome extension for browsing, scrolling, and controlling media using head movements or voice commands.**

## The Problem It Solves

Reading long articles, following recipes or sheet music, watching tutorials, or browsing when your hands are occupied, tired, or experiencing strain normally requires constantly reaching for a mouse or trackpad.

**LazyHand** lets you navigate the web completely hands-free right inside Chrome's Side Panel:
- **Privacy-first head tracking** runs 100% locally in your browser using MediaPipe Face Landmarker—no webcam video is ever uploaded.
- **Voice control** lets you scroll, control HTML5/YouTube video playback, and switch or navigate tabs using simple English phrases.
- **Strict hardware exclusivity** ensures your camera and microphone never run at the same time.

## Features

- **Head Mode (Local Computer Vision):** Nod down/up to scroll smoothly with personal 3-step calibration, hysteresis, cooldown, and face-loss auto-pause.
- **Auto-Reader Mode:** Optional gentle downward tilt for continuous slow reading scroll.
- **Head Tilt Media (Optional):** Tilt head left/right to rewind or skip forward 10 seconds in videos.
- **Voice Mode:** English voice commands for scrolling, video playback (`Play video`, `Pause video`, `Mute`, `Skip forward`, `Rewind`, `Fullscreen`, `Next video`), and browser navigation (`Go back`, `Go forward`, `Refresh page`, `Next tab`, `Previous tab`, `Close tab`).
- **On-Page Visual HUD Toast:** Non-intrusive status pill in the corner of the active webpage.
- **Per-Site Profiles:** Save custom scroll distance and speed per website domain (`chrome.storage.local`).
- **Emergency Keyboard Shortcuts:** `Alt+Shift+P` (`Option+Shift+P` on Mac) to pause/resume and `Alt+Shift+S` to stop immediately.

## How to Install & Run Locally

### Prerequisites
- **Node.js** (v20+ recommended) and **npm**
- **Google Chrome** (with webcam and/or microphone for Head/Voice modes)

### 1. Clone and Build
```bash
git clone https://github.com/Devansh1974/lazyhand.git
cd lazyhand
npm install
npm run build
```
This runs TypeScript type-checking (`tsc --noEmit`) and builds the unpacked Chrome extension into `dist/`.

### 2. Load in Chrome
1. Open `chrome://extensions/` in Google Chrome.
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the `dist/` folder inside this repository.
4. Click the **Extensions** puzzle-piece icon in the Chrome toolbar and **Pin** **LazyHand**.

### 3. Grant Camera / Microphone Permissions & Use
1. Open any normal `http://` or `https://` webpage (e.g., Wikipedia) and click the **LazyHand** toolbar icon to open the Side Panel.
2. Click **Head Mode** or **Voice Mode**.
3. If Chrome blocks the permission prompt inside the Side Panel, click **Grant Camera / Mic Permission in Tab** to open `permissions.html` in a normal tab, allow camera/microphone access there, close the tab, and re-activate your mode in the Side Panel.

## Controls, Gestures & Voice Commands

Only one input mode (**Head Mode** or **Voice Mode**) can be active at a time.

### Head Mode (Webcam + MediaPipe Face Landmarker)
| Head Gesture | Action |
|---|---|
| **Nod down** (past Down Threshold) | Scroll down (`SCROLL_DOWN`) |
| **Nod up** (past Up Threshold) | Scroll up (`SCROLL_UP`) |
| **Gentle downward tilt** (when **Auto-Reader** is ON) | Continuous slow reading scroll until neutral |
| **Head tilt right** (when **Head Tilt Media** is ON) | Skip video forward +10s (`VIDEO_SKIP_FORWARD`) |
| **Head tilt left** (when **Head Tilt Media** is ON) | Rewind video -10s (`VIDEO_REWIND`) |
| **Return to neutral** (within Neutral Tolerance) | Re-arms the gesture for the next nod/tilt |
| **Hold head tilted** | Does **not** repeat-scroll (unless Auto-Reader is ON) |
| **Face out of frame / lost** | Pauses gesture execution (`STOP_SCROLLING`) until face returns to neutral |

### Voice Mode (Web Speech API, English)
| Spoken Phrase | Category | Action |
|---|---|---|
| *"Scroll down"* / *"Scroll up"* | Scrolling | Scroll page down or up |
| *"Stop scrolling"* | Scrolling | Stop active scroll animation |
| *"Go to top"* / *"Go to bottom"* | Scrolling | Jump to top or bottom of page |
| *"Scroll faster"* / *"Scroll slower"* | Scrolling | Adjust scroll speed (1–5) |
| *"Pause LazyHand"* / *"Resume LazyHand"* | Mode | Pause or resume active input mode |
| *"Play video"* / *"Pause video"* | Video | Play or pause active HTML5 `<video>` |
| *"Mute"* / *"Unmute"* | Video | Mute or unmute active `<video>` |
| *"Skip forward"* / *"Rewind"* | Video | Seek +10s or -10s |
| *"Fullscreen"* | Video | Toggle video fullscreen |
| *"Next video"* | Video | Click next-video control (e.g., YouTube) |
| *"Go back"* / *"Go forward"* | Browser | Navigate tab history back or forward |
| *"Refresh page"* | Browser | Reload active tab |
| *"Next tab"* / *"Previous tab"* | Browser | Switch to next or previous tab |
| *"Close tab"* | Browser | Close active tab |

### Keyboard Shortcuts
- **Pause / Resume:** `Alt+Shift+P` (`Option+Shift+P` on Mac)
- **Stop Mode (Idle):** `Alt+Shift+S` (`Option+Shift+S` on Mac)
- Customizable at `chrome://extensions/shortcuts`

## Architecture & Commands

- `src/sidepanel/` — React + Tailwind Side Panel UI
- `src/background/` — Manifest V3 service worker (`background.js`)
- `src/content/` — Webpage scroll, media, and HUD toast controllers (`content.js`)
- `src/core/` — Centralized `ActionDispatcher`
- `src/features/` — `head-tracking`, `calibration`, `voice-control`, `mode-manager`
- `src/services/` — `camera`, `microphone`, `messaging`, `storage`

```bash
npm run typecheck   # Run TypeScript strict type checking
npm test            # Run Vitest unit tests (67 tests)
npm run test:e2e    # Run Playwright Chromium extension E2E tests
npm run build       # Typecheck and build unpacked extension into dist/
```

## Known Limitations

- **Chrome Side Panel permission prompt:** Chrome blocks `getUserMedia` permission popups inside a Side Panel; users must click **Grant Camera / Mic Permission in Tab** once in `permissions.html` so Chrome grants origin access.
- **Voice Mode internet requirement:** Chrome's Web Speech API transmits audio to remote Google speech recognition servers and requires an active internet connection.
- **Restricted browser pages:** `chrome://`, `chrome-extension://`, and Chrome Web Store pages cannot be scrolled or injected into by content scripts.

## Contributing

Contributions are welcome!

1. Fork the repository and create a feature branch:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Make your changes following the modular structure under `src/` and TypeScript strict mode.
3. Run tests and verify the production build before committing:
   ```bash
   npm run typecheck
   npm test
   npm run build
   ```
4. Open a pull request describing your changes and test results.

## Author

- **Devansh Singh** ([@Devansh1974](https://github.com/Devansh1974))
