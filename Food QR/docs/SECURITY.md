# Food QR — Security

> What protects the three realms, where the trust boundaries are, what was tested, and which gaps are known. API details are in [API.md](API.md); architecture in [ARCHITECTURE.md](ARCHITECTURE.md).

## 1. Trust boundaries

| Realm | Credential | Storage | Verified by | Authorises |
|---|---|---|---|---|
| **Owner** | Email + password → HS256 JWT in an HttpOnly cookie, plus a CSRF cookie | `fq_owner_session` (HttpOnly) and `fq_csrf` (readable, same-origin) | `requireOwner` re-reads the `Owner` row every request; `requireOwnerCsrf` checks the HMAC token and `Origin` | Everything under `/owner/*`, `/realtime/token`, owner logout/password |
| **Employee** | Employee code + 6-digit PIN + selected role → HS256 bearer JWT | `expo-secure-store` on mobile (Keychain / Android Keystore); web never stores staff tokens | `requireStaff` re-reads the `Staff` row; `requireRole` checks the database role | `/employee/*` (role-specific), `/realtime/token`, `/auth/employee/me` |
| **Guest** | None. The table QR token in the URL is the only input | — | `resolveQr` hashes the token and looks up an **active** `Table` | Read that table's menu/availability and create tickets for that table only |
| **Realtime subscriber** | Owner cookie or staff bearer on `/realtime/token` | Ably client library | `resolveRealtimeActor` chooses one identity (bearer takes precedence) | `subscribe` on exactly one server-chosen channel for 1 hour |

There is no shared credential between realms: the owner cookie is never accepted on employee routes, a staff bearer is never accepted on owner routes, and the public routes accept neither.

## 2. Authentication controls

### 2.1 Owner

| Control | Implementation |
|---|---|
| Password hashing | bcrypt (`bcryptjs`) cost **12**; `passwordHash` is `select: false`. |
| Password policy | 10–128 characters on setup and change. |
| First-run only | `Owner.singletonKey` unique (`'owner'`) + `OWNER_ALREADY_EXISTS` check. Optional `OWNER_BOOTSTRAP_SECRET` (constant-time compared) gates setup on a public deployment. |
| Lockout | 8 failed attempts → 15-minute `lockedUntil` persisted on the `Owner` row (`423 ACCOUNT_LOCKED`); reset on lock or success. |
| Timing | Unknown emails still run a bcrypt compare against a static dummy hash; error message is generic. |
| Session | HS256 JWT, `iss: food-qr`, `aud: food-qr-owner`, 8 h, random `jti`, `tv` tokenVersion, `typ: owner`. `algorithms: ['HS256']` pinned on verify. |
| Revocation | Password change bumps `tokenVersion` and sets fresh cookies for the current browser; all other sessions fail on the next request. |
| Cookies | HttpOnly session cookie, `SameSite=Lax`, `Path=/`, `Secure` when `NODE_ENV=production`, 8 h `maxAge`. |
| Password recovery | None (no email channel). A lost password on a persistent database is an operator/database action. |

### 2.2 Employee

| Control | Implementation |
|---|---|
| PIN hashing | bcrypt cost **10** (`pinHash` is `select: false`). Cost 10 is a deliberate trade-off for 6-digit PINs: they are protected mainly by attempt limits, not hash strength. |
| Role authority | The role is read from the `Staff` row on login **and on every request**; the role selected on the login screen must match `staff.role`. A wrong role is treated like a wrong PIN and increments the failure counter. |
| Lockout | 5 failed attempts → 15-minute `lockedUntil` persisted on the `Staff` row (`423 ACCOUNT_LOCKED`). Owner can unlock without resetting the PIN. |
| Generic errors | Missing code, wrong PIN and wrong role all return `401` "Invalid employee code, PIN, or role." `ACCOUNT_DISABLED` is returned only after the credentials match. |
| Session | HS256 JWT, `aud: food-qr-staff`, 12 h, `role` + `tv` claims, `typ: staff`. |
| Revocation | Deactivation, role change, PIN reset and employee edit that changes role/active bump `tokenVersion`; `/auth/employee/logout` is stateless (the client deletes its token). |
| Token storage | Mobile: `expo-secure-store` (Keystore / Keychain). No tokens in `AsyncStorage` or web `localStorage`. |
| Money-free payloads | Every employee serializer strips price, tax, totals, payment status/method and tax snapshot; realtime payloads for `chef`/`waiter` contain no money; tests assert this (§7). |

