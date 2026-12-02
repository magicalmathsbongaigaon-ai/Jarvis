# Deploy Jarvis

Use the existing private repository: https://github.com/magicalmathsbongaigaon-ai/Jarvis

## GitHub

From this repository, run `git push -u origin main`. Sign in as the GitHub account that owns the repository if prompted. Never upload `.env.local`, `.jarvis-data.json`, `node_modules` or `.next`.

## Vercel

1. Import the GitHub repository after the source has been pushed.
2. Select **Next.js** for Application Preset and use the root directory (`./`). Use the default install, build and output settings. The checked-in `vercel.json` also declares Next.js and the Mumbai function region.
3. Add `GEMINI_API_KEY` and a strong `SESSION_SECRET`. Optionally add `GEMINI_MODEL`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for the respective features. Keep these values in Vercel Environment Variables only.
4. Leave `APP_URL` unset to infer the deployed HTTPS host. Do not use `http://localhost:3000` in production. Alternatively, set it to the exact assigned production URL after the first deployment and redeploy.
5. Deploy, then open `/api/status` and verify the configured services. Do not share the status response if signed in; it includes account details.
6. For Google sign-in, add the exact deployed origin and `https://YOUR-DEPLOYED-HOST/api/auth/google/callback` to the Google OAuth web client. Reconnect Google on each device; local cookies do not move to the deployment.

For personal use, keep deployment access restricted to your own account using Vercel's access controls. The app's existing API routes are not a multi-user authentication boundary; do not expose a shared memory database to public visitors.

## Install on a phone

- Android: open the deployed HTTPS URL in Chrome and tap **Install App**, or use Chrome's menu → Add to Home screen → Install.
- iPhone: open the deployed URL in Safari → Share → Add to Home Screen.
- AI replies need an internet connection. Voice commands require microphone permission and the app to remain open; this is not an always-running background assistant.

This installs a PWA, not an APK or Play Store app. Chat and memories saved in browser storage stay on that device and origin. Moving from localhost to the deployed URL does not transfer them. Cloud persistence requires a configured Redis store and appropriate private access.

Website commands on phones and installed PWAs use regular navigation instead of relying on an asynchronous popup. Jarvis saves the chat before leaving. Desktop browsers open a separate tab when allowed and otherwise navigate in the same tab. For supported mobile services (YouTube, Instagram, WhatsApp, Google Maps, Spotify and Telegram), the reply shows separate Open App and Open Website links. Android app links use fixed allowlisted package IDs with a browser fallback; iOS uses HTTPS universal links. Tap Open App to satisfy the browser's launch-gesture requirement. Opening an app still depends on that app being installed and its OS link settings. Jarvis cannot open arbitrary OS apps or control another device from a browser.

Free voice (device) is the default. It prefers a local male voice in the selected language, applies a lower pitch, and never calls ElevenLabs, including when device speech is unavailable. Voice availability and sound depend on the device. The optional ElevenLabs mode uses `ELEVENLABS_VOICE_ID`, consumes provider credits, and shows provider errors without silently replacing the voice. Voice preferences from the previous release are reset to the user-requested free mode on this update. Enabling Hey Jarvis or tapping the microphone unlocks a short local wake acknowledgement tone; commands still wait for final speech recognition to avoid executing incomplete speech. Browser recognition and model response times still vary with the device and connection.

Hey Jarvis is ON by default on the Core screen and remembers an explicit OFF choice on the device. Microphone permission and, on some browsers, an initial microphone tap are still required. Recognition rearms after replies and when the Core screen returns to the foreground; it pauses while hidden and does not run with the app closed or the phone locked. The WAKE READY status appears only once the speech recognition service has started. Permission denial does not trigger a repeated prompt loop.

The header Theme picker offers Electric Blue, Nebula (violet/pink), Matrix (emerald/mint), Solar (amber/orange), Iron Core (crimson/gold), and Lunar (silver/ice blue). Themes recolor controls, text accents, backgrounds, core rings and glows across Core, Workspace, Memory and dialogs. The choice is stored locally, restored before hydration, and synced between tabs on the same origin.

## Validation

Use Node.js 24 LTS, then run `npm ci`, `npm test`, `npm run lint`, and `npm run build`.

Chat clients send `Accept: application/x-ndjson` to receive a reply event before metadata and memory persistence finish. Legacy JSON clients remain supported. No live latency percentage is guaranteed; model load, connection speed and TTS service latency still affect response time.

Simple commands such as `open YouTube`, `open https://example.com` and `open my website` resolve without Gemini. A personal website must be saved in the device's memories or the configured server store. Say/type `My website is https://your-domain.com` to save it without an AI request. Missing or ambiguous personal links prompt for the address instead of guessing. Complex multi-step requests still use Gemini.

Gemini requests use at most three SDK attempts with exponential backoff and jitter for transient errors (408/500/502/503/504). Permission errors and quota errors are not retried. If the model remains unavailable, chat returns a concise message rather than nested provider JSON. A temporary model outage does not block saved-link commands.
