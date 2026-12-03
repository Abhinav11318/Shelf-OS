export type Role = 'member' | 'librarian';
export type BookStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'ARCHIVED';
export type LoanStatus = 'ACTIVE' | 'OVERDUE' | 'RETURNED';

export interface Me {
  id: string;
  displayName: string;
  email: string;
  role: Role;
}

export interface Book {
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

export interface Loan {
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

export interface BookDetail extends Book {
  borrow?: { eligible: boolean; reason: string | null; message: string | null; activeLoanCount: number };
  circulation?: { activeLoans: number; overdueLoans: number; loans: Loan[] };
}

export interface Page<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
}

export interface MemberDashboard {
  role: 'member';
  activeLoans: number;
  maxActiveLoans: number;
  remainingSlots: number;
  overdueLoans: number;
}

export interface LibrarianDashboard {
  role: 'librarian';
  catalogueTitles: number;
  totalCopies: number;
  availableCopies: number;
  activeLoans: number;
  overdueLoans: number;
  activeMembers: number;
  urgentLoans: Loan[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; requestId?: string; details?: { path: string; message: string }[] };
}

export interface BookInput {
  title: string;
  author: string;
  description?: string | null;
  category?: string | null;
  isbn?: string | null;
  coverUrl?: string | null;
  publisher?: string | null;
  publishedYear?: number | null;
  shelfLocation?: string | null;
  totalCopies: number;
}