### 2.3 Guest ordering

- Payloads are `.strict()` at the order and line level. Extra keys — including `pricePaise`, `totalPaise`, `isComp`, `paymentStatus`, `phone`, `email`, `name` — fail validation with `400 VALIDATION_ERROR` (tested).
- Server-side pricing only: clients send `menuItemId`, `variantId`, `quantity`, `note`; lines are priced from the database and the frozen tax snapshot.
- `source` is forced to `QR_CUSTOMER` and the actor to `GUEST` with no identity.
- Order creation is rate-limited per IP (25/min), idempotency-keyed, and transactional with stock reservation.
- The public menu and availability endpoints are read-only, rate-limited (180/min), `Cache-Control: no-store`, and only expose the menu, table label and availability — never orders, money aggregates or staff data.

### 2.4 QR tokens

- 24 random bytes (192 bits) base64url. Lookup is by **SHA-256 hash** (`qrTokenHash`, unique, `select: false`).
- A copy encrypted with **AES-256-GCM** (random 12-byte IV, auth tag, key = SHA-256 of `food-qr:<COOKIE_SECRET>`) is stored in `qrTokenEncrypted` so the owner console can render the QR and URL; both fields are excluded from queries unless explicitly selected.
- Regenerating a QR replaces hash and ciphertext and updates `qrRotatedAt`; the old link immediately returns `404 QR_INVALID`. Inactive tables return `404 QR_INVALID`.
- Token format is validated (`^[A-Za-z0-9_-]{16,128}$`) before any database lookup.
- **Operational caveat:** the encryption key is derived from `COOKIE_SECRET`. Rotating `COOKIE_SECRET` makes existing `qrTokenEncrypted` values undecryptable — the printed QR links keep working (hash lookup), but the owner console shows empty QR images until each table's QR is regenerated.

## 3. CSRF and browser-origin defences (owner)

- `SameSite=Lax` session cookie means browsers do not attach it to cross-site POST/PUT/PATCH/DELETE requests.
- On top of that, every non-GET owner request (and owner logout/password) requires `X-CSRF-Token` equal to `<jti>.<HMAC-SHA256(COOKIE_SECRET, "csrf:<jti>")>` for the session in the HttpOnly cookie, compared in constant time. An attacker cannot read `fq_csrf` cross-origin and cannot forge the HMAC without `COOKIE_SECRET`.
- The CSRF cookie is intentionally readable by the same-origin web app (`lib/api.js` reads it and sets the header); it is rotated with every owner response (`refreshCsrfCookie`) and has the same lifetime as the session.
- When an `Origin` header is present on a mutation, it must match `req.protocol://req.get('host')` or `WEB_ORIGIN` — a second layer that blocks cross-origin browsers even if a cookie were sent.
- CORS is not enabled: the API sends no `Access-Control-Allow-Origin`, so browsers block cross-origin reads/writes from other sites. The mobile app is a native client and is not subject to CORS.

## 4. Transport, headers and input handling

- **Helmet** on every response with a custom CSP: `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` (needed for React inline style attributes), `img-src 'self' data: blob: https://res.cloudinary.com`, `connect-src 'self' <WEB_ORIGIN>` (Ably is reached over WebSocket by the Ably client, which CSP allows through `connect-src` only for allowed origins — see known gaps), `object-src 'none'`, `base-uri 'self'`, `frame-ancestors 'none'`, `Cross-Origin-Resource-Policy: cross-origin`, `Referrer-Policy: no-referrer`, `x-powered-by` removed.
- **Body limit** 128 kb; malformed or oversized JSON yields clean `400`/`413` codes.
- **Zod validation** at every boundary (`validate()`); strict bodies reject unknown keys; ObjectIds, dates, times, GSTIN, IANA timezone, URLs (`https://` or `/` local paths), PIN (`^\d{6}$`) and quantities are pattern/range-checked.
- **Mongoose** models add schema-level constraints and unique indexes; duplicate-key races map to `409 CONFLICT` or a specific code.
- **Error handling** returns a stable `{ error: { code, message } }` envelope; stack traces and `debug` messages appear only outside production/test.
- **Logging** (when `LOG_LEVEL=info`) records method, path, status and duration only — never query strings, bodies, cookies, tokens or PINs.
- **React escaping**: no `dangerouslySetInnerHTML` anywhere. The only `document.write` is the print-QR popup in `TablesPage.jsx`, which HTML-escapes the restaurant name, address, table label and public URL before interpolation; the QR image source is the server-generated data URL.
- **PDFs**: `Cache-Control: no-store`, owner-only, generated in memory (nothing written to disk). Receipts are only generated for `PAID` orders.
- **Uploads**: the API secret never leaves the server. Signed parameters are scoped to the server-chosen folder `food-qr/menu` or `food-qr/branding` (8-hour/10-minute timestamp window; the signature covers `folder` + `timestamp`). Deletion is refused unless the public id starts with `food-qr/`.

