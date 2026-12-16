# Food QR — Test Plan and Verification Results

> What exists in the repository, what was executed, what passed, and what was **not** verified. All results below are from 16 December 2026 on Windows, Node 26.15.0, npm 11.21.3. Counts come from the actual run logs; nothing here is estimated.

## 1. Summary of results

| Check | Command | Result |
|---|---|---|
| API unit + integration tests | `npm run test:api` | **85 / 85 passed** — 34 unit (`tests/unit.spec.js`), 51 integration (`tests/api.spec.js`) |
| Web tests | `npm run test:web` | **72 / 72 passed** across 9 files |
| Lint | `npm run lint` | **0 errors, 0 warnings** (ESLint 9 flat config; web, API, API tests, mobile, scripts, `api/`) |
| API syntax check | `npm run check:api` | passed (`node --check` on `apps/api/src/server.js` and `api/index.js`) |
| Web production build | `npm run build` | passed in 2.92 s; `index-*.js` 1,185.29 kB (339.67 kB gzip), `index-*.css` 68.25 kB (13.17 kB gzip); only the chunk-size warning |
| Android bundle export | `npm run build:mobile` | passed; 853 modules, 17 assets, Hermes bundle 2.5 MB → `apps/mobile/dist` |
| Real-stack E2E script (ad hoc, not shipped) | `node <tmp>/fq/e2e.mjs` against API + Vite proxy | **71 / 71 checks passed** |
| Interactive browser flow (ad hoc, not shipped) | `node <tmp>/fq/qa-flow.mjs` (headless Chromium via CDP) | **9 / 9 steps passed**, real receipt PDF downloaded |
| Desktop visual QA (ad hoc, not shipped) | `node <tmp>/fq/qa-desktop.mjs` at 1440×1000 | 14 steps, 15 screenshots, no horizontal overflow, no unexpected console errors |
| Mobile visual QA (ad hoc, not shipped) | `node <tmp>/fq/qa-mobile.mjs` at 360×780 / 390×844 touch | 16 steps, zero horizontal overflow, only expected 401/404 console entries |

Test/build/lint commands were run from the `Food QR` folder. The ad hoc scripts lived in a temporary folder outside the repository (`<TMP>/fq`) and are intentionally not shipped; they are described in §4 so the verification can be understood or reproduced.

## 2. API tests — 85 tests

Runner: Vitest (`apps/api/vitest.config.js`: `NODE_ENV=test`, `LOG_LEVEL=silent`) with Supertest and `mongodb-memory-server` (ephemeral single-node replica set, so transactions and unique indexes are exercised exactly as on Atlas). Rate limiters are skipped in test mode via `skip: () => env.isTest`, so tests can deliberately trigger wrong PINs and lockouts; IP rate limiting itself is therefore not covered by automated tests.

### 2.1 Unit tests — `apps/api/tests/unit.spec.js` (34)

| Area | Coverage |
|---|---|
| Money helpers | Integer paise formatting with Indian grouping; rupee string → paise without floating point; round-half-up; percent ↔ basis points. |
| Billing maths | Tax exclusive/inclusive; half-up rounding on awkward amounts; tax disabled/zero rate; recomputing a stored line with the frozen snapshot; summing active lines only; tax snapshots from effective settings; item rate fallback to default; receipt titled `TAX INVOICE` only when GST is effective; CGST/SGST split without losing an odd paise. |
| Business date & timezone | `Asia/Kolkata` midnight cutover; configurable cutover time; other timezones and DST boundaries; date arithmetic and validation; wall-clock to UTC and half-open day ranges. |
| Sales periods & shares | Calendar period-to-date ranges; custom-range validation; unit share rounded to two decimals. |
| Hindi speech builders | New-order announcement with table, dish and Hindi numerals; partial and full cancellation announcements; ready-dish announcement; Hindi numbers/table labels/item phrases; sanitisation against control characters and markup. |
| Daily availability | Untracked variant (`consumption 0`) unlimited; whole portions from remaining units; dish availability from manual out-of-stock and active variants. |
| Employee payload stripping | `adjustedBy`/`adjustedAt` reported separately from reservation updates (`updatedBy`); waiter menu stripped of prices/tax; chef prep board and single item stripped of prices. |
| Realtime | Channel name derived only from settings id + verified role. |

