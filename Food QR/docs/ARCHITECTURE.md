# Food QR — Architecture

> How the three clients, the API, MongoDB and the optional services fit together. Product rules are in [PRODUCT-SPEC.md](PRODUCT-SPEC.md); the data model is in [DATABASE-MODEL.md](DATABASE-MODEL.md).

## 1. System at a glance

```
                    ┌──────────────────────────────┐
                    │  apps/web  (Vite + React 19) │
                    │  owner console + /q/:token   │
                    └──────────────┬───────────────┘
                                   │ same-origin HTTPS /api/v1 (cookie + CSRF header)
                    ┌──────────────▼───────────────┐
                    │  apps/api  (Express 5, ESM)  │
                    │  routes → middleware →       │
                    │  services → Mongoose models  │
                    └───┬──────────┬───────────┬───┘
      bearer JWT        │          │           │  HTTPS
┌─────────────────────┐ │   ┌──────▼───────┐   │   ┌────────────────────────┐
│ apps/mobile (Expo)  ├─┘   │  MongoDB     │   └───┤ Ably Rest (publish +   │
│ CHEF / WAITER app   │     │  replica set │       │ scoped token requests) │
└─────────────────────┘     └──────────────┘       └───────────┬────────────┘
                                                                │ subscribe
                                        web owner console & mobile app (by role channel)
Optional: Cloudinary signed uploads (browser/mobile upload directly after server signature)
```

- **One deployment, one origin.** In production `apps/web/dist` is served statically and the Express app runs as a Vercel Node function at `/api` (rewrites in `vercel.json`). The browser only talks to its own origin, so session cookies are first-party and no CORS layer is needed.
- **Three clients, one API contract.** The owner console, public page and mobile app all call `/api/v1`. The mobile app is the only cross-origin caller (native networking, bearer token); the web app calls the API through the same origin (Vite proxy in dev, Vercel rewrites in production).
- **MongoDB is the source of truth.** Ably is a notification transport only: after a commit the API publishes role-scoped events, and clients react by refetching or speaking an announcement. If a publish fails or Ably is not configured, the commit still stands and the UI stays coherent (owner polling fallback, manual refresh, refetch on focus).

## 2. Monorepo layout

A root npm workspace with three packages and shared scripts:

| Package | Path | Runtime | Purpose |
|---|---|---|---|
| `@food-qr/api` | `apps/api` | Node.js (ESM, JavaScript) | Express API, services, Mongoose models, tests |
| `@food-qr/web` | `apps/web` | Browser | Vite + React owner console and public ordering page |
| `@food-qr/mobile` | `apps/mobile` | Expo / React Native (Android-first) | CHEF and WAITER app |
| root | `.` | Node | scripts, `vercel.json`, `eslint.config.js`, `api/index.js` |

There is **no TypeScript, no Next.js, no Prisma, no SQL and no third-party auth provider**. Everything is JavaScript/JSX (`.js`/`.jsx`), with Zod at every input boundary and JSDoc-free plain code. React is pinned to one exact version (`19.3.0`) in `apps/web` with a root `overrides` entry so the workspace resolves a single copy.

## 3. API architecture

### 3.1 Layers

```
HTTP request
  → app.js middleware      helmet/CSP, cookie-parser, JSON 128kb limit, trust proxy, /api/v1/health, lazy DB connect
  → route (routes/*.js)   thin: middleware chain (auth, CSRF, role, validate) + call one service
  → service (services/*)  all business logic, transactions, orchestration, serializers, PDFs, realtime
  → model (models/*.js)   Mongoose schemas, indexes, one derived helper (Order.derivedKitchenStatus)
  → MongoDB
```

Rules held throughout:

- Routes do not contain business logic or write queries beyond small existence lookups where needed for a clean error (`owner.routes.js` checks the active table before manual order; `owner.routes.js` checks GSTIN rules before settings update).
- Decorators/serializers live in services (`serializeOwnerOrder`, `serializeEmployeeOrder`, `serializeGuestConfirmation`, `serializePrepItem`, `serializeOwnerTable`, `stripMoneyFrom*`, `serializeSettings`, `serializeOwner`, `serializeStaff`) so a field cannot leak by forgetting to hide it in a route.
- Input validation is a middleware (`validate({ body, params, query })`) that replaces `req.validated` with Zod-parsed data and returns `400 VALIDATION_ERROR` with issue details on failure. Bodies that change state are `.strict()` — unknown keys are rejected.
- Async errors flow through `asyncHandler` into one `errorHandler` that maps `HttpError`, Mongoose validation/cast errors, duplicate keys, oversized/invalid JSON and unknown errors to a consistent `{ error: { code, message, details? } }` shape. Unknown errors include a `debug` message only outside production/test.

### 3.2 Route groups

| Prefix | Realm | Auth | Notes |
|---|---|---|---|
| `/api/v1/auth` | auth | public + owner cookie + staff bearer (per route) | owner status/setup/login/logout/me/password; employee login/logout/me |
| `/api/v1/owner` | owner console | `requireOwner` + `requireOwnerCsrf` on the whole router | settings, overview, tables/QR, menu/categories, uploads, daily preparation, orders, settlement, receipts, sales, staff |
| `/api/v1/employee` | employee app | `requireStaff` on the whole router + `requireRole` per route | tables, waiter menu, today's tickets, manual order, line edit/cancel, line status, chef prep board/update |
| `/api/v1/public` | public page | none; QR token identifies the table | menu, availability, order creation |
| `/api/v1/realtime` | realtime token | owner cookie **or** staff bearer (`resolveRealtimeActor`) | Ably token request scoped to the caller's single role channel |
| `/api/v1/health` | ops | none | liveness + database state |
| `/api/*` unmatched | — | — | JSON `404 ROUTE_NOT_FOUND` |

The Vercel function sets no session or route state; `app.js` exports the app and `src/server.js` is the only place that calls `listen()`.

### 3.3 Database connection

`apps/api/src/config/db.js` owns a single cached connection promise:

- With `MONGODB_URI`, Mongoose connects to that database (Atlas or any MongoDB replica set — transactions require a replica set, which Atlas provides).
- Without `MONGODB_URI` in development/test, `mongodb-memory-server` starts an **ephemeral single-node replica set** (`MongoMemoryReplSet`, wiredTiger) on a random local port, with database `foodqr`, so transactions behave exactly as on Atlas. It is stopped on disconnect and data is lost when the process exits.
- In production a missing `MONGODB_URI` throws; `validateProductionSecrets()` also refuses to start with weak/missing secrets.
- For serverless, `ensureDatabase()` runs lazily before `/api` routes so a cold function connects once per instance and reuses the connection while warm.

### 3.4 Configuration and feature flags

`config/env.js` loads `.env` from the project root (plus the process environment) and exposes typed values:

| Variable | Default / behaviour |
|---|---|
| `NODE_ENV` | `development`; `production` enables secure cookies, strict secret validation, no debug errors, no demo seed |
| `PORT` | `4000` (local server only) |
| `MONGODB_URI` | blank → embedded memory replica set in dev/test; required in production |
| `WEB_ORIGIN` | `http://localhost:5173`; used for CSP `connect-src` and CSRF Origin allowlist |
| `APP_BASE_URL` | falls back to `WEB_ORIGIN`; base of table QR links |
| `JWT_ACCESS_SECRET` | dev fallback secret; production requires ≥ 32 chars |
| `COOKIE_SECRET` | dev fallback secret; production requires ≥ 32 chars; HMAC key for CSRF tokens |
| `OWNER_BOOTSTRAP_SECRET` | optional extra gate for first-run setup; constant-time compared |
| `ABLY_API_KEY` | optional; presence enables realtime publishing and token requests |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | optional; all three required to enable uploads |
| `LOG_LEVEL` | `info` (`silent` in tests) |

`features = { ably, cloudinary }` is derived from presence of credentials and surfaced to the UI (Settings page, realtime status) so the app never pretends an unconfigured service is live.

## 4. Trust boundaries and authentication

There are three independent identities, all re-validated against the database on every request.

### 4.1 Owner (cookie session)

