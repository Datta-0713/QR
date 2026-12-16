# Food QR — Known Limitations

> Deliberate scope limits and technical caveats. Nothing here is a hidden defect; where a feature is simulated, degraded, or unverified, it is stated. Verification details are in [TEST-PLAN.md](TEST-PLAN.md); security gaps are detailed in [SECURITY.md](SECURITY.md) §8.

## 1. Product scope limits (by design)

| Not included | What happens instead |
|---|---|
| Multi-restaurant / SaaS / trials / subscriptions / platform admin | One deployment serves one restaurant with one owner. |
| Public registration, email password recovery, 2FA | First-run setup (optionally gated by `OWNER_BOOTSTRAP_SECRET`) or `npm run create:owner`. A lost owner password needs operator/database access. |
| Customer accounts, OTP/SMS, phone/email capture, CRM, loyalty | Guest ordering collects nothing personal; payloads containing identity fields are rejected. |
| Payment gateway / online payment | The owner records CASH, UPI, CARD or OTHER when settling selected tickets; no money moves through the system. |
| Raw-material inventory, suppliers, recipes, ingredient depletion | Only today's prepared dish quantity per dish in its base unit and per-variant consumption, reserved/released atomically. |
| Formal table sessions, merging tickets, old-order browsing UI | Each checkout is its own ticket; the live board shows only the current business day. Earlier orders remain in the database for aggregates and audit but have no browsing screen. |
| Discounts, comps, split payments | `discountPaise` fields exist but are always zero; one payment method per settlement batch. Sales shows a discount hint only when a non-zero discount exists. |
| Offline write queue | The public page can retry the same checkout (same idempotency key) while open; nothing is queued durably. Mobile shows an offline/error banner and refreshes on focus/actions. |
| Order corrections after payment | Settlement is final; there is no void/refund flow. Aggregates are immutable snapshots. |
| Push notifications / email / printed KOTs | In-app realtime refresh and voice announcements only. |

## 2. Realtime (Ably) — optional and unverified live

- Without `ABLY_API_KEY` (the default local state), `POST /realtime/token` returns `configured: false`; the API publishes nothing. The owner console then switches to a **7-second polling fallback** and says so honestly in its status indicator; the mobile app refreshes on focus and via manual refresh. Live announcements over Ably are therefore not delivered in this mode — the owner console's voice feature depends on realtime events arriving.
- With Ably configured, everything was implemented but **not live-tested** in this build (no credentials): publishing, token requests, channel subscriptions, reconnect behaviour and the waiter-channel `READY` announcement were verified only by code review and unit tests (channel naming, speech text, queue dedupe).
- The CSP `connect-src` is `'self'` + `WEB_ORIGIN`; Ably's client endpoints may need adding if the browser blocks them (see SECURITY §8 item 8).
- Speech is an enhancement: a failure to speak never blocks any operation. Speech on the web relies on the browser's `speechSynthesis` with a Hindi (`hi-IN`) voice; if the device has no Hindi voice, `pickHindiVoice` falls back and may stay silent or sound wrong.

## 3. Files and uploads (Cloudinary) — optional and unverified live

- Without Cloudinary credentials the owner console runs in **demo mode**: the 19 bundled, free-licensed dish photos in `apps/web/public/demo-food/` (credited in `apps/web/public/demo-food/DEMO-IMAGE-SOURCES.md`) and clear messaging. `POST /owner/uploads/sign` returns `503 STORAGE_NOT_CONFIGURED`; the delete endpoint returns a demo-mode no-op.
- The signed-upload flow (sign → direct upload → save URL) and deletion were **not exercised against real Cloudinary**; the client request shape is unit-tested with a mocked `fetch`.
- `allowedFormats` and `maxFileSizeBytes` returned by the signing endpoint are enforced by the client UI; configure them on the Cloudinary side if server-side enforcement is required.
- CSP allows images only from self, `data:`, `blob:` and `https://res.cloudinary.com`; arbitrary external image URLs accepted by the schema will not render.

## 4. Mobile app (Expo) — exported, not run