### 2.2 Integration tests — `apps/api/tests/api.spec.js` (51)

All HTTP-level against the real Express app and memory replica set:

- **Health & routing (1):** health payload; structured `404 ROUTE_NOT_FOUND` for unknown API routes.
- **Owner auth & first-run setup (4):** status before setup; weak/malformed setup rejected; single owner created with HttpOnly session cookie + CSRF cookie; `/me` needs cookie and owner mutations need CSRF header; invalid login is generic; second setup refused.
- **Tables & QR (4):** create with QR payloads; duplicate labels rejected case-insensitively; public menu served for active token, invalid token → 404 `QR_INVALID`; QR rotation invalidates old token immediately; deactivation closes QR, reactivation restores, unused tables deleted.
- **Menu (2):** unique category names and empty-only deletion; dish creation, strict inputs, active-variant requirement (`VARIANTS_REQUIRED`).
- **Staff & employee login (4):** unique codes and PIN/role validation; login with code + PIN + role and refusal of role elevation; session revocation on deactivation/role change; lock after five wrong PINs, owner unlock, PIN reset.
- **Daily preparation (3):** standard defaults and untracked variants; today-only override with audit event and no-op saves ignored; manual out-of-stock hides dish from QR menu and blocks ordering.
- **Public QR ordering (7):** live availability and prices; strict refusal of price/payment/customer/unknown fields; atomic stock reservation and idempotent retry; refusal beyond remaining quantity; untracked variants don't touch stock; prepared quantity never drops below reserved; table with open tickets cannot be deleted.
- **Employee API boundaries (5):** owner cookie not accepted on employee routes; waiter menu money-free; money-free tickets/tables for both roles; chef prep board money-free and chef-only to adjust; role separation on manual orders, line edits and state changes.
- **Waiter manual orders & pre-preparation edits (4):** shared pipeline ticket; quantity increase within stock with totals update and audit trail; increase refused when stock exhausted with ticket untouched; cancel once, release stock once, audit + cancellation record, repeats refused.
- **Kitchen & serving state machine (1):** `NEW → PREPARING → READY` (chef) → `SERVED` (waiter); locks after preparation starts.
- **Settlement, sales, PDFs (8):** owner manual tickets and strict payloads; only selected unpaid IDs settled atomically and idempotently; receipts behind payment + real PDFs; settle remaining and correct TODAY sales; sales report with shares, Top 3, Lowest 3 including zero-sale active dishes; every sales period + custom range validation; sales PDF for the active range; overview consistent with the day.
- **Realtime tokens, uploads, settings (3):** role-scoped channel names and `configured: false` without Ably; uploads require Cloudinary (`503 STORAGE_NOT_CONFIGURED`) and deletion restricted to the `food-qr/` prefix; invalid settings rejected (unknown fields, bad timezone).
- **GST settings & tax snapshots (1):** GST settings validated; tax added on top; snapshot frozen per order; switching to inclusive behaves correctly.
- **Owner password, lockout, logout (3):** password change revokes other sessions and re-issues current; owner lockout after repeated failures and recovery; logout clears cookies.

## 3. Web tests — 72 tests across 9 files

Runner: Vitest + jsdom + Testing Library (`apps/web/vite.config.js` `test` block). `restoreMocks: true`; `fetch` is mocked per test.

