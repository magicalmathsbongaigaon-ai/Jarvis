# Jarvis upgrade from the supplied original ZIP

Application source baseline: `Jarvis-main.zip`, 436,252 bytes, SHA-256 `986f7bdee75e2553daf3fdbbfe00b38ef9a78d30918f4ed9c03990d93f0da32a`. This upgrade starts from that archive. Earlier unfinished application changes were kept separately and were not imported. Existing Git metadata is retained so the normal `git push origin main` workflow works.

## Latest: multiple accounts and Instagram

See [INSTAGRAM_SETUP.md](INSTAGRAM_SETUP.md) for the current multi-account behavior, daily post approval flow, DM coverage and required production setup. Primary admin is now `psgamezonee@gmail.com`; each user connects their own accounts. Earlier notes below describe the original-source upgrade and remain applicable except for the former single-owner restriction.

## Included

- Holographic sphere rendered with projected spherical circuitry, counter-rotating orbital arcs, particles, a luminous centre and scans. Electric Blue remains the default. All six original theme palettes are used without replacing the theme system.
- Standby, wake-ready, listening, thinking, speaking, searching, executing and error displays. Execution reflects an approved action in progress. Canvas pixel ratio is capped at 2, mobile rendering is capped around 30fps, background drawing is skipped and animation resources are released on unmount. Device speech uses an illustrative pulse; its amplitude is not a microphone measurement.
- Existing Gemini chat, NDJSON reply streaming, free device voice, optional ElevenLabs, morning briefs, meeting summaries, YouTube tools, web/app links, themes and PWA installation remain.
- Read-only Gmail inbox search and thread summaries in Workspace, plus inbox context for natural-language email questions. Mail bodies are treated as untrusted data; this integration cannot send, delete or mark mail as read. No attachments are downloaded. Up to eight inbox messages are loaded per search and the latest ten messages per thread are summarized.
- Calendar, YouTube replies, cloud reminders and cloud memory deletion use expiring encrypted proposals and explicit approval. Server-side receipts prevent replay and simultaneous duplicate execution. Uncertain external results are not silently retried.
- Verified Google sign-in with isolated personal workspaces and optional invite-only access. `JARVIS_OWNER_EMAIL` defaults to `psgamezonee@gmail.com`. Quota-consuming routes allow 20 AI requests per minute per account plus a configurable shared daily interactive budget. With Redis the counters are shared across server instances; without Redis they are a per-process fallback. Simple saved-link commands avoid AI quota checks.
- Account-scoped device caches, one-time migration of the owner's legacy device cache, cloud memory synchronization, compare-and-set writes, deletion tombstones, legacy v2 Redis migration (including double-encoded records), and explicit failure when a durable write cannot be confirmed. The old shared v1 Redis key is never migrated automatically.
- Calendar day windows follow the requested timezone and DST rather than server-local midnight. YouTube draft IDs must match fetched comments; the original author/text are restored, and the parent comment is rechecked before posting.
- Meeting microphone cleanup on navigation. Conversation follow-up windows can open after replies even when wake phrases are off. Speech still waits through short pauses before dispatching. Permission denial and background suspension are respected.
- Tasks panel for approved reminders and an opt-in daily briefing around 08:00 IST. Daily briefs are prepared in the cloud and stored for viewing in Jarvis. They can use encrypted Google authorization only after the owner enables this feature. Disconnecting Google clears that background authorization.

## One-time production setup

Keep existing `GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and the existing OAuth callback `https://jarvis-yyuy.vercel.app/api/auth/google/callback`. `SESSION_SECRET` must be a strong independent secret in production; production no longer falls back to an API key for encryption. Never put secrets into source code or client-side variables.

