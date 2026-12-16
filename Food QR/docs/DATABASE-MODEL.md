# Food QR — Database Model

> MongoDB via Mongoose 9. One database, one restaurant. All 13 collections are defined in `apps/api/src/models/`. Model names are given below; Mongoose derives collection names by pluralising the model name (for example `MenuItem` → `menuitems`). Money is integer **paise**; tax rates are integer **basis points**; business dates are `YYYY-MM-DD` strings in the restaurant's timezone/cutover.

## 1. Relationship overview

```
Owner (1, singleton)            RestaurantSettings (1, singleton "default")
   │ owns password/session            │ timezone, cutover, tax, voice, chef-stock flag
   │                                  │
Staff (CHEF/WAITER) ──┐              │
   │ creates/edits      │             │
   ▼                    ▼             ▼
Order ──(table)──► Table ◄──(QR token hash + encrypted token)
  │  ▲                │
  │  │ lines (embedded)│ snapshots tableLabel
  │  └── menuItemId / variantId (ids snapshotted, names/prices copied onto lines)
  ▼
OrderAuditEvent (per order + businessDate)

MenuCategory ◄──(category)── MenuItem ──(menuItem)──► DailyPreparation (per businessDate + menuItem)
                                  │                         │
                                  │                         └──► PreparationAuditEvent
                                  └──(itemKey = id string)──► DailyItemSales (per businessDate + itemKey)

DailySalesSummary (one per businessDate)        Counter (_id = "order:<businessDate>")
```

- **Single-restaurant singletons:** `Owner` has `singletonKey: 'owner'` unique; `RestaurantSettings` has `singletonKey: 'default'` unique. Both are created on first setup/read.
- **Snapshots over joins:** tickets keep table label, dish/variant names, unit price, tax rate/category, stock unit, consumption and tax configuration at the time of ordering. Renaming a dish, changing a price or changing GST settings never rewrites existing tickets, receipts or history.
- **Transactions:** order creation, line edits/cancellations, settlement and preparation adjustments use MongoDB transactions (`withTransaction`). That is why development uses a single-node replica set (`MongoMemoryReplSet`) and production assumes Atlas (a replica set by default).

## 2. Collections

### 2.1 `Owner`

The single owner account.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `singletonKey` | String | default `'owner'`, **unique, immutable, `select: false`** — enforces one owner |
| `email` | String | required, unique, lowercase, trimmed, ≤ 254 |
| `passwordHash` | String | required, bcrypt cost 12, **`select: false`** |
| `name` | String | required, ≤ 100 |
| `active` | Boolean | default true; disabled owners cannot sign in or use sessions |
| `failedAttempts` | Number | default 0; reset when lock triggers or login succeeds |
| `lockedUntil` | Date | default null; 15-minute lock after 8 failed attempts |
| `tokenVersion` | Number | default 1; bumped on password change to revoke all owner JWTs |
| `createdAt`, `updatedAt` | Date | timestamps |

### 2.2 `RestaurantSettings`

Singleton document holding restaurant profile and rules.

| Field | Type | Default / constraints |
|---|---|---|
| `_id` | ObjectId | |
| `singletonKey` | String | default `'default'`, unique, immutable |
| `name` | String | `'My Restaurant'`, ≤ 120 |
| `address` | String | `''`, ≤ 400 |
| `phone` | String | `''`, ≤ 30 |
| `logo` | `{ publicId, secureUrl, alt }` | default null |
| `currency` | String | `'INR'` (enum) |
| `timezone` | String | `'Asia/Kolkata'` (validated IANA in API) |
| `businessDayStartTime` | String | `'00:00'`, pattern `HH:mm` 24-hour |
| `tax.enabled` | Boolean | false |
| `tax.gstRegistered` | Boolean | false |
| `tax.gstin` | String | `''`, uppercase, ≤ 15 (format validated by API when used) |
| `tax.pricesIncludeTax` | Boolean | false |
| `tax.taxType` | String | `'CGST_SGST'` or `'IGST'` |
| `tax.defaultRateBps` | Number | 500 (5%), 0–10000 |
| `receipt.askAfterPayment` | Boolean | true |
| `voice.ownerAnnouncementsEnabled` | Boolean | false |
| `voice.rate` | Number | 0.92 (0.5–1.5) |
| `voice.volume` | Number | 1 (0–1) |
| `allowChefStockControl` | Boolean | true |
| `createdAt`, `updatedAt` | Date | timestamps |

