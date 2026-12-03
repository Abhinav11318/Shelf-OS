import { withTransaction, type Sql } from '../db.js';
import { MAX_ACTIVE_LOANS, type Profile } from '../domain.js';
import { AppError } from '../errors.js';
import { appendAudit } from '../repositories/audit.repo.js';
import {
  archiveBook,
  getBook,
  insertBook,
  listBooks,
  lockBook,
  toBookDto,
  updateBook,
  type BookDto,
  type BookWrite,
  type ListBooksFilter
} from '../repositories/books.repo.js';
import { activeLoansForBook, toLoanDto, type LoanDto } from '../repositories/loans.repo.js';

export async function searchBooks(sql: Sql, actor: Profile, f: ListBooksFilter) {
  // Members never see archived books.
  const filter: ListBooksFilter =
    actor.role === 'librarian' ? f : { ...f, includeArchived: false, availability: f.availability === 'archived' ? 'all' : f.availability };
  const { rows, total } = await listBooks(sql, filter);
  return { items: rows.map(toBookDto), total };
}

export type BorrowBlockReason = 'BOOK_UNAVAILABLE' | 'LOAN_LIMIT_REACHED' | 'DUPLICATE_ACTIVE_LOAN' | 'ARCHIVED';

export interface BookDetail extends BookDto {
  borrow?: { eligible: boolean; reason: BorrowBlockReason | null; message: string | null; activeLoanCount: number };
  circulation?: { activeLoans: number; overdueLoans: number; loans: LoanDto[] };
}

const REASON_MESSAGE: Record<BorrowBlockReason, string> = {
  BOOK_UNAVAILABLE: 'All copies are currently on loan.',
  LOAN_LIMIT_REACHED: `You already have ${MAX_ACTIVE_LOANS} active loans. Return one to borrow another.`,
  DUPLICATE_ACTIVE_LOAN: 'You already have this book on loan.',
  ARCHIVED: 'This book is no longer in circulation.'
};

export async function getBookDetail(sql: Sql, actor: Profile, id: string): Promise<BookDetail> {
  const row = await getBook(sql, id);
  if (!row || (row.archived_at && actor.role !== 'librarian')) throw new AppError('NOT_FOUND', 'Book not found.');
  const dto: BookDetail = toBookDto(row);

  if (actor.role === 'member') {
    // UI hint only; the borrow transaction re-checks everything (PRD §4).
    const [stats] = await sql<{ active: number; has_this: boolean }[]>`
      select count(*)::int as active, coalesce(bool_or(book_id = ${id}), false) as has_this
      from shelfos.loans where member_id = ${actor.id} and returned_at is null`;
    const active = stats?.active ?? 0;
    let reason: BorrowBlockReason | null = null;
    if (row.archived_at) reason = 'ARCHIVED';
    else if (stats?.has_this) reason = 'DUPLICATE_ACTIVE_LOAN';
    else if (active >= MAX_ACTIVE_LOANS) reason = 'LOAN_LIMIT_REACHED';
    else if (dto.availableCopies <= 0) reason = 'BOOK_UNAVAILABLE';
    dto.borrow = { eligible: reason === null, reason, message: reason ? REASON_MESSAGE[reason] : null, activeLoanCount: active };
  } else {
    const loans = (await activeLoansForBook(sql, id)).map((r) => toLoanDto(r, { includeMember: true }));
    dto.circulation = {
      activeLoans: loans.length,
      overdueLoans: loans.filter((l) => l.status === 'OVERDUE').length,
      loans
    };
  }
  return dto;
}

function requireLibrarian(actor: Profile) {
  if (actor.role !== 'librarian') throw new AppError('FORBIDDEN');
}

export async function createBook(
  sql: Sql,
  actor: Profile,
  input: Required<Pick<BookWrite, 'title' | 'author' | 'totalCopies'>> & BookWrite
): Promise<BookDto> {
  requireLibrarian(actor);
  const id = await withTransaction(sql, async (tx) => {
    const newId = await insertBook(tx, input);
    await appendAudit(tx, actor.id, 'book.create', newId, { totalCopies: input.totalCopies });
    return newId;
  });
  return toBookDto((await getBook(sql, id))!);
}

/** Copy changes lock the book row and re-check active count before mutation (PRD §4.1, BR-06). */
export async function editBook(sql: Sql, actor: Profile, id: string, input: BookWrite): Promise<BookDto> {
  requireLibrarian(actor);
  await withTransaction(sql, async (tx) => {
    const book = await lockBook(tx, id);
    if (!book) throw new AppError('NOT_FOUND', 'Book not found.');
    if (input.totalCopies !== undefined && input.totalCopies < book.active_loans) {
      throw new AppError(
        'COPIES_BELOW_ACTIVE',
        `Total copies cannot be lower than the ${book.active_loans} cop${book.active_loans === 1 ? 'y' : 'ies'} currently on loan.`
      );
    }
    await updateBook(tx, id, input);
    await appendAudit(tx, actor.id, 'book.update', id, { fields: Object.keys(input) });
  });
  return toBookDto((await getBook(sql, id))!);
}

export async function archive(sql: Sql, actor: Profile, id: string): Promise<BookDto> {
  requireLibrarian(actor);
  await withTransaction(sql, async (tx) => {
    const book = await lockBook(tx, id);
    if (!book) throw new AppError('NOT_FOUND', 'Book not found.');
    if (book.active_loans > 0) throw new AppError('ACTIVE_LOANS_EXIST');
    if (book.archived_at) return;
    await archiveBook(tx, id);
    await appendAudit(tx, actor.id, 'book.archive', id);
  });
  return toBookDto((await getBook(sql, id))!);
}