- `npm run build:mobile` exports the Android Hermes bundle (853 modules, 2.5 MB). The app was **never launched on an Android emulator or physical device**.
- Not observed in a real runtime: `expo-secure-store` persistence, `expo-speech` Hindi playback and volume/rate, Ably subscriptions over a real network, keyboard/safe-area layout, Android back-button behaviour, push-free session restore after an app restart, or real device connectivity to a deployed API.
- No `eas.json` or EAS project is included; building an installable APK/AAB requires your own Expo account and manual EAS setup (untested).
- Only Android was exported; iOS identifiers exist in `app.json` but the iOS app was not built.
- Web login inside the Expo app (if run with `expo start --web`) falls back to `localStorage` for the session; this is not a target platform and is not hardened.

## 5. Deployment and infrastructure

- **Nothing was deployed.** Vercel Hobby, Atlas M0, Ably Free, Cloudinary Free and EAS steps in [DEPLOYMENT-FREE.md](DEPLOYMENT-FREE.md) are instructions, not executed results.
- Local development without `MONGODB_URI` uses an **ephemeral embedded MongoDB replica set**: data resets on every API restart and the demo owner password is regenerated into `demo-credentials.local.txt` on each seed. The first start downloads `mongod` (`node_modules/.cache/mongodb-memory-server/`).
- Serverless caveats on Vercel: rate limits are per function instance (account lockouts are persisted in MongoDB); cold starts include a database connection; the Express function must connect lazily (it does) and no long-running work exists.
- `trust proxy` is `1`, correct behind Vercel/Nginx; wrong if the API is exposed directly (see SECURITY §6).
- Rotating `COOKIE_SECRET` makes stored table QR ciphertexts undecryptable until each table's QR is regenerated (printed links keep working by hash).
- No database migrations tool; Mongoose creates indexes on connect (`autoIndex`) and schema changes are additive.

## 6. Front-end technical notes

- **Bundle size:** the production JS chunk is ~1.19 MB minified (340 kB gzip) — largely React 19, React Router, TanStack Query, Recharts and the Ably client — so Vite emits a chunk-size warning. It loads and runs fine on the tested viewports; route-level code splitting was not done.
- **Realtime/polling:** the owner console invalidates all `['owner']` queries on any realtime event; in polling mode it refetches every 7 seconds. That is heavier than targeted invalidation but keeps the board correct with little code.
- **Voice on the web** requires a user gesture on many browsers before speech is allowed; the Settings page provides a test button for that reason, and owner announcements are off by default.
- **PDFs:** PDFKit uses built-in Helvetica (WinAnsi), so the rupee glyph is rendered as `Rs.` in PDFs (the UI still shows `₹`). The PDF layout was checked for headers, filenames and validity, not visually proofed page by page.
- **Print QR:** the print popup uses `window.open`; if popups are blocked the page reports it instead of opening. Print output itself was not reviewed on paper.
- **Sales lowest-sellers note:** the Lowest 3 list includes active dishes with zero sales (e.g. never-sold or temporarily unavailable dishes); this is a sales fact, not a quality ranking, and the page says so.
- **Fully cancelled tickets:** if a waiter cancels every line of an unpaid ticket, it remains on the board as a ₹0 unpaid ticket with derived kitchen status `CANCELLED` until the owner settles it (₹0 settlement counts as one paid ticket) or leaves it. There is no separate "void ticket" action.
- **Single currency/locale:** INR, `Asia/Kolkata` default, Indian digit grouping; other currencies are not configurable even though the settings model stores `currency: 'INR'`.

## 7. Security-related limitations (summary)

See [SECURITY.md](SECURITY.md) §8 for the full list: in-memory per-instance rate limits; PIN entropy mitigated by lockout; stateless 12 h staff tokens; QR encryption key derived from `COOKIE_SECRET`; CSP `'unsafe-inline'` styles and restricted `img-src`/`connect-src`; advisory-only Cloudinary format/size limits; no dependency audit or penetration test performed.

## 8. Testing limitations

- Automated tests skip IP rate limiting (`env.isTest`) and use the embedded database.
- Ably and Cloudinary live paths, Vercel/Atlas deployment, EAS build and all physical/emulated device behaviour are unverified.
- Visual QA used headless Chromium over CDP (the in-app browser tool was unavailable), so native browser chrome, `window.print()` output and speech audio were not observed.
- The E2E, browser-flow and visual-QA scripts were ad hoc and lived outside the repository; they are not part of `npm test`.
- No `npm audit` was run.