## 5. Authorization rules worth re-checking in review

1. `ownerRouter.use(requireOwner, requireOwnerCsrf)` — every owner route is authenticated and CSRF-protected by construction, including `GET /owner/sales/report.pdf` (GET passes CSRF, still requires the cookie).
2. `employeeRouter.use(requireStaff)` — then `requireRole('WAITER')` on `/menu`, manual orders, quantity edit and cancel; `requireRole('CHEF')` on `/daily-preparation` GET/PATCH; line status is open to both roles and the **service** enforces the role-specific transition table using `staff.role` from the database.
3. Public routes never accept an owner cookie or staff bearer as an alternative identity; the QR token alone identifies the table.
4. `/realtime/token` derives role, channel, capability and `clientId` from the verified identity; the client body is ignored (`realtimeTokenSchema` is passthrough and unused).
5. Chef stock control is enforced in the route (`allowChefStockControl === false` → `403 FORBIDDEN`), so hiding the buttons in the app is not the only protection.
6. Settings updates are field-by-field (no mass assignment); staff updates accept only `name`, `role`, `active`.

## 6. Configuration and secret handling

- No secrets in the repository. `.env` and `demo-credentials.local.txt` are gitignored; `.env.example` lists names only.
- **Production startup validation** (`validateProductionSecrets`): refuses to start when `NODE_ENV=production` and `JWT_ACCESS_SECRET` or `COOKIE_SECRET` is missing/under 32 chars, or `MONGODB_URI` is missing. Development-only fallback secrets exist only when `NODE_ENV !== 'production'`.
- Demo seed: generates a random owner password and staff PINs; writes `demo-credentials.local.txt` with mode `0600`, never prints the password. Refuses to run when `NODE_ENV=production` unless `ALLOW_DEMO_SEED_IN_PRODUCTION=true`.
- Demo owner password can be pinned with `DEMO_OWNER_PASSWORD` (≥ 10 chars) for throwaway environments only.
- `OWNER_BOOTSTRAP_SECRET` is optional; when set, first-run setup requires it (constant-time compare). Set it on any public deployment.
- Credentials for Ably and Cloudinary are read from the environment; feature flags are derived from presence and reported to the UI so unconfigured services are never presented as live.
- `trust proxy` is `1` so `req.ip`, `req.protocol` and `req.get('host')` are correct one hop behind Vercel/Nginx. **If you run the API directly on a public interface with no proxy, change or remove this**, otherwise clients can spoof `X-Forwarded-For` and `X-Forwarded-Proto` (affects rate-limit keys and the `Origin` comparison).

## 7. What the tests cover

