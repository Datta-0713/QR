# Food QR — API Reference

> Express 5 API mounted at `/api/v1` on the same origin as the web app. All request and response bodies are JSON unless noted (PDF endpoints return `application/pdf`). Money is integer **paise**; percentages/rates stored as integers are **basis points** (1% = 100 bps). IDs are 24-character hex ObjectIds. Business dates are `YYYY-MM-DD` strings in the restaurant's timezone/cutover.

Related: [Architecture](ARCHITECTURE.md) · [Database model](DATABASE-MODEL.md) · [Security](SECURITY.md) · [Product spec](PRODUCT-SPEC.md)

## 1. Conventions

### 1.1 Base path and health

| Method | Path | Auth | Response |
|---|---|---|---|
| `GET` | `/api/v1/health` | none | `200 { status: "ok", service: "food-qr-api", database: "connected", timestamp }` or `503 { status: "degraded", … }`. Not rate-limited, does not leak credentials. |

Anything under `/api` that does not match a route returns `404 { error: { code: "ROUTE_NOT_FOUND", message } }`.

### 1.2 Error envelope

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Please check the highlighted fields and try again.", "details": [{ "path": "items.0.quantity", "message": "…" }] } }
```

- `details` is present for validation failures (Zod issue paths/messages) and some domain conflicts (for example the unavailable dish in `ITEM_UNAVAILABLE`).
- Unexpected errors return `500 INTERNAL_ERROR` with `debug` only when `NODE_ENV` is neither `production` nor `test`.
- Error codes are listed in §8.

### 1.3 Request limits and middleware

| Middleware | Applies to | Behaviour |
|---|---|---|
| Helmet + CSP | all responses | `default-src 'self'`; `script-src 'self'`; `style-src 'self' 'unsafe-inline'`; `img-src 'self' data: blob: https://res.cloudinary.com`; `connect-src 'self' <WEB_ORIGIN>`; `frame-ancestors 'none'`; `x-powered-by` disabled; `Referrer-Policy: no-referrer`. |
| JSON body parser | all | `128kb` limit; malformed JSON → `400 INVALID_JSON`; oversize → `413 PAYLOAD_TOO_LARGE`. |
| `trust proxy` | all | `1` (Vercel terminates TLS one hop in front). |
| `apiLimiter` | all `/api/*` except health | 1500 requests / 15 min per IP → `429 RATE_LIMITED`. In-memory, per serverless instance. |
| `loginLimiter` | `/auth/owner/setup`, `/auth/owner/login`, `/auth/employee/login` | 25 requests / 15 min per IP → `429 RATE_LIMITED` (on top of persisted per-account lockouts). |
| `publicMenuLimiter` | `/public/qr/:token/menu`, `/public/qr/:token/availability` | 180 requests / min per IP → `429 RATE_LIMITED`. |
| `publicOrderLimiter` | `POST /public/qr/:token/orders` | 25 requests / min per IP → `429 RATE_LIMITED`. |
| `validate()` | per route | Zod parse of `params`, `query`, `body`; on failure `400 VALIDATION_ERROR` with `details`. State-changing JSON bodies use `.strict()` (unknown keys rejected). |
| `requireOwner` | `/owner/*` | Valid `fq_owner_session` cookie; re-reads the owner row; rejects missing/inactive/`tokenVersion` mismatch (`401`). Refreshes the CSRF cookie. |
| `requireOwnerCsrf` | `/owner/*` and `POST /auth/owner/logout`, `POST /auth/owner/password` | For methods other than GET/HEAD/OPTIONS: requires `X-CSRF-Token` matching the HMAC bound to the session's `jti` (`403 FORBIDDEN`), and when an `Origin` header is present it must match the request host or `WEB_ORIGIN`. |
| `requireStaff` | `/employee/*`, `POST /auth/employee/logout`, `GET /auth/employee/me` | Valid `Authorization: Bearer <JWT>` (`aud: food-qr-staff`); re-reads the staff row; rejects inactive, role change or `tokenVersion` mismatch (`401`). |
| `requireRole(role)` | per employee route | `403 FORBIDDEN` when the database role is not allowed. |

Rate-limit responses use `standardHeaders: 'draft-8'` (RateLimit headers) and `{ error: { code: "RATE_LIMITED", message } }`.

### 1.4 Authentication summary

| Realm | How to authenticate | Token lifetime | Notes |
|---|---|---|---|
| Owner | Cookies set by login/setup: `fq_owner_session` (HttpOnly, SameSite=Lax, Secure in prod) and `fq_csrf` (readable). Send `X-CSRF-Token: <fq_csrf value>` on every non-GET request. | 8 h | HS256 JWT `aud: food-qr-owner`, includes `jti`, `tv` (tokenVersion), `typ: owner`. Password change bumps `tokenVersion` and sets fresh cookies. |
| Employee | `Authorization: Bearer <token>` from `/auth/employee/login` | 12 h | HS256 JWT `aud: food-qr-staff`, includes `role`, `tv`, `typ: staff`. Role comes from the database on every call. |
| Guest / public | None — the table QR token in the URL identifies the table | — | Only `/public/qr/:token/*` routes accept it. |
| Realtime token | Either owner cookie **or** staff bearer (bearer wins if both are present) | 1 h (Ably token request TTL) | `POST /realtime/token`. |

Owner error bodies for auth failures are `401 UNAUTHORIZED` ("Please sign in as the owner." / "Your session has expired…"), `403 FORBIDDEN` (CSRF or origin), `423 ACCOUNT_LOCKED`, `403 ACCOUNT_DISABLED`.

---

## 2. Auth routes — `/api/v1/auth`

### `GET /auth/owner/status` — public

Response `200`: `{ ownerExists: boolean, bootstrapSecretRequired: boolean }`.

### `POST /auth/owner/setup` — public, `loginLimiter`, first-run only

Body (`ownerSetupSchema`, strict):

