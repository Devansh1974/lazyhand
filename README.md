# LazyHand

Hands-free Chrome extension for webpage scrolling using head movement and voice commands.

## Milestone Progress

### Milestone 9 — Release Preparation (Completed)

- Audited `public/manifest.json` (MV3): removed redundant `activeTab` permission, keeping minimal `["sidePanel", "storage", "scripting"]` + `host_permissions: ["http://*/*", "https://*/*"]`.
- Verified local asset packaging (`dist/icons/icon-{16,48,128}.png`, `dist/mediapipe/models/face_landmarker.task`, `dist/mediapipe/wasm/*`) and confirmed zero dev-only or remote executable URLs in `dist/`.
- Verified full production build (`npm run build`), Vitest unit suite (`67/67`), and Playwright Chromium E2E suite (`1/1`).
- Documented known limitations and Chrome Web Store release checklist.

### Milestone 8 — Integration Testing and Optimization (Completed)

- Added Playwright Chromium extension integration test suite (`playwright.config.ts`, `tests-e2e/extension.spec.ts`, `npm run test:e2e`) and isolated Vitest unit test discovery (`vitest.config.ts`).
- Verified end-to-end in real Chromium (`1 passed, 5.6s`):
  - MV3 extension loads cleanly from `dist/` and activates the background service worker.
  - `sidepanel.html` and `permissions.html` load with zero `pageerror` exceptions.
  - Background `PING_BACKGROUND` responds `Connected (v0.1.0)`.
  - `EXECUTE_ACTION` scrolls a long webpage (`SCROLL_DOWN`, `SCROLL_BOTTOM`, `SCROLL_TOP`) and a nested `overflow-y: auto` container.
  - User preferences persist across Side Panel reload while mode remains `IDLE` (no hardware auto-start).
- Verified all 11 Vitest unit test files (60 tests passing in `320ms`).
- Observed live Head Mode in Chrome on Wikipedia: `29 fps` processing rate with `Face Detected: Yes` and `NEUTRAL` / `REARMED` gesture tracking.
- **Manual-only hardware matrix** (requires physical webcam/microphone & live sites): varied lighting, prescription glasses, English accents/background noise, YouTube, and webcam/mic physical unplugging.

### Milestone 7 — Settings, Persistence and Keyboard Controls (Completed)