- Login verifies email + password with bcrypt (cost 12); failures increment a persisted counter; 8 failures lock the account for 15 minutes (`423 ACCOUNT_LOCKED`). Non-existent emails still run a bcrypt compare against a dummy hash to reduce timing leaks.
- On success the API signs an HS256 JWT (`iss: food-qr`, `aud: food-qr-owner`, 8 h, `jti` random, `sub` owner id, `tv` token version, `typ: owner`, `role: OWNER`) and sets:
  - `fq_owner_session` — HttpOnly, SameSite=Lax, Secure in production, path `/`, 8 h.
  - `fq_csrf` — **readable** by the same-origin app, SameSite=Lax, Secure in production; value is `<jti>.<HMAC-SHA256(COOKIE_SECRET, "csrf:<jti>")>`.
- `requireOwner` re-reads the owner row on every request and rejects if missing, inactive, or `tokenVersion` differs from the token's `tv` (password change bumps it). It refreshes the CSRF cookie each time.
- `requireOwnerCsrf` runs on the whole owner router: safe methods pass; all other methods must carry `X-CSRF-Token` equal (constant-time) to the HMAC for the session's `jti`. When an `Origin` header is present it must match the request host or `WEB_ORIGIN`.
- Logout clears both cookies. Changing the password bumps `tokenVersion` (invalidating all sessions) and issues a new session to the current browser.

### 4.2 Employee (bearer session)

- Login verifies employee code (uppercased), 6-digit PIN with bcrypt (cost 10) and the **selected role against the database row**. A missing code, wrong PIN or wrong role produces the same generic 401; a wrong role for an existing employee increments the failure counter. 5 failures lock the employee for 15 minutes (`423`). Inactive after correct credentials → `403 ACCOUNT_DISABLED`.
- Success returns `{ token, staff, expiresInSeconds: 43200 }`: HS256 JWT (`aud: food-qr-staff`, 12 h, `sub`, `role`, `tv`, `typ: staff`).
- `requireStaff` re-reads the staff row on every request and rejects if missing/inactive, token version mismatch, or role mismatch. `req.staff` is built from the **database row**, never from token claims or the request body. `requireRole('CHEF')` / `requireRole('WAITER')` enforce per-route role.
- Deactivation, role change and PIN reset bump `tokenVersion`. Logout is stateless (client discards the token).

### 4.3 Guest (no credential)

- There is no guest account, cookie or session. A guest's only capability is the table QR token in the URL: `GET /public/qr/:token/menu`, `/availability`, `POST /orders`. The token resolves an **active** table; it does not grant access to any other table's data or to any owner/employee route.
- Guest order payloads are strict and contain only `idempotencyKey`, line `menuItemId`/`variantId`/`quantity`/`note`, and an order `note`. Prices come from the database; `actorType` is always `GUEST`, `source` always `QR_CUSTOMER`.

### 4.4 Realtime token

`POST /realtime/token` resolves the caller from either a staff bearer token (no cookie fallback mixing) or an owner cookie, determines the role (`OWNER`/`CHEF`/`WAITER`) from the verified identity, and asks Ably for a token request with:

- `clientId`: `<role lowercase>:<actor id>`
- `capability`: `subscribe` on **one** server-computed channel `fq:<settingsId>:<owner|chef|waiter>`
- `ttl`: 1 hour

The client cannot choose a channel or capability. When Ably is not configured the endpoint returns `{ configured: false, tokenRequest: null, channel }`.

## 5. Key request flows

### 5.1 Place an order (QR, waiter, owner — one pipeline)

`createOrder({ table, settings, source, actor, idempotencyKey, items, note })`:

1. Validate the key, non-empty items (≤ 60 lines), quantities (1–99, combined ≤ 99 per dish+variant), and ObjectIds.
2. **Idempotency check:** if an order with this key exists and belongs to the same table, return it with `reused: true` (HTTP 200). If it belongs to a different table, throw `409 IDEMPOTENCY_KEY_REUSED`.
3. Resolve the business date from settings + server time; ensure today's preparation rows exist for the active dishes (lazy upsert from standard quantities).
4. Load active dishes, categories and variants; build priced lines with the frozen `taxSnapshot` (`computeLineFinancials`, `sumOrderTotals`); reject inactive/unavailable variants (`ITEM_UNAVAILABLE`).
5. **Transaction:**
   - For each dish needing tracked stock: aggregate `need = Σ quantity × consumptionAmount`; `DailyPreparation.findOneAndUpdate({ businessDate, menuItem, manualOutOfStock: false, remainingQuantity: { $gte: need } }, { $inc: { reservedQuantity: need, remainingQuantity: -need } })`. If any fails, abort the transaction and return `409 ITEM_UNAVAILABLE` with details (no order, no partial reservation). Reservations do not touch `adjustedBy`.
   - Increment the per-business-date `Counter` and format `FQ-YYMMDD-NNNN`.
   - Insert the `Order` (lines, totals, tax snapshot, `UNPAID`, `NEW`, table label snapshot, source, creator) and an `ORDER_CREATED` audit event.
6. After commit, publish role-scoped realtime events: `order:created` (owner gets totals/payment + announcement; chef gets announcement; waiter gets the queue update silently). The new-order Hindi speech text is built server-side.
7. Return the order; the route picks the right serializer (`serializeGuestConfirmation` for public, `serializeEmployeeOrder` for staff, `serializeOwnerOrder` for owner).

### 5.2 Waiter edit / cancel before kitchen starts

`editLineQuantity({ orderId, lineId, newQuantity, reason, staff, settings })`:

- Inside a transaction: load the order; enforce current business day, `UNPAID`, line exists, not already cancelled, line state `NEW` (`KITCHEN_STARTED` otherwise).
- `newQuantity === 0` → cancel; otherwise update quantity.
- Compute the base-unit delta: `(oldQty - newQty) × consumptionAmount`. If positive, `$inc` the prep row's `remainingQuantity` by that amount and `reservedQuantity` by the negative (release once). If negative, conditionally reserve more (refuse `ITEM_UNAVAILABLE` if insufficient).
- Update the line (quantity 0 + `cancelledAt` + `cancellation` summary for cancellation), recompute order totals from active lines using the **frozen** tax snapshot, write an `OrderAuditEvent` (`ITEM_QTY_CHANGED` or `ITEM_CANCELLED` with original/removed/remaining, staff, time, reason), save.
- After commit, publish realtime events only if something changed. A cancellation (`order:item-cancelled`) or a quantity change with a removed quantity (`order:item-updated`) carries the Hindi removal announcement and `eventId` on the owner and chef channels; the waiter channel gets the same event with `announcement: null`.

### 5.3 Kitchen line status

`updateLineStatus({ orderId, lineId, newState, staff, settings })`:

- Transaction: load current-day order, find line, reject cancelled lines, enforce transition table by role:
  - CHEF: `NEW → PREPARING`, `PREPARING → READY`
  - WAITER: `READY → SERVED`
  - anything else `409 INVALID_STATE_TRANSITION`.
- Set `state` and `statusChangedAt`, write `ITEM_STATUS_CHANGED` audit event, save.
- After commit, publish role-scoped events: `order:status-updated` (to `PREPARING` or `READY`) and `order:served` (to `SERVED`) go to all three channels with no money fields. The `READY` event carries the `ORDER_READY` Hindi announcement on the waiter channel only; `PREPARING` and `SERVED` carry no announcement.

### 5.4 Settle selected tickets

`settleSelectedOrders({ tableId, orderIds, paymentMethod, owner, settings })`:

- Validate ids, table id, payment method.
- **Transaction:**
  - Load all selected orders; verify each exists, belongs to `tableId`, and is on the current business day. Any violation throws before writes.
  - If every selected order is already `PAID` (idempotent replay), return `{ orders, alreadyPaid: true, totalPaise: <sum of selected orders' totals> }` without writing aggregates or publishing events. If only some are paid, throw `409 ORDER_NOT_UNPAID` before any change.
  - Otherwise flip all selected orders together with one conditional `updateMany({ _id: { $in: ids }, table: tableId, businessDate, paymentStatus: 'UNPAID' }, { $set: { paymentStatus: 'PAID', paymentMethod, paidAt, paidBy } })`. If `modifiedCount !== ids.length`, throw `409 ORDER_CHANGED` so the transaction aborts.
  - Increment `DailySalesSummary` for the business date (collected, paid count, tax, discounts, per-method total), upsert/increment `DailyItemSales` per active line's item key (menu item id string) with units and sales value, and insert an `ORDER_PAID` audit event per order.
  - Return `{ orders, alreadyPaid: false, totalPaise }`.
