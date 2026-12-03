# REST API (v1)

Base path: `/api/v1`. JSON only. Every route except `GET /health` requires a verified identity whose
profile is active; otherwise `401 UNAUTHENTICATED` (no/invalid/expired token) or `403 FORBIDDEN`
(valid identity, no active profile).

Production auth: `Authorization: Bearer <Supabase access token>`. The API verifies signature (JWKS,
or the legacy HS256 secret), issuer `${SUPABASE_URL}/auth/v1`, audience `authenticated` and expiry,
then loads the profile from the database on every request. Roles come only from the database.

## Endpoints

| Method | Route | Role | Notes |
| --- | --- | --- | --- |
| GET | `/health` | public | `{ data: { status: "ok" } }`, or 503. No config or user data. |
| GET | `/me` | both | `{ id, displayName, email, role }` |
| GET | `/books` | both | `q` (title/author, case-insensitive), `availability=all\|available\|unavailable\|archived`, `includeArchived` (librarian), `page` (default 1), `limit` (default 20, max 50). Members never see archived books. |
| GET | `/books/:id` | both | Book + availability. Member: `borrow { eligible, reason, message, activeLoanCount }`. Librarian: `circulation { activeLoans, overdueLoans, loans[] }`. |
| POST | `/books` | librarian | Body: `title`, `author`, `totalCopies` (int ≥ 0) + optional `description`, `category`, `isbn`, `coverUrl`, `publisher`, `publishedYear`, `shelfLocation`. `201`. |
| PATCH | `/books/:id` | librarian | Any subset of the fields above. `409 COPIES_BELOW_ACTIVE` if `totalCopies` < active loans. |
| POST | `/books/:id/archive` | librarian | `409 ACTIVE_LOANS_EXIST` while copies are out. Idempotent. |
| POST | `/loans` | member | Body: `{ bookId, operationId }` only (UUIDs). `201` new loan; `200` with `meta.replayed=true` for a repeated `operationId`. |
| GET | `/loans/me` | member | `status=active` (default, due soonest first) or `status=returned` (history). Paginated. |
| GET | `/loans` | librarian | `status=active\|overdue\|returned\|all`, `q` (member/book/author), `sort=urgency` (default: overdue first, then nearest due) `\|due_asc\|due_desc\|borrowed_desc\|returned_desc`, paginated. |
| POST | `/loans/:id/return` | both | Member: own loan only (another member's loan is `404`). Librarian: any loan, recorded as the actor. Idempotent: `meta.alreadyReturned=true` on repeat. |
| GET | `/dashboard` | both | Member: `activeLoans, maxActiveLoans, remainingSlots, overdueLoans`. Librarian: `catalogueTitles, totalCopies, availableCopies, activeLoans, overdueLoans, activeMembers, urgentLoans[]`. |

The API never accepts `memberId`, `role`, `dueAt`, `returnedAt` or `returnedBy` from a client:
borrow/return bodies are strict and unknown keys are rejected with `400`.

## Response shapes

```json
{ "data": { "id": "…", "bookId": "…", "dueAt": "2026-12-17T10:28:00.000Z", "status": "ACTIVE" } }
{ "data": [ … ], "page": 1, "limit": 20, "total": 12 }
{ "error": { "code": "BOOK_UNAVAILABLE", "message": "This book is no longer available.", "requestId": "…" } }
```

Loan `status`: `ACTIVE` | `OVERDUE` (computed, `now > dueAt`) | `RETURNED`.
Book `status`: `AVAILABLE` | `UNAVAILABLE` | `ARCHIVED`.

## Error codes

| HTTP | Codes |
| --- | --- |
| 400 | `INVALID_INPUT` (bad UUID, pagination, malformed JSON, unknown fields; `details[]` lists fields) |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` |
| 409 | `BOOK_UNAVAILABLE`, `LOAN_LIMIT_REACHED`, `DUPLICATE_ACTIVE_LOAN`, `COPIES_BELOW_ACTIVE`, `ACTIVE_LOANS_EXIST`, `IDEMPOTENCY_CONFLICT` |
| 413 | `PAYLOAD_TOO_LARGE` (body limit 16 KB) |
| 429 | `RATE_LIMITED` with `Retry-After` (30 writes/minute per user, counted in Postgres) |
| 500 / 503 | `INTERNAL_ERROR` / `SERVICE_UNAVAILABLE` with `Retry-After`. Never stack traces or SQL. |

Every response carries `X-Request-Id` (also accepted from the client), `Cache-Control: no-store` and
`X-Robots-Tag: noindex`.
