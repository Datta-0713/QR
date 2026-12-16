# Food QR — Free Deployment Guide (Vercel Hobby + MongoDB Atlas M0 + optional Ably / Cloudinary / Expo)

> **Status: nothing in this guide has been executed for you.** No Vercel project, Atlas cluster, Ably app, Cloudinary account or Expo project was created; nothing was pushed to a remote repository; no environment variables were configured anywhere outside local files. This document describes the intended $0, no-card deployment path using the repository's existing configuration (`vercel.json`, `api/index.js`, `.env.example`). Verify each provider's current free-tier terms at signup — plans and limits can change.

## 1. What runs where

```
https://<your-domain>.vercel.app
├── /                    static Vite build (apps/web/dist) from the Vercel CDN
├── /owner/*, /q/:token  client-side routes → rewritten to /index.html
└── /api/(.*)            rewritten to the Node function api/index.js → apps/api/src/app.js
                         (Express 5, same origin → first-party cookies, no CORS)

MongoDB Atlas M0 (free shared cluster, replica set) ← Mongoose from the function
Ably Free (optional)      ← server publishes; owner console & mobile subscribe with scoped tokens
Cloudinary Free (optional) ← browser/mobile uploads directly using server-signed params
Expo (free)               ← employee app bundled for Android / run through Expo Go or EAS
```

- **Same origin** is the key property: the owner session cookie and CSRF cookie are first-party, CSP `connect-src` allows `'self'`, and the web client calls `/api/v1/...` relative paths. No CORS configuration exists or is needed for the web app.
- **No cron, no background worker, no persistent disk.** Preparation rows are created lazily; PDFs are generated in memory; order numbers use an atomic `Counter` document.
- **No gateway, no email service, no SMS service** → no other paid or card-requiring dependency.

`vercel.json` (already committed at the `Food QR` root):

```json
{
  "framework": "vite",
  "installCommand": "npm install",
  "buildCommand": "npm run build",
  "outputDirectory": "apps/web/dist",
  "functions": { "api/index.js": { "includeFiles": "apps/api/src/**" } },
  "rewrites": [
    { "source": "/api/(.*)", "destination": "/api" },
    { "source": "/((?!api/).*)", "destination": "/index.html" }
  ],
  "headers": [{ "source": "/api/(.*)", "headers": [{ "key": "Cache-Control", "value": "no-store" }] }]
}
```

`api/index.js` imports `apps/api/src/app.js` and default-exports the Express app; it never calls `listen()`. Every `/api/*` request passes through the lazy `ensureDatabase()` middleware, which connects once per warm function instance.

## 2. Prerequisites

| Account / tool | Needed for | Card required? |
|---|---|---|
| GitHub (or another Git host) | Pushing this folder so Vercel can build it — **you** push; this workspace has not | No |
| Vercel account (Hobby plan) | Hosting the static site + the Express function | No card for Hobby. Hobby is intended for personal, non-commercial projects; review Vercel's terms if this is for a commercial restaurant and move to a paid plan if required. |
| MongoDB Atlas account (M0 free cluster) | Persistent database with transactions (Atlas clusters are replica sets) | No card for M0 (shared free tier). |
| Ably account (Free plan) — **optional** | Live realtime updates instead of the 7-second polling fallback | No card for Free. |
| Cloudinary account (Free plan) — **optional** | Dish/logo image uploads instead of bundled placeholders | No card for Free. |
| Expo account + EAS — **optional** | Building an installable Android APK/AAB | Free tier available; no `eas.json` is shipped — see §8. |

Local tools: Node.js + npm (verified with Node 26.15.0 / npm 11.21.3), Git. Nothing here was verified against a live provider.

## 3. Step 1 — Create the MongoDB Atlas M0 cluster

1. Create a free **M0** cluster (any region close to your Vercel function region, e.g. Mumbai `ap-south-1` for an Indian restaurant).
2. **Database Access** → add a dedicated user with a strong password and `readWrite` on the `foodqr` database only.
3. **Network Access** → add an IP access entry. Vercel Functions do not have fixed outbound IPs on Hobby, so you will typically allow `0.0.0.0/0` and rely on the strong database credentials; tighten this if you add static egress.
4. Copy the connection string and add the database name `foodqr`:

   ```
   mongodb+srv://<user>:<url-encoded-password>@<cluster>.mongodb.net/foodqr?retryWrites=true&w=majority
   ```

5. Transactions (`withTransaction`) are required for order creation, waiter edits, settlement and preparation updates; Atlas replica sets support them out of the box. Do not point the app at a standalone MongoDB (it will fail on the first transactional write).

