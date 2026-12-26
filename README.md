# Venox Insurance

A full-stack insurance application: a React 19 + Vite customer app backed by a
secured Node/Express API and a PostgreSQL database.

- **Frontend:** Vite 7, React 19, `lucide-react`, plain CSS design system.
- **Backend:** Express 5, Zod validation, PostgreSQL (`pg` in production,
  embedded PGlite for local development/tests).
- **Auth:** bcrypt password hashing, short-lived JWT access tokens, rotating
  refresh tokens in httpOnly cookies, TOTP MFA, CSRF double-submit protection,
  role-based access control (customer / support agent / admin).
- **Payments:** Stripe Checkout in production (card data never touches Venox);
  a clearly-marked sandbox provider for local development and tests.

> **Security honesty:** this project implements defence-in-depth and follows
> OWASP guidance, but no application is “hack-proof”. Keep dependencies patched,
> run the test suite, review audit logs, and follow the production checklist.

---

## Quick start (local development)

Requirements: Node.js 20+ and npm. No local PostgreSQL or Docker is required —
development uses an embedded PostgreSQL (PGlite) database stored under
`server/.data/pg`.

```powershell
npm.cmd install

# Terminal 1 — API on http://127.0.0.1:4000
npm.cmd run dev:api

# Terminal 2 — frontend on http://127.0.0.1:5173
npm.cmd run dev
```

Open <http://localhost:5173>. The seeded demo account is:

| Email           | Password   |
| --------------- | ---------- |
| `demo@venox.app` | `demo1234` |

The Login screen has a **Use demo account** button that fills these in.

### npm scripts

| Script            | Purpose                                                        |
| ----------------- | -------------------------------------------------------------- |
| `npm run dev`     | Vite dev server (proxies `/api`, `/webhooks`, `/uploads` to 4000) |
| `npm run dev:api` | API with file watching                                         |
| `npm run api`     | API without watching                                           |
| `npm run seed`    | Apply migrations and seed plans/support/demo data              |
| `npm run test`    | Backend contract, security and permission tests                |
| `npm run build`   | Production frontend build                                      |
| `npm run preview` | Serve the production build (also proxies the API)              |

---

## Configuration

Copy `.env.example` to `.env` and adjust. Configuration is read once at startup
and validated; the API refuses to boot with unsafe production settings.

### Core

| Variable          | Default                         | Notes                                              |
| ----------------- | ------------------------------- | -------------------------------------------------- |
| `NODE_ENV`        | `development`                   | `production` enables strict guards and Stripe-only  |
| `HOST` / `PORT`   | `127.0.0.1` / `4000`            | Bind the API behind a TLS reverse proxy            |
| `CORS_ORIGINS`    | `http://localhost:5173,...`     | Comma-separated allow-list; production must be https |
| `TRUST_PROXY`     | `1`                             | Set to the number of trusted proxy hops            |
| `LOG_LEVEL`       | `info` (`silent` in tests)      | Structured JSON logs via pino                      |

### Secrets (required in production)

| Variable                | Notes                                                        |
| ----------------------- | ------------------------------------------------------------ |
| `JWT_SECRET`            | ≥ 32 chars; signs access and MFA challenge tokens            |
| `REFRESH_TOKEN_SECRET`  | ≥ 32 chars; refresh-token hashing                            |
| `DATA_ENCRYPTION_KEY`   | 32 bytes, base64 or 64 hex chars; AES-256-GCM field encryption |
| `STRIPE_SECRET_KEY`     | Required when `PAYMENTS_PROVIDER=stripe`                     |
| `STRIPE_WEBHOOK_SECRET` | Required when `PAYMENTS_PROVIDER=stripe`                     |
| `SANDBOX_WEBHOOK_SECRET`| Dev/test webhook signing; generated automatically locally    |

In development, secrets are generated once into the git-ignored
`server/.data/dev-secrets.json`. Production never reads that file: every secret
must come from the environment or a secrets manager (AWS Secrets Manager, GCP
Secret Manager, Azure Key Vault, Vault, etc.).

### Database