### 2.3 `Staff`

Employees who can sign in to the mobile app (`CHEF` or `WAITER`).

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | String | required, ≤ 100 |
| `employeeCode` | String | required, **unique**, uppercase, trimmed, 2–24 |
| `role` | String | enum `CHEF`, `WAITER`; the database value is authoritative |
| `pinHash` | String | bcrypt cost 10, **`select: false`** |
| `active` | Boolean | default true; deactivation bumps `tokenVersion` |
| `failedAttempts` | Number | default 0; lock after 5 wrong attempts |
| `lockedUntil` | Date | default null; 15-minute lock |
| `tokenVersion` | Number | default 1; bumped on deactivation, role change, PIN reset |
| `createdAt`, `updatedAt` | Date | timestamps |

Index: `{ role: 1, active: 1 }`.

### 2.4 `Table` (model name `Table`, variable `DiningTable`)

A physical table/area with its QR credential.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `label` | String | required, ≤ 60; uniqueness (case-insensitive) enforced by the service |
| `sortOrder` | Number | default 0 |
| `active` | Boolean | default true; inactive tables' QR tokens resolve to nothing |
| `qrTokenHash` | String | required, **unique, `select: false`** — SHA-256 hex of the raw QR token |
| `qrTokenEncrypted` | String | required, **`select: false`** — AES-256-GCM encrypted raw token (for re-rendering QR/URL) |
| `qrRotatedAt` | Date | default now; updated when the token is regenerated |
| `createdAt`, `updatedAt` | Date | timestamps |

Index: `{ active: 1, sortOrder: 1, createdAt: 1 }`.

- The raw token (24 random bytes, base64url) exists only in the QR URL and in the encrypted field; lookup uses the SHA-256 hash. Regenerating replaces both hash and encrypted copy, invalidating the old link instantly.
- Deleting a table with unpaid tickets is refused; tickets retain `tableLabelSnapshot` if a table is later deleted or renamed.

### 2.5 `MenuCategory`

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | String | required, trimmed, ≤ 80; unique case-insensitive via service |
| `sortOrder` | Number | default 0 |
| `active` | Boolean | default true |
| `createdAt`, `updatedAt` | Date | timestamps |

Index: `{ active: 1, sortOrder: 1, name: 1 }`. Deleting a category with dishes is refused (`CATEGORY_NOT_EMPTY`).

### 2.6 `MenuItem`

A dish with portions/variants, base unit and standard daily preparation.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `name` | String | required, ≤ 120 |
| `description` | String | `''`, ≤ 800 |
| `category` | ObjectId → `MenuCategory` | required, indexed |
| `foodType` | String | enum `VEG`, `NON_VEG`, `EGG`, `OTHER`; default `VEG` |
| `images` | subdocument array | `{ publicId, secureUrl, alt, sortOrder }` (no `_id`), up to 8 via API |
| `variants` | subdocument array (with `_id`) | at least one required; `{ name (≤ 60), pricePaise (integer ≥ 0), consumptionAmount (integer ≥ 0 base units), active }` |
| `stockUnit` | String | enum `g`, `ml`, `pcs`; default `pcs` |
| `standardDailyPreparedQuantity` | Number | integer ≥ 0, default 0 (base units) |
| `taxRateBps` | Number | integer 0–10000 or null (null → use settings default when GST is effective) |
| `taxCategory` | String | `''`, ≤ 60 |
| `active` | Boolean | default true; inactive dishes are not orderable |
| `sortOrder` | Number | default 0 |
| `createdAt`, `updatedAt` | Date | timestamps |

Index: `{ active: 1, category: 1, sortOrder: 1, name: 1 }`.

- `variants[]._id` is stable and used as `variantId` in carts/orders. Updates preserve ids for existing variants; new variants get new ids.
- A portion with `consumptionAmount = 0` is untracked (unlimited while the dish is available). A tracked portion consumes that many base units per order unit.
- At least one active variant is required on create and before activating a dish (`VARIANTS_REQUIRED`).

### 2.7 `DailyPreparation`

