# J.A.R.V.I.S. Multi-Platform Architecture

The Next.js backend (`/api/chat`, `/api/talk`, `/api/actions`, `/api/memories`, `/api/missions`, `/api/proactive`, `/api/preferences`, `/api/google/*`) serves as the shared personal intelligence core across all clients.

## 1. Web & Installable PWA (Current Production)
- **Capabilities**: Full Command Centre, holographic Arc Reactor, Web Speech API recognition (while tab/app is visible), Web Speech / ElevenLabs streaming audio, Google OAuth, Gmail/Calendar/YouTube/Instagram tools, Missions, and offline shell notice (`/offline.html`).
- **Honest Limitations**: Browser PWAs cannot run continuous wake-word capture while closed, backgrounded, or when the device screen is locked, nor can they inspect arbitrary local OS files or control OS hardware settings.

## 2. Android Architecture (Recommended Path)
- **Phase A — Trusted Web Activity (TWA) / Capacitor Shell**:
  - Wraps the deployed HTTPS Command Centre (`https://jarvis-yyuy.vercel.app`) with Digital Asset Links (`/.well-known/assetlinks.json`), native Android App Links, and secure WebView cookies.
- **Phase B — Native Kotlin Foreground Service Companion**:
  - Uses Android `SpeechRecognizer` / on-device Porcupine/Whisper wake-word engine inside a foreground service with persistent notification (required by Android 14+ microphone foreground service policy).
  - Bridges voice transcripts and device intents (alarms, app launches, notifications) directly to the existing authenticated `/api/chat`, `/api/missions`, and `/api/actions` endpoints over HTTPS + short-lived signed device tokens.
  - Consequential actions still pass through `/api/actions` approval verification.

## 3. Desktop Architecture (Windows / macOS / Linux)
- **Recommended Shell**: **Tauri v2** (lightweight Rust system tray + WebView2) or **Electron** tray companion pointing to the shared backend APIs.
- **Capabilities Unlocked by Native Shell**:
  - Global hotkey (`Ctrl+Space` / `Alt+J`) to summon J.A.R.V.I.S. from any app.
  - System tray presence and native desktop notifications for `/api/proactive` alerts and `/api/tasks` reminders.
  - Explicit, user-approved local workspace/file indexing or local command runner (never exposed to untrusted web content; every destructive or external action requires explicit confirmation).