Storage expectation: a single restaurant's menu, orders and daily aggregates are tiny (kilobytes per day); the 512 MB M0 tier is ample for years of text data. Images live in Cloudinary, not in MongoDB.

## 4. Step 2 — Generate secrets

Generate long random values locally (never reuse the development fallbacks; production refuses secrets shorter than 32 characters):

```bash
node -e "console.log('JWT_ACCESS_SECRET='+require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('COOKIE_SECRET='+require('crypto').randomBytes(48).toString('hex'))"
node -e "console.log('OWNER_BOOTSTRAP_SECRET='+require('crypto').randomBytes(24).toString('hex'))"
```

- `JWT_ACCESS_SECRET` signs owner and staff JWTs.
- `COOKIE_SECRET` is the HMAC key for CSRF tokens **and** the passphrase from which the QR-token encryption key is derived (SHA-256 of `food-qr:<COOKIE_SECRET>`). **Do not rotate it casually later**: existing table QR ciphertexts become undecryptable (printed links keep working by hash, but the console shows empty QR images until you regenerate each table's QR). If you must rotate it, plan to regenerate all table QRs.
- `OWNER_BOOTSTRAP_SECRET` gates the one-time owner setup form. Set it on any public deployment so a stranger cannot claim the owner account first.

Keep these values out of the repository; enter them only in the Vercel dashboard (or `vercel env add`).

## 5. Step 3 — Deploy to Vercel

1. Push the `Food QR` folder to your own Git repository. If it lives inside a larger repository, set Vercel's **Root Directory** to `Food QR`; if it is its own repository, leave the root as is. The `vercel.json` at that root is picked up automatically (Framework Preset: Vite, Output Directory: `apps/web/dist`, Build Command `npm run build`).
2. Create the project in Vercel and add these **Environment Variables** (Production; add Preview too if you want preview deployments):

   | Variable | Value | Required |
   |---|---|---|
   | `NODE_ENV` | `production` | Yes — enables secure cookies, strict secret validation, no debug errors, refuses demo seeding |
   | `MONGODB_URI` | `mongodb+srv://…/foodqr?retryWrites=true&w=majority` | Yes |
   | `JWT_ACCESS_SECRET` | ≥ 32 random chars | Yes |
   | `COOKIE_SECRET` | ≥ 32 random chars | Yes |
   | `OWNER_BOOTSTRAP_SECRET` | random value (kept for the setup step only) | Strongly recommended |
   | `WEB_ORIGIN` | `https://<your-domain>` (no trailing slash) | Yes |
   | `APP_BASE_URL` | `https://<your-domain>` (base of table QR links) | Yes |
   | `ABLY_API_KEY` | `appId.keyId:secret` | Optional |
   | `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | from Cloudinary | Optional (all three or none) |
   | `LOG_LEVEL` | `info` or `silent` | Optional |

   Notes:
   - Use the **exact production hostname** (including a custom domain if you add one later) for `WEB_ORIGIN` — the CSRF `Origin` check and CSP `connect-src` read it. If you add a custom domain, update both variables and redeploy.
   - There is **no `PORT`** on Vercel; the function entry never listens on a port.
   - **Never set `ALLOW_DEMO_SEED_IN_PRODUCTION=true`** and do not run `npm run seed:demo` against the production database. `server.js` auto-seeding only exists for the local embedded database and is not used by the Vercel function.
   - Do not set `DISABLE_DEMO_SEED` or `DEMO_OWNER_PASSWORD` in production.
3. Deploy. The first build runs `npm install` at the root (workspaces) and `npm run build` (Vite → `apps/web/dist`). The `api/index.js` function bundles `apps/api/src/**` via `includeFiles`.
4. Verify:
   - `GET https://<your-domain>/api/v1/health` → `{ "status": "ok", "service": "food-qr-api", "database": "connected", … }`.
   - `https://<your-domain>/` loads the landing page; `/owner/login` loads the sign-in (or first-run setup) form.
   - A direct visit to `/owner/orders` returns the SPA (rewrite to `/index.html`), not a 404.

If the health check returns `503 degraded`, the function cannot reach Atlas — check the connection string, the database user's password encoding and the Network Access entry.

## 6. Step 4 — Create the single owner account

Two equivalent options; both refuse if an owner already exists.

**Option A — first-run setup form (recommended):**

1. With `OWNER_BOOTSTRAP_SECRET` set, open `https://<your-domain>/owner/login`.
2. The form switches to **first-run setup** while `GET /auth/owner/status` reports `ownerExists: false`: name, restaurant name, email, password (≥ 10 chars) and the bootstrap secret.
3. Submitting creates the owner + default settings, signs you in and sets the session cookies. You can then remove `OWNER_BOOTSTRAP_SECRET` from Vercel (not strictly necessary once an owner exists, because setup returns `409 OWNER_ALREADY_EXISTS`).

**Option B — CLI against Atlas from your machine:**

```powershell
$env:MONGODB_URI="mongodb+srv://…/foodqr?retryWrites=true&w=majority"
$env:OWNER_NAME="Your Name"
$env:OWNER_EMAIL="you@example.com"
$env:OWNER_PASSWORD="a-long-password"
$env:RESTAURANT_NAME="Your Restaurant"
npm run create:owner
```

The CLI reads the password from the environment and never prints it.

Then, in the owner console:
1. **Settings** — restaurant name, address, phone, logo, timezone (`Asia/Kolkata`), business-day cutover (`00:00` default), GST registration (leave GST off unless registered), receipt prompt, voice preferences.
2. **Tables & QR** — add each table; copy or download its QR (the QR encodes `APP_BASE_URL/q/<token>`; make sure `APP_BASE_URL` is the public HTTPS domain before printing).
3. **Menu** — categories, dishes, portions, base unit, standard daily quantity; images are optional (Cloudinary upload if configured, else a bundled placeholder or an allowed URL).
4. **Employees** — create CHEF/WAITER accounts with unique codes and 6-digit PINs; share the codes/PINs with staff privately.
5. **Daily Preparation** — verify today's rows start at each dish's standard quantity.

## 7. Step 5 — Optional Ably Free (live realtime)

Without Ably the product is fully functional: the owner console polls every 7 s when realtime is unavailable, the mobile app refreshes on focus/actions and shows its connection state, and speech announcements are delivered from fetched data only when realtime events arrive. With Ably:

1. Create an Ably app (Free plan) and copy an **API key with publish + subscribe** rights for the server (`ABLY_API_KEY=appId.keyId:secret`). Keep it server-side only (never prefix with `VITE_` or `EXPO_PUBLIC_`).
2. Set `ABLY_API_KEY` in Vercel and redeploy. `GET /owner/settings` will report `features.ably: true`; `POST /realtime/token` will return a `tokenRequest`.
3. How it is scoped: the server computes the caller's role from the verified cookie/bearer and returns a token request with `subscribe` capability on exactly one channel `fq:<settingsId>:<owner|chef|waiter>`, TTL 1 hour, `clientId <role>:<actorId>`. Clients cannot publish or subscribe to another role's channel.
4. **CSP check:** `connect-src` is currently `'self'` + `WEB_ORIGIN`. Ably's client connects to Ably's HTTPS/WebSocket endpoints; if the browser console shows CSP violations for Ably hosts, add the required Ably origins to `connectSrc` in `apps/api/src/app.js` and redeploy. This path was **not live-tested** in this build (no Ably credentials were used).

## 8. Step 6 — Optional Cloudinary Free (image uploads)

1. Create a Cloudinary account (Free plan) and copy Cloud Name, API Key and API Secret from the dashboard.
2. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` in Vercel and redeploy. `GET /owner/settings` then reports `storage.configured: true` and `features.cloudinary: true`.
3. Uploads: the browser asks `POST /owner/uploads/sign` for a signature scoped to the folder `food-qr/menu` or `food-qr/branding`, then uploads the file directly to `https://api.cloudinary.com/v1_1/<cloud>/image/upload` with `file`, `api_key`, `timestamp`, `folder`, `signature` and saves the returned HTTPS URL via the normal menu/settings endpoints. `img-src` in the CSP already allows `https://res.cloudinary.com`.
4. Deletion only accepts public ids under `food-qr/`.
5. Without these variables the app still works with the 19 bundled SVG dish images and clear "demo mode" messaging; signing returns `503 STORAGE_NOT_CONFIGURED`.
6. This path was **not live-tested** in this build (no Cloudinary credentials were used). The `allowedFormats`/size limits returned by the sign endpoint are enforced client-side; configure them on the Cloudinary side if you need server enforcement.

## 9. Step 7 — Employee app (Expo, Android-first)

No app-store publication was attempted. Options for your own build:

**Development / evaluation (no build):**
```bash
cp apps/mobile/.env.example apps/mobile/.env
# edit EXPO_PUBLIC_API_URL to https://<your-domain> (no trailing slash, no /api/v1)
npm run dev:mobile
```
Then open the project in Expo Go or an Android emulator. The API is called cross-origin from the native app with `Authorization: Bearer`; no CORS is required for native clients.

**Installable Android build (EAS Free — manual setup, not shipped):**
- No `eas.json` is included and no EAS project exists. Creating one requires your Expo account:
  `npx eas-cli login`, `npx eas-cli init` (creates the project id and writes `eas.json`), then `npx eas-cli build -p android --profile preview` (or `production`).
- `apps/mobile/app.json` already sets the Android package `com.foodqr.employee`, scheme `foodqr`, edge-to-edge and light theme.
- **Not verified:** building with EAS, installing on a physical device, speaking through `expo-speech` on a device, and speaking Hindi on any device were not run in this environment. The only mobile verification performed is `expo export --platform android` (Metro bundle, 853 modules, 2.5 MB Hermes bytecode) and lint.

## 10. Free-tier and no-card status

| Service | Plan used by this guide | Free / no card (as published at the time of writing) | Verified by us? |
|---|---|---|---|
| Vercel | Hobby | Free, no card required for Hobby (personal/non-commercial projects; check current terms) | No |
| MongoDB Atlas | M0 shared cluster | Free, no card required for M0 | No |
| Ably | Free | Free tier with monthly limits; no card required to start | No |
| Cloudinary | Free | Free monthly credits; no card required to start | No |
| Expo / EAS | Free tier | Free for development and limited EAS builds; check current build queue/limits | No |
| Git host | Your existing account | Free plans available | No |

The application itself has **no paid dependency**: local development needs no account at all (embedded MongoDB + demo placeholders + polling fallback). Provider terms and limits change; confirm at signup before relying on them.

## 11. Post-deployment checklist

- [ ] `GET /api/v1/health` returns `status: ok`, `database: connected`.
- [ ] `/owner/login` shows sign-in (after setup) and rejects a wrong password; 8 wrong attempts lock the account for 15 minutes.
- [ ] First-run setup refused after the owner exists (`409 OWNER_ALREADY_EXISTS`); `OWNER_BOOTSTRAP_SECRET` was set during setup.
- [ ] Cookies on the owner session are `Secure`, `HttpOnly` (session) and `SameSite=Lax`; owner mutations without `X-CSRF-Token` return `403`.
- [ ] Add a table → open its public URL on a phone → place a small test order → it appears on the owner Orders board and reserves stock on Daily Preparation.
- [ ] Settle the test ticket → Sales Today increases → receipt PDF downloads; the title is `RECEIPT` unless GST is enabled **and** registered.
- [ ] Sign in on the mobile app with a CHEF and a WAITER account → role restrictions hold (waiter cannot open preparation; waiter cannot start preparing; chef cannot serve).
- [ ] Demo seed was **not** run on the production database; `ALLOW_DEMO_SEED_IN_PRODUCTION` is unset.
- [ ] If Ably is enabled: realtime indicator shows realtime, not polling; CSP has no console violations from Ably hosts.
- [ ] If Cloudinary is enabled: uploading a dish image succeeds and the image displays under `res.cloudinary.com`.

## 12. Operations notes

- **Function region:** choose the Vercel function region nearest the Atlas cluster and the restaurant to keep transaction latency low.
- **Restarting / redeploying** does not reset data on Atlas (unlike the local embedded database). Backups are handled by Atlas (M0 has limited snapshot/restore options; an occasional `mongodump` from a local machine is a pragmatic free backup).
- **Secret rotation:** changing `COOKIE_SECRET` invalidates owner sessions and, as noted in §4, breaks decryption of stored QR ciphertexts until each table's QR is regenerated. Changing `JWT_ACCESS_SECRET` invalidates all owner and staff sessions (users simply sign in again). Rotating `OWNER_BOOTSTRAP_SECRET` has no effect once the owner exists.
- **Rate limits on serverless** are per function instance; account lockouts are persisted in MongoDB. If abusive traffic becomes a problem, add Vercel Firewall rules or a shared rate-limit store (see [SECURITY.md](SECURITY.md) §8).
- **No cron jobs** are needed or configured; nothing expires on a schedule. Orders from previous business days simply stop appearing on the live board and remain in the database for sales aggregates and audit.
- **Custom domain:** if you attach one, update `WEB_ORIGIN` and `APP_BASE_URL` and redeploy; QR codes already printed with the old base URL keep pointing at the old hostname — regenerate QRs if the domain changes.
