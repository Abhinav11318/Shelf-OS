import type { Queryable, Tx } from '../db.js';
import { bookStatus, type BookStatus } from '../domain.js';

export interface BookRow {
  id: string;
  title: string;
  author: string;
  description: string | null;
  category: string | null;
  isbn: string | null;
  cover_url: string | null;
  publisher: string | null;
  published_year: number | null;
  shelf_location: string | null;
  total_copies: number;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
  active_loans: number;
}

export interface BookDto {
  id: string;
  title: string;
  author: string;
  description: string | null;
  category: string | null;
  isbn: string | null;
  coverUrl: string | null;
  publisher: string | null;
  publishedYear: number | null;
  shelfLocation: string | null;
  totalCopies: number;
  availableCopies: number;
  activeLoans: number;
  status: BookStatus;
  archivedAt: string | null;
  updatedAt: string;
}

export function toBookDto(r: BookRow): BookDto {
  const available = Math.max(0, r.total_copies - r.active_loans);
  return {
    id: r.id,
    title: r.title,
    author: r.author,
    description: r.description,
    category: r.category,
    isbn: r.isbn,
    coverUrl: r.cover_url,
    publisher: r.publisher,
    publishedYear: r.published_year,
    shelfLocation: r.shelf_location,
    totalCopies: r.total_copies,
    availableCopies: available,
    activeLoans: r.active_loans,
    status: bookStatus(r.archived_at, available),
    archivedAt: r.archived_at ? r.archived_at.toISOString() : null,
    updatedAt: r.updated_at.toISOString()
  };
}

const ACTIVE_COUNT = (q: Queryable) => q`
  (select count(*)::int from shelfos.loans l where l.book_id = b.id and l.returned_at is null)`;

export interface ListBooksFilter {
  q?: string;
  availability: 'all' | 'available' | 'unavailable' | 'archived';
  includeArchived: boolean;
  page: number;
  limit: number;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export async function listBooks(q: Queryable, f: ListBooksFilter): Promise<{ rows: BookRow[]; total: number }> {
  const term = f.q?.trim() ? `%${escapeLike(f.q.trim().toLowerCase())}%` : null;
  const where = q`
    where true
    ${term ? q`and (lower(b.title) like ${term} or lower(b.author) like ${term})` : q``}
    ${f.availability === 'archived'
      ? q`and b.archived_at is not null`
      : f.includeArchived ? q`` : q`and b.archived_at is null`}
    ${f.availability === 'available'
      ? q`and b.archived_at is null and b.total_copies > ${ACTIVE_COUNT(q)}`
      : f.availability === 'unavailable'
        ? q`and b.archived_at is null and b.total_copies <= ${ACTIVE_COUNT(q)}`
        : q``}`;

  const [countRow] = await q<{ total: number }[]>`select count(*)::int as total from shelfos.books b ${where}`;
  const rows = await q<BookRow[]>`
    select b.id, b.title, b.author, b.description, b.category, b.isbn, b.cover_url, b.publisher,
           b.published_year, b.shelf_location, b.total_copies, b.archived_at, b.created_at, b.updated_at,
           ${ACTIVE_COUNT(q)} as active_loans
    from shelfos.books b
    ${where}
    order by lower(b.title), b.id
    limit ${f.limit} offset ${(f.page - 1) * f.limit}`;
  return { rows, total: countRow?.total ?? 0 };
}

export async function getBook(q: Queryable, id: string): Promise<BookRow | null> {
  const rows = await q<BookRow[]>`
    select b.*, ${ACTIVE_COUNT(q)} as active_loans from shelfos.books b where b.id = ${id}`;
  return rows[0] ?? null;
}

/** Locks the book row (second in lock order) and returns it with a fresh active count. */
export async function lockBook(tx: Tx, id: string): Promise<BookRow | null> {
  const locked = await tx<{ id: string }[]>`select id from shelfos.books where id = ${id} for update`;
  if (!locked[0]) return null;
  // Separate query after locking (PRD §4.1) so the count reflects committed loans.
  return getBook(tx, id);
}

export interface BookWrite {
  title?: string;
  author?: string;
  description?: string | null;
  category?: string | null;
  isbn?: string | null;
  coverUrl?: string | null;
  publisher?: string | null;
  publishedYear?: number | null;
  shelfLocation?: string | null;
  totalCopies?: number;
}

function toColumns(w: BookWrite): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  if (w.title !== undefined) map.title = w.title;
  if (w.author !== undefined) map.author = w.author;
  if (w.description !== undefined) map.description = w.description;
  if (w.category !== undefined) map.category = w.category;
  if (w.isbn !== undefined) map.isbn = w.isbn;
  if (w.coverUrl !== undefined) map.cover_url = w.coverUrl;
  if (w.publisher !== undefined) map.publisher = w.publisher;
  if (w.publishedYear !== undefined) map.published_year = w.publishedYear;
  if (w.shelfLocation !== undefined) map.shelf_location = w.shelfLocation;
  if (w.totalCopies !== undefined) map.total_copies = w.totalCopies;
  return map;
}

export async function insertBook(q: Queryable, w: Required<Pick<BookWrite, 'title' | 'author' | 'totalCopies'>> & BookWrite): Promise<string> {
  const cols = toColumns(w);
  const [row] = await q<{ id: string }[]>`
    insert into shelfos.books ${q(cols as never, Object.keys(cols) as never)} returning id`;
  return row!.id;
}

export async function updateBook(tx: Tx, id: string, w: BookWrite): Promise<void> {
  const cols = toColumns(w);
  if (Object.keys(cols).length === 0) return;
  await tx`update shelfos.books set ${tx(cols as never, Object.keys(cols) as never)} where id = ${id}`;
}

export async function archiveBook(tx: Tx, id: string): Promise<void> {
  await tx`update shelfos.books set archived_at = coalesce(archived_at, now()) where id = ${id}`;
}