| Area | Evidence |
|---|---|
| Owner login, cookie flags, `/auth/owner/me`, logout | `apps/api/tests/api.spec.js` |
| CSRF: missing/wrong token → 403 on owner mutations; owner cookie rejected on staff routes; staff bearer rejected on owner routes | `api.spec.js` (integration + real-stack E2E) |
| Account lockouts, disabled accounts, wrong role counted as failure, generic 401, token version revocation after PIN reset/deactivation | `api.spec.js`, `unit.spec.js` (`auth.service` / `token.service` units) |
| Public payload strictness (price/identity keys rejected), idempotency replay/reuse, reservation atomicity, sold-out `ITEM_UNAVAILABLE` | `api.spec.js`, real-stack E2E |
| Invalid/inactive QR → 404 `QR_INVALID`; regenerated QR invalidates old link | `api.spec.js`, E2E |
| Waiter edits after kitchen start (`KITCHEN_STARTED`), already paid (`ORDER_ALREADY_PAID`), cancelled twice (`LINE_ALREADY_CANCELLED`), waiter `PREPARING` refused | `api.spec.js`, E2E |
| Mixed paid/unpaid settlement → 409; replay → `alreadyPaid: true` with no double aggregates; wrong table/staff bearer refused | `api.spec.js`, E2E |
| Employee responses contain no money/payment/tax keys (recursive key scan on login, menu, orders, prep, manual order, edits) | real-stack E2E; unit tests for strip helpers |
| Sales PDF, receipt PDF headers and `no-store`; receipt refused for unpaid; unregistered receipt not titled "TAX INVOICE" | `api.spec.js`, E2E |
| Speech text sanitisation and queue de-duplication by `eventId` | API unit tests; web `lib/speech.test.js` (11 tests) |
| Web: API error handling/CSRF header, UI primitives, formatting, uploads, orders selection, sales period URL state, public ordering page, owner login | web tests (72) |

## 8. Known gaps and findings

These are known and accepted for this portfolio build; none is hidden:

1. **In-memory rate limits.** `express-rate-limit` stores counters in process memory. On Vercel each function instance has its own counters, so IP limits are approximate across instances. Account lockouts (`Owner.failedAttempts`/`lockedUntil`, `Staff.failedAttempts`/`lockedUntil`) are persisted in MongoDB and work across instances. A production hardening step would use a shared store or Vercel Firewall rules.
2. **`trust proxy: 1` assumes exactly one trusted proxy hop.** Correct on Vercel and behind the documented Nginx setup; wrong (and spoofable) if the API is exposed directly. See §6.
3. **No email-based password recovery and no second factor** for the owner. Losing the password requires operator access to the environment/database. Acceptable for a single-owner, self-hosted-style product; not suitable as-is for untrusted multi-operator deployments.
4. **Staff logout is stateless.** A stolen bearer token remains valid until its 12-hour expiry unless the owner resets the PIN, deactivates the employee or changes the role (`tokenVersion` bump). Tokens live in SecureStore on device; transport is HTTPS in production.
5. **QR token encryption key is derived from `COOKIE_SECRET`.** Rotating that secret leaves stored QR ciphertext undecryptable; printed QR links still resolve by hash but the console cannot re-render the QR until regeneration. See §2.4.
6. **CSP `img-src` allows only self, data:, blob: and `res.cloudinary.com`.** The settings/menu schemas accept arbitrary `https://` image URLs, but images from other hosts will be blocked by the browser's CSP. Use Cloudinary (configured) or bundled local images. This is a consistency gap between validation and CSP, not an XSS risk.
7. **CSP `style-src` allows `'unsafe-inline'`** because React inline styles and some UI library styles require it. Scripts remain `'self'` only.
8. **CSP `connect-src` allows only `'self'` and `WEB_ORIGIN`.** If Ably realtime is enabled, the Ably client needs its endpoints reachable; verify the CSP against Ably's current WebSocket/HTTP hosts before enabling Ably in production (the realtime path was not live-tested here because no Ably credentials were used). If blocked, the app falls back to polling and remains functional.
9. **Cloudinary upload constraints are advisory.** The signature covers `folder` and `timestamp`; `allowedFormats` and `maxFileSizeBytes` are enforced by the client UI, not by the signature. Configure allowed formats/max size in the Cloudinary account or upload preset for server-side enforcement.
10. **6-digit PIN entropy.** Staff PINs have 10^6 possibilities; bcrypt cost 10 plus 5-attempt lockout and IP limiting is the mitigation. A shared or guessed PIN is limited by the lockout and by owner monitoring.
11. **No content sanitisation for notes/names beyond length limits and escaping.** Notes and dish names are rendered as text by React (escaped) and sanitised for speech; they are not interpreted as HTML. PDF text is WinAnsi-filtered.
12. **Demo credentials file.** `demo-credentials.local.txt` holds a generated password and PINs for local evaluation only; it is gitignored and regenerated on each API boot. The demo seed refuses production by default.
13. **No dependency audit was run** in this environment (no network install/audit step); `npm audit` should be run before any public deployment.
14. **No penetration test or formal threat model review** was performed; the E2E script and the integration tests exercise the controls listed in §7.
