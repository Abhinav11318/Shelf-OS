export const LOAN_DAYS = 14;
export const LOAN_HOURS = LOAN_DAYS * 24; // 336, BR-01
export const MAX_ACTIVE_LOANS = 3; // BR-02

export type Role = 'member' | 'librarian';

export interface Profile {
  id: string;
  displayName: string;
  email: string;
  role: Role;
  isActive: boolean;
}

export type LoanStatus = 'ACTIVE' | 'OVERDUE' | 'RETURNED';
export type BookStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'ARCHIVED';

/**
 * Loan status is computed, never persisted (PRD §4.2). Overdue only when now > due_at;
 * at exactly the due timestamp the loan is still active (QA-07).
 */
export function loanStatus(dueAt: Date, returnedAt: Date | null, now: Date = new Date()): LoanStatus {
  if (returnedAt) return 'RETURNED';
  return now.getTime() > dueAt.getTime() ? 'OVERDUE' : 'ACTIVE';
}

export function bookStatus(archivedAt: Date | null, available: number): BookStatus {
  if (archivedAt) return 'ARCHIVED';
  return available > 0 ? 'AVAILABLE' : 'UNAVAILABLE';
}
