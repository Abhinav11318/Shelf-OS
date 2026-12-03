# ShelfOS: Library Management System

A small, private library management web app for a neighbourhood library with up to 10 authorized users.
Members discover books, borrow and return copies, and track their loans. Librarians maintain the
catalogue and manage every active loan. Every lending rule is enforced on the server and in PostgreSQL.

| Layer | Stack |
| --- | --- |
| Frontend | Angular 22 (standalone components, signals, lazy routes), TypeScript, SCSS design tokens |
| Backend | Node.js 22 + Express 5 + TypeScript, Zod validation, Postgres.js |
| Database | PostgreSQL 16 (Supabase Free in production) with versioned SQL migrations |
| Auth | Supabase Auth passwordless email OTP (production); local-only demo user picker (development) |
| Tests | Vitest + Supertest (API, real Postgres transactions), Angular unit tests, Playwright end-to-end |
| Hosting | Two Vercel projects from this repo: `frontend/` and `backend/` |

> Private pilot. Do not make this repository public. Demo data is fictional and uses `@example.com` addresses.

## Repository layout

```
frontend/   Angular app (features: auth, member, librarian, books; core: api/auth/guards)
backend/    Express app (src/index.ts = Vercel entry, src/dev-server.ts = local), routes, services, repositories, tests
supabase/   migrations/ — versioned SQL, applied in order by scripts/migrate.ts
scripts/    migrate, idempotent fictional seed, private user provisioning, encrypted backup/restore
docs/       architecture.md, api.md, deployment.md, decisions.md (PRD traceability + open owner decisions)
```

## Local setup

Prerequisites: Node.js 22 (`.nvmrc`), npm 10, PostgreSQL 16 running locally (or `supabase start` for the
full local Supabase stack, which also provides `auth.users`).

```bash
# 1. Install (each folder has its own pinned lockfile)
npm ci --prefix backend && npm ci --prefix frontend && npm ci --prefix scripts

# 2. Create a local database and apply migrations (privileged local credential)
createdb shelfos_dev
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/shelfos_dev
npm run --prefix scripts migrate

# 3. Let the least-privilege app role log in locally (never reuse this password anywhere else)
psql "$DATABASE_URL" -c "alter role shelfos_app with login password 'shelfos_app_local'"

# 4. Seed fictional demo data (refuses non-local databases and APP_ENV=production)
npm run --prefix scripts seed            # idempotent
npm run --prefix scripts seed -- --reset # wipe local lending data first

# 5. Run API and app together (two terminals)
cp backend/.env.example backend/.env     # DEMO_MODE=true, local DB, CORS for :4200
(cd backend && set -a && . ./.env && set +a && npm run dev)   # http://localhost:3000/api/v1/health
(cd frontend && npm start)                                    # http://localhost:4200
```

### Demo mode (assignment mode)

With `DEMO_MODE=true` in `backend/.env` and the Angular development build, the sign-in page shows a
**Local demo mode** dropdown with the seeded users:

| User | Role | Seeded state |
| --- | --- | --- |
| Lena Librarian | librarian | |
| Asha Member | member | 2 active loans (one overdue) + 1 returned |
| Ben Member | member | 1 active loan on the last copy of a single-copy title + 1 returned |
| Chloe Member | member | no loans |

Demo identity is refused by design anywhere but local development: config rejects `DEMO_MODE` when
`APP_ENV` is `production`/`preview` or the database is not on localhost; the production identity
adapter rejects any request carrying `X-Demo-User-Id`; the `/demo/users` route does not exist; and
the production Angular build ships with `demoMode: false`.

## Tests

```bash
# API: 58 tests, including last-copy and loan-limit races using real SQL transactions
createdb shelfos_test && DATABASE_URL=postgres://postgres:postgres@localhost:5432/shelfos_test npm run --prefix scripts migrate
npm test --prefix backend
npm run lint --prefix backend && npm run typecheck --prefix backend

# Frontend unit tests, production build + 250 KB gzip initial-JS budget
npm test --prefix frontend
npm run build:check --prefix frontend

# End-to-end (starts API + app, resets the local dev DB to the seed)
npm run e2e --prefix frontend
```

CI (`.github/workflows/ci.yml`) runs all of the above against a Postgres 16 service, checks that
migrations and the seed are repeat-safe, that the seed refuses production, and scans for committed secrets.

## Business rules (enforced in Express + PostgreSQL)

- Loans last exactly 14 × 24 hours from database time (`CHECK due_at = borrowed_at + 336 hours`). Timestamps are UTC; the UI renders local time.
- At most 3 active loans per member, overdue included. One active loan per title per member (BR-07, partial unique index).
- Availability = `total_copies − active loans`, always derived. No mutable counter.
- Borrow and return run in READ COMMITTED transactions that lock **member → book → loan** in that order. Two members racing for the last copy: exactly one succeeds, the other gets `409 BOOK_UNAVAILABLE`.
- Borrow takes an `operationId`; repeating it returns the original loan, and reusing it for a different book is `409 IDEMPOTENCY_CONFLICT`. Return is idempotent and never frees a copy twice.
- Copy count can never drop below active loans; books with active loans cannot be archived. Nothing is hard-deleted.
- Overdue is computed (`now > due_at`), never stored.

See [docs/api.md](docs/api.md) for endpoints and error codes, and [docs/architecture.md](docs/architecture.md) for the data model.

## Deployment

Production runs as two Vercel projects (frontend and backend) from this repository, with Supabase
for Postgres + Auth and a free SMTP provider for OTP email. The full runbook, environment variables,
smoke tests, rollback and backup procedure are in [docs/deployment.md](docs/deployment.md).

Release record:

| | |
| --- | --- |
| Production app | https://shelfos-gilt.vercel.app (also https://shelfos-abhinav-ee7b.vercel.app) |
| API | https://shelfos-api-abhinav-ee7b.vercel.app/api/v1 (Vercel project `shelfos-api`, region `bom1`) |
| Database / Auth | Supabase project `jamhlwnjdexrpdawziko` (ap-south-1), transaction pooler `aws-0-ap-south-1.pooler.supabase.com:6543` |
| First live commit | `c609ccc` (3 Dec 2026) |

## AI usage note

This codebase was written with Claude (Anthropic) acting as a coding agent, from the project's PRD.
Tools used: Claude Code in a cloud session, with a local PostgreSQL 16, Node 22, the Angular CLI and
Playwright for verification.

Tasks assisted: schema and migrations, the Express API and transactional borrow/return logic, all
tests, the Angular application, CI and Vercel configuration, and this documentation.

Suggestions changed or rejected during the work, and why:

- **Rejected `lucide-angular`.** Its peer dependencies did not resolve against Angular 22, so icons
  are rendered from Lucide's ISC-licensed geometry by a small in-repo component, with no `innerHTML`.
- **Changed the lock strategy's privileges.** The first version gave the app role only `SELECT` on
  `profiles`, which made `SELECT … FOR UPDATE` fail with `permission denied`. Migration `0004` grants
  `UPDATE` on the `updated_at` column alone, so locking works and the app still cannot change roles.
- **Fixed the skip link.** With `<base href="/">`, a plain `href="#main"` navigated to `/`. The
  end-to-end test caught it; the link now moves focus to `<main>` directly.

The repository owner should review this note and add their own review steps before submission.
