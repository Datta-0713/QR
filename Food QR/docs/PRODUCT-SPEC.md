# Food QR — Product Specification

> What the product does, for whom, and the rules that must stay true. Technical design is in [ARCHITECTURE.md](ARCHITECTURE.md); routes are in [API.md](API.md).

## 1. Product in one paragraph

Food QR is a single-restaurant system for taking and running orders on-premises. Guests scan the QR code on their table and order from a mobile web page (no app, login, OTP, phone number or payment). Waiters can enter the same kind of ticket manually in the employee app; the owner can enter one in the web console. Every ticket — QR, waiter or owner — enters **one shared pipeline**: daily dish quantities are reserved, the kitchen sees it as **CHEF** and **WAITER** move lines through preparation and service, and the owner settles **explicitly selected unpaid tickets** with a payment method, optionally prints a receipt, and sees the money in sales reports and PDFs.

The product is deliberately small: one restaurant per deployment, one owner account, two employee roles, no customer identity, no raw-material inventory, no payment gateway, no old-order browser and no SaaS/platform layer.

## 2. Users and surfaces

| Surface | Who | Entry | Credential |
|---|---|---|---|
| Public ordering page | Diner at a table | `/q/<token>` from the table's QR code | None. The QR token identifies the table only. |
| Owner console (web) | The one restaurant owner | `/owner/login` → `/owner/*` | Email + password; HttpOnly session cookie + CSRF token |
| Employee app (Expo) | Kitchen and floor staff | Employee code + 6-digit PIN + selected role | Bearer JWT (12 h); role taken from the database row |
| Employee role: CHEF | Kitchen | App after login | Role `CHEF` |
| Employee role: WAITER | Floor | App after login | Role `WAITER` |

There is **no public registration**. The owner account is created once — through the first-run setup screen while no owner exists, or with `npm run create:owner` against a persistent database. Demo runs seed an owner automatically.

## 3. Scope

### In scope

- **Owner web console**
  - **Overview** — today's collected vs outstanding money, paid/unpaid ticket counts, kitchen status counts, per-table open/paid summary, low-stock and sold-out dishes.
  - **Orders** — current business-day tickets grouped by table; paid tickets stay visible in green; selecting unpaid tickets of one table and settling them atomically; optional receipt prompt with per-ticket PDF or "Download all"; manual ticket entry.
  - **Menu** — categories and dishes; each dish has a food type, images (optional Cloudinary upload or bundled placeholder/URL), a base stock unit (`g`, `ml`, `pcs`), a standard daily prepared quantity, optional tax rate/category, and one or more portions/variants, each with its own price and consumption amount in the base unit.
  - **Tables & QR** — tables with label, sort order, active flag, QR link and SVG/data URL; regenerate QR rotates the token; delete is refused while a table has unpaid tickets (deactivate instead).
  - **Daily Preparation** — today's prepared quantity per dish, reserved and remaining portions, per-variant availability derived from remaining quantity and consumption, today-only override (cannot go below what is already reserved), manual out-of-stock with optional reason, attribution of the last adjustment.
  - **Sales & Best Sellers** — periods Today, Weekly, Monthly, Quarterly, Half-yearly, Yearly, Lifetime and Custom range; collected money, paid tickets, average ticket, tax collected, discounts (always zero in this version); one unit-share chart; Top 3 and Lowest 3 sellers (zero-sale active dishes included) on the same page; payment-method breakdown; daily rows; PDF matching the active range.
  - **Employees** — create chef/waiter with code, role and 6-digit PIN; edit name, role, active; reset PIN; unlock a locked account.
  - **Settings** — restaurant name/address/phone/logo, IANA timezone, business-day start time (default `00:00`), GST settings (enabled only when registered, GSTIN required), receipt prompt preference, owner voice announcement preference, and whether chefs may change daily preparation/out-of-stock.
- **Public ordering page**
  - Restaurant header, table label, menu grouped by category with dish images, descriptions, veg/non-veg marks, variant prices, per-variant remaining-portion hints and sold-out states.
  - Cart with quantities, notes, per-line totals and order total; order note.
  - Checkout with an idempotency key; success confirmation showing ticket number and table; "order more" on the same page; refresh of availability after ordering.
  - Designed loading, empty, invalid-QR, error and offline states.
