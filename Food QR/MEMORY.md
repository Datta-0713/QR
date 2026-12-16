# Food QR — MEMORY

> Working notes for future sessions: what exists, what was decided, what was verified, and what to watch out for. Product/technical reference lives in [docs/](docs/PRODUCT-SPEC.md).

## Current state (16 Dec 2026)

Food QR is **feature-complete in the repository** and verified locally. It is an independent, JavaScript-only MERN build inside `D:\restaurant QR\Food QR`, leaving the AGPL-3.0 Next.js project at `D:\restaurant QR` untouched.

| Piece | State |
|---|---|
| `apps/api` — Express 5 + Mongoose 9 API | Complete: auth (owner cookie+CSRF, staff bearer), owner, employee, public QR ordering, realtime tokens, PDFs, Cloudinary signing, Zod validation, rate limits, error handling. |
| `apps/web` — Vite + React 19 + Tailwind v4 | Complete: landing, owner login/first-run setup, 8 owner pages, `/q/:token` public ordering, responsive to 360 px. |
| `apps/mobile` — Expo (Android-first) | Complete source: login, CHEF screen (kitchen + prep controls), WAITER screen (tables, manual order, edit/cancel, serve), SecureStore, expo-speech Hindi, Ably realtime. |
| `scripts/`, `api/index.js`, `vercel.json` | Demo seed, create-owner CLI, dish-art generator; Vercel function entry and config. |
| Docs | README, LICENSE (MIT), PRODUCT-SPEC, ARCHITECTURE, DATABASE-MODEL, API, SECURITY, DEPLOYMENT-FREE, TEST-PLAN, KNOWN-LIMITATIONS, 37 screenshots. |
| Tests | API 85/85, web 72/72, lint 0/0, check:api pass, web build pass, mobile export pass. |
| External services | **None configured or live-tested.** Ably, Cloudinary, Vercel, Atlas, EAS are all unconfigured; demo fallbacks are active. |
| Git | No commit was made in `Food QR`; the parent repo shows only `?? "Food QR/"`. |

## Architecture at a glance

- **Monorepo:** npm workspaces `apps/web`, `apps/api`, `apps/mobile`; all ESM JavaScript/JSX (no TypeScript). Root has `overrides: { react: "19.3.0", "react-dom": "19.3.0" }` and `apps/web/package.json` pins both to exactly `19.3.0`.
- **Layering:** route (thin, middleware + validate) → service (all logic, transactions, serializers, PDFs, realtime) → Mongoose model. `app.js` exports the app; only `server.js` calls `listen()`.
- **Database:** 13 collections — `Owner`, `RestaurantSettings`, `Staff`, `Table` (model `Table`, var `DiningTable`), `MenuCategory`, `MenuItem`, `DailyPreparation`, `Order`, `OrderAuditEvent`, `PreparationAuditEvent`, `DailySalesSummary`, `DailyItemSales`, `Counter`. See [docs/DATABASE-MODEL.md](docs/DATABASE-MODEL.md).
- **Local DB:** without `MONGODB_URI`, `config/db.js` starts a `MongoMemoryReplSet` (transactions work); `server.js` auto-seeds when `!mongodbUri && !prod && !test && DISABLE_DEMO_SEED !== '1'`. Real `MONGODB_URI` is never auto-seeded.
- **Prod validation:** `validateProductionSecrets()` requires `JWT_ACCESS_SECRET` (≥ 32), `COOKIE_SECRET` (≥ 32), `MONGODB_URI` when `NODE_ENV=production`.

## Key decisions and invariants (do not regress)

1. **Single React copy.** Keep the `overrides` in root `package.json` and the exact pins in `apps/web/package.json`. A nested second React copy breaks hooks. Never reinstall without them.
2. **Money in integer paise, tax in bps**, round-half-up; `taxSnapshot` is frozen per order. GST is effective only when `tax.enabled && tax.gstRegistered`; receipt title `TAX INVOICE` only then, otherwise `RECEIPT`.
3. **Business date is server-side** from `timezone` (default `Asia/Kolkata`) + `businessDayStartTime` (default `00:00`); no cron — preparation rows upsert lazily per business date with standard defaults.
4. **One order pipeline** for `QR_CUSTOMER`, `WAITER_MANUAL`, `OWNER_MANUAL`; each checkout is an independent ticket; `FQ-YYMMDD-NNNN` from `Counter` inside the transaction.
5. **Preparation reservations are in base units** (`Σ quantity × consumptionAmount`), atomic with conditional update (`manualOutOfStock: false`, `remainingQuantity ≥ need`); order creation updates `updatedBy` only, never `adjustedBy`/`adjustedAt` (those belong to real preparation adjustments).
6. **Waiter edits/cancel only while** current day, `UNPAID`, line `NEW`; release stock once; audit `OrderAuditEvent`; removal speech to owner+chef channels, waiter channel silent.
7. **Kitchen transitions:** CHEF `NEW→PREPARING→READY`; WAITER `READY→SERVED`; anything else `409 INVALID_STATE_TRANSITION`.
8. **Settlement:** explicit selected order IDs of one table; all-unpaid flip atomically; all-already-paid replay returns `alreadyPaid: true` with the selected orders' total and writes no aggregates/events; mixed → `409 ORDER_NOT_UNPAID`. Aggregates updated only at settlement.
9. **Employee payloads never carry money/payment/tax** — enforced by serializers and strip helpers server-side, scanned in the E2E script, unit-tested.
10. **Owner CSRF:** `fq_owner_session` HttpOnly + `fq_csrf` readable = `<jti>.<HMAC-SHA256(COOKIE_SECRET,"csrf:<jti>")>`; non-GET owner routes require `X-CSRF-Token`; Origin checked when present. CSRF cookie is refreshed on every authenticated owner request.
11. **QR tokens:** 24 random bytes; hash lookup; AES-256-GCM copy encrypted with key derived from `COOKIE_SECRET`; URL `${APP_BASE_URL}/q/<token>`.
12. **Realtime:** Ably optional; channels `fq:<settingsId>:<owner|chef|waiter>`; token request subscribe-only, 1 h TTL; owner console polls every 7 s when Ably is unavailable.
13. **Mongoose 9:** use `returnDocument: 'after'`, not `new: true`.
14. **Demo seed** regenerates `demo-credentials.local.txt` (gitignored, mode 0600) on every API boot and refuses production unless `ALLOW_DEMO_SEED_IN_PRODUCTION=true`.
15. `src/app/App.jsx` default-exports `App` (root style); everything else uses named exports.

