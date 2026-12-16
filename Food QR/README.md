# Food QR

**One restaurant. One QR code per table. One shared pipeline from order to payment.**

Food QR is a complete, single-restaurant ordering and operations system built from scratch as a JavaScript-only MERN portfolio project:

- **Public table-QR ordering** — a mobile-first page at `/q/<token>`. Guests order from their own phone with no account, app, OTP or personal details.
- **Owner console** — a React web app with Overview, Orders, Menu, Tables & QR, Daily Preparation, Sales & Best Sellers, Employees and Settings.
- **Employee app** — an Expo (React Native, Android-first) app for **CHEF** and **WAITER** logins with employee code + 6-digit PIN, live tickets, daily preparation controls, and Hindi (`hi-IN`) voice announcements.
- **One API** — Express 5 + Mongoose 9 on MongoDB, with optional Ably realtime, PDFKit receipts and sales reports, optional Cloudinary signed uploads, and integer-paise money.

It runs with **zero credentials**. In local development the API starts an **ephemeral embedded MongoDB replica set** and seeds a realistic demo restaurant automatically. Data resets whenever the API process restarts; set `MONGODB_URI` for durable data.

---

## Screenshots

All 37 images in [`docs/screenshots/`](docs/screenshots) were captured from the running app in headless Chromium (Chrome DevTools Protocol) at 1440×1000 desktop, 360×780 owner mobile, and 390×844 public ordering.

| Owner overview | Orders & selected-ticket settlement |
|---|---|
| ![Owner overview](docs/screenshots/03-overview-desktop.png) | ![Orders board](docs/screenshots/04-orders-desktop.png) |
| **Daily preparation** | **Sales & best sellers** |
| ![Daily preparation](docs/screenshots/09-preparation-desktop.png) | ![Sales](docs/screenshots/11-sales-desktop.png) |
| **Public table ordering (390 px)** | **Settled tickets & receipt prompt** |
| ![Public menu](docs/screenshots/26-public-menu-mobile.png) | ![Tickets settled](docs/screenshots/31-tickets-settled-dialog-desktop.png) |

More: order/settle dialog `05`, menu `06`–`07`, tables & QR `08`, adjust dialog `10`, employees `12`–`13`, settings `14`–`14b`; 360 px owner screens `15`–`25b`; public cart, cart sheet, confirmation and invalid QR `27`–`30`; real flow captures `31`–`33`.

---

## Quick start

Requirements: Node.js + npm (verified with Node 26.15.0 / npm 11.21.3). No database account is needed for a first run. The first API start downloads `mongod` for `mongodb-memory-server` (cached under `node_modules/.cache/`).

```bash
cd "Food QR"
npm install
npm run dev
```

`npm run dev` starts the API on `http://localhost:4000` and the Vite web app on `http://localhost:5173`; Vite proxies `/api` to the API, so the browser only talks to one origin.

| What | Where |
|---|---|
| Landing page | `http://localhost:5173/` |
| Owner sign in | `http://localhost:5173/owner/login` |
| Owner email | `owner@noorbagh.local` |
| Owner password | Generated on every demo seed and written to `demo-credentials.local.txt` in this folder (gitignored). **Read that file** — it changes on every API restart. |
| Demo chef | Employee code `CHEF01`, PIN `246810`, role **CHEF** (Imran Qureshi) |
| Demo waiters | `WAIT01` / PIN `135790` (Priya Nair), `WAIT02` / PIN `135791` (Rohit Verma), role **WAITER** |
| Table QR links | Owner → **Tables & QR**. Each public URL is `${APP_BASE_URL}/q/<token>` (default `http://localhost:5173/q/<token>`). |

### Demo data

- Restaurant **Noorbagh Kitchen** (owner Aarav Mehta, `owner@noorbagh.local`).
- 5 categories and 19 dishes with free-licensed dish photos (compressed WebP) in `apps/web/public/demo-food/`, credited in `apps/web/public/demo-food/DEMO-IMAGE-SOURCES.md`. *Laal Maas* and *Tandoori Mushroom* are deliberately never sold in the seeded history so the Sales page always shows zero-sale rows.
- 8 tables: Table 1–6, Terrace 1, Terrace 2.
- 3 employees: `CHEF01`, `WAIT01`, `WAIT02` (as above).
- 150 days of `DailySalesSummary` / `DailyItemSales` history before today.
- 8 current-day tickets created through the real transactional order pipeline: 3 settled (UPI, CASH, CARD) and 5 open across QR, waiter and owner sources, including a mid-kitchen ticket and a waiter ticket with one line cancelled before preparation.
- Today's daily-preparation rows start from each dish's standard quantity so reservations, overrides and sold-out states are visible immediately.

### Seeing the public ordering flow

1. Sign in as owner → **Tables & QR** → copy/open a table's public link (or scan the QR once you have a way to open it on a phone).
2. Add dishes, open **View order**, send the ticket. The ticket appears on the owner **Orders** board and in the employee app for that table on the current business day.
3. A settled ticket stays visible in green; selecting unpaid tickets of one table and pressing **Settle selected** opens the payment method dialog and then the optional receipt prompt.