| Variable          | Default              | Notes                                                    |
| ----------------- | -------------------- | -------------------------------------------------------- |
| `DB_DRIVER`       | `auto`               | `auto` uses `pg` if `DATABASE_URL` is set, else PGlite   |
| `DATABASE_URL`    | —                    | e.g. `postgres://user:pass@host:5432/venox?sslmode=require` |
| `DB_SSL`          | enabled              | `disable` only inside a trusted private network          |
| `DB_SSL_REJECT_UNAUTHORIZED` | `true`     | Keep enabled in production                               |
| `DB_POOL_MAX`     | `10`                 | PostgreSQL pool size                                     |
| `PGLITE_DIR`      | `server/.data/pg`    | Local development database directory                     |

### Payments

| Variable              | Notes                                                     |
| --------------------- | --------------------------------------------------------- |
| `PAYMENTS_PROVIDER`   | `sandbox` (dev default) or `stripe` (forced in production) |
| `STRIPE_SUCCESS_URL`  | Must include `?checkout=success&session_id={CHECKOUT_SESSION_ID}` |
| `STRIPE_CANCEL_URL`   | e.g. `https://app.example.com/?checkout=cancel`            |

### Seeding and uploads

| Variable           | Notes                                                        |
| ------------------ | ------------------------------------------------------------ |
| `SEED_DEMO`        | `false` disables demo data; production requires a strong `DEMO_PASSWORD` if enabled |
| `DEMO_EMAIL` / `DEMO_PASSWORD` | Demo credentials (development only by default)    |
| `UPLOAD_DIR`       | Avatar storage directory (mount a persistent volume in production) |
| `MAX_UPLOAD_BYTES` | Avatar size limit, default 2 MB                              |

---

## Architecture

```
src/                    Frontend
  lib/api.js            Fetch client: bearer token, CSRF, refresh-retry
  lib/store.jsx         Async API-backed application state
  screens/              Onboarding, auth, tabs and stack screens

server/src/
  app.js                Express app factory and middleware order
  index.js              Startup, migrations, seed, graceful shutdown
  config.js             Validated environment/secret configuration
  crypto.js             AES-256-GCM encryption, blind indexes, TOTP, hashing
  db/                   Driver abstraction, migrations, seed data
  security/             Passwords, tokens, rate limiting, validation
  middleware/           Auth/RBAC, request context, origin/content guards
  services/             Domain logic (users, plans, policies, claims, payments…)
  routes/               HTTP routers (auth, account, plans, policies, claims,
                        payments, notifications, support, admin, webhooks)
  test/                 Node test runner + Supertest suites
```

### Money

Database columns store integer **cents**. API responses convert to dollars to
match the existing frontend contract; the client never controls prices — the
server prices plans and add-ons authoritatively before creating an intent.

### Sessions

- Access token: short-lived JWT (15 min default), kept in memory/sessionStorage.
- Refresh token: httpOnly, `SameSite=Strict`, path-scoped cookie; rotated on
  every refresh. Replaying a rotated token revokes the entire token family.
- CSRF: a readable `venox_csrf` cookie plus `X-CSRF-Token` header must match the
  session’s stored hash on refresh/logout.
- MFA: TOTP secret encrypted at rest, one-time counter tracking prevents code
  replay. Login returns a short-lived challenge token instead of a session.

### Data protection

- Emails, phone numbers, dates of birth, addresses and MFA secrets are encrypted
  with AES-256-GCM. Email lookup uses a keyed blind index.
- Passwords are hashed with bcrypt (cost 12 in production, 4 in tests).
- Card digits, CVV and PINs are never stored or logged. Sandbox card entry keeps
  only brand, last four and expiry; production uses Stripe tokens/Checkout.
- Audit logs record security-relevant actions without sensitive payloads.
- Uploaded avatars are limited by size, MIME allow-list and magic-byte checks,
  stored with random non-guessable names.

### Rate limiting

A PostgreSQL-backed fixed-window limiter is safe across multiple API instances.
Global API traffic is capped, and login, MFA, registration, password reset,
payment, claim and support endpoints have tighter per-action limits. Swap the
store for Redis/Upstash if you need higher throughput.