| File | Tests | What it covers |
|---|---|---|
| `src/components/ui.test.jsx` | 14 | Button click/keyboard/loading/disabled; food marks with accessible labels; Badge; Stepper bounds and disabled state; Segmented active state + change; Field label/hint/error association; InlineAlert alert/status semantics; ErrorState message + retry; Modal closed/open, labelled dialog, close button, Escape; ConfirmDialog confirm/cancel. |
| `src/lib/api.test.js` | 14 | CSRF cookie read/decode; same-origin JSON GET without CSRF header; CSRF header + JSON encoding on unsafe methods; no header without cookie; structured error → `ApiError`; non-JSON fallback; network failure wrapper; abort passthrough; `204`/blob responses; PDF download filename parsing incl. RFC 5987 and fallback; PDF API/network errors; link-click download. |
| `src/lib/format.test.js` | 13 | Money formatting (incl. missing/compact); paise ↔ rupee input and invalid input; percent ↔ bps; prepared quantity + unit; initials; food type/source labels; date formatting; eight sales periods; idempotency key generation; class merging. |
| `src/lib/speech.test.js` | 11 | Queue order and one-at-a-time; `eventId` dedupe; ignores events without id/text; remembers muted events; continues after failure; test announcements aren't recorded as events; clear behaviour; bounded remembered IDs; Hindi voice selection preference/fallback/null. |
| `src/lib/upload.test.js` | 5 | Client-side type/size checks; propagates `503`; upload-not-configured message; signed multipart post to Cloudinary; Cloudinary rejection/network failure. |
| `src/pages/owner/OrdersPage.test.jsx` | 3 | Groups tickets by table, keeps paid tickets green, settles only the ticked ticket from one table; server error shown inside the settle dialog on a concurrent change; empty state. |
| `src/pages/owner/OwnerLoginPage.test.jsx` | 4 | Existing owner sign-in with validation + payload; first-run setup with bootstrap secret and password length; locked account message; unreachable server retry state. |
| `src/pages/owner/SalesPage.test.jsx` | 4 | Today's unit share, Top 3 and Lowest 3 + period kept in URL; custom range without dates asks for both and makes no request; invalid custom range validated client-side; PDF download matches active period. |
| `src/pages/public/PublicOrderPage.test.jsx` | 4 | Availability + cart order with line notes, order note and idempotency key; retry reuses key and cart change makes a new key; sold-out-while-sending message; invalid-QR screen. |

## 4. Ad hoc verification (not shipped in the repository)

These scripts were run from a temporary directory against the real local stack: API (`node apps/api/src/server.js`, embedded MongoDB replica set, auto-seeded demo data) behind the Vite dev proxy on `http://localhost:5174`, with headless Chrome 159 driven over the Chrome DevTools Protocol (the in-app browser tool was not available in this environment; visual checks were therefore done in headless Chrome, not an interactive desktop browser).

### 4.1 Real-stack E2E — 71 / 71 checks

`e2e.mjs` read the generated owner password from `demo-credentials.local.txt`, then drove plain HTTP calls through the Vite proxy (`/api/v1/...`) with real cookies, CSRF headers and staff bearer tokens. It covered, in order:

1. Owner login, CSRF-protected mutation checks, `/me`; public QR menu; guest order (201) and confirmation shape; idempotency replay (same ticket, `reused: true`) and reuse on another table (409); strict payload rejection.
2. Portion reservation on Daily Preparation, reduced availability on the public menu, invalid QR → 404.
3. Chef/waiter login, wrong-role refusal, recursive key scan proving employee payloads contain no money/payment keys, waiter refused on the chef preparation board.
4. Realtime token in demo mode (`configured: false`).
5. Waiter manual order reserving base units across two dishes; quantity edit 2 → 1 releasing one portion; line cancellation with audit summary; chef `PREPARING → READY`; waiter `READY → SERVED`; waiter edit after kitchen start → `409 KITCHEN_STARTED`; waiter `PREPARING` → `409 INVALID_STATE_TRANSITION`.
6. Settlement: no CSRF → 403; wrong table → mismatch; staff bearer on owner route refused; UPI settle `alreadyPaid: false`; repeat `alreadyPaid: true` with no double aggregates; CASH settle; other tables remain unpaid; TODAY collected delta and paid count +2; unit shares ≤ 100; Top 3 and Lowest 3 present; zero-sale dishes present; WEEKLY period; CUSTOM = today; `from > to` → 400.
7. PDFs: sales PDF and receipt PDF content types, filenames and bodies; unpaid receipt → 409; unregistered receipt not titled `TAX INVOICE`; overview consistency with the orders list; owner logout.