- After commit, publish `order:paid` events to the **owner channel only** (they include `totalPaise` and `paymentMethod`; staff channels never carry money).

### 5.5 Daily preparation

- `ensureDailyPreparation(businessDate, items)` bulk-upserts rows with `$setOnInsert` from `standardDailyPreparedQuantity`. Called on reads of the board, overview and on order creation.
- `listDailyPreparation(settings)` loads active dishes + today's rows (creating missing ones), computes `dishAvailability`/`variantAvailability` from remaining quantities and consumption, and returns the board. It never reads or writes a schedule.
- `updateDailyPreparation({ actorType, actorId, actorName, menuItemId, preparedQuantity, manualOutOfStock, reason, settings })`:
  - Load active dish; resolve business date; ensure the row exists.
  - Inside a transaction: if `preparedQuantity` is provided and differs, reject values below `reservedQuantity`; set prepared and recompute `remainingQuantity = prepared - reserved`; set `adjustedBy`/`adjustedAt`/`updatedBy`. If `manualOutOfStock` changes, set it with the reason. Conditional update guards concurrent changes (`CONCURRENT_UPDATE`); identical values are a no-op (`changed: false`, no audit, no events).
  - Write `PreparationAuditEvent` rows for each actual change, then publish role events after commit: owner and chef get stock numbers; waiter gets only an availability event (`dish:availability-updated`).
- Settings changes to `allowChefStockControl` are enforced in the employee route (`403` when disabled).

## 6. Business date, time and money utilities

- `utils/time.js` computes the business date for an instant in an IANA timezone with a cutover time (`businessDateOf`), the UTC instant range for a business date (`businessDayRange`), date-string arithmetic (`addDays`), and timezone-aware formatting (`formatInTimeZone`). Everything is server-side using `Intl`; no client clock is trusted for business logic.
- `utils/money.js` converts user rupee strings to integer paise (`rupeesToPaise`), formats paise for display (`formatPaise`, Indian digit grouping), converts percent ↔ basis points, and does `divRoundHalfUp` integer rounding. Persisted values are integers only.
- `services/billing.service.js` is pure: effective tax gating, tax snapshot building, per-line financial maths for inclusive/exclusive tax, stored-line recomputation, totals summing (discounts stay 0), receipt title (`TAX INVOICE` vs `RECEIPT`), GSTIN validation, CGST/SGST split for display.

## 7. Sales reporting architecture

Settlement writes immutable per-day aggregates; reporting reads only those aggregates (never re-derives from orders), so the Sales page, Top 3 / Lowest 3, overview "collected today", PDF and tests all agree:

- `DailySalesSummary`: one document per `businessDate` (unique) with collected, paid count, tax, discounts and per-method totals.
- `DailyItemSales`: one document per `businessDate + itemKey` with units and sales value, plus the latest item name snapshot.
- `getSalesReport(settings, { period, from, to })` resolves the period to a business-date range in the restaurant's timezone, sums summaries and item docs, adds active dishes with zero sales (when there is at least one sale in the range), computes unit-share per item (`round(qty / totalUnits × 10000) / 100`), sorts Top 3 (sold, by units desc, sales desc, name) and Lowest 3 (all items, by units asc, sales asc, name).
- `generateSalesReportPdf` renders the same report object; `generateReceiptPdf` renders one paid order using its stored snapshot.

## 8. Realtime architecture