---

## API overview

All endpoints are under `/api`; authenticated routes expect
`Authorization: Bearer <accessToken>`. Errors use
`{ error: { code, message, fields?, requestId } }`.

| Area          | Endpoints                                                        |
| ------------- | ---------------------------------------------------------------- |
| Health        | `GET /health`, `/health/live`, `/health/ready`                   |
| Auth          | `POST /auth/register`, `/auth/login`, `/auth/mfa/verify`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, `/auth/password`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/mfa/setup`, `/auth/mfa/enable`, `/auth/mfa/disable`; `GET /auth/sessions`; `DELETE /auth/sessions/:id` |
| Account       | `GET/PATCH /account/me`, `POST /account/avatar`, `GET/PATCH /account/me/settings`, `GET /account/me/export`, `DELETE /account/me` |
| Plans         | `GET /plans`, `GET /plans/:id`                                   |
| Policies      | `GET /policies`, `GET /policies/:id`, `PATCH /policies/:id`, `POST /policies/:id/renew`, `/policies/:id/cancel` |
| Claims        | `GET/POST /claims`, `GET /claims/:id`, `POST /claims/:id/withdraw`, `/claims/:id/documents` |
| Payments      | `GET /payments/config`, `POST /payments/intents`, `/payments/intents/:id/confirm`, `POST /payments/checkout`, `/payments/checkout/confirm`, `GET /payments/transactions[/:id]`, `GET/POST /payments/methods`, `DELETE /payments/methods/:id`, `POST /payments/methods/:id/primary` |
| Notifications | `GET /notifications`, `POST /notifications/:id/read`, `/notifications/read-all`, `DELETE /notifications` |
| Support       | `GET /support/overview`, tickets/messages (`/support/tickets…`); staff queue under `/support/staff` |
| Admin         | `GET /admin/stats`, `/admin/users`, `PATCH /admin/users/:id`, `/admin/policies`, `/admin/claims`, `PATCH /admin/claims/:id`, `/admin/transactions`, `/admin/audit` |
| Webhooks      | `POST /webhooks/stripe`, `POST /webhooks/sandbox` (raw body, signature verified) |
| Dev (non-prod only) | `POST /dev/reset-demo` — demo account only; returns 403 for everyone else and is unmounted in production |

Every customer-scoped query filters by the authenticated user id, so one
customer cannot read or mutate another customer’s policies, claims, transactions,
tickets or payment methods.

### Payments in the browser

- **Sandbox (development):** the Checkout screen can show saved cards or the
  card form. The API validates the number with Luhn, keeps only brand/last4/expiry
  and discards digits immediately. Confirmation is made server-side and recorded
  with an idempotency key.
- **Stripe (production):** the app creates a Checkout Session and redirects to
  Stripe. On return, `?checkout=success&session_id=…` is confirmed server-side
  before a policy/transaction is created. A webhook can finalize the same intent
  safely — idempotency and unique webhook event ids prevent duplicates.

---

## Testing

```powershell
npm.cmd run test
```

The suite runs against in-memory PGlite with isolated processes per file. It
covers:

- registration/login validation, generic credential errors, password policy;
- refresh rotation, replay detection and token-family revocation;
- CSRF enforcement, logout invalidation, MFA setup/enable/challenge;
- rate limits, security headers, JSON 404s;
- RBAC: customer → admin/staff denials, support-agent and admin access,
  self-demotion protection, profile-mass-assignment protection;
- IDOR: cross-customer policies, claims, transactions and support tickets;
- payment validation, idempotent intents/confirmation, duplicate-plan refusal;
- webhook signature rejection, signed sandbox finalization and replay handling;
- card-data minimisation (full number never written to the database);
- avatar magic-byte validation and profile update.

Recommended operational checks (run regularly in CI):

```powershell
npm.cmd audit --omit=dev
npm.cmd audit
npm.cmd run build
```

---

## Production deployment checklist

1. **TLS everywhere.** Terminate HTTPS at a reverse proxy/load balancer, redirect
   HTTP → HTTPS, and keep `TRUST_PROXY` correct so client IPs are accurate.
   Helmet enables HSTS in production.
2. **Secrets.** Inject `JWT_SECRET`, `REFRESH_TOKEN_SECRET`,
   `DATA_ENCRYPTION_KEY`, `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` from a
   secrets manager. Never commit `.env` or `server/.data/`.
3. **Database.** Set `DB_DRIVER=pg` and a TLS `DATABASE_URL`. Apply migrations
   from `server/src/db/migrations` during deploy (`npm run seed` is idempotent).
4. **CORS.** Set `CORS_ORIGINS` to explicit `https://` origins only; the API
   refuses wildcard or non-HTTPS origins in production.