- Added `UserSettings` types and `sanitizeUserSettings` (`src/types/settings.ts`) and `StorageManager` (`src/services/storage/storage-manager.ts`) backed by `chrome.storage.local`.
- Persists `lastSelectedMode`, `headSensitivity`, `scrollDistancePx`, `scrollSpeed`, `voiceLanguage`, and `onboardingCompleted` (in addition to `CalibrationManager`'s calibration profile), **without** persisting active hardware state or auto-starting camera/microphone on browser restart.
- Added Chrome `commands` shortcuts in `public/manifest.json`:
  - `toggle-pause` (`Alt+Shift+P`): Pause or resume LazyHand.
  - `stop-mode` (`Alt+Shift+S`): Stop active LazyHand mode and return to `IDLE`.
  - Users can customize shortcuts at `chrome://extensions/shortcuts`.
- Wired `chrome.commands.onCommand` in `src/background/index.ts` and `COMMAND_SHORTCUT` handling + settings persistence + Reset Defaults in `src/sidepanel/App.tsx`.
- Added unit tests in `src/tests/storage.test.ts` (59 tests total passing).

### Milestone 6 — Mode Manager and Exclusive Input Operation (Completed)

- Implemented `ModeManager` (`src/features/mode-manager/mode-manager.ts`) supporting `IDLE`, `HEAD`, `VOICE`, `PAUSED`, and `ERROR` states.
- Enforced strict mutual exclusion via a serialized asynchronous transition queue (`transitionQueue`), stopping and verifying release of the active hardware engine before starting the next.
- Wired `ModeManager` and Voice Mode command execution (`SCROLL_DOWN`, `SCROLL_UP`, `STOP_SCROLLING`, `SCROLL_TOP`, `SCROLL_BOTTOM`, `INCREASE_SCROLL_SPEED`, `DECREASE_SCROLL_SPEED`, `PAUSE`, `RESUME`) in `src/sidepanel/App.tsx`.
- Added unit tests in `src/tests/mode-manager.test.ts` (54 tests total passing).

### Milestone 5 — Voice Recognition Proof of Concept (Completed)

- Added voice types (`VoiceCommandAction`, `MicrophoneStatus`, `VoiceCommandEvent`, `VoiceFeedback`) in `src/types/voice.ts`.
- Implemented `MicrophoneManager` (`src/services/microphone/microphone-manager.ts`) to verify audio permission/availability and immediately release verification streams without retaining raw audio.
- Implemented exact normalized English command matching (`src/features/voice-control/command-matcher.ts`) for all 9 commands (`Scroll down`, `Scroll up`, `Stop scrolling`, `Go to top`, `Go to bottom`, `Scroll faster`, `Scroll slower`, `Pause LazyHand`, `Resume LazyHand`).
- Implemented `VoiceRecognitionEngine` (`src/features/voice-control/voice-engine.ts`) using `SpeechRecognition` / `webkitSpeechRecognition` with final-result-only execution, `resultIndex` deduplication, fatal error handling, and bounded restart logic (max 5 consecutive restarts).
- Added Voice Control Debug UI and privacy disclosure in `src/sidepanel/App.tsx`.
- **Browser speech-processing note:** Chrome's Web Speech API transmits captured audio to remote Google speech recognition servers and requires an active internet connection.
- Added unit tests in `src/tests/voice.test.ts` (51 tests total passing).

### Milestone 4 — Integrate Head Tracking with Browser Scrolling (Completed)

- Implemented `GestureActionBridge` and `mapGestureEventToAction` (`src/features/head-tracking/gesture-action-bridge.ts`) to map `NOD_DOWN` → `SCROLL_DOWN`, `NOD_UP` → `SCROLL_UP`, and `FACE_LOST` → `STOP_SCROLLING`, with an in-flight dispatch lock to prevent overlapping duplicate messages.
- Wired `GestureActionBridge` in `src/sidepanel/App.tsx` to dispatch typed `EXECUTE_ACTION` messages through the background `ActionDispatcher` using live user-configured `distancePx` and `speed`.
- Added Pause/Resume Head Scroll toggle and automatic scroll suppression during calibration.
- Added unit tests in `src/tests/gesture-bridge.test.ts` (43 tests total passing).

### Milestone 3 — Head Calibration and Gesture Recognition (Completed)

- Added `CalibrationProfile`, `GestureConfig`, `GestureState`, and `GestureEvent` types (`src/types/calibration.ts`).
- Implemented `CalibrationManager` (`src/features/calibration/calibration-manager.ts`) for 3-step guided calibration (neutral, downward nod, upward nod) with sample-count, variance, and excursion validation, plus `chrome.storage.local` persistence and reset.
- Implemented `GestureRecognizer` (`src/features/head-tracking/gesture-recognizer.ts`) with EMA temporal smoothing, hysteresis (`NEUTRAL` / `TRIGGERED_DOWN` / `TRIGGERED_UP` / `PAUSED_FACE_LOST`), neutral-band re-arming, cooldown, yaw/roll deviation suppression, and face-loss timeout.
- Added Calibration & Sensitivity controls and live Gesture Debug readout in `src/sidepanel/App.tsx`.
- Added unit tests in `src/tests/calibration.test.ts` and `src/tests/gesture.test.ts` (39 tests total passing).

### Milestone 2 — Head Tracking Proof of Concept (Completed)

- Installed `@mediapipe/tasks-vision` and locally packaged MediaPipe WASM runtime files (`public/mediapipe/wasm/`) and `face_landmarker.task` (`public/mediapipe/models/face_landmarker.task`).
- Updated `public/manifest.json` CSP with `'wasm-unsafe-eval'` for local WebAssembly execution in extension pages.
- Implemented `CameraManager` (`src/services/camera/camera-manager.ts`) for video-only `getUserMedia` capture, permission/missing/disconnected error handling, duplicate-start prevention, and full track cleanup.
- Implemented `extractHeadPoseFromMatrix` and landmark-based fallback `estimateHeadPoseFromLandmarks` (`src/features/head-tracking/head-pose.ts`).
- Implemented `HeadTracker` (`src/features/head-tracking/head-tracker.ts`) to initialize `FaceLandmarker` once per session, run capped ~30 FPS video inference, and dispose resources cleanly on stop.
- Added a Head Tracking Debug section in `src/sidepanel/App.tsx` displaying camera status, face detection, pitch/yaw/roll, pose source, and processing FPS.
- Added unit tests in `src/tests/head-pose.test.ts` and `src/tests/camera.test.ts` (32 tests total passing).

### Milestone 1 — Basic Webpage Scrolling Engine (Completed)

- Added typed scroll actions (`SCROLL_UP`, `SCROLL_DOWN`, `SCROLL_TOP`, `SCROLL_BOTTOM`, `STOP_SCROLLING`) and normalized `ScrollConfig` (`distancePx`, `speed`) in `src/types/actions.ts`.
- Implemented centralized `dispatchScrollAction` in `src/core/action-dispatcher.ts` to validate payloads, resolve the current active tab, reject restricted browser/Web Store URLs, and forward `EXECUTE_ACTION` messages.
- Implemented `createScrollController` in `src/content/scroll-controller.ts` using `requestAnimationFrame` easing, clamping, nested container fallback, and automatic cancellation of in-flight animations on repeated commands or `STOP_SCROLLING`.
- Added Side Panel test controls (distance/speed sliders and action buttons) in `src/sidepanel/App.tsx`.
- Added unit tests in `src/tests/dispatcher.test.ts` and `src/tests/scroll.test.ts` (22 tests total passing).

### Milestone 0 — Project Foundation (Completed)

- Initialized Vite + React 19 + TypeScript (strict mode) + Tailwind CSS v4 project.
- Configured Manifest V3 (`public/manifest.json`) with Side Panel, Storage, ActiveTab, and Scripting permissions.
- Set up dual-stage Vite build:
  - `vite.config.ts`: builds `sidepanel.html` and ES module `background.js`.
  - `vite.config.content.ts`: builds self-contained IIFE `content.js` for Chrome MV3 content script compatibility.
- Created the modular directory structure under `src/`.
- Implemented typed runtime messaging (`PING_BACKGROUND`, `CHECK_CONTENT_CONNECTION`, `PING_CONTENT`), scoped logger, and basic Side Panel diagnostics UI.
- Added Vitest unit tests for message validation, background handler, content handler, and error formatting.

## Architecture

- `src/sidepanel/` — React Side Panel UI and entry point
- `src/background/` — Manifest V3 service worker (`background.js`)
- `src/content/` — Webpage content script (`content.js`)
- `src/services/messaging/` — Typed `chrome.runtime` and `chrome.tabs` messaging wrappers
- `src/types/` — Shared TypeScript interfaces and runtime type guards
- `src/utils/` — Scoped logger and error formatting
- `src/tests/` — Vitest unit tests
- Placeholder directories for upcoming milestones: `src/core/`, `src/features/head-tracking/`, `src/features/voice-control/`, `src/features/mode-manager/`, `src/features/calibration/`, `src/services/camera/`, `src/services/microphone/`, `src/services/storage/`

## Dependencies

- Runtime: `react`, `react-dom`, `@mediapipe/tasks-vision`
- Dev: `typescript`, `vite`, `@vitejs/plugin-react`, `tailwindcss`, `@tailwindcss/vite`, `@types/react`, `@types/react-dom`, `@types/chrome`, `vitest`

## Commands

```bash
npm run typecheck   # Run TypeScript strict type checking
npm test            # Run Vitest unit tests
npm run build       # Typecheck and build extension into dist/
npm run dev         # Watch build for sidepanel and background
```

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
3. If Chrome reports permission denied inside the Side Panel, click **Grant Camera / Mic Permission in Tab** to open `permissions.html` in a normal tab, allow camera/microphone access there, close the tab, and re-activate your mode in the Side Panel.
4. Use **Alt+Shift+P** (`Option+Shift+P` on Mac) to pause/resume and **Alt+Shift+S** (`Option+Shift+S` on Mac) to stop the active mode.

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

### Additional Features (v0.2.0)
- **Video & Media Controller** (`src/content/media-controller.ts`): Controls HTML5 `<video>` players (YouTube, Netflix, Coursera, etc.) for play/pause, mute/unmute, ±10s seek, fullscreen, and next video.
- **Hands-Free Browser Navigation** (`src/core/action-dispatcher.ts`): Tab history back/forward, refresh, next/previous tab, and close tab via `chrome.tabs`.
- **Auto-Reader Mode** (`src/features/head-tracking/auto-reader.ts`): Optional continuous slow-scroll reading mode on gentle downward head tilt.
- **On-Page Visual HUD Toast** (`src/content/hud-toast.ts`): Non-intrusive, auto-fading bottom-right status pill on the active webpage.
- **Per-Site Profiles & Custom Icons**: Save custom scroll distance/speed per hostname (`chrome.storage.local`) and custom 16×16, 48×48, and 128×128 PNG extension icons (`public/icons/`).

### Keyboard Shortcuts
- **Pause / Resume:** `Alt+Shift+P` (`Option+Shift+P` on Mac)
- **Stop Mode (Idle):** `Alt+Shift+S` (`Option+Shift+S` on Mac)
- Customizable at `chrome://extensions/shortcuts`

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

## Known Limitations

- **Chrome Side Panel permission prompt:** Chrome blocks `getUserMedia` permission popups inside a Side Panel; users must click **Grant Camera / Mic Permission in Tab** once in `permissions.html` so Chrome grants origin access.
- **Voice Mode internet requirement:** Chrome's Web Speech API transmits audio to remote Google speech recognition servers and requires an active internet connection.
- **Restricted browser pages:** `chrome://`, `chrome-extension://`, and Chrome Web Store pages cannot be scrolled or injected into by content scripts.
- **Bundle size:** Bundling MediaPipe WASM and `face_landmarker.task` locally keeps inference 100% offline/private but makes `dist/` ~33 MB.

## Chrome Web Store Release Checklist

- [x] Manifest V3 valid with minimal permissions (`sidePanel`, `storage`, `scripting`)
- [x] Custom `16×16`, `48×48`, and `128×128` PNG icons included
- [x] MediaPipe WASM and `face_landmarker.task` packaged locally (no remote executable JS)
- [x] Zero `localhost` / dev-only URLs in `dist/`
- [x] Strict mode exclusivity enforced (`ModeManager`) and tracks released on stop/panel close
- [x] Unit tests (`67/67`) and Playwright E2E (`1/1`) passing on production `dist/`
- [ ] Prepare store listing screenshots, promotional banner, and hosted privacy policy URL before submitting to Chrome Web Store Developer Dashboard