After the run the API was restarted so the demo database returned to its pristine seeded state.

### 4.2 Interactive browser flow — 9 / 9 steps

`qa-flow.mjs` used the real UI in headless Chrome: clear cookies → sign in via the login form → `/owner` → click **Orders** → tick the Table 2 ticket → **Settle selected** → UPI → **Mark paid** → **Tickets settled** dialog → click **Receipt PDF** inside the dialog → real blob download `food-qr-receipt-<orderNumber>.pdf` verified as a valid `%PDF-` file (~2.3 KB) → **Done** → paid +1 / unpaid −1 with the paid ticket still visible → **Sales** nav → **Weekly** → URL `?period=WEEKLY`, `aria-pressed` updated, report reloads → **Sign out** → `/owner/login`. Screenshots `31`–`33` in `screenshots/`.

### 4.3 Desktop visual QA — 1440×1000

15 screenshots (`01`–`14b`) covering landing, owner login, overview, orders, settle dialog, menu, add-dish dialog, tables & QR, daily preparation, adjust dialog, sales, employees, add-employee and both settings views. All were reviewed and polished (fixes included the preparation attribution, sales tax hint and public table badge during this work); no horizontal overflow; the only console 401 was the expected signed-out `/auth/owner/me` check on the login page.

### 4.4 Mobile visual QA — 360×780 owner, 390×844 public (touch emulation)

16 steps with screenshots `15`–`30` plus `23b`, `25b`, `29b` (landing, mobile sign-in, overview, orders, settle dialog, menu, tables, preparation, adjust dialog, sales, sales custom range, employees, settings; public menu, cart sheet, confirmation, invalid QR). Zero horizontal overflow at every step; console entries were only the expected 401 on the login screen and the expected 404 for the deliberately invalid QR token.

## 5. Not verified

Stated plainly so the results are not over-claimed:

- **No live external services.** Ably (publishing, token requests, subscriptions, speech event delivery over Ably) and Cloudinary (signed upload, deletion) were tested only in their unconfigured/demo paths (`configured: false`, `503 STORAGE_NOT_CONFIGURED`, folder-prefix rules). The signed-upload request shape is covered with a mocked `fetch` in `upload.test.js`.
- **No deployment.** Nothing was deployed to Vercel or any host; Atlas was not connected; `vercel.json` and `api/index.js` were syntax-checked and reasoned about, not exercised on Vercel.
- **No mobile runtime testing.** The Expo app was exported to an Android Hermes bundle (853 modules) and linted, but never launched on an emulator or physical device; `expo-speech` Hindi audio, SecureStore behaviour and Ably subscriptions on device were not observed. EAS build was not attempted.
- **No interactive (headed) browser testing.** Screenshots and flows came from headless Chromium over CDP, which does not show native browser chrome, real `window.print()` output, or speech synthesis audio.
- **No audio verification.** The Hindi announcements are verified by unit tests on the generated text, queue order and `eventId` dedupe — not by listening to speech output.
- **No PDF visual review.** Receipt and sales PDFs were checked for content type, filename headers, non-trivial size and `%PDF-` signature; their visual layout was not rendered and inspected.
- **Rate limiters** are skipped under `NODE_ENV=test`; their counters were not load-tested.
- **No `npm audit`** was run (no network install/audit step in this environment).
- **Demo seed output** was checked visually in the console; the two mojibake strings in its summary were fixed (`seed-demo.js`).

## 6. How to re-run the repository checks

```bash
cd "Food QR"
npm install
npm run check:api
npm run lint
npm test            # API (85) then web (72)
npm run build       # Vite production build
npm run build:mobile  # expo export --platform android
```

For a manual real-stack walkthrough, run `npm run dev` (API on 4000, web on 5173 with `/api` proxy), read `demo-credentials.local.txt` for the owner password, sign in at `/owner/login`, open a table's public link from **Tables & QR**, place an order, and settle it from **Orders** — the same path the E2E and browser-flow scripts automated.
