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

Jarvis voice (ElevenLabs) is the default and uses the provided `ELEVENLABS_VOICE_ID`. A provider failure shows an error instead of silently substituting another voice. Fast voice (device) is an optional selection that skips ElevenLabs; the choice is saved on that device. The earlier fast-voice default is reset on this update. Enabling Hey Jarvis or tapping the microphone unlocks a short local wake acknowledgement tone; commands still wait for final speech recognition to avoid executing incomplete speech. Browser recognition and model response times still vary with the device and connection.

## Validation

Use Node.js 24 LTS, then run `npm ci`, `npm test`, `npm run lint`, and `npm run build`.

Chat clients send `Accept: application/x-ndjson` to receive a reply event before metadata and memory persistence finish. Legacy JSON clients remain supported. No live latency percentage is guaranteed; model load, connection speed and TTS service latency still affect response time.