One row per dish per business date — today's prepared quantity and reservations.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `businessDate` | String | `YYYY-MM-DD`, indexed |
| `menuItem` | ObjectId → `MenuItem` | required |
| `itemNameSnapshot` | String | name at creation of the row |
| `preparedQuantity` | Number | integer ≥ 0, required |
| `reservedQuantity` | Number | integer ≥ 0, default 0 |
| `remainingQuantity` | Number | integer ≥ 0, required; invariant `prepared − reserved` under transaction updates |
| `manualOutOfStock` | Boolean | default false |
| `outOfStockReason` | String | `''`, ≤ 240 |
| `updatedBy` | `{ actorType, actorId, name }` | last writer (including order reservations) |
| `adjustedBy` | `{ actorType, actorId, name }` | who last changed prepared quantity or out-of-stock |
| `adjustedAt` | Date | when that adjustment happened; null if never adjusted |
| `createdAt`, `updatedAt` | Date | timestamps |

Unique index: `{ businessDate: 1, menuItem: 1 }`.

- Rows are created lazily (`$setOnInsert` upsert) from `standardDailyPreparedQuantity` — no scheduler or cron. A new business date starts with fresh defaults and zero reservations.
- Order creation/reservation uses `$inc: { reservedQuantity: +need, remainingQuantity: −need }` guarded by `remainingQuantity ≥ need` and `manualOutOfStock: false`; it does **not** touch `adjustedBy`/`adjustedAt`.
- Waiter quantity reductions/cancellations add the released base units back to `remainingQuantity` and subtract from `reservedQuantity` in the same transaction.
- `adjustedBy`/`adjustedAt` are what the owner board and chef board show ("Priya Nair · 12:34" or "Standard quantity — not touched today"), so a waiter's order does not appear as a preparation adjustment.

### 2.8 `Order`

A single ticket from any source.

| Field | Type | Notes |
|---|---|---|
| `_id` | ObjectId | |
| `orderNumber` | String | required, **unique**; `FQ-YYMMDD-NNNN` from `Counter` for the business date |
| `table` | ObjectId → `Table` | required, indexed |
| `tableLabelSnapshot` | String | required |
| `businessDate` | String | required, indexed |
| `source` | String | enum `QR_CUSTOMER`, `WAITER_MANUAL`, `OWNER_MANUAL` |
| `idempotencyKey` | String | required, **unique**, ≤ 120; replay returns the same ticket |
| `lines` | subdocument array | see below |
| `note` | String | `''`, ≤ 400 |
| `paymentStatus` | String | enum `UNPAID`, `PAID`; default `UNPAID` |
| `paymentMethod` | String | enum `CASH`, `UPI`, `CARD`, `OTHER` or null |
| `paidAt` | Date | null until paid |
| `paidBy` | ObjectId → `Owner` | null until paid |
| `totals` | embedded object | `subtotalPaise`, `discountPaise`, `taxablePaise`, `taxPaise`, `totalPaise` (all integer ≥ 0; discount always 0) |
| `taxSnapshot` | embedded object | `enabled`, `gstRegistered`, `gstin`, `pricesIncludeTax`, `taxType`, `defaultRateBps`, `label` — frozen at creation |
| `createdBy` | embedded object | `{ actorType: GUEST|STAFF|OWNER, actorId, name }` |
| `createdAt`, `updatedAt` | Date | timestamps; `createdAt` can be back-dated by the seed to stage demo timelines |

Order line (`lines[]`, each with its own `_id` used as `lineId` in API routes):

| Field | Type | Notes |
|---|---|---|
| `menuItemId` | ObjectId → `MenuItem` | required |
| `menuItemNameSnapshot` | String | required |
| `variantId` | ObjectId | required (variant subdocument id) |
| `variantNameSnapshot` | String | required |
| `quantity` | Number | integer ≥ 0; 0 means cancelled |
| `consumptionAmount` | Number | integer ≥ 0 base units per unit at order time |
| `stockUnit` | String | `g`, `ml`, `pcs` — snapshotted |
| `unitPricePaise` | Number | integer ≥ 0 — snapshotted |
| `taxRateBps` | Number | integer 0–10000 — snapshotted effective rate |
| `taxCategory` | String | `''` |
| `taxablePaise`, `taxPaise`, `totalPaise` | Number | integer ≥ 0; recomputed from the frozen tax snapshot when quantity changes |
| `state` | String | enum `NEW`, `PREPARING`, `READY`, `SERVED`, `CANCELLED`; default `NEW` |
| `note` | String | `''`, ≤ 240 |
| `cancelledAt` | Date | null |
| `cancellation` | embedded object or null | `{ originalQuantity, removedQuantity, remainingQuantity, byStaffId, byName, at, reason (≤ 240) }` |
| `statusChangedAt` | Date | last kitchen transition time |