- **Server:** `services/realtime.service.js` lazily creates an `Ably.Rest` client when `ABLY_API_KEY` is configured. `publishRoleEvents(settings, { OWNER, CHEF, WAITER })` publishes each event to `fq:<settingsId>:<role>` after the database commit. Failures are logged and swallowed — realtime is best-effort and never the source of truth.
- **Channels:** derived from the singleton settings `_id` and a normalized role (`owner`, `chef`, `waiter`). Clients cannot publish; their tokens have `subscribe` capability on exactly one channel.
- **Event families** (each event has `type`, `eventId`, `at`, order/table identity and a role-appropriate payload; chef and waiter variants contain no money or payment fields):
  - `order:created` — owner (with totals/payment status and `announcement`), chef (with `announcement`), waiter (queue update, no announcement).
  - `order:item-cancelled` / `order:item-updated` — owner and chef get the event with a removal `announcement` when quantity was removed; waiter gets it silently.
  - `order:status-updated` — `PREPARING` or `READY`; all three channels; the `READY` event carries an `ORDER_READY` announcement on the waiter channel only.
  - `order:served` — `SERVED`; all three channels, no announcement.
  - `order:paid` — owner channel only; includes `totalPaise` and `paymentMethod` (so money stays off staff channels).
  - `daily-preparation:updated` (owner/chef with prepared, reserved, remaining and availability numbers) and `dish:availability-updated` (waiter with availability only).
- **Clients:**
  - Web owner (`hooks/useOwnerRealtime.js`): requests `/realtime/token`; if configured, connects with Ably using `authCallback` that fetches a fresh token request on each renewal; any event invalidates the `['owner']` React Query cache so active queries refetch. If not configured or the connection drops (and after a retry), it starts a 7-second polling safety net and exposes status (`connecting` / `realtime` / `polling`). It also refetches on window focus, `online`, and visibility change.
  - Mobile (`src/realtime.js`): same token endpoint; subscribes to its role channel; refreshes tickets/prep on events and enqueues speech from `announcement` with `eventId` dedupe.
  - Speech queues (`web/src/lib/speech.js`, `apps/mobile/src/speech.js`): pure queue factory with a bounded remembered-`eventId` set so reconnects/replays never repeat an announcement; optional announcements toggle; failures ignored.
- **Anonymous access:** none. Every subscriber authenticates as owner or staff first.

## 9. Files, PDFs and storage

- **PDFs (PDFKit, A4):** `services/pdf.service.js` builds buffers with the built-in Helvetica fonts, which are WinAnsi-encoded. The renderer transliterates `₹` to `Rs.` and strips unsupported glyphs, so PDFs print cleanly without bundling fonts. Receipts show the restaurant header, `TAX INVOICE`/`RECEIPT` title, ticket number, table, time, lines, tax breakdown when effective, totals, payment method and a non-GST note when not registered. Sales PDFs render the selected period header, totals, payment mix, daily rows, item share table, Top 3 and Lowest 3. Both are streamed with `Cache-Control: no-store`, `Content-Type: application/pdf` and `Content-Disposition: attachment` filenames.
- **Uploads (Cloudinary):** `services/storage.service.js` never accepts an upload directly. The signed-in owner calls `POST /owner/uploads/sign` with a purpose (`menu` or `branding`); the server computes folder `food-qr/<purpose>` and a signature with the API secret, returning only cloud name, API key, timestamp, folder, signature, upload URL and allowed formats (jpg/jpeg/png/webp, ≤ 5 MB). The browser/mobile then uploads directly to Cloudinary and saves the returned HTTPS URL. Deletion is restricted to public IDs starting with `food-qr/`. Without credentials the endpoints return a clear `503 STORAGE_NOT_CONFIGURED` (sign) or demo-mode response (delete), and the UI offers bundled placeholders/URLs.
- **QR codes:** `qrcode` renders SVG server-side for the encoded `${APP_BASE_URL}/q/<token>` URL; the owner console receives both `publicUrl`, `qrSvg` and a base64 `qrDataUrl` for preview/download/print.

## 10. Web application architecture

- **Entry:** `apps/web/src/main.jsx` → `App.jsx`. `App.jsx` creates a module-level React Query client (`staleTime: 15s`, no refetch on window focus, retry at most once only for network/5xx errors), wraps `ToastProvider` and `BrowserRouter`, and defines routes:
  - `/` landing
  - `/owner/login` login + first-run setup
  - `/owner` shell with nested `index` (overview), `orders`, `menu`, `tables`, `preparation`, `sales`, `employees`, `settings`
  - `/q/:token` public ordering
  - `*` not found