## Demo data (local)

- Restaurant **Noorbagh Kitchen**, owner **Aarav Mehta**, login `owner@noorbagh.local`; password read from `demo-credentials.local.txt` (changes on each API restart).
- Staff: `CHEF01` / PIN `246810` (Imran Qureshi); `WAIT01` / PIN `135790` (Priya Nair); `WAIT02` / PIN `135791` (Rohit Verma).
- 5 categories, 19 dishes with free-licensed WebP dish photos in `apps/web/public/demo-food/`; Laal Maas and Tandoori Mushroom are never sold in seeded history (so zero-sale rows appear on Sales); 8 tables; 150 days of sales aggregates; 8 current-day tickets (3 paid, 5 open incl. mid-kitchen Table 2, cancelled-line Table 3, owner manual Table 6, waiter Terrace 1).

## Commands (run from `Food QR`)

```
npm run dev            # API (4000, embedded DB + seed) + Vite (5173, proxies /api)
npm run dev:api | dev:web | dev:mobile
npm test | test:api | test:web
npm run lint           # eslint flat config across web/api/tests/mobile/scripts/api
npm run check:api      # node --check server.js + api/index.js
npm run build          # Vite → apps/web/dist
npm run build:mobile   # expo export --platform android → apps/mobile/dist
npm run seed:demo      # persistent DB only (needs MONGODB_URI)
npm run create:owner   # persistent DB only; OWNER_* env vars
```

## Verified results (16 Dec 2026)

- API tests 85/85 (34 unit + 51 integration); web tests 72/72 (9 files).
- Real-stack E2E script 71/71 checks against the API through the Vite proxy; interactive browser flow 9/9 steps including a real receipt PDF download. Both scripts lived in the temp folder outside the repo (`<TMP>/fq`) and are not shipped.
- Desktop visual QA 1440×1000: 15 screenshots, no overflow; mobile visual QA 360×780 / 390×844: 16 steps, zero overflow. Captured with headless Chromium over CDP (the in-app browser tool was unavailable), not a headed browser.
- Lint 0 errors / 0 warnings; `check:api` passed; web build passed (chunk-size warning only: JS 1,185.29 kB / 339.67 kB gzip); Android export passed (853 modules, 2.5 MB Hermes bundle).
- **Not verified:** live Ably and Cloudinary, Vercel/Atlas deployment, Expo on emulator/device, EAS build, speech audio, PDF visual layout, `npm audit`.

## Environment / tooling pitfalls

- On Windows PowerShell, UTF-8 output is mangled in the console; redirect tool output to a file (`Out-File -Encoding utf8`) and strip the BOM (`replace(/^\uFEFF/,'')`) and ANSI codes before parsing. Inline `node -e` with regex/arrows/quotes can trip the shell scanner — write a small `.mjs` script in the temp folder instead.
- Temp/QA scripts and logs live in `C:\Users\DELL\AppData\Local\AppCloner\profiles\9f412e4385a4\Temp\opencode\fq` (not in the workspace; Tailwind v4 scans workspace files, so keep scratch HTML/files out of the project).
- Local API restart resets the embedded DB and regenerates the owner password; wait ~20–24 s (mongod boot + seed) and poll `/api/v1/health` before scripting logins.
- Port 5173 may be taken by other projects; Vite was run on 5174 with `WEB_ORIGIN`/`APP_BASE_URL` set to `http://localhost:5174` for QA.

## Pending / next steps

- Optional: configure Ably/Cloudinary on a real deployment and verify those paths (including CSP `connect-src` for Ably hosts).
- Optional: run the Expo app on an Android emulator/device; add `eas.json` when an EAS account is available.
- Optional: create a git commit in `Food QR` (none made) and deploy per [docs/DEPLOYMENT-FREE.md](docs/DEPLOYMENT-FREE.md).
- If product scope expands: add old-order browsing, void/refund, discounts, or multi-owner recovery — none exist today by design.