| Field | Type | Rules |
|---|---|---|
| `name` | string | 2–100 chars, trimmed |
| `email` | string | valid email, ≤ 254, lowercased |
| `password` | string | 10–128 chars |
| `restaurantName` | string | 2–120 chars |
| `bootstrapSecret` | string? | ≤ 200; required to match `OWNER_BOOTSTRAP_SECRET` when that env var is configured |

Response `201`: `{ owner: { id, email, name, active, createdAt } }` and sets the owner session + CSRF cookies.
Errors: `400 VALIDATION_ERROR`, `409 OWNER_ALREADY_EXISTS`, `403 BOOTSTRAP_SECRET_REQUIRED`.

### `POST /auth/owner/login` — public, `loginLimiter`

Body (`ownerLoginSchema`, strict): `{ email, password }`.
Response `200`: `{ owner: { id, email, name, active, createdAt } }` + cookies.
Errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED` (generic message), `423 ACCOUNT_LOCKED` (8 failed attempts → 15-minute lock), `403 ACCOUNT_DISABLED`.

### `POST /auth/owner/logout` — owner cookie + CSRF

Response `200`: `{ ok: true }`; clears both cookies.

### `GET /auth/owner/me` — owner cookie

Response `200`: `{ owner: { id, email, name, active, createdAt } }`.

### `POST /auth/owner/password` — owner cookie + CSRF

Body (`ownerPasswordSchema`, strict): `{ currentPassword, newPassword }` (`newPassword` 10–128).
Response `200`: `{ owner }` and fresh cookies (all other sessions are invalidated by the `tokenVersion` bump).
Errors: `400 INVALID_CURRENT_PASSWORD`, `400 VALIDATION_ERROR`, `401`, `403`.

### `POST /auth/employee/login` — public, `loginLimiter`

Body (`staffLoginSchema`, strict): `{ employeeCode, pin, role }` — `pin` exactly 6 digits; `role` is `CHEF` or `WAITER`.
Response `200`:

```json
{
  "token": "<HS256 JWT>",
  "staff": { "id": "…", "name": "Priya Nair", "employeeCode": "WAIT01", "role": "WAITER", "active": true, "lockedUntil": null, "createdAt": "…", "updatedAt": "…" },
  "expiresInSeconds": 43200
}
```

Errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED` (generic "Invalid employee code, PIN, or role." — also used for a wrong role or PIN), `423 ACCOUNT_LOCKED` (5 failed attempts → 15-minute lock; wrong role for an existing employee counts as a failure), `403 ACCOUNT_DISABLED` (only after credentials are correct).

### `POST /auth/employee/logout` — staff bearer

Stateless: response `200 { ok: true }`; the client deletes its stored token.

### `GET /auth/employee/me` — staff bearer

Response `200`: `{ staff: { id, name, employeeCode, role, active } }` (built from the database row).

---

## 3. Public routes — `/api/v1/public`

No authentication. The `:token` path segment is the table QR token (`^[A-Za-z0-9_-]{16,128}$`), matched against the active table's SHA-256 hash. Invalid format, unknown token or inactive table → `404 QR_INVALID`.

### `GET /public/qr/:token/menu`

Response `200` (`Cache-Control: no-store`):

```json
{
  "restaurant": { "name": "Noorbagh Kitchen", "logo": { "secureUrl": "…", "alt": "…" } | null, "address": "" },
  "table": { "id": "…", "label": "Table 2" },
  "businessDate": "2026-12-16",
  "tax": { "enabled": false, "gstRegistered": false, "pricesIncludeTax": false },
  "categories": [
    {
      "id": "…", "name": "Starters & Chaat",
      "items": [
        {
          "id": "…", "name": "Paneer Tikka", "description": "…", "categoryId": "…", "foodType": "VEG",
          "images": [{ "secureUrl": "/demo-food/paneer-tikka-tandoori-skewers.webp", "alt": "Paneer Tikka" }],
          "dishAvailable": true, "manualOutOfStock": false,
          "variants": [
            { "id": "…", "name": "Half", "pricePaise": 28000, "taxRateBps": 0, "consumptionAmount": 180,
              "available": true, "availableQuantity": 4 }
          ]
        }
      ]
    }
  ],
  "generatedAt": "ISO-8601"
}
```

- Only active categories with active dishes that have at least one active variant are included.
- `availableQuantity` is the whole number of portions still makeable from today's remaining base units (`null` means untracked, i.e. `consumptionAmount = 0`).
- `available` is false when the dish is manually out of stock or remaining units are below the variant's consumption.

### `GET /public/qr/:token/availability`

Lighter refresh endpoint. Response `200` (`Cache-Control: no-store`):

```json
{
  "table": { "id": "…", "label": "Table 2" },
  "businessDate": "2026-12-16",
  "items": [{ "id": "…", "dishAvailable": true, "manualOutOfStock": false,
              "variants": [{ "id": "…", "available": true, "availableQuantity": 4 }] }],
  "generatedAt": "ISO-8601"
}
```

### `POST /public/qr/:token/orders` — `publicOrderLimiter`

Body (`publicOrderSchema`, strict at every level):

```json
{
  "idempotencyKey": "guest-7f1c2a9b-…",
  "items": [{ "menuItemId": "…", "variantId": "…", "quantity": 1, "note": "" }],
  "note": ""
}
```

- `idempotencyKey`: 8–120 chars `[A-Za-z0-9._:-]`.
- `items`: 1–60 lines; `quantity` integer 1–99; combined quantity for the same dish+variant ≤ 99; `note` ≤ 240; order `note` ≤ 400.
- **Any other key is rejected** (`400 VALIDATION_ERROR`) — including price, total, tax, paid status, discount, comp, phone, email or name. Identity is never collected.

Response: `201` for a new ticket, `200` with `reused: true` for an idempotent replay on the same table:

```json
{
  "order": {
    "orderId": "…", "orderNumber": "FQ-261216-0009",
    "tableLabel": "Table 2",
    "lines": [{ "name": "Paneer Tikka", "variantName": "Half", "quantity": 1, "totalPaise": 28000, "note": "" }],
    "totalPaise": 28000, "taxPaise": 0, "note": "", "createdAt": "ISO-8601"
  },
  "reused": false
}
```

Errors: `404 QR_INVALID`, `400 VALIDATION_ERROR`, `400 INVALID_IDEMPOTENCY_KEY`, `400 EMPTY_ORDER`, `400 TOO_MANY_ITEMS`, `400 INVALID_QUANTITY`, `400 INVALID_ITEM`, `409 IDEMPOTENCY_KEY_REUSED` (key used on another table/date), `409 ITEM_UNAVAILABLE` (any dish sold out / insufficient remaining — nothing is written, `details` lists the dishes).

---

## 4. Realtime route — `/api/v1/realtime`

### `POST /realtime/token` — owner cookie **or** staff bearer

The client sends no meaningful body (`channel`/`capability` in the body are ignored). The server derives the role and channel from the verified identity and the singleton settings id.

Response `200` when Ably is configured:

```json
{
  "configured": true,
  "channel": "fq:<settingsId>:owner",
  "tokenRequest": { "keyName": "…", "ttl": 3600000, "capability": "{\"fq:…:owner\":[\"subscribe\"]}", "clientId": "owner:<ownerId>", "timestamp": 0, "nonce": "…", "mac": "…" }
}
```

When `ABLY_API_KEY` is not set: `200 { "configured": false, "tokenRequest": null, "channel": "fq:<settingsId>:<role>" }`.

- `channel` is one of `fq:<settingsId>:owner`, `…:chef`, `…:waiter`; the token grants `subscribe` only on that channel, TTL 1 hour, `clientId` `<role lowercase>:<actorId>`.
- Errors: `401 UNAUTHORIZED` (no/invalid credential).

### 4.1 Events published on the channels

Payloads always include `type`, `eventId` (UUID), `at` (ISO). Realtime is best-effort and published after commit; failures never fail the request. Chef/waiter payloads never contain money or payment state.

| Event `type` | Channels | Key fields | Announcement (`announcement: { kind, speechText, tableLabel?, lines? }`) |
|---|---|---|---|
| `order:created` | owner, chef, waiter | order id/number, table id/label, source, lines (no prices on chef/waiter), kitchen/payment state as appropriate to role; owner also gets totals/payment status | Owner + chef: new-order Hindi text; waiter: `null` |
| `order:item-updated` | owner, chef, waiter | order/table/line identity, `dishName`, `variantName`, `oldQuantity`, `newQuantity`, `removedQuantity`, `lineState` | When `removedQuantity > 0`: removal text on owner + chef; waiter `null`. Increases have no announcement. |
| `order:item-cancelled` | owner, chef, waiter | same as above, `newQuantity: 0` | Owner + chef: cancellation text; waiter `null` |
| `order:status-updated` | owner, chef, waiter | order/table/line identity, `lineState` (`PREPARING` or `READY`), `dishName`, `variantName` | `READY`: `ORDER_READY` text on the **waiter** channel only; `PREPARING`: none |
| `order:served` | owner, chef, waiter | order/table/line identity, `lineState: "SERVED"` | none |
| `order:paid` | **owner only** | order id/number, `totalPaise`, `paymentMethod` | none |
| `daily-preparation:updated` | owner, chef | `menuItemId`, `itemName`, availability block, `preparedQuantity`, `reservedQuantity`, `remainingQuantity`, `manualOutOfStock` | none |
| `dish:availability-updated` | waiter | `menuItemId`, `itemName`, availability only (no quantities) | none |

---

## 5. Owner routes — `/api/v1/owner`

All routes require the owner session cookie and CSRF header on non-GET methods (`ownerRouter.use(requireOwner, requireOwnerCsrf)`).

### 5.1 Settings and overview

| Method | Path | Body / query | Response |
|---|---|---|---|
| `GET` | `/owner/settings` | — | `200 { settings: SerializedSettings, storage: { configured, provider: "cloudinary", demoPlaceholders: true } }` |
| `PUT` | `/owner/settings` | `settingsUpdateSchema` (all fields optional, strict) | `200 { settings }` |
| `GET` | `/owner/overview` | — | `200` overview object (below) |

`SerializedSettings`:

```json
{
  "id": "…", "name": "Noorbagh Kitchen", "address": "", "phone": "",
  "logo": { "secureUrl": "…", "publicId": "", "alt": "…" } | null,
  "currency": "INR", "timezone": "Asia/Kolkata", "businessDayStartTime": "00:00",
  "tax": { "enabled": false, "gstRegistered": false, "gstin": "", "pricesIncludeTax": false, "taxType": "CGST_SGST", "defaultRateBps": 0 },
  "receipt": { "askAfterPayment": true },
  "voice": { "ownerAnnouncementsEnabled": false, "rate": 0.92, "volume": 1 },
  "allowChefStockControl": true,
  "features": { "ably": false, "cloudinary": false },
  "updatedAt": "ISO-8601"
}
```

`PUT /owner/settings` accepts any subset of: `name`, `address`, `phone`, `logo` (`{ secureUrl (https:// or /), publicId?, alt? } | null`), `timezone` (valid IANA), `businessDayStartTime` (`HH:mm`), `tax` (`{ enabled?, gstRegistered?, gstin?, pricesIncludeTax?, taxType?, defaultRateBps? }`), `receipt.askAfterPayment`, `voice` (`{ ownerAnnouncementsEnabled?, rate? 0.5–1.5, volume? 0–1 }`), `allowChefStockControl`.
Validation rules enforced in the route before saving: enabling tax while not registered → `400 GST_NOT_REGISTERED`; enabling tax with registration but empty GSTIN → `400 GSTIN_REQUIRED`. GSTIN format is validated by the schema (15 chars, uppercase).

`GET /owner/overview` response:

```json
{
  "businessDate": "2026-12-16",
  "sales": { "collectedTotalPaise": 0, "outstandingTotalPaise": 0, "paidOrderCount": 0, "unpaidOrderCount": 0, "orderCount": 0 },
  "kitchenCounts": { "NEW": 0, "PREPARING": 0, "READY": 0, "SERVED": 0, "CANCELLED": 0 },
  "tables": [{ "tableId": "…", "tableLabel": "Table 2", "unpaidCount": 1, "paidCount": 0, "unpaidPaise": 30000, "paidPaise": 0, "openKitchenCount": 0 }],
  "unpaidOrders": [ { /* owner-serialized order */ } ],
  "preparation": {
    "totalActiveDishes": 19, "soldOutCount": 0, "lowStockCount": 0,
    "lowStock": [{ "menuItemId": "…", "name": "…", "stockUnit": "g", "remainingQuantity": 400 }]
  }
}
```

(Today's overview reads today's paid orders and all current-day orders; the canonical source for collected money is the paid tickets of the current business day.)

### 5.2 Tables and QR

| Method | Path | Body | Response / errors |
|---|---|---|---|
| `GET` | `/owner/tables` | — | `200 { tables: [OwnerTable] }` sorted by `sortOrder`, `createdAt` |
| `POST` | `/owner/tables` | `{ label (1–60), sortOrder? (int ≥ 0) }` strict | `201 { table: OwnerTable }`; `409 TABLE_LABEL_TAKEN` (case-insensitive) |
| `PATCH` | `/owner/tables/:id` | `{ label?, sortOrder?, active? }` strict | `200 { table }`; `404 NOT_FOUND`; `409 TABLE_LABEL_TAKEN` |
| `DELETE` | `/owner/tables/:id` | — | `200 { ok: true }`; `409 TABLE_HAS_OPEN_ORDERS` while the table has unpaid tickets; `404` |
| `POST` | `/owner/tables/:id/qr/regenerate` | — | `200 { table }` with a new token, new `qrRotatedAt`; the old link returns `404 QR_INVALID` immediately |

`OwnerTable`:

```json
{
  "id": "…", "label": "Table 2", "sortOrder": 2, "active": true,
  "qrRotatedAt": "ISO-8601", "createdAt": "…", "updatedAt": "…",
  "publicUrl": "http://localhost:5173/q/<token>",
  "qrSvg": "<svg …>…</svg>",
  "qrDataUrl": "data:image/svg+xml;base64,…"
}
```

For inactive tables `publicUrl`, `qrSvg` and `qrDataUrl` are empty strings. `publicUrl` is built from `APP_BASE_URL`.

### 5.3 Menu

| Method | Path | Body | Response |
|---|---|---|---|
| `GET` | `/owner/categories` | — | `200 { categories: [{ id, name, sortOrder, active, itemCount? … }] }` |
| `POST` | `/owner/categories` | `{ name (1–80), sortOrder?, active? }` strict | `201 { category }`; `409 CATEGORY_NAME_TAKEN` |
| `PATCH` | `/owner/categories/:id` | `{ name?, sortOrder?, active? }` strict | `200 { category }` |
| `DELETE` | `/owner/categories/:id` | — | `200 { ok: true }`; `409 CATEGORY_NOT_EMPTY` |
| `GET` | `/owner/menu-items` | — | `200 { categories: [category], items: [OwnerItem] }` |
| `POST` | `/owner/menu-items` | `menuItemCreateSchema` strict | `201 { item: OwnerItem }` |
| `PATCH` | `/owner/menu-items/:id` | `menuItemUpdateSchema` strict (partial) | `200 { item }` |
| `DELETE` | `/owner/menu-items/:id` | — | `200 { ok: true }` |

`menuItemCreateSchema` fields: `name` (1–120), `description?` (≤ 800), `category` (ObjectId), `foodType?` (`VEG` | `NON_VEG` | `EGG` | `OTHER`), `images?` (≤ 8 of `{ publicId?, secureUrl (https:// or /), alt? }`), `variants` (1–12 required on create of `{ id?, name (1–60), pricePaise (int 0–100000000), consumptionAmount (int 0–10000000), active? }`), `stockUnit?` (`g` | `ml` | `pcs`), `standardDailyPreparedQuantity?` (int ≥ 0), `taxRateBps?` (int 0–10000 or null), `taxCategory?` (≤ 60), `active?`, `sortOrder?`. Variants may include an existing `id` to update in place; omitted ids create new variants.

`OwnerItem`:

```json
{
  "id": "…", "name": "Paneer Tikka", "description": "…", "categoryId": "…", "categoryName": "Starters & Chaat",
  "foodType": "VEG",
  "images": [{ "publicId": "", "secureUrl": "/demo-food/paneer-tikka-tandoori-skewers.webp", "alt": "Paneer Tikka", "sortOrder": 0 }],
  "variants": [{ "id": "…", "name": "Half", "pricePaise": 28000, "consumptionAmount": 180, "active": true }],
  "stockUnit": "g", "standardDailyPreparedQuantity": 3600,
  "taxRateBps": null, "taxCategory": "", "active": true, "sortOrder": 0,
  "createdAt": "…", "updatedAt": "…"
}
```