For cross-device persistence, reliable action receipts and deployed Tasks, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` in Vercel. Device-only memories still work when cloud persistence is not configured; cloud actions are deliberately blocked rather than executed without durable duplicate protection.

Set a strong `CRON_SECRET` in Vercel and redeploy to authorize the checked-in daily cron route. The schedule `30 2 * * *` targets 08:00 IST. The Vercel Hobby plan can invoke daily cron during the following hour; exact-time execution and automatic retries are not guaranteed. Enable daily briefings explicitly in Tasks. The cron route only prepares a private brief; it cannot create Calendar events or publish YouTube replies.

For Gmail, enable the Gmail API in the existing Google Cloud project, then choose **Connect Gmail read-only** in Workspace and grant the incremental permission. Existing Calendar/YouTube authorization is preserved using Google's incremental authorization flow. If the Google OAuth application is in Testing, authorization may need periodic reconnection. Provider quotas/model availability still apply.

## Platform behaviour

Use the deployed HTTPS URL on mobile. The laptop can be fully shut down: Vercel handles AI and API requests. Mobile internet is required for cloud services. The existing installable PWA supports Android and desktop browsers; this source does not contain an APK, an Electron app or an app-store release.

Browser microphone capture cannot be guaranteed while the app is closed, backgrounded or the phone is locked. Optional screen wake lock works only while the app is visible and may be rejected by the OS. Reminders appear in Tasks when Jarvis is open; optional device notifications require permission and the Tasks screen to be open. Closed-app push notifications are not implemented. Offline navigation still shows the original offline notice rather than pretending to provide offline Gemini.

## Verification and remaining device checks

Run `npm test`, `npm run lint`, and `npm run build`. Tests cover the actual SDK's retry behaviour using simulated provider responses, streaming, memory serialization/migration/concurrent writes/deletion, action approval/tampering/replay, Gmail reads, YouTube IDs and preflight checks, timezone/DST boundaries, daily briefing idempotency, scheduler authorization, voice event handlers and core geometry/theme/resource cleanup.

These checks do not prove live provider availability or real microphone timing. Verify owner sign-in, Gmail consent, a test reminder, one deliberately approved Calendar event/YouTube reply, cross-device memory, and the core's visual performance on the user's actual phone after deployment. The automated browser connection was unavailable during final visual review; no visual or physical-device pass is claimed.

## Mobile voice, Gmail and device controls follow-up

- Recognition now depends on the effective wake state, so opening a conversation follow-up window no longer aborts an active wake command. The regression test rerenders the real hook and checks that the recognizer remains alive.
- Direct microphone taps explain account/login, network and other paused states. Sign into the owner Google account separately on the phone; a desktop login does not sign in a mobile browser or installed PWA. Browser permission must be allowed. Real phone microphone testing is still required.
- Gmail reads distinguish API disabled, missing consent, domain policy, quota and missing threads. Disabled API errors link to the official Gmail API settings. Google login alone does not grant Gmail scope. Enable Gmail API in the OAuth client's project and grant the read permission on the consent screen.
- New theme-aware vector Jarvis reactor monogram and versioned PWA icons. Existing installations may need reopening or reinstalling to refresh OS-cached icons.
- Device page launches supported app links and previews explicitly selected local text files without uploading them. It does not claim arbitrary system access.
- Android/Windows native companions and iPhone Shortcuts integrations remain unimplemented. They require separate platform builds, explicit permissions and per-action approval for consequential operations. No unrestricted shell, remote device control, or background microphone access was added.

## Guest voice chat and direct app launch attempts

- Core now supports guest voice/typed conversation through a separate public talk endpoint. No Google login is required for the microphone, free device speech, general AI conversation or supported local app commands. Guest conversations stay in page memory and do not read cloud memories or save extracted personal facts. Gmail, Calendar, Instagram, reminders, cloud memories and paid TTS remain authenticated.
- Guest conversations use eight costly requests per minute per trusted platform IP bucket, plus the existing shared daily AI budget. When no trusted IP is available the public bucket is shared. These are abuse controls, not unlimited free API usage. App commands run locally without AI quota.
- Fifteen official app shortcuts and common aliases share one registry used by Core and Device. Complete launch commands resolve on the client before network requests. Registered Android packages use an intent with an official website fallback; iOS uses HTTPS universal links. Explicit website commands stay websites. AI-resolved official links also attempt supported app launch.
- Chrome can block a native launch without an accepted user gesture. Speech recognition results are not a trusted screen tap. An automatic attempt cannot guarantee the OS opened the native app; the fallback Open app control remains. Browser/PWA code cannot enumerate or launch every installed application. Arbitrary installed-app control still requires a native companion; none is claimed in this update. Desktop uses the official website.
- Tests verify public talk without OAuth, private-tool rejection, input and quota limits, every registered alias, direct intent dispatch, and website-only requests. Physical Android/iPhone app launch behavior still needs testing on the actual device.