- **Employee app (Android-first Expo)**
  - Login with employee code + 6-digit PIN + role selection.
  - Secure token storage (`expo-secure-store`), role-based navigation, session expiry handling.
  - Shared current-day ticket list; chef actions (`NEW → PREPARING → READY`); waiter actions (manual order, quantity edit, cancel line before kitchen starts, `READY → SERVED`).
  - Daily preparation board for CHEF (view, override prepared quantity, manual out-of-stock) when stock control is enabled.
  - Hindi announcements via `expo-speech` (`hi-IN`) with event-ID deduplication.
- **API**
  - Auth, owner, employee, public and realtime routes; server-side validation with Zod; atomic reservation and settlement using MongoDB transactions; PDFKit receipts and sales PDFs; realtime publish to Ably when configured; signed Cloudinary uploads when configured; health endpoint.

### Explicitly out of scope

| Not built | Why / what exists instead |
|---|---|
| SaaS, multi-tenant onboarding, trials, subscription billing, platform admin | One restaurant per deployment, one owner. |
| Public registration, forgot-password email | First-run setup, `create:owner`, and owner password change while signed in. |
| Customer accounts, OTP/SMS, phone/email capture, CRM, loyalty | Guest ordering is identity-free; payloads containing identity fields are rejected. |
| Payment gateway / online payment | The owner records the payment method (CASH, UPI, CARD, OTHER) while settling selected tickets. |
| Raw-material inventory, suppliers, purchase orders, recipes, ingredient depletion, transfers | Only daily prepared dish quantity/availability per dish and portion. |
| Formal table sessions, "open table", merging tickets, old-order browsing UI | Each checkout is its own ticket; the live board shows the **current business day** only. |
| Per-order discounts | Not offered; `discountPaise` is always 0 and the UI states discounts only when > 0. |
| Notifications/push/email | In-app realtime refresh and voice announcements only. |
| Offline write queue | The public page can retry the same checkout (same idempotency key) while open; nothing is queued durably. |

## 4. Core domain rules

### 4.1 Money and tax

- All money is stored and computed in **integer paise**; tax rates are integer basis points (1% = 100 bps). Rounding is round-half-up.
- Prices are set per variant. The line total is `unitPricePaise × quantity`, adjusted for tax when tax is effective.
- **GST is effective only when both `tax.enabled` and `tax.gstRegistered` are true.** Saving settings with tax enabled but not registered returns `GST_NOT_REGISTERED`; enabling without a GSTIN returns `GSTIN_REQUIRED`. GSTIN format is validated (15 characters).
- Two price modes: **inclusive** (menu price includes tax; taxable value is back-calculated) and **exclusive** (tax is added on top). Tax type is `CGST_SGST` (display split CGST/SGST) or `IGST`, with a default rate and optional per-dish override.
- Every order freezes a **tax snapshot** at creation (enabled, registered, GSTIN, inclusive/exclusive, tax type, default rate, label). Later settings changes do not rewrite existing tickets; edits to a line recompute with the frozen snapshot.
- **Receipt wording:** the PDF title is `TAX INVOICE` only when the order's tax snapshot says GST is enabled and registered; otherwise it is `RECEIPT`. Tax collected is never called GST tax when the restaurant is not registered.
- No discounts are applied in this version: `discountPaise` and `discountTotalPaise` remain 0.

### 4.2 Business day

- The business date is computed **on the server** from the restaurant's IANA timezone (default `Asia/Kolkata`) and `businessDayStartTime` (default `00:00`). A configurable cutover such as `04:00` moves tickets created after midnight into the previous business day.
- Business dates are stored as `YYYY-MM-DD` strings; day ranges are converted to instants for queries.
- There is **no cron or scheduled job**. Daily preparation rows are created lazily (`$setOnInsert` upsert) from the dish's standard quantity the first time the board is read, an order arrives, or a dish is adjusted on that business date. A new business date therefore starts fresh with standard defaults and zero reservations automatically.
- The live ticket board, kitchen actions, waiter edits and settlement only operate on the **current** business date.