- **Data fetching:** `lib/api.js` wraps `fetch` with `/api/v1`, credentials included, JSON encoding/decoding, typed error objects (`status`, `code`, `message`, `details`), and automatic CSRF handling: it reads the `fq_csrf` cookie and sends `X-CSRF-Token` on non-GET owner requests. Blob downloads for PDFs go through the same client so CSRF is applied. Query keys are grouped under `['owner', ...]` so realtime invalidation refreshes every active owner query.
- **State:** server state in React Query; local UI state in components; URL search params carry shareable state (Orders: `status`, `table`, `new=1`; Sales: `period`, `from`, `to`, with `TODAY` omitted). No global store library.
- **UI kit:** `components/ui.jsx` (Button, Input, Field, Select, Textarea, Modal, ConfirmDialog, Badge, StatCard, Card, EmptyState, ErrorState, PageLoading, Skeleton, Switch, Stepper, etc.), `components/domain.jsx` (status pills, money/date formatters, special components), `components/toast.jsx`, `components/layout/OwnerShell.jsx` (responsive sidebar/bottom nav, realtime indicator, offline hook), `hooks/useOnline.js`.
- **Styling:** Tailwind CSS v4 through `@tailwindcss/vite` with a custom theme in `styles/index.css` (stone canvas, green brand scale, amber accents, display serif + sans, shadows, radii, focus ring). No component library runtime; icons are `lucide-react`.
- **Public page:** a single self-contained `PublicOrderPage.jsx` with its own state for menu query, cart map, cart sheet, checkout idempotency key (created once per cart attempt and reused on retry), availability polling after order, and designed loading/error/offline/invalid states. It does not use the owner shell.
- **Accessibility:** forms use labelled fields, dialogs are role="dialog" with titles and focus handling, icon buttons carry `aria-label`, selects/steppers have accessible names, toasts are live regions, and toggle groups use `aria-pressed`. Layouts were verified at 1440 px, 990 px, 768 px and 360–390 px with no horizontal overflow.

## 11. Mobile application architecture

- **Stack:** Expo `~58`, React Native `0.88.2`, React `19.3.0`, React Navigation 7 (native stack), `expo-secure-store` for the bearer token, `expo-speech` for Hindi (`hi-IN`) announcements, and `ably` for realtime subscriptions.
- **Entry:** `App.js` holds auth state (restores token from SecureStore, verifies via `GET /auth/employee/me`, reacts to 401 by signing out), renders `LoginScreen` when signed out, otherwise a role-based stack: `CHEF` → `ChefScreen`, `WAITER` → `WaiterScreen`. No owner or money features exist in the bundle.
- **API client (`src/api.js`):** base URL from `EXPO_PUBLIC_API_URL` (no `/api/v1` suffix; defaults documented in `.env.example`), attaches `Authorization: Bearer <token>`, maps errors to messages and detects 401 for session expiry, generates idempotency keys for manual orders and retries.
- **Realtime (`src/realtime.js`):** requests `/realtime/token` with the bearer token, subscribes to the returned role channel, calls screen refresh callbacks and feeds announcements to the speech module. Falls back gracefully (refresh buttons/poll on focus) without Ably.
- **Speech (`src/speech.js`):** `expo-speech` wrapper with a queue, `eventId` dedupe, rate/volume preferences and a test announcement. Cancellation announcements include table, dish and quantities (text built by the API).
- **Screens:** `LoginScreen.js`, `ChefScreen.js` (kitchen queue + daily preparation controls), `WaiterScreen.js` (tables, ticket actions, manual order, edit/cancel before kitchen, serve), shared `components.js`, `StaffHeader.js`, `theme.js` (warm light palette and type scale consistent with the web).
- **Build:** `npm run build:mobile` runs `expo export --platform android` (Metro bundle, Hermes bytecode). Android package `com.foodqr.employee`, scheme `foodqr`, edge-to-edge enabled. iOS identifiers exist but only Android was exported.

## 12. Local development topology