---

## Scripts

Run from the `Food QR` folder.

| Command | What it does |
|---|---|
| `npm run dev` | API (`node --watch`) + Vite web together |
| `npm run dev:api` | API only (port 4000). Without `MONGODB_URI` it uses the embedded memory replica set and auto-seeds demo data. |
| `npm run dev:web` | Vite web only (port 5173, proxies `/api` → 4000) |
| `npm run dev:mobile` | Expo dev server for the employee app (copy `apps/mobile/.env.example` → `apps/mobile/.env` first) |
| `npm run seed:demo` | Seeds demo data into the persistent database named by `MONGODB_URI` (not needed locally; development auto-seeds) |
| `npm run create:owner` | Creates the single owner account in a persistent database from `OWNER_NAME`, `OWNER_EMAIL`, `OWNER_PASSWORD`, `RESTAURANT_NAME` (never prints the password) |
| `npm test` | API unit + integration tests, then web tests |
| `npm run test:api` | Vitest: API unit (34) + integration (51) |
| `npm run test:web` | Vitest + Testing Library + jsdom: web (72 tests, 9 files) |
| `npm run lint` | ESLint 9 flat config across web, API, API tests, mobile, scripts, `api/` |
| `npm run check:api` | `node --check` on the API server entry and Vercel function entry |
| `npm run build` | Production Vite build into `apps/web/dist` |
| `npm run build:mobile` | `expo export --platform android` into `apps/mobile/dist` |

> **Dependency note:** `apps/web/package.json` pins `react`/`react-dom` to exactly `19.3.0` and the root `package.json` repeats that pin in `overrides`. Keep both in place when installing so npm resolves a single React copy across the workspace.

---

## Using a persistent database (optional)

1. Copy `.env.example` → `.env` in this folder and fill in `MONGODB_URI`, `JWT_ACCESS_SECRET` (≥ 32 chars) and `COOKIE_SECRET` (≥ 32 chars). Optional: `OWNER_BOOTSTRAP_SECRET`, `ABLY_API_KEY`, Cloudinary credentials, `WEB_ORIGIN`, `APP_BASE_URL`.
2. Create the owner either with the one-time setup screen at `/owner/login` (shown only while no owner exists; set `OWNER_BOOTSTRAP_SECRET` on the server to require a secret in the form) or with `npm run create:owner`.
3. Optionally seed the demo restaurant with `npm run seed:demo`. A real `MONGODB_URI` is never auto-seeded. Demo seeding refuses to run when `NODE_ENV=production` unless `ALLOW_DEMO_SEED_IN_PRODUCTION=true`.
4. Production startup refuses to boot without a strong `JWT_ACCESS_SECRET`, `COOKIE_SECRET` and `MONGODB_URI`.

Table QR links are built from `APP_BASE_URL`; set it to the URL diners will open (for example `https://your-domain.vercel.app`).

---

## Mobile employee app

```bash
cp apps/mobile/.env.example apps/mobile/.env   # then edit EXPO_PUBLIC_API_URL
npm run dev:mobile
```

- Android emulator → `EXPO_PUBLIC_API_URL=http://10.0.2.2:4000`
- Physical phone on the same Wi-Fi → `http://<your-computer-LAN-IP>:4000`
- Deployed API → `https://<your-domain>` (no trailing slash, no `/api/v1` suffix)

Sign in with employee code + 6-digit PIN + selected role. The role from the database is authoritative; choosing the other role on the login screen fails like a wrong PIN.

- **CHEF** — live kitchen tickets (`NEW → PREPARING → READY`), daily preparation list, today-only prepared-quantity override and manual out-of-stock (when the owner leaves chef stock control enabled), new-order announcements.
- **WAITER** — tables and current-day tickets, manual order entry, quantity edit and line cancel only before preparation starts, `READY → SERVED`, new-order and Hindi cancellation announcements.

`npm run build:mobile` exports the Android JS bundle. It was **not** run on a physical device or emulator, and no EAS project or `eas.json` is configured.

---

## Workspace layout