### 4.3 Daily preparation and availability

- Each active dish has a base unit (`g`, `ml`, `pcs`), a standard daily prepared quantity in that unit, and one or more variants. Each variant has a **consumption amount** in the base unit (for example, Paneer Tikka Full consumes 320 g).
- For each business date and dish there is one `DailyPreparation` row with `preparedQuantity`, `reservedQuantity`, `remainingQuantity = prepared - reserved`, and `manualOutOfStock` (plus optional reason).
- **Availability of a variant:**
  - Dish is unavailable when `manualOutOfStock` is true or `remainingQuantity <= 0` is combined with required consumption.
  - A variant with `consumptionAmount = 0` is untracked and unlimited while the dish is available.
  - A tracked variant is available when remaining quantity is at least `consumptionAmount`; its `availableQuantity` is the whole number of portions the remaining stock can still make (`floor(remaining / consumption)`).
- **Reservation on accepted order:** when a ticket is created (QR, waiter or owner), for each dish the order needs `Σ (quantity × consumptionAmount)` base units. The reservation is applied atomically inside the order transaction with a conditional update on the preparation row (`manualOutOfStock: false`, `remainingQuantity ≥ need`), incrementing reserved and decrementing remaining in the **same base-unit amounts**. If any dish cannot be reserved, the whole order is rejected with `ITEM_UNAVAILABLE` and nothing is written. Untracked variants (consumption 0) reserve nothing.
- **Owner today-only adjustment:** the owner (and, when `allowChefStockControl` is on, a CHEF) can set today's prepared quantity or toggle manual out-of-stock. An override **cannot go below the quantity already reserved**. Setting it back to the dish's standard quantity clears the "overridden" state. Adjustments are recorded in `PreparationAuditEvent` (`PREPARED_QTY_OVERRIDE`, `OUT_OF_STOCK_SET`, `OUT_OF_STOCK_CLEARED`) with old/new values and actor; no-op submissions record nothing and return `changed: false`.
- Each row also tracks `adjustedBy`/`adjustedAt` — who last changed the prepared quantity or out-of-stock flag. Reservations from incoming orders update `updatedBy` but never overwrite `adjustedBy`, so the board credits only real preparation adjustments.
- **Waiter release:** when a waiter reduces or cancels a line **before the kitchen starts** (line state `NEW`, current business day, unpaid), the released base units (`removed × consumptionAmount`) are added back to `remainingQuantity` and subtracted from `reservedQuantity` in the same transaction, exactly once. Cancelling inside the kitchen or after payment is refused.
- **Manual out-of-stock** immediately hides the dish from public ordering and staff ordering while leaving existing reserved tickets intact (they were accepted). Clearing it restores availability if stock remains.
- Dish deletion/archiving: dishes referenced by tickets keep their names/prices on the tickets via snapshots; inactive dishes disappear from ordering menus and from active prep defaults, while still appearing in historical sales as zero-sale active rows only when active.

### 4.4 Order model and pipeline