Errors: `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `400 VARIANTS_REQUIRED` (activating a dish without an active variant).

### 5.4 Uploads

| Method | Path | Body | Response |
|---|---|---|---|
| `POST` | `/owner/uploads/sign` | `{ purpose?: "menu" "branding" }` strict (default `menu`) | `200` signed parameters (below); `503 STORAGE_NOT_CONFIGURED` without Cloudinary env |
| `POST` | `/owner/uploads/delete` | `{ publicId }` — must start with `food-qr/` | `200 { deleted: boolean, result?, demoMode? }`; `400 INVALID_PUBLIC_ID` |

Signed-upload response:

```json
{
  "configured": true, "cloudName": "…", "apiKey": "…", "timestamp": 1765860000,
  "folder": "food-qr/menu", "signature": "…",
  "uploadUrl": "https://api.cloudinary.com/v1_1/<cloud>/image/upload",
  "allowedFormats": ["jpg", "jpeg", "png", "webp"], "maxFileSizeBytes": 5242880, "expiresInSeconds": 600
}
```

The browser/mobile app posts `file`, `api_key`, `timestamp`, `folder`, `signature` to `uploadUrl`, then saves the returned HTTPS URL via the menu or settings endpoints. The API secret never leaves the server.

### 5.5 Daily preparation

| Method | Path | Body | Response |
|---|---|---|---|
| `GET` | `/owner/daily-preparation` | — | `200 { businessDate, items: [PrepItem] }` |
| `PATCH` | `/owner/daily-preparation/:itemId` | `{ preparedQuantity? (int ≥ 0), manualOutOfStock?, reason? (≤ 240) }` strict; at least one of `preparedQuantity`/`manualOutOfStock` required | `200 { item: PrepItem, changed: boolean }` |

- `preparedQuantity` cannot be lower than `reservedQuantity` → `409 PREPARED_BELOW_RESERVED`.
- A no-op submission returns `changed: false` and writes no audit event or realtime event.
- Concurrent conflicting update → `409 CONCURRENT_UPDATE`.
- Unknown/inactive dish → `404 PREPARATION_NOT_FOUND` (or `NOT_FOUND`).
- Audit rows are written to `PreparationAuditEvent`; `adjustedBy`/`adjustedAt` are updated.

`PrepItem` (owner):

```json
{
  "id": "…", "menuItemId": "…", "name": "Butter Chicken", "stockUnit": "g",
  "standardDailyPreparedQuantity": 4000,
  "preparedQuantity": 4000, "reservedQuantity": 360, "remainingQuantity": 3640,
  "isOverridden": false, "manualOutOfStock": false, "outOfStockReason": "",
  "dishAvailable": true,
  "adjustedBy": { "actorType": "OWNER", "actorId": "…", "name": "Aarav Mehta" } | null,
  "adjustedAt": "ISO-8601" | null,
  "updatedBy": { "actorType": "…", "actorId": "…", "name": "…" },
  "variants": [{ "id": "…", "variantId": "…", "name": "Full", "consumptionAmount": 240, "active": true, "available": true, "availableQuantity": 15 }]
}
```

(`serializePrepItem` returns `id` of the preparation row — empty until created — `menuItemId`, the fields above; `variants` include the availability block from `dishAvailability`.)

### 5.6 Orders and settlement

| Method | Path | Body / query | Response |
|---|---|---|---|
| `GET` | `/owner/orders/today` | — | `200 { orders: [OwnerOrder] }` — current business day, newest first |
| `POST` | `/owner/orders/manual` | `{ tableId, idempotencyKey?, items, note? }` strict (same `items` shape as public) | `201 { order: OwnerOrder, reused: false }` or `200 { order, reused: true }`; `409 TABLE_UNAVAILABLE` when table inactive/missing; reservation errors as in §3 |
| `POST` | `/owner/orders/mark-paid` | `{ tableId, orderIds (1–50), paymentMethod }` strict | `200 { orders: [OwnerOrder], alreadyPaid: boolean, totalPaise }` |
| `GET` | `/owner/orders/:id/receipt.pdf` | — | PDF for a **PAID** order; `409 RECEIPT_REQUIRES_PAYMENT` for unpaid; `404 NOT_FOUND` |

`OwnerOrder`:

```json
{
  "id": "…", "orderNumber": "FQ-261216-0003", "tableId": "…", "tableLabel": "Table 2", "businessDate": "2026-12-16",
  "source": "QR_CUSTOMER", "note": "",
  "kitchenStatus": "PREPARING", "paymentStatus": "UNPAID", "paymentMethod": null, "paidAt": null,
  "totals": { "subtotalPaise": 30000, "discountPaise": 0, "taxablePaise": 30000, "taxPaise": 0, "totalPaise": 30000 },
  "taxSnapshot": { "enabled": false, "gstRegistered": false, "gstin": "", "pricesIncludeTax": false, "taxType": "CGST_SGST", "defaultRateBps": 0, "label": "…" },
  "createdByName": "",
  "createdAt": "…", "updatedAt": "…",
  "lines": [{
    "id": "…", "menuItemId": "…", "name": "Paneer Tikka", "variantId": "…", "variantName": "Half",
    "quantity": 1, "consumptionAmount": 180, "stockUnit": "g",
    "unitPricePaise": 28000, "taxRateBps": 0, "taxCategory": "",
    "taxablePaise": 28000, "taxPaise": 0, "totalPaise": 28000,
    "state": "NEW", "note": "", "cancellation": null, "statusChangedAt": null
  }]
}
```

(`lines[].cancellation` when present: `{ originalQuantity, removedQuantity, remainingQuantity, byStaffId, byName, at, reason }`.)

`POST /owner/orders/mark-paid` semantics:

- Every selected ticket must exist (`404 NOT_FOUND` if any id is missing — "One or more selected tickets were not found."), belong to `tableId` (`409 ORDER_TABLE_MISMATCH`), be on the current business date (`409 ORDER_NOT_CURRENT_DAY`), and all must share payment state: if all are already `PAID` → `200 { orders, alreadyPaid: true, totalPaise: <sum of selected orders' totals> }` with **no** aggregate writes and no events; if only some are paid → `409 ORDER_NOT_UNPAID`. Otherwise all flipped atomically (`409 ORDER_CHANGED` on a concurrent change).
- Newly paid tickets increment `DailySalesSummary`, `DailyItemSales`, write `ORDER_PAID` audit events and publish `order:paid` to the owner channel only. `totalPaise` in the response is the sum of the newly paid tickets' totals.
- Validation errors: `400 NO_ORDERS_SELECTED`, `400 INVALID_ORDER_ID`, `400 INVALID_TABLE_ID`, `400 INVALID_PAYMENT_METHOD`.

**PDF headers** (`receipt.pdf`):

```
Content-Type: application/pdf
Content-Disposition: attachment; filename="food-qr-receipt-<orderNumber>.pdf"
Cache-Control: no-store
Content-Length: <bytes>
```

### 5.7 Sales and reports

| Method | Path | Query | Response |
|---|---|---|---|
| `GET` | `/owner/sales` | `period?` (`TODAY` default | `WEEKLY` | `MONTHLY` | `QUARTERLY` | `HALF_YEARLY` | `YEARLY` | `LIFETIME` | `CUSTOM`), `from?`, `to?` (`YYYY-MM-DD`) | `200` SalesReport |
| `GET` | `/owner/sales/report.pdf` | same query | PDF matching the active range |

Period resolution (business dates in the restaurant timezone):

| Period | Range |
|---|---|
| `TODAY` | today → today |
| `WEEKLY` | Monday of the current week → today |
| `MONTHLY` | 1st of the current month → today |
| `QUARTERLY` | start of the current calendar quarter → today |
| `HALF_YEARLY` | Jan 1 or Jul 1 → today |
| `YEARLY` | Jan 1 → today |
| `LIFETIME` | earliest `DailySalesSummary` date → today (today → today if no summaries exist) |
| `CUSTOM` | `from` → `to` inclusive; both required and valid `YYYY-MM-DD`; `from ≤ to`; `to` cannot be after today's business date |

Errors: `400 INVALID_PERIOD`, `400 INVALID_DATE_RANGE`, `400 FUTURE_DATE_RANGE`, `400 VALIDATION_ERROR`.

`SalesReport`:

```json
{
  "businessDate": "2026-12-16", "period": "WEEKLY", "from": "2026-12-14", "to": "2026-12-16",
  "totals": {
    "collectedTotalPaise": 0, "paidOrderCount": 0, "taxCollectedPaise": 0, "discountTotalPaise": 0,
    "totalUnits": 0, "soldDishCount": 0, "hasSales": false
  },
  "paymentBreakdown": { "CASH": 0, "UPI": 0, "CARD": 0, "OTHER": 0 },
  "daily": [{ "businessDate": "2026-12-14", "collectedTotalPaise": 0, "paidOrderCount": 0, "taxCollectedPaise": 0, "discountTotalPaise": 0, "paymentTotals": { "CASH": 0, "UPI": 0, "CARD": 0, "OTHER": 0 } }],
  "items": [{ "itemKey": "<menuItemId>", "menuItemId": "…", "name": "Butter Chicken", "quantitySold": 12, "salesPaise": 456000, "sharePercent": 9.6, "sold": true, "zeroSales": false }],
  "topSellers": [ /* up to 3 sold dishes by units desc, sales desc, name */ ],
  "lowestSellers": [ /* up to 3 among all sold + active zero-sale dishes by units asc, sales asc, name */ ],
  "notes": { "chart": "…", "lowest": "…", "collected": "…" }
}
```

When `hasSales` is false, `daily` still lists zero rows for any summaries and `items`, `topSellers`, `lowestSellers` are empty. `sharePercent` is rounded to 2 decimals; the chart uses unit share, not revenue share.

**PDF headers** (`sales/report.pdf`):

```
Content-Type: application/pdf
Content-Disposition: attachment; filename="food-qr-sales-<from>-to-<to>.pdf"
Cache-Control: no-store
Content-Length: <bytes>
```

### 5.8 Employees

| Method | Path | Body | Response |
|---|---|---|---|
| `GET` | `/owner/staff` | — | `200 { staff: [SerializedStaff] }` |
| `POST` | `/owner/staff` | `{ name (2–100), employeeCode (2–24, `[A-Za-z0-9_-]`), role, pin (6 digits) }` strict | `201 { staff }`; `409 EMPLOYEE_CODE_TAKEN` |
| `PATCH` | `/owner/staff/:id` | `{ name?, role?, active? }` strict | `200 { staff }` (role change / deactivation bumps `tokenVersion`) |
| `POST` | `/owner/staff/:id/reset-pin` | `{ pin }` strict (6 digits) | `200 { staff }` (clears failures/lockout and bumps `tokenVersion`) |
| `POST` | `/owner/staff/:id/unlock` | — | `200 { staff }` (clears `failedAttempts`/`lockedUntil` only) |

`SerializedStaff`: `{ id, name, employeeCode, role, active, lockedUntil, createdAt, updatedAt }`. PIN hashes are never returned.

---

## 6. Employee routes — `/api/v1/employee`

Every route requires an employee bearer token; role checks are per route. **No response in this group contains money, prices, payment status, GST, invoices or sales.** Responses use `EmployeeOrder` (below), money-stripped menu and money-stripped preparation board.

| Method | Path | Role | Body / query | Response |
|---|---|---|---|---|
| `GET` | `/employee/tables` | CHEF or WAITER | — | `200 { tables: [{ id, label, sortOrder }] }` (active tables only) |
| `GET` | `/employee/menu` | WAITER | — | `200 { businessDate, categories: [{ id, name, items: [{ id, name, description, categoryId, foodType, images, dishAvailable, manualOutOfStock, variants: [{ id, name, consumptionAmount, available, availableQuantity }] }] }] }` — **no prices or tax** |
| `GET` | `/employee/orders/today` | CHEF or WAITER | — | `200 { businessDate, orders: [EmployeeOrder] }` |
| `POST` | `/employee/orders/manual` | WAITER | `{ tableId, idempotencyKey?, items, note? }` strict | `201 { order: EmployeeOrder, reused: false }` / `200 { order, reused: true }`; `409 TABLE_UNAVAILABLE`; reservation errors as in §3 |
| `PATCH` | `/employee/orders/:id/items/:lineId/quantity` | WAITER | `{ quantity (0–99), reason? (≤ 240) }` strict | `200 { order: EmployeeOrder, changed: boolean }` |
| `POST` | `/employee/orders/:id/items/:lineId/cancel` | WAITER | `{ reason? (≤ 240) }` strict | `200 { order: EmployeeOrder, changed: boolean }` |
| `PATCH` | `/employee/orders/:id/items/:lineId/status` | CHEF or WAITER (transition enforced by role) | `{ state: "PREPARING" | "READY" | "SERVED" }` strict | `200 { order: EmployeeOrder }` |
| `GET` | `/employee/daily-preparation` | CHEF | — | `200 { businessDate, items: [ChefPrepItem], allowChefStockControl: boolean }` — no prices |
| `PATCH` | `/employee/daily-preparation/:itemId` | CHEF | `{ preparedQuantity?, manualOutOfStock?, reason? }` strict (at least one of the first two) | `200 { item: ChefPrepItem, changed: boolean }`; `403 FORBIDDEN` when `allowChefStockControl` is false; `409 PREPARED_BELOW_RESERVED` / `CONCURRENT_UPDATE` |

`EmployeeOrder`:

```json
{
  "id": "…", "orderNumber": "FQ-261216-0003", "tableId": "…", "tableLabel": "Table 2", "businessDate": "2026-12-16",
  "source": "QR_CUSTOMER", "note": "", "kitchenStatus": "NEW", "createdByName": "",
  "createdAt": "…", "updatedAt": "…",
  "lines": [{
    "id": "…", "menuItemId": "…", "name": "Paneer Tikka", "variantId": "…", "variantName": "Half",
    "quantity": 1, "state": "NEW", "note": "", "cancellation": null, "statusChangedAt": null
  }]
}
```

No `totals`, `taxSnapshot`, `paymentStatus`, `paymentMethod`, `paidAt`, `unitPricePaise`, `tax*Paise` or `totalPaise` fields exist on employee orders.

Quantity edit / cancel rules (WAITER, before the kitchen starts):

- Allowed only when the order is on the current business date (`409 ORDER_NOT_CURRENT_DAY`), is `UNPAID` (`409 ORDER_ALREADY_PAID`), the line exists (`404 NOT_FOUND`), the line is not already cancelled (`409 LINE_ALREADY_CANCELLED`), and the line state is `NEW` (`409 KITCHEN_STARTED`).
- `quantity: 0` is a cancellation. Lowering quantity releases the difference × consumption from reserved back to remaining; raising it reserves more (`409 ITEM_UNAVAILABLE` if insufficient). `changed: false` when nothing changed. Audit: `OrderAuditEvent` (`ITEM_QTY_CHANGED` or `ITEM_CANCELLED`); cancellation speech announced on owner/chef channels.

Kitchen line status rules:

- CHEF: `NEW → PREPARING`, `PREPARING → READY`. WAITER: `READY → SERVED` (waiter `NEW → PREPARING` → `409 INVALID_STATE_TRANSITION`; chef cannot serve). Already-cancelled line → `409 LINE_CANCELLED`; other invalid transitions → `409 INVALID_STATE_TRANSITION`; state value `CANCELLED` is rejected by schema (`400 VALIDATION_ERROR`). `READY` triggers the waiter-channel `ORDER_READY` announcement.

`ChefPrepItem` = the owner `PrepItem` minus any price/tax fields; includes `id`, `menuItemId`, `name`, `stockUnit`, `standardDailyPreparedQuantity`, `preparedQuantity`, `reservedQuantity`, `remainingQuantity`, `isOverridden`, `manualOutOfStock`, `outOfStockReason`, `dishAvailable`, `variants` (id, name, consumptionAmount, active, available, availableQuantity), attribution fields.

---

## 7. Idempotency and retry guidance

- **Order creation** (public, waiter, owner): always send an `idempotencyKey`. Retrying the same body with the same key and table returns the original ticket with HTTP 200 and `reused: true` — safe for flaky mobile networks and double taps. Reusing a key on a different table returns `409 IDEMPOTENCY_KEY_REUSED`; generate a fresh key per cart/table.
- **Settlement**: replaying the same `mark-paid` request after success returns `alreadyPaid: true` with the orders and does not double-count sales. A mixed paid/unpaid selection is rejected (`409 ORDER_NOT_UNPAID`); refresh the board and select only unpaid tickets.
- **Line edits/cancellations**: the update is conditional on line state `NEW` inside a transaction; a replayed cancel fails with `LINE_ALREADY_CANCELLED` and never releases stock twice.
- **PDFs**: fetch with the same cookies/CSRF headers; `Cache-Control: no-store` on every PDF and on the public menu/availability responses.

---

## 8. Error codes

| Code | Typical HTTP | Where | Meaning |
|---|---|---|---|
| `VALIDATION_ERROR` | 400 | validate, Mongoose validation/cast | Malformed/invalid input; `details` lists issues. Schema requests use `.strict()`. |
| `INVALID_JSON` | 400 | body parser | Body is not valid JSON. |
| `PAYLOAD_TOO_LARGE` | 413 | body parser | Body exceeds 128 kb. |
| `ROUTE_NOT_FOUND` | 404 | `/api` fallback | No such API route. |
| `RATE_LIMITED` | 429 | rate limiters | Too many requests from this IP. |
| `UNAUTHORIZED` | 401 | auth middleware/services | Missing/expired/invalid session, generic bad login. |
| `FORBIDDEN` | 403 | CSRF, role, chef stock control | Security check failed, role not allowed, feature disabled. |
| `NOT_FOUND` | 404 | services | Record (order, table, dish, category, staff) not found. |
| `ACCOUNT_LOCKED` | 423 | owner/staff login | Too many failed attempts; retry after `lockedUntil`. |
| `ACCOUNT_DISABLED` | 403 | owner/staff login | Account inactive. |
| `BOOTSTRAP_SECRET_REQUIRED` | 403 | owner setup | Wrong/missing bootstrap secret. |
| `OWNER_ALREADY_EXISTS` | 409 | owner setup | First-run setup already completed. |
| `INVALID_CURRENT_PASSWORD` | 400 | password change | Current password does not match. |
| `GSTIN_REQUIRED` | 400 | settings update | GST enabled + registered but no GSTIN. |
| `GST_NOT_REGISTERED` | 400 | settings update | GST enabled while not registered. |
| `QR_INVALID` | 404 | public routes | QR token malformed, unknown, or table inactive. |
| `INVALID_IDEMPOTENCY_KEY` | 400 | order creation | Key missing/too short/too long/invalid characters. |
| `IDEMPOTENCY_KEY_REUSED` | 409 | order creation | Key already used for a different table/date. |
| `EMPTY_ORDER` | 400 | order creation | No items. |
| `TOO_MANY_ITEMS` | 400 | order creation | More than 60 lines. |
| `INVALID_QUANTITY` | 400 | order creation | Quantity not 1–99 or combined quantity > 99. |
| `INVALID_ITEM` | 400 | order creation | Unknown/invalid menu item or variant id. |
| `ITEM_UNAVAILABLE` | 409 | order creation, qty increase | Dish/variant inactive, manually out of stock, or insufficient remaining quantity. Nothing written. |
| `NO_ORDERS_SELECTED` | 400 | settlement | Empty `orderIds`. |
| `INVALID_ORDER_ID` | 400 | settlement | Malformed order id. |
| `INVALID_TABLE_ID` | 400 | settlement | Malformed table id. |
| `INVALID_PAYMENT_METHOD` | 400 | settlement | Not CASH/UPI/CARD/OTHER. |
| `ORDER_TABLE_MISMATCH` | 409 | settlement | Selected tickets do not all belong to `tableId`. |
| `ORDER_NOT_CURRENT_DAY` | 409 | settlement, line edits/status | Ticket is not on the current business date. |
| `ORDER_NOT_UNPAID` | 409 | settlement | Mixed paid/unpaid selection. |
| `ORDER_CHANGED` | 409 | settlement, line edits | Concurrent change aborted the transaction. |
| `ORDER_ALREADY_PAID` | 409 | waiter edits/cancel | Ticket already settled. |
| `KITCHEN_STARTED` | 409 | waiter edits/cancel | Line is no longer `NEW`. |
| `LINE_ALREADY_CANCELLED` | 409 | waiter edits/cancel | Line was already cancelled. |
| `LINE_CANCELLED` | 409 | line status | Cannot change kitchen state of a cancelled line. |
| `INVALID_STATE` | 409 | line status | Line state invalid for operation. |
| `INVALID_STATE_TRANSITION` | 409 | line status | Transition not allowed for this role. |
| `CONCURRENT_UPDATE` | 409 | preparation update, edits | Row changed between read and conditional write. |
| `PREPARATION_NOT_FOUND` | 404 | prep update | No preparation row for the dish. |
| `PREPARED_BELOW_RESERVED` | 409 | prep update | Prepared quantity cannot be below already reserved. |
| `RECEIPT_REQUIRES_PAYMENT` | 409 | receipt PDF | Order is not PAID. |
| `TABLE_UNAVAILABLE` | 409 | manual orders | Table inactive/missing. |
| `TABLE_LABEL_TAKEN` | 409 | table create/update | Duplicate label (case-insensitive). |
| `TABLE_HAS_OPEN_ORDERS` | 409 | table delete | Table has unpaid tickets. |
| `CATEGORY_NAME_TAKEN` | 409 | category create/update | Duplicate name (case-insensitive). |
| `CATEGORY_NOT_EMPTY` | 409 | category delete | Category still has dishes. |
| `VARIANTS_REQUIRED` | 400 | menu update | Activating a dish with no active variant. |
| `EMPLOYEE_CODE_TAKEN` | 409 | staff create/update | Duplicate employee code. |
| `INVALID_PERIOD` | 400 | sales | Unknown sales period. |
| `INVALID_DATE_RANGE` | 400 | sales CUSTOM | Missing/invalid `from`/`to` or `from > to`. |
| `FUTURE_DATE_RANGE` | 400 | sales CUSTOM | `to` is after today's business date. |
| `STORAGE_NOT_CONFIGURED` | 503 | upload sign | Cloudinary credentials are absent. |
| `INVALID_PUBLIC_ID` | 400 | upload delete | Public id is outside the `food-qr/` folder prefix. |
| `CONFLICT` | 409 | error handler | Duplicate key race not otherwise mapped. |
| `INTERNAL_ERROR` | 500 | error handler | Unexpected error; `debug` only outside production/test. |

---

## 9. Quick client examples

```bash
# Health
curl http://localhost:4000/api/v1/health

# Owner login (save cookies), then read CSRF cookie value for mutations
curl -i -c cookies.txt -H "Content-Type: application/json" \
  -d '{"email":"owner@noorbagh.local","password":"<from demo-credentials.local.txt>"}' \
  http://localhost:4000/api/v1/auth/owner/login

CSRF=$(node -e "const fs=require('fs');const l=fs.readFileSync('cookies.txt','utf8').split(/\n/).find(x=>x.includes('fq_csrf'));console.log(l.split('\t').pop().trim())")
curl -b cookies.txt -H "X-CSRF-Token: $CSRF" -H "Content-Type: application/json" \
  -d '{"tableId":"<id>","orderIds":["<id>"],"paymentMethod":"UPI"}' \
  http://localhost:4000/api/v1/owner/orders/mark-paid

# Public menu
curl http://localhost:4000/api/v1/public/qr/<token>/menu

# Sales PDF for a week
curl -b cookies.txt -o sales.pdf "http://localhost:4000/api/v1/owner/sales/report.pdf?period=WEEKLY"
```

From the browser, all of this goes through the same origin (`/api/v1/...`) — the Vite dev proxy forwards to port 4000, and the `fq_csrf` cookie value is sent as `X-CSRF-Token` automatically by `apps/web/src/lib/api.js`. Mobile clients call the deployed origin directly with `Authorization: Bearer`.
