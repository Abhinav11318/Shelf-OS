import type { Queryable, Tx } from '../db.js';
import { LOAN_HOURS, loanStatus, type LoanStatus } from '../domain.js';

export interface LoanRow {
  id: string;
  member_id: string;
  book_id: string;
  borrowed_at: Date;
  due_at: Date;
  returned_at: Date | null;
  returned_by: string | null;
  operation_id: string;
  book_title: string;
  book_author: string;
  book_cover_url: string | null;
  member_name: string;
  returned_by_name: string | null;
}

export interface LoanDto {
  id: string;
  bookId: string;
  memberId: string;
  borrowedAt: string;
  dueAt: string;
  returnedAt: string | null;
  returnedBy: { id: string; displayName: string | null } | null;
  status: LoanStatus;
  book: { id: string; title: string; author: string; coverUrl: string | null };
  member?: { id: string; displayName: string };
}

export function toLoanDto(r: LoanRow, opts: { includeMember: boolean; now?: Date }): LoanDto {
  const dto: LoanDto = {
    id: r.id,
    bookId: r.book_id,
    memberId: r.member_id,
    borrowedAt: r.borrowed_at.toISOString(),
    dueAt: r.due_at.toISOString(),
    returnedAt: r.returned_at ? r.returned_at.toISOString() : null,
    returnedBy: r.returned_by ? { id: r.returned_by, displayName: r.returned_by_name } : null,
    status: loanStatus(r.due_at, r.returned_at, opts.now),
    book: { id: r.book_id, title: r.book_title, author: r.book_author, coverUrl: r.book_cover_url }
  };
  if (opts.includeMember) dto.member = { id: r.member_id, displayName: r.member_name };
  return dto;
}

const SELECT = (q: Queryable) => q`
  select l.id, l.member_id, l.book_id, l.borrowed_at, l.due_at, l.returned_at, l.returned_by, l.operation_id,
         b.title as book_title, b.author as book_author, b.cover_url as book_cover_url,
         m.display_name as member_name, rb.display_name as returned_by_name
  from shelfos.loans l
  join shelfos.books b on b.id = l.book_id
  join shelfos.profiles m on m.id = l.member_id
  left join shelfos.profiles rb on rb.id = l.returned_by`;

export async function findLoanById(q: Queryable, id: string): Promise<LoanRow | null> {
  const rows = await q<LoanRow[]>`${SELECT(q)} where l.id = ${id}`;
  return rows[0] ?? null;
}

export async function findLoanByOperation(q: Queryable, memberId: string, operationId: string): Promise<LoanRow | null> {
  const rows = await q<LoanRow[]>`${SELECT(q)} where l.member_id = ${memberId} and l.operation_id = ${operationId}`;
  return rows[0] ?? null;
}

export async function countActiveForMember(tx: Tx, memberId: string): Promise<number> {
  const [r] = await tx<{ n: number }[]>`
    select count(*)::int as n from shelfos.loans where member_id = ${memberId} and returned_at is null`;
  return r?.n ?? 0;
}

export async function hasActiveForMemberBook(tx: Tx, memberId: string, bookId: string): Promise<boolean> {
  const rows = await tx`
    select 1 from shelfos.loans where member_id = ${memberId} and book_id = ${bookId} and returned_at is null limit 1`;
  return rows.length > 0;
}

/** borrowed_at is database time; due_at = borrowed_at + 336 hours exactly (BR-01). */
export async function insertLoan(tx: Tx, memberId: string, bookId: string, operationId: string): Promise<string> {
  const [row] = await tx<{ id: string }[]>`
    with t as (select now() as ts)
    insert into shelfos.loans (member_id, book_id, borrowed_at, due_at, operation_id)
    select ${memberId}, ${bookId}, t.ts, t.ts + make_interval(hours => ${LOAN_HOURS}), ${operationId} from t
    returning id`;
  return row!.id;
}

export async function lockLoan(tx: Tx, id: string): Promise<void> {
  await tx`select id from shelfos.loans where id = ${id} for update`;
}

export async function markReturned(tx: Tx, id: string, actorId: string): Promise<boolean> {
  const rows = await tx`
    update shelfos.loans set returned_at = greatest(now(), borrowed_at), returned_by = ${actorId}
    where id = ${id} and returned_at is null returning id`;
  return rows.length === 1;
}

export interface LoanListFilter {
  memberId?: string;
  scope: 'active' | 'overdue' | 'returned' | 'all';
  q?: string;
  sort: 'urgency' | 'due_asc' | 'due_desc' | 'borrowed_desc' | 'returned_desc';
  page: number;
  limit: number;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function listLoans(q: Queryable, f: LoanListFilter): Promise<{ rows: LoanRow[]; total: number }> {
  const term = f.q?.trim() ? `%${escapeLike(f.q.trim().toLowerCase())}%` : null;
  const where = q`
    where true
    ${f.memberId ? q`and l.member_id = ${f.memberId}` : q``}
    ${f.scope === 'active' ? q`and l.returned_at is null` : q``}
    ${f.scope === 'overdue' ? q`and l.returned_at is null and l.due_at < now()` : q``}
    ${f.scope === 'returned' ? q`and l.returned_at is not null` : q``}
    ${term ? q`and (lower(b.title) like ${term} or lower(b.author) like ${term} or lower(m.display_name) like ${term})` : q``}`;

  const order =
    f.sort === 'urgency'
      ? q`order by (l.returned_at is null and l.due_at < now()) desc, l.returned_at is not null, l.due_at asc, l.id`
      : f.sort === 'due_asc'
        ? q`order by l.due_at asc, l.id`
        : f.sort === 'due_desc'
          ? q`order by l.due_at desc, l.id`
          : f.sort === 'returned_desc'
            ? q`order by l.returned_at desc nulls last, l.id`
            : q`order by l.borrowed_at desc, l.id`;

  const [c] = await q<{ total: number }[]>`
    select count(*)::int as total from shelfos.loans l
    join shelfos.books b on b.id = l.book_id
    join shelfos.profiles m on m.id = l.member_id
    ${where}`;
  const rows = await q<LoanRow[]>`${SELECT(q)} ${where} ${order} limit ${f.limit} offset ${(f.page - 1) * f.limit}`;
  return { rows, total: c?.total ?? 0 };
}

export async function activeLoansForBook(q: Queryable, bookId: string): Promise<LoanRow[]> {
  return q<LoanRow[]>`${SELECT(q)} where l.book_id = ${bookId} and l.returned_at is null order by l.due_at asc`;
}