- **Sources:** `QR_CUSTOMER` (guest), `WAITER_MANUAL` (staff, `actorType: STAFF`), `OWNER_MANUAL` (owner). All three call the same `createOrder` service; there is no separate code path for QR orders.
- **Ticket identity:** every accepted checkout is its own `Order` document and its own ticket. Tickets are never merged by table. On the live board they are grouped under their table for the current business day.
- **Order number:** `FQ-YYMMDD-NNNN`, from an atomic per-business-date counter (for example `FQ-261216-0001`). Immutable, unique.
- **Idempotency:** every creation carries an `idempotencyKey` (8–120 chars, `[A-Za-z0-9._:-]`; generated client-side for staff/owner orders when omitted). Replaying the same key for the same table returns the existing ticket (`200`, `reused: true`) instead of creating a duplicate. Reusing a key on a different table is refused (`409 IDEMPOTENCY_KEY_REUSED`). Staff/owner manual forms also carry a key so a double tap cannot create two tickets.
- **Line quantities:** whole numbers 1–99 per line; the combined quantity for the same dish+variant across lines of one order is capped at 99. An order holds 1–60 lines. Notes are capped (line 240 chars, order 400 chars).
- **Server-side pricing:** clients send only `menuItemId`, `variantId`, `quantity` and optional `note`. Public payloads are validated with strict schemas that reject prices, totals, tax, paid flags, discounts, comps and any customer identity fields.
- **Snapshots:** each line snapshots dish name, variant name, unit price, tax rate/category, stock unit and consumption amount; the order snapshots the table label, tax configuration, and creator.
- **Kitchen status (per line):** `NEW → PREPARING → READY → SERVED`, plus `CANCELLED`. `CANCELLED` lines are ignored for the order's derived kitchen status.
- **Derived order kitchen status:** `CANCELLED` if no active lines; `SERVED` if all active lines served; `READY` if all active lines are READY or SERVED; `PREPARING` if any active line is PREPARING/READY/SERVED; otherwise `NEW`.
- **Role-specific transitions:**

  | Action | Allowed role | Allowed from → to |
  |---|---|---|
  | Start preparing | CHEF | `NEW → PREPARING` |
  | Mark ready | CHEF | `PREPARING → READY` |
  | Mark served | WAITER | `READY → SERVED` |

  Anything else is refused with `409 INVALID_STATE_TRANSITION` (for example a waiter trying to move `NEW → PREPARING`, or a chef serving). Cancelled lines cannot move (`LINE_CANCELLED`), and only current-day tickets can move (`ORDER_NOT_CURRENT_DAY`).
- **Kitchen status is separate from payment status:** `UNPAID → PAID` (with payment method and `paidAt`/`paidBy`) is an owner-only action. Kitchen actions never change payment status; settlement never changes kitchen state.

### 4.5 Waiter line edit and cancellation (before kitchen starts)

