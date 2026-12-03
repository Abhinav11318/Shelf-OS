# Deployment runbook (Vercel + Supabase + SMTP)

Everything here runs on free tiers for a private, non-commercial pilot of up to 10 users. No plan
upgrade or paid service without the owner's approval. Free tiers carry no uptime guarantee.

## 0. Release blockers (resolve first)

- **SMTP sender.** Supabase's built-in email service is limited to project team addresses and heavily
  rate-limited, so it cannot be used for production OTP. Configure a free SMTP provider (e.g. Brevo,
  ~300 emails/day on its free plan) with a **verified sender and authenticated domain**. If no verified
  sender/domain is available for free, production OTP cannot be signed off; a domain may need budget.
- **Eligibility.** Vercel Hobby is for personal, non-commercial use. Confirm the pilot fits.
- **Accounts.** Owner access to the Vercel team (`abhinav-ee7b`), the Supabase project and the SMTP account.

## 1. Supabase project

1. Create a project in a region close to the Vercel functions (e.g. same AWS region as `iad1`/`bom1`).
2. Apply migrations with the **privileged** connection string (Session pooler or direct, port 5432):
   ```bash
   ./scripts/backup.sh            # before every migration once data exists
   MIGRATION_DATABASE_URL='postgres://postgres.<ref>:<db-password>@<pooler-host>:5432/postgres' \
     npm run --prefix scripts migrate
   ```
3. Give the app role a login and a strong password (store it in a password manager; never commit it):
   ```sql
   alter role shelfos_app with login password '<generate a long random password>';
   ```
   On Supabase's pooler the user name is `shelfos_app.<project-ref>`.
4. **Auth settings** (Dashboard → Authentication):
   - Sign In / Providers → Email: enabled; **Allow new users to sign up: OFF**; email OTP length 6 (the app accepts 6–8 digits); **OTP expiry 600 s** (10 min).
   - Rate limits: keep provider defaults or stricter; resend interval ≥ 60 s.
   - Emails → SMTP Settings: enable custom SMTP (host, port, user, password, verified sender).
   - Emails → Templates → *Magic Link*: show the code, e.g. `Your ShelfOS code is {{ .Token }}. It expires in 10 minutes.` (no link needed).
   - URL configuration: Site URL = the production frontend URL.
   - API → Data API: schema `shelfos` must **not** be in the exposed schemas list (default).
5. Note the **Project URL** and the **publishable (anon) key**. The service-role/secret key is used
   only by the operator's provisioning script and never goes into Vercel or the frontend.
6. Provision real users privately from the operator machine (max 10 active):
   ```bash
   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<secret> \
   MIGRATION_DATABASE_URL=<privileged url> \
     npm run --prefix scripts provision -- --file /secure/location/users.json
   # users.json: [{"email":"…","displayName":"…","role":"librarian"}, …]  (kept outside the repo)
   ```
7. Optional, for acceptance only: add the fictional catalogue (books only, never users/loans, never a reset):
   `npm run --prefix scripts seed -- --catalogue-only --confirm-remote-catalogue`

## 2. Backend Vercel project

Create a project from this repository with **Root Directory = `backend`** (Framework Preset: Express or
Other). Vercel detects `src/index.ts`, which default-exports the Express app.

Environment variables (Production; repeat for Preview with `APP_ENV=preview` and preview origins):

| Variable | Value |
| --- | --- |
| `APP_ENV` | `production` |
| `DATABASE_URL` | `postgres://shelfos_app.<ref>:<password>@<pooler-host>:6543/postgres` (transaction pooler) |
| `DB_SSL` | `verify-full` |
| `DB_CA_CERT` | Supabase root CA PEM (Dashboard → Database → SSL), `\n`-escaped, if verification fails without it |
| `DB_POOL_MAX` | `3` |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_JWT_AUDIENCE` | `authenticated` |
| `SUPABASE_JWT_SECRET` | only if the project still signs tokens with the legacy HS256 secret |
| `CORS_ALLOWED_ORIGINS` | the production frontend origin, e.g. `https://shelfos.vercel.app` |
| `CORS_ALLOWED_ORIGIN_PATTERNS` | optional regex for preview frontends, e.g. `^https://shelfos-[a-z0-9-]+-abhinav-ee7b\.vercel\.app$` |
| `COVER_URL_ALLOWED_HOSTS` | e.g. `<ref>.supabase.co` if covers live in Supabase Storage |
| `DEMO_MODE` | unset (the API refuses to start with it in production) |
| `LOG_LEVEL` | `info` |

Check: `curl https://<api-host>/api/v1/health` → `{"data":{"status":"ok"}}`; `curl https://<api-host>/api/v1/books` → `401` JSON.

## 3. Frontend Vercel project

The existing Vercel project `shelfos` can serve the frontend: set **Root Directory = `frontend`**.
`frontend/vercel.json` sets the build command (`npm run build`), output directory
(`dist/shelfos/browser`), the SPA fallback to `index.html` for paths without a file extension, and
security headers (CSP, HSTS, frame denial, `noindex`).

Environment variables (public values only; they are baked into the browser bundle):

| Variable | Value |
| --- | --- |
| `SHELFOS_API_BASE_URL` | `https://<api-host>/api/v1` |
| `SHELFOS_SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SHELFOS_SUPABASE_PUBLISHABLE_KEY` | publishable/anon key (the build refuses secret keys) |

If the API is hosted somewhere other than `*.vercel.app`, add it to `connect-src` in `frontend/vercel.json`.

## 4. Production smoke test (before sign-off)

1. Deep links: open `https://<frontend>/catalogue` and reload; assets load (no HTML served for `.js`).
2. Sign in as the librarian and as a member with real email codes; check expired, wrong and reused codes fail with a generic message; an unprovisioned email gets no access.
3. Member: borrow, see due date, return. Fourth active loan rejected.
4. Librarian: overdue filter, return on behalf of a member, add/edit a book, archive blocked with active loans.
5. Confirm no `X-Demo-User-Id` acceptance: `curl -H 'X-Demo-User-Id: <uuid>' https://<api>/api/v1/me` → 401.
6. Redeploy; data persists. Record warm vs cold API timings (target p95 reads ≤ 400 ms, writes ≤ 700 ms warm).
7. Record production URL, API URL and release commit in the README.

## 5. Operations

- **Monitoring owner:** _(name)_. Watch Vercel function errors/logs (JSON lines with `requestId`, route, status, duration), Supabase Auth logs (delivery), database size (500 MB free cap) and SMTP daily quota.
- **Paused project:** Supabase Free pauses inactive projects. Restore it from the dashboard, then run the smoke test.
- **Backups:** Supabase Free has no automatic backups. Run `scripts/backup.sh` weekly and before every migration (`BACKUP_PASSPHRASE` from the password manager). Quarterly, restore into a scratch non-production database: `./scripts/backup.sh --restore <file> <scratch-db-url>`.
- **Rollback:** Vercel → Deployments → previous production deployment → *Promote to Production* (both projects). Migrations are additive; if a migration must be reverted, restore the pre-migration backup into a new project and repoint `DATABASE_URL`.
- **Offboarding a user:** reconcile their active loans, then `npm run --prefix scripts provision -- --deactivate <email>`.