Indexes: `{ businessDate: 1, table: 1, createdAt: 1 }`, `{ businessDate: 1, paymentStatus: 1 }`, `{ businessDate: 1, createdAt: -1 }` (plus unique indexes on `orderNumber` and `idempotencyKey`, and the `table` index).

**Derived kitchen status** (`Order.derivedKitchenStatus()`, also mirrored in serializers/overview): `CANCELLED` if no active lines; `SERVED` if all active lines `SERVED`; `READY` if all active lines `READY`/`SERVED`; `PREPARING` if any active line `PREPARING`/`READY`/`SERVED`; else `NEW`. It is not stored as a separate field — the line states are the source of truth, and payment status is a separate axis (`UNPAID`/`PAID`).

- Idempotency: creating with an existing key for the same table and business date returns the existing order (`reused: true`); a different table (or a different business date) throws `IDEMPOTENCY_KEY_REUSED`.
- Settlement: `updateMany` filtered on `{ _id: { $in: ids }, table, businessDate, paymentStatus: 'UNPAID' }` inside a transaction; see ARCHITECTURE §5.4.
- Tickets are never merged by table. The live board shows current-business-date orders only; older orders remain in the database for history/audit but there is no old-order browsing UI.

### 2.9 `OrderAuditEvent`

Append-only audit trail for order lifecycle events.

| Field | Type | Notes |
|---|---|---|
| `order` | ObjectId → `Order` | required, indexed |
| `orderNumber` | String | required |
| `tableLabelSnapshot` | String | required |
| `businessDate` | String | required, indexed |
| `type` | String | enum `ORDER_CREATED`, `ITEM_QTY_CHANGED`, `ITEM_CANCELLED`, `ITEM_STATUS_CHANGED`, `ORDER_PAID` |
| `itemLineId` | ObjectId | null |
| `menuItemNameSnapshot`, `variantNameSnapshot` | String | `''` |
| `oldQuantity`, `newQuantity`, `removedQuantity`, `originalQuantity` | Number | context depending on type |
| `oldState`, `newState` | String | for status changes |
| `actorType` | String | enum `GUEST`, `STAFF`, `OWNER`, `SYSTEM` |
| `actorId` | ObjectId | null for guests/system |
| `actorName` | String | `''` for guests |
| `reason` | String | `''` |
| `at` | Date | default now (no `createdAt`/`updatedAt`) |

Index: `{ order: 1, at: 1 }`. Cancellations write `ITEM_CANCELLED` with original/removed/remaining quantities, staff id/name, time and reason; quantity edits write `ITEM_QTY_CHANGED`; kitchen transitions write `ITEM_STATUS_CHANGED`; settlement writes `ORDER_PAID`; creation writes `ORDER_CREATED`.

### 2.10 `PreparationAuditEvent`

Append-only audit for today-only preparation and out-of-stock changes.

| Field | Type | Notes |
|---|---|---|
| `businessDate` | String | required, indexed |
| `menuItem` | ObjectId → `MenuItem` | required |
| `itemNameSnapshot` | String | required |
| `type` | String | enum `PREPARED_QTY_OVERRIDE`, `OUT_OF_STOCK_SET`, `OUT_OF_STOCK_CLEARED` |
| `oldPreparedQuantity`, `newPreparedQuantity` | Number | null when not relevant |
| `reservedQuantity` | Number | at time of change |
| `oldManualOutOfStock`, `newManualOutOfStock` | Boolean | null when not relevant |
| `reason` | String | `''`, ≤ 240 |
| `actorType` | String | enum `OWNER`, `STAFF` |
| `actorId` | ObjectId | null |
| `actorName` | String | `''` |
| `at` | Date | default now (no timestamps) |

No-op updates do not create audit rows.

### 2.11 `DailySalesSummary`

Immutable-per-event aggregate of settled money, one document per business date. Incremented inside the settlement transaction.