- A WAITER can change the quantity of, or cancel, a line only while **all** of these hold: the ticket is on the current business day, it is `UNPAID`, and the line is `NEW` (not yet started).
- Failure codes: `ORDER_NOT_CURRENT_DAY`, `ORDER_ALREADY_PAID`, `KITCHEN_STARTED`, `LINE_ALREADY_CANCELLED`.
- Editing to a lower quantity releases `removed × consumptionAmount` base units; editing to a higher quantity re-reserves the difference (refused with `ITEM_UNAVAILABLE` if today's remaining stock cannot cover it). Editing to quantity `0` is treated as cancellation.
- **Audit:** every change writes an `OrderAuditEvent`:
  - `ITEM_QTY_CHANGED` with old/new quantity for reductions and increases, or
  - `ITEM_CANCELLED` with original quantity, removed quantity, remaining quantity, staff id/name, time and reason.
  - A cancellation also stores a `cancellation` summary on the line (`originalQuantity`, `removedQuantity`, `remainingQuantity`, `byName`, `at`, `reason`) so the owner and staff screens can show it.
- **Release once:** the stock release runs in the same transaction as the line change and is conditional on the line still being in `NEW` state, so a retried or replayed request cannot release the same units twice or double-cancel.
- **Speech:** a removal (cancellation, or any edit that lowers a quantity) produces a Hindi announcement (see 4.8) carrying the table label, dish, variant and quantities. It is delivered on the owner and chef channels; the waiter channel receives the event silently with `announcement: null`. Quantity increases produce no speech.
- **Totals:** the order's subtotal/tax/total are recomputed from active lines; cancelled lines are excluded from all totals and sales. When every line is cancelled, the ticket's derived kitchen status is `CANCELLED` and its total is ₹0.00. It stays on the board as an unpaid ticket until the owner settles it (a ₹0 settlement is accepted and counted as one paid ticket) or leaves it; no stock remains reserved for it.

### 4.6 Settlement, receipts and sales

- **Selecting tickets:** on the owner Orders board the selection is per table. Selecting an unpaid ticket on another table replaces the selection; paid tickets cannot be selected. Only **explicitly selected unpaid order IDs** are sent to settlement.
- **Settlement (`POST /owner/orders/mark-paid`):** payload `{ tableId, orderIds[], paymentMethod: CASH|UPI|CARD|OTHER }`.
  - Every selected order must exist, belong to `tableId`, be on the current business day, and be `UNPAID`. Otherwise the request is rejected (`INVALID_ORDER_ID`, `ORDER_TABLE_MISMATCH`, `ORDER_NOT_CURRENT_DAY`, `ORDER_NOT_UNPAID`) and nothing is settled.
  - The update is atomic and idempotent inside a transaction: all selected orders are flipped together with one conditional update filtered on `UNPAID`; if the number of modified tickets does not match the selection the transaction aborts (`ORDER_CHANGED`). Only the newly paid orders feed `DailySalesSummary`, `DailyItemSales`, `ORDER_PAID` audit events and the returned `totalPaise`. If a replay finds every selected order already paid, it returns `alreadyPaid: true` with the orders and the selected tickets' total, writes no aggregates and publishes no events. A mixed request where only some tickets were already paid fails the whole operation (`ORDER_NOT_UNPAID`) before any change.
- **Sales aggregates on settlement:** for each newly paid order, increment that business date's `DailySalesSummary` (collected total, paid ticket count, tax collected, discounts, per-method totals) and each active line's `DailyItemSales` (quantity sold, sales value, by item key). Both are keyed by the order's business date (which is the current date for live tickets). Cancelled lines are never added. The demo seed uses the same service functions to build 150 days of history.
- **Paid tickets stay visible** on the Orders board in green with their receipt action, so staff can see what was settled today. Unpaid tickets remain selectable.
- **Receipt prompt:** if the "ask after payment" setting is on, settling opens a **Tickets settled** dialog listing the settled tickets. It offers **Done** and a per-ticket **Receipt PDF** (or **Tax invoice PDF** when the order's tax snapshot is an effective GST registration); when more than one ticket was settled it also offers **Download all**, which fetches the PDFs sequentially. Turning the preference off skips the prompt.
- **Receipt PDF:** available only for `PAID` orders (`409 RECEIPT_REQUIRES_PAYMENT` otherwise). Title is `TAX INVOICE` only for effective GST; otherwise `RECEIPT`. Includes restaurant details, ticket number, table, time, line items, tax lines when effective, totals, payment method and a note that it is not a GST invoice when unregistered. Filename `food-qr-receipt-<orderNumber>.pdf`; `Cache-Control: no-store`.
- **Sales report:** computed from the daily aggregate collections (so it matches settled money exactly) for the requested period.
  - Periods: `TODAY`, `WEEKLY` (Monday → today), `MONTHLY` (1st → today), `QUARTERLY` (current calendar quarter start → today), `HALF_YEARLY` (Jan 1 or Jul 1 → today), `YEARLY` (Jan 1 → today), `LIFETIME` (earliest summary date → today), `CUSTOM` (`from`/`to` inclusive `YYYY-MM-DD`; `from ≤ to`; `to` cannot be after today's business date).
  - Totals: collected, paid tickets, tax collected, discounts, total units, sold dish count, `hasSales`.
  - Payment breakdown by method; daily rows; per-item units, sales value and **share percent** of total units (rounded to 2 decimals, capped at 100 in display); `topSellers` (top 3 sold dishes by units) and `lowestSellers` (lowest 3 among all active + sold dishes, including zero-sale active dishes, ordered by units then sales then name).
  - When there are no sales in the range, all lists are empty and totals are zero; the UI shows a designed empty state.
- **Sales PDF:** same data, active period and range as the page; `Content-Disposition: attachment; filename="food-qr-sales-<from>-to-<to>.pdf"`; `Cache-Control: no-store`.
- The Sales page keeps `period`, `from`, `to` in the URL (`period=TODAY` omitted) so a refresh restores the same report. Changing a filter reloads the report; the PDF link uses the active filters.

### 4.7 Employee payloads never contain money

CHEF and WAITER logins, screens and API responses contain **no money, prices, payment status, GST, invoices or sales data**:

- `serializeEmployeeOrder` returns order identity, table, source, note, kitchen status, timestamps and line identity/dish/variant/quantity/state/note/cancellation — no prices, taxes, totals, payment status/method or tax snapshot.
- The employee menu and daily-preparation board are stripped of prices, tax and money fields (`stripMoneyFromOrderingMenu`, `stripMoneyFromPrepBoard`, `stripMoneyFromPrepItem`). `consumptionAmount` is a stock quantity in base units, not money.
- Realtime payloads published to `chef` and `waiter` channels are money-free variants; only `owner` events contain totals/payment status and owner announcements.
- The mobile app has no payment or settlement UI.

### 4.8 Voice announcements (Hindi, `hi-IN`)

- The server builds Hindi speech text in `speech.service.js` (Devanagari) using sanitised dish/variant/table names and Hindi number/table phrasing:
  - **New order** (`order:created`) — table and up to four dishes with quantities, e.g. "टेबल नंबर एक पर दो पनीर टिक्का … का नया ऑर्डर आया है।" The announcement goes to the owner channel (the owner console speaks only if the owner enabled announcements) and the chef channel; waiters receive the queue event silently because they may have entered it themselves.
  - **Reduction or cancellation** (`order:item-cancelled` when a line is cancelled, `order:item-updated` for a quantity change, whenever the removed quantity is > 0) — table, dish, variant and original/removed/remaining quantities. The announcement goes to the owner and chef channels; the waiter channel receives the event silently so the waiter who made the change does not hear it twice.
  - **Order ready** (`order:status-updated` when a CHEF marks a line `READY`) — "table X's order is ready, variant dish", announced on the waiter channel so floor staff know to pick it up. `PREPARING` updates and `order:served` carry no announcement.
- Events carry a unique `eventId` (`crypto.randomUUID()`). Clients keep a bounded set of remembered event IDs and **never speak the same event twice**, including after Ably reconnect/replay. Both the web queue (`lib/speech.js`) and the mobile speech module implement the same dedupe; the mobile app uses `expo-speech` with `language: 'hi-IN'` and owner-configured rate/volume.
- Speech is an enhancement: a failure to speak never blocks or changes order operations. The owner can test the voice and disable owner announcements in Settings.
- The web owner console speaks only when the owner enables announcements and the browser provides speech synthesis.

### 4.9 Tables and QR codes

- Tables have label (unique case-insensitively), sort order and active flag. Labels are human-facing and snapshotted onto tickets.
- Each table has a random 24-byte token generated server-side. Only its SHA-256 hash is used for lookup; an AES-256-GCM encrypted copy is stored so the owner console can render the QR/SVG and public URL. The raw token is never used as a database lookup key.
- Public URL: `${APP_BASE_URL}/q/<token>`. Regenerating a table's QR rotates the token: the old link returns `404 QR_INVALID` immediately. Inactive tables' QR codes are invalid.
- The public page validates the token format and resolves the active table; invalid or inactive tokens show a friendly "This QR code isn't active" screen (API `404 QR_INVALID`).
- An inactive table's public URL is not rendered with a QR in the owner console; reactivating the table keeps its token unless regenerated.
- Deleting a table is refused while it has unpaid tickets (`TABLE_HAS_OPEN_ORDERS`); deactivate it instead. Existing tickets keep the table label snapshot.

### 4.10 Owner account and settings

- Exactly one owner may exist (`singletonKey: 'owner'` unique index). First-run setup (`POST /auth/owner/setup`) is refused once an owner exists (`OWNER_ALREADY_EXISTS`). If `OWNER_BOOTSTRAP_SECRET` is configured, setup requires the matching secret (`BOOTSTRAP_SECRET_REQUIRED`).
- Owner password: at least 10 characters. Changing the password requires the current password and revokes every existing owner session (token version bump) before issuing a fresh session to the current browser.
- There is no email-based password recovery. A lost password on a persistent database requires operator access to the server/database.
- Settings changes are validated and applied field-by-field (no mass assignment). Timezone must be a valid IANA zone. Business-day start must be `HH:mm` 24-hour.
- The owner can disable chef stock control; chefs then see the preparation board read-only and `PATCH /employee/daily-preparation/:itemId` returns `403`.

### 4.11 Employee accounts

- Employees have a name, unique uppercase employee code (2–24 chars, letters/numbers/`-`/`_`), role `CHEF` or `WAITER`, 6-digit PIN, active flag, failure counter and lockout timestamp.
- **Login:** employee code + PIN + selected role. The database row is authoritative. A wrong code, wrong PIN, or wrong selected role all produce the same generic error; a wrong role for an existing employee counts as a failed attempt. An inactive account returns `ACCOUNT_DISABLED` (after the credential check).
- **Lockout:** 5 failed attempts lock the employee for 15 minutes (`423 ACCOUNT_LOCKED`). The owner can unlock without changing the PIN. Resetting the PIN clears failures/lockout and revokes existing sessions.
- **Session revocation:** deactivation, role change, PIN reset or unlock-through-reset bumps `tokenVersion`; every employee request re-reads the staff row and rejects tokens whose role or version no longer matches.
- Staff sessions are 12-hour bearer JWTs stored in `expo-secure-store` on mobile. Logout is client-side token deletion.

## 5. Screen-by-screen summary

### 5.1 Landing page (`/`)

Communicates the product (single restaurant, table QR ordering, owner console, staff app), shows the three surfaces and how they connect, with links to owner sign-in. No public sign-up link.

### 5.2 Owner login (`/owner/login`)

- When no owner exists: a **first-run setup** form (name, restaurant name, email, password, optional bootstrap secret) that creates the owner and signs them in.
- Otherwise: email + password sign-in, with lockout and error messaging, and a link back to the landing page.
- Signed-in visitors are redirected to `/owner`.

### 5.3 Owner console shell (`/owner/*`)

Warm stone canvas, charcoal text, leafy green primary, restrained amber accents; a left sidebar on desktop and bottom/top navigation on mobile; header with restaurant name, business date, realtime/polling indicator, and sign out. All pages are responsive down to 360 px with visible focus states, labelled controls and designed loading, empty, error and offline states.

| Page | Key elements |
|---|---|
| **Overview** | Greeting and business date; collected today, outstanding, paid/unpaid counts; kitchen counts; table cards; unpaid ticket shortcuts; low stock / sold out lists; quick links. |
| **Orders** | Ticket counts filter (All / Unpaid / Paid); tickets grouped by table with source badge, kitchen status, line states, notes, cancellation summaries, totals and payment badge; paid cards green and visible; per-table selection of unpaid tickets; **Settle selected**; settle dialog with payment method; **Tickets settled** receipt prompt; manual order dialog; new orders highlight/announce via realtime or polling. |
| **Menu** | Category manager; dish list grouped or filtered by category; add/edit dish dialog (name, description, category, food type, images, stock unit, standard daily quantity, tax rate, variants with price and consumption); activate/deactivate; delete (with guard); Cloudinary upload when configured, otherwise placeholder/URL and a clear demo-mode note. |
| **Tables & QR** | Table list with add/edit (label, sort order), activate/deactivate, delete with guard; QR preview (SVG/data URL), public URL copy/open, download/print, regenerate QR. |
| **Daily Preparation** | Business date; summary counts (ready, low, sold out, untouched); dish cards showing prepared / reserved / remaining, per-variant availability, adjusted-by/time or "Standard quantity — not touched today"; quick adjust dialog (new quantity, out-of-stock toggle, reason) with client-side guard against going below reserved; attribution only for real adjustments. |
| **Sales & Best Sellers** | Period selector (Today, Weekly, Monthly, Quarterly, Half-yearly, Yearly, Lifetime, Custom range with from/to); collected, paid tickets, average ticket, tax collected stat cards; one unit-share chart (Recharts) with legend; Top 3 and Lowest 3 cards on the same page; payment breakdown; daily table; item table with share; **Download PDF** for the active range. |
| **Employees** | Employee cards with role, code, active/locked status; add employee dialog; edit name/role/active; reset PIN dialog; unlock button; clear explanation that staff never see money. |
| **Settings** | Restaurant profile + logo upload (or demo placeholder); timezone and business-day start; GST section with registered checkbox, GSTIN, price-inclusive toggle, tax type, default rate, and explanation of receipt wording; receipt prompt toggle; owner announcements toggle, rate/volume and test button; chef stock control toggle; change password; storage/realtime feature status. |

### 5.4 Public ordering page (`/q/:token`)

- Designed loading screen ("Loading the menu"), error/retry and offline banner.
- Hero with restaurant name/logo, a table badge showing the table label, and a short explanation.
- Sticky category chips; category sections; dish cards with original image, veg/non-veg mark, description, variant rows with price, remaining hint ("Only 2 left today") or "Sold out", and add button/stepper. Sold-out variants are disabled with a reason; dishes with no orderable variant show as sold out.
- Sticky cart bar (item count, total, "View order") opens a cart sheet dialog: lines with steppers, per-line notes, order note, total, "Send order to kitchen" with loading state, and retry on failure using the same idempotency key.
- Confirmation screen: "Your ticket is with the team", ticket number, table, line summary, total and "Order more".
- Invalid QR screen: "This QR code isn't active" with guidance to ask staff.
- Prices and totals are shown to diners (they are ordering and paying at the table); the API still computes them server-side.

### 5.5 Employee app

- **Login** — Food QR brand, employee code, 6-digit PIN, role selector (CHEF / WAITER), error/loading states; stores bearer token in SecureStore; restores session on launch; signs out on 401.
- **CHEF screen** — kitchen ticket queue for today with line states and actions `Start preparing`, `Mark ready`; new-order speech; daily preparation tab/list with prepared/reserved/remaining, availability, and (when enabled) override/out-of-stock controls; connection indicator; manual refresh; announcements toggle/test.
- **WAITER screen** — tables and today's tickets; manual order flow (pick table, pick dishes/variants/quantities/notes, submit with idempotency key); line controls for `NEW` unpaid current-day lines only (reduce/increase quantity, cancel with optional reason); `Mark served` on `READY` lines; cancellation/new-order speech; pull-to-refresh; connection indicator.
- **Header** — staff name, role, table/ticket context, sign out.
- The app uses a warm light theme matching the web brand, large touch targets, safe-area handling and a clear offline/error banner.

## 6. Design language

- **Palette:** warm off-white canvas and stone surfaces (`#F7F6F2` family), white cards, charcoal ink text, leafy green primary (`#246B4D` family) with soft green tints, restrained amber for low-stock/attention, muted red for destructive/sold-out states.
- **Type:** a display serif for headings (paired with a clean sans for UI), tabular numerals for money and quantities.
- **Components:** rounded cards and dialogs, generous spacing, clear status pills (kitchen vs payment), iconography from Lucide, focus rings and accessible labels on every control, semantic landmarks and live-region announcements for toasts.
- **Tone of copy:** calm, plain-language restaurant vocabulary ("tickets", "kitchen", "settle", "today's preparation"), never generic admin jargon. No lorem ipsum anywhere; all demo text is realistic restaurant content.

## 7. Demo seed (for evaluation only)

`apps/api/src/demo/seed-demo.js` seeds:

- Restaurant **Noorbagh Kitchen**, owner **Aarav Mehta** (`owner@noorbagh.local`; password generated per seed, written to `demo-credentials.local.txt` with mode 0600, gitignored).
- 5 categories: Starters & Chaat, From the Tandoor, North Indian Mains, Breads & Biryani, Sips & Sweets.
- 19 dishes with realistic descriptions, variants, base units and standard daily quantities; free-licensed dish photos stored locally as compressed WebP in `apps/web/public/demo-food/`, credited in `apps/web/public/demo-food/DEMO-IMAGE-SOURCES.md`.
- 8 tables and 3 staff (`CHEF01`, `WAIT01`, `WAIT02`).
- 150 days of history aggregates (`DailySalesSummary`, `DailyItemSales`) with pay-method mix; Laal Maas and Tandoori Mushroom are never sold in history so zero-sale rows appear.
- 8 current-day tickets placed via the real pipeline: 3 settled (UPI, CASH, CARD) on Tables 1 and 5; open QR tickets on Table 2 (one with lines mid-kitchen); a waiter ticket on Table 3 with one line cancelled pre-preparation; a fresh owner manual ticket on Table 6; a waiter ticket on Terrace 1 still editable.
- Today's preparation rows initialised from standard quantities.

The seed refuses to run in production unless `ALLOW_DEMO_SEED_IN_PRODUCTION=true`. The owner password can be forced with `DEMO_OWNER_PASSWORD` (≥ 10 chars) if desired for a throwaway environment.