5. **Payments.** Set `PAYMENTS_PROVIDER=stripe`; the sandbox provider is disabled.
   Point the Stripe webhook at `https://api.example.com/webhooks/stripe` and
   verify the signing secret.
6. **Persistent storage.** Mount a persistent volume for `UPLOAD_DIR` (avatars)
   and serve `/uploads` from the app or a CDN. Configure backups.
7. **Process supervision.** Run `npm run build` for the frontend and serve
   `dist/` via a static host/CDN. Run the API under systemd, PM2, Kubernetes or
   a container platform with health checks on `/api/health/ready`.
8. **Observability.** Ship structured logs to your log platform, alert on 5xx,
   auth failures, rate-limit spikes and webhook failures. Review audit logs.
9. **Dependencies.** Run `npm audit` in CI, enable Dependabot/Renovate, and patch
   promptly. Re-run the test suite after upgrades.

### Database least privilege

Create separate roles instead of using a superuser:

```sql
-- Application runtime: DML only, no schema changes.
CREATE ROLE venox_app LOGIN PASSWORD '...';
GRANT CONNECT ON DATABASE venox TO venox_app;
GRANT USAGE ON SCHEMA public TO venox_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO venox_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO venox_app;

-- Migrations: owns the schema, used only during deploy.
CREATE ROLE venox_migrator LOGIN PASSWORD '...';
ALTER DATABASE venox OWNER TO venox_migrator;
```

Revoke `PUBLIC` schema creation if your platform allows it, restrict network
access to the database (VPC/private subnet/security group), and require TLS.

### Encrypted backups and recovery

- Use your provider’s managed PostgreSQL with automated, **encrypted** backups
  and point-in-time recovery (PITR), or run `pg_dump` with client-side encryption
  (e.g. `age`/GPG) and store copies in a separate account/region.
- Example encrypted logical backup:
  `pg_dump "$DATABASE_URL" --format=custom | age -r <public-key> > venox-$(date +%F).dump.age`
- Test restores regularly into a staging database. Suggested targets: RPO ≤ 15
  minutes (PITR), RTO ≤ 2 hours; document and rehearse the restore runbook.
- Keep at least one immutable/offline copy to reduce ransomware risk. Encrypt
  backups at rest and in transit, and restrict who can decrypt them.
- Rotating `DATA_ENCRYPTION_KEY` requires re-encrypting encrypted columns; plan a
  key-versioning migration before rotating in production.

### Health and graceful shutdown

`GET /api/health/ready` returns 503 when the database is unreachable. The server
handles `SIGINT`/`SIGTERM`, stops accepting connections, closes the database and
exits; give the orchestrator a termination grace period of at least 15 seconds.

---

## Frontend integration notes

- `src/lib/api.js` holds the access token in memory (sessionStorage backup),
  reads the CSRF cookie, retries once after a refresh on 401, and normalises API
  errors for screens.
- `src/lib/store.jsx` bootstraps the session once, loads user/policies/claims/
  transactions/notifications/payment methods, and exposes async actions. Screens
  `await` these actions and display returned errors as toasts.
- Login supports the MFA challenge step. Settings supports TOTP setup (QR code +
  manual secret) and disable-with-password.
- Checkout uses saved cards only in sandbox mode; with Stripe it redirects to the
  hosted Checkout and confirms the returned session server-side.
- The Vite dev/preview servers proxy `/api`, `/webhooks` and `/uploads` to
  `http://127.0.0.1:4000` (override with `VITE_API_PROXY`).