- `npm run dev` runs `npm run dev:api` (`node --watch apps/api/src/server.js`) and `npm run dev:web` (`vite` in `apps/web`) concurrently.
- Vite dev server on port 5173 proxies `/api` to `http://localhost:4000`, so the web app's API calls are same-origin in dev exactly as they are behind Vercel rewrites in production (cookies, CSRF and CSP behave the same).
- Without `MONGODB_URI`, the API starts the memory replica set, then (if not test, not production, and `DISABLE_DEMO_SEED !== '1'`) seeds demo data when the database has no owner. The seed regenerates `demo-credentials.local.txt` (gitignored, mode 0600) on each boot.
- `npm run seed:demo` and `npm run create:owner` are the persistent-database CLIs (require `MONGODB_URI`). The seed uses the real services (`bootstrapOwner`, `createStaff`, `createTable`, `createOrder`, `editLineQuantity`, `updateLineStatus`, `settleSelectedOrders`) so demo data satisfies every invariant.
- The live API is stateless; restarting it resets the embedded database.

## 13. Production topology (Vercel Hobby)

- `vercel.json`: framework `vite`, install `npm install`, build `npm run build`, output `apps/web/dist`; Node function `api/index.js` with `includeFiles: apps/api/src/**`; rewrites `/api/(.*)` → `/api` and everything else to `/index.html` (SPA fallback); `/api/(.*)` responses set `Cache-Control: no-store`.
- `api/index.js` imports `apps/api/src/app.js` and default-exports the Express app. The Vercel Node runtime invokes it per request; `ensureDatabase()` connects lazily, MongoDB transactions run on Atlas (replica set by default), and `trust proxy` is `1` because Vercel terminates TLS one hop in front.
- Static assets are served from the edge; API and static content share the same domain, so cookies are first-party and `WEB_ORIGIN`/`APP_BASE_URL` are set to the deployment URL.
- No persistent local disk is used. PDFs are generated in memory per request. Table QR tokens are encrypted/hashed in MongoDB. Uploads go to Cloudinary.
- Free-tier setup is detailed in [DEPLOYMENT-FREE.md](DEPLOYMENT-FREE.md). **No deployment has been performed.**

## 14. Design decisions and trade-offs

| Decision | Reason | Trade-off |
|---|---|---|
| Embedded MongoDB replica set in dev | Transactions, unique indexes and the exact Atlas behaviour work with zero setup | Data resets on restart; first boot needs a `mongod` download |
| Single shared `createOrder` | All three order sources obey the same reservation, idempotency and snapshot rules | A small amount of route-level table lookup for clean `TABLE_UNAVAILABLE` errors |
| Preparation quantities in the dish's base unit with per-variant consumption | One dish row covers all variants (Half/Full, 300/500 ml) and releases are exact | Availability per variant is derived (`floor(remaining / consumption)`), not stored per variant |
| Aggregate collections updated at settlement | Sales page, Top 3/Lowest 3, overview and PDFs agree by construction and read few documents | Aggregates are immutable snapshots; corrections are not supported in this version |
| Freeze `taxSnapshot` per order | Changing GST settings never rewrites past receipts | Tickets keep their original tax treatment even if settings change mid-service |
| Realtime via Ably publish + scoped tokens; polling fallback | Instant updates when configured; never blocks operations or fakes realtime when absent | Polling fallback refreshes every 7 s; Ably adds an external dependency |
| Staff role read from the DB on every call | Role changes/deactivation take effect immediately despite stateless 12 h JWTs | One extra staff lookup per employee request |
| Demo credentials written to a local file | The password is random and never printed in logs or docs | File exists only in local demo runs; gitignored; production refuses demo seed |
| Single owner via unique singleton key | Product is single-restaurant with one owner | No multi-owner or self-service recovery; password reset needs DB/server access |
| No order-level discounts | Not required; keeps money and reports simple and honest | `discountPaise` fields exist but stay 0; receipt/report show discounts only when present |
| Built-in PDF fonts with `Rs.` | No font files to ship; reliable WinAnsi output | Rupee glyph `₹` is transliterated in PDFs (UI still shows `₹`) |
| React 19.3.0 pinned exactly | Avoids a second React copy in the workspace that breaks hooks | Requires keeping the root `overrides` in sync when upgrading |
| JavaScript only, no TS | Explicit project requirement | Type safety relies on Zod at boundaries, Mongoose schemas and tests |