| Field | Type | Notes |
|---|---|---|
| `businessDate` | String | required, **unique** |
| `collectedTotalPaise` | Number | integer ≥ 0 |
| `paidOrderCount` | Number | integer ≥ 0 |
| `taxCollectedPaise` | Number | integer ≥ 0 |
| `discountTotalPaise` | Number | integer ≥ 0 (always 0 in this version) |
| `paymentTotals.CASH`, `.UPI`, `.CARD`, `.OTHER` | Number | integer ≥ 0 |
| `createdAt`, `updatedAt` | Date | timestamps |

### 2.12 `DailyItemSales`

Per-dish unit and value aggregate per business date, incremented at settlement from active (non-cancelled) lines.

| Field | Type | Notes |
|---|---|---|
| `businessDate` | String | required, indexed |
| `menuItemId` | ObjectId → `MenuItem` | required |
| `itemKey` | String | required; `String(menuItemId)` |
| `itemNameSnapshot` | String | required; the latest stored name wins for display |
| `quantitySold` | Number | integer ≥ 0 |
| `salesPaise` | Number | integer ≥ 0 (line totals, tax inclusive/exclusive as configured) |
| `createdAt`, `updatedAt` | Date | timestamps |

Indexes: unique `{ businessDate: 1, itemKey: 1 }`, plus `{ itemKey: 1, businessDate: 1 }`.

### 2.13 `Counter`

Atomic sequence generator used for order numbers.

| Field | Type | Notes |
|---|---|---|
| `_id` | String | counter key, for example `order:2026-12-16` |
| `seq` | Number | default 0; `$inc` inside the order transaction and `upsert: true` |

Formats the number as `FQ-${YYMMDD}-${seq padded to 4}` (for example `FQ-261216-0001`). Because it is incremented in the same transaction as the order insert, aborted orders do not consume visible numbers in committed data and concurrent orders on the same business date get distinct numbers.

## 3. Data lifecycle and invariants

| Event | Documents touched (in one transaction unless noted) |
|---|---|
| Read preparation board / overview / place order | `DailyPreparation` upserts (`$setOnInsert`) for active dishes lacking today's row (outside the order transaction on reads; inside order creation via `ensureDailyPreparation` before the transaction) |
| Place order | `DailyPreparation` reservation on each tracked dish, `Counter` increment, `Order` insert, `OrderAuditEvent` (`ORDER_CREATED`). After commit: realtime events |
| Waiter line edit / cancel | `DailyPreparation` release or extra reservation, `Order` update + totals recompute, `OrderAuditEvent` (`ITEM_QTY_CHANGED` / `ITEM_CANCELLED`). After commit: realtime events |
| Kitchen line status | `Order` line state + timestamp, `OrderAuditEvent` (`ITEM_STATUS_CHANGED`). After commit: realtime events |
| Settle selected tickets | `Order` payment fields, `DailySalesSummary` increment, `DailyItemSales` increments, `OrderAuditEvent` (`ORDER_PAID`). After commit: owner realtime events |
| Adjustment / out-of-stock | `DailyPreparation` update (`preparedQuantity`/`remainingQuantity`/`manualOutOfStock`/`adjustedBy`/`adjustedAt`/`updatedBy`), `PreparationAuditEvent` insert. After commit: realtime events |
| Settings/tables/menu/staff changes | Respective collections; no historical snapshot rewritten |
| Register QR regenerate | `Table` token hash + encrypted token + `qrRotatedAt` |
| Order read APIs | Assemble from `Order` + embedded snapshots; overview also reads `DailyPreparation` and orders; sales reads `DailySalesSummary`/`DailyItemSales`/active `MenuItem` names |

**Invariants worth knowing:**

- `DailyPreparation`: `preparedQuantity ≥ reservedQuantity ≥ 0` and `remainingQuantity = preparedQuantity − reservedQuantity` (reservations and releases are paired `$inc`s inside transactions; overrides cannot set prepared below reserved).
- `Order.totals` equals the sum over non-cancelled lines of `taxablePaise`, `taxPaise`, `totalPaise`; `subtotalPaise = taxablePaise`; `discountPaise = 0`.
- `Order.taxSnapshot` never changes after creation; line financials are recomputed with it when quantities change.
- `DailySalesSummary.collectedTotalPaise` equals the sum of `totalPaise` of tickets settled on that business date (including tickets with ₹0 totals, which increment `paidOrderCount` but add nothing to collected).
- `DailyItemSales` only ever includes sold (non-cancelled) quantities; zero-sale active dishes are added at report time from `MenuItem`, never stored as fake sales.
- `Staff.tokenVersion`/`Owner.tokenVersion` only ever increase; every credential change revokes older tokens.
- Audit collections are insert-only; there are no update/delete routes for them.

