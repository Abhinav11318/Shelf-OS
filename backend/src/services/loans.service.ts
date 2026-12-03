import { withTransaction, type Sql } from '../db.js';
import { MAX_ACTIVE_LOANS, type Profile } from '../domain.js';
import { AppError } from '../errors.js';
import { appendAudit } from '../repositories/audit.repo.js';
import { lockBook } from '../repositories/books.repo.js';
import {
  countActiveForMember,
  findLoanById,
  findLoanByOperation,
  hasActiveForMemberBook,
  insertLoan,
  listLoans,
  lockLoan,
  markReturned,
  toLoanDto,
  type LoanDto,
  type LoanListFilter
} from '../repositories/loans.repo.js';
import { lockProfile } from '../repositories/profiles.repo.js';

export interface BorrowResult {
  loan: LoanDto;
  replayed: boolean;
}

function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint_name?: string; constraint?: string };
  if (e.code !== '23505') return false;
  return !constraint || e.constraint_name === constraint || e.constraint === constraint;
}

/**
 * The ONLY loan creation path (PRD §4.1). READ COMMITTED; locks member profile then book;
 * re-checks every rule in separate queries after locking; inserts with server due date.
 * memberId always comes from the verified identity, never the payload.
 */
export async function borrowBook(sql: Sql, actor: Profile, bookId: string, operationId: string): Promise<BorrowResult> {
  if (actor.role !== 'member') throw new AppError('FORBIDDEN', 'Only members can borrow books.');

  // Idempotency: a repeated operationId returns the original result if the payload matches.
  const replay = async (): Promise<BorrowResult | null> => {
    const existing = await findLoanByOperation(sql, actor.id, operationId);
    if (!existing) return null;
    if (existing.book_id !== bookId) throw new AppError('IDEMPOTENCY_CONFLICT');
    return { loan: toLoanDto(existing, { includeMember: false }), replayed: true };
  };
  const prior = await replay();
  if (prior) return prior;

  try {
    const loanId = await withTransaction(sql, async (tx) => {
      const member = await lockProfile(tx, actor.id);
      if (!member || !member.isActive) throw new AppError('FORBIDDEN');
      if (member.role !== 'member') throw new AppError('FORBIDDEN', 'Only members can borrow books.');

      // Re-check idempotency under the member lock to close the replay race.
      const dup = await tx`select book_id from shelfos.loans where member_id = ${actor.id} and operation_id = ${operationId}`;
      if (dup[0]) {
        if (dup[0].book_id !== bookId) throw new AppError('IDEMPOTENCY_CONFLICT');
        return null;
      }

      const book = await lockBook(tx, bookId);
      if (!book) throw new AppError('NOT_FOUND', 'Book not found.');
      if (book.archived_at) throw new AppError('BOOK_UNAVAILABLE', 'This book has been archived and cannot be borrowed.');

      const active = await countActiveForMember(tx, actor.id);
      if (active >= MAX_ACTIVE_LOANS) throw new AppError('LOAN_LIMIT_REACHED');

      if (await hasActiveForMemberBook(tx, actor.id, bookId)) throw new AppError('DUPLICATE_ACTIVE_LOAN');

      if (book.total_copies - book.active_loans <= 0) throw new AppError('BOOK_UNAVAILABLE');

      const id = await insertLoan(tx, actor.id, bookId, operationId);
      await appendAudit(tx, actor.id, 'loan.borrow', id, { bookId });
      return id;
    });

    if (loanId === null) return (await replay())!;
    const row = await findLoanById(sql, loanId);
    return { loan: toLoanDto(row!, { includeMember: false }), replayed: false };
  } catch (err) {
    // Defence in depth: DB constraints back up the locked checks.
    if (isUniqueViolation(err, 'loans_operation_uq')) {
      const r = await replay();
      if (r) return r;
    }
    if (isUniqueViolation(err, 'loans_active_member_book_uq')) throw new AppError('DUPLICATE_ACTIVE_LOAN');
    throw err;
  }
}

export interface ReturnResult {
  loan: LoanDto;
  alreadyReturned: boolean;
}

/**
 * Return (PRD §4.1, BR-05): resolve immutable member/book refs, lock member -> book -> loan,
 * re-read and authorize, update only if active. Idempotent: a second return yields the
 * same returned record and frees nothing. Another member's loan is reported as 404.
 */
export async function returnLoan(sql: Sql, actor: Profile, loanId: string): Promise<ReturnResult> {
  const ref = await findLoanById(sql, loanId);
  const isLibrarian = actor.role === 'librarian';
  if (!ref || (!isLibrarian && ref.member_id !== actor.id)) throw new AppError('NOT_FOUND', 'Loan not found.');

  const changed = await withTransaction(sql, async (tx) => {
    const memberProfile = await lockProfile(tx, ref.member_id);
    if (!memberProfile) throw new AppError('NOT_FOUND', 'Loan not found.');
    await lockBook(tx, ref.book_id);
    await lockLoan(tx, loanId);

    const current = await findLoanById(tx, loanId);
    if (!current || (!isLibrarian && current.member_id !== actor.id)) {
      throw new AppError('NOT_FOUND', 'Loan not found.');
    }
    if (current.returned_at) return false;
    const updated = await markReturned(tx, loanId, actor.id);
    if (updated) {
      await appendAudit(tx, actor.id, 'loan.return', loanId, {
        bookId: current.book_id,
        onBehalfOfMember: isLibrarian && current.member_id !== actor.id
      });
    }
    return updated;
  });

  const row = await findLoanById(sql, loanId);
  return { loan: toLoanDto(row!, { includeMember: isLibrarian }), alreadyReturned: !changed };
}

export async function listMemberLoans(sql: Sql, actor: Profile, f: Omit<LoanListFilter, 'memberId'>) {
  const { rows, total } = await listLoans(sql, { ...f, memberId: actor.id });
  return { items: rows.map((r) => toLoanDto(r, { includeMember: false })), total };
}

export async function listAllLoans(sql: Sql, f: LoanListFilter) {
  const { rows, total } = await listLoans(sql, f);
  return { items: rows.map((r) => toLoanDto(r, { includeMember: true })), total };
}