```
Food QR/
├─ package.json               npm workspaces + root scripts; license MIT
├─ vercel.json                Vercel Hobby: static Vite build + Express function, same origin
├─ api/index.js               Vercel Node function entry (exports the Express app, no listen)
├─ .env.example               Server environment template
├─ eslint.config.js           ESLint 9 flat config
├─ apps/
│  ├─ api/                    Express 5 API (ESM, JavaScript)
│  │  ├─ src/
│  │  │  ├─ app.js            Express app: helmet/CSP, JSON limit, routes, lazy DB
│  │  │  ├─ server.js         Local server entry; demo auto-seed for the embedded DB
│  │  │  ├─ config/           env.js, db.js (Mongo + embedded replica set)
│  │  │  ├─ middleware/       auth (owner cookie/CSRF, staff bearer/role), validate, rate limits, errors
│  │  │  ├─ routes/           auth, owner, employee, public, realtime
│  │  │  ├─ services/         auth, billing, menu, order, overview, pdf, preparation, realtime,
│  │  │  │                    sales, settings, speech, staff, storage, table, token
│  │  │  ├─ models/           13 Mongoose models
│  │  │  ├─ validators/       Zod schemas (strict bodies)
│  │  │  ├─ utils/            money (paise), time (business day), crypto, sanitize (Hindi speech), errors
│  │  │  └─ demo/seed-demo.js Realistic demo seed
│  │  ├─ tests/               unit.spec.js, api.spec.js (Vitest + Supertest + mongodb-memory-server)
│  │  └─ vitest.config.js
│  ├─ web/                    Vite + React 19 + Tailwind v4 owner console & public ordering
│  │  ├─ public/demo-food/    19 free-licensed dish photos (WebP) + sources
│  │  └─ src/
│  │     ├─ app/App.jsx       Routes: landing, /owner/*, /q/:token
│  │     ├─ pages/            LandingPage, owner/* (8 pages + login), public/PublicOrderPage
│  │     ├─ components/       ui.jsx, domain.jsx, toast.jsx, layout/OwnerShell.jsx
│  │     ├─ hooks/            useOwnerRealtime, useVoiceQueue, useOnline
│  │     ├─ lib/              api.js (fetch + CSRF), format.js, speech.js, upload.js
│  │     └─ styles/index.css  Tailwind v4 theme
│  └─ mobile/                 Expo employee app (Android-first)
│     ├─ App.js               Auth/token state + role-based navigation
│     └─ src/                 api, storage (expo-secure-store), realtime, speech (expo-speech),
│                             screens (Login, Chef, Waiter), components, theme
├─ scripts/                   seed-demo.js, create-owner.js
└─ docs/                      PRODUCT-SPEC, ARCHITECTURE, DATABASE-MODEL, API, SECURITY,
                              DEPLOYMENT-FREE, TEST-PLAN, KNOWN-LIMITATIONS, screenshots/
```

---

## Documentation

- [Product specification](docs/PRODUCT-SPEC.md) — users, scope, owner/public/employee behaviour, business rules.
- [Architecture](docs/ARCHITECTURE.md) — layers, auth realms, order pipeline, realtime, PDFs, money, mobile.
- [Database model](docs/DATABASE-MODEL.md) — the 13 collections, indexes, embedded snapshots and aggregates.
- [API reference](docs/API.md) — every route, validation, response shapes, error codes.
- [Security](docs/SECURITY.md) — controls, trust boundaries, findings and test coverage.
- [Free deployment guide](docs/DEPLOYMENT-FREE.md) — Vercel Hobby + Atlas M0 + Ably Free + Cloudinary Free + Expo, step by step.
- [Test plan & results](docs/TEST-PLAN.md) — what was run and exactly what passed.
- [Known limitations](docs/KNOWN-LIMITATIONS.md) — deliberate scope limits and technical caveats.

---

## Verification summary

Run on 16 December 2026 on Windows (Node 26.15.0, npm 11.21.3):

| Check | Result |
|---|---|
| API tests (`npm run test:api`) | **85 / 85** passed (34 unit + 51 integration) |
| Web tests (`npm run test:web`) | **72 / 72** passed (9 files) |
| Real-stack E2E script (70+ checks against the live API through the Vite proxy) | **71 / 71** passed |
| Interactive browser flow (headless Chromium, real login form → select ticket → settle → receipt PDF download → sales period → sign out) | **9 / 9** passed |
| Desktop visual QA (1440×1000, 14 steps) | 15 screenshots, no horizontal overflow, no unexpected console errors |
| Mobile visual QA (360×780 owner, 390×844 public, 16 steps) | 16 screenshots, zero horizontal overflow; only expected 401/404 console entries |
| Lint (`npm run lint`) | 0 errors, 0 warnings |
| API syntax check (`npm run check:api`) | passed |
| Web production build (`npm run build`) | passed; JS 1,185.29 kB (339.67 kB gzip), CSS 68.25 kB (13.17 kB gzip); chunk-size warning only |
| Mobile Android export (`npm run build:mobile`) | passed; 853 modules, 2.5 MB Hermes bundle |

**Not verified here:** live Ably connections (no credentials), live Cloudinary uploads (no credentials), Vercel/Atlas deployment (nothing was created, pushed or configured remotely), Expo app on an emulator or physical device, EAS build. The E2E/browser/visual QA scripts ran ad hoc outside the repository and are not shipped.

---

## License

[MIT](LICENSE) © 2026 Food QR contributors.

Food QR is an independent implementation. The original AGPL-3.0 workspace project at the repository root was consulted only at the level of workflow and product concepts; no source files, components, CSS, images, branding, text or implementation blocks were copied from it, and that project was left untouched.