## 4. Index summary

| Collection | Indexes |
|---|---|
| `Owner` | `singletonKey` unique; `email` unique |
| `RestaurantSettings` | `singletonKey` unique |
| `Staff` | `employeeCode` unique; `{ role, active }` |
| `Table` | `qrTokenHash` unique; `{ active, sortOrder, createdAt }` |
| `MenuCategory` | `{ active, sortOrder, name }` |
| `MenuItem` | `{ active, category, sortOrder, name }`; `category` |
| `DailyPreparation` | `{ businessDate, menuItem }` unique; `businessDate` |
| `Order` | `orderNumber` unique; `idempotencyKey` unique; `table`; `businessDate`; `{ businessDate, table, createdAt }`; `{ businessDate, paymentStatus }`; `{ businessDate, createdAt: -1 }` |
| `OrderAuditEvent` | `order`; `businessDate`; `{ order, at }` |
| `PreparationAuditEvent` | `businessDate` |
| `DailySalesSummary` | `businessDate` unique |
| `DailyItemSales` | `{ businessDate, itemKey }` unique; `{ itemKey, businessDate }`; `businessDate` |
| `Counter` | `_id` (primary key) |

`autoIndex` is enabled on the Mongoose connection so indexes are created on first connect in development and Atlas. No migrations are shipped; schema changes are additive.

## 5. Example documents (abridged)

```jsonc
// Order
{
  "_id": "…",
  "orderNumber": "FQ-261216-0003",
  "table": "…",
  "tableLabelSnapshot": "Table 2",
  "businessDate": "2026-12-16",
  "source": "QR_CUSTOMER",
  "idempotencyKey": "guest-7f1c…",
  "lines": [
    {
      "_id": "…lineId…",
      "menuItemId": "…",
      "menuItemNameSnapshot": "Paneer Tikka",
      "variantId": "…",
      "variantNameSnapshot": "Half",
      "quantity": 1,
      "consumptionAmount": 180,
      "stockUnit": "g",
      "unitPricePaise": 28000,
      "taxRateBps": 0,
      "taxablePaise": 28000,
      "taxPaise": 0,
      "totalPaise": 28000,
      "state": "READY",
      "note": "",
      "cancellation": null,
      "statusChangedAt": "2026-12-16T07:12:00.000Z"
    }
  ],
  "paymentStatus": "UNPAID",
  "paymentMethod": null,
  "totals": { "subtotalPaise": 28000, "discountPaise": 0, "taxablePaise": 28000, "taxPaise": 0, "totalPaise": 28000 },
  "taxSnapshot": { "enabled": false, "gstRegistered": false, "gstin": "", "pricesIncludeTax": false, "taxType": "CGST_SGST", "defaultRateBps": 0, "label": "GST not applicable" },
  "createdBy": { "actorType": "GUEST", "actorId": null, "name": "" }
}
```

```jsonc
// DailyPreparation
{
  "businessDate": "2026-12-16",
  "menuItem": "…",
  "itemNameSnapshot": "Butter Chicken",
  "preparedQuantity": 8,
  "reservedQuantity": 3,
  "remainingQuantity": 5,
  "manualOutOfStock": false,
  "outOfStockReason": "",
  "updatedBy": { "actorType": "GUEST", "actorId": null, "name": "" },
  "adjustedBy": { "actorType": "OWNER", "actorId": "…", "name": "Aarav Mehta" },
  "adjustedAt": "2026-12-16T06:50:00.000Z"
}
```

```jsonc
// DailySalesSummary
{
  "businessDate": "2026-12-15",
  "collectedTotalPaise": 4825000,
  "paidOrderCount": 41,
  "taxCollectedPaise": 0,
  "discountTotalPaise": 0,
  "paymentTotals": { "CASH": 1710000, "UPI": 2115000, "CARD": 1000000, "OTHER": 0 }
}
```
