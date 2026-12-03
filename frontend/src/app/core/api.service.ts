import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import type {
  ApiErrorBody, Book, BookDetail, BookInput, LibrarianDashboard, Loan, Me, MemberDashboard, Page
} from './models';

/** A user-presentable API error with a stable machine-readable code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly fieldErrors: { path: string; message: string }[] = []
  ) {
    super(message);
  }
}

export function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiErrorBody> | null;
    if (body?.error?.code) {
      return new ApiError(err.status, body.error.code, body.error.message, body.error.requestId, body.error.details ?? []);
    }
    if (err.status === 0) {
      return new ApiError(0, 'NETWORK', 'Cannot reach the library service. Check your connection and try again.');
    }
    return new ApiError(err.status, 'HTTP_' + err.status, 'Something went wrong. Please try again.');
  }
  return new ApiError(0, 'UNKNOWN', 'Something went wrong. Please try again.');
}

function params(obj: Record<string, string | number | boolean | undefined | null>): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '') p = p.set(k, String(v));
  return p;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiBaseUrl;

  private async call<T>(obs: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(obs);
    } catch (err) {
      throw toApiError(err);
    }
  }

  me() {
    return this.call(this.http.get<{ data: Me }>(`${this.base}/me`));
  }

  demoUsers() {
    return this.call(this.http.get<{ data: { id: string; displayName: string; role: string }[] }>(`${this.base}/demo/users`));
  }

  /** Observable variant so callers can cancel stale searches (switchMap). */
  books$(q: { q?: string; availability?: string; includeArchived?: boolean; page?: number; limit?: number }) {
    return this.http.get<Page<Book>>(`${this.base}/books`, { params: params(q) });
  }

  book(id: string) {
    return this.call(this.http.get<{ data: BookDetail }>(`${this.base}/books/${encodeURIComponent(id)}`));
  }

  createBook(input: BookInput) {
    return this.call(this.http.post<{ data: Book }>(`${this.base}/books`, input));
  }

  updateBook(id: string, input: Partial<BookInput>) {
    return this.call(this.http.patch<{ data: Book }>(`${this.base}/books/${encodeURIComponent(id)}`, input));
  }

  archiveBook(id: string) {
    return this.call(this.http.post<{ data: Book }>(`${this.base}/books/${encodeURIComponent(id)}/archive`, {}));
  }

  borrow(bookId: string, operationId: string) {
    return this.call(this.http.post<{ data: Loan; meta: { replayed: boolean } }>(`${this.base}/loans`, { bookId, operationId }));
  }

  myLoans(status: 'active' | 'returned' = 'active', page = 1, limit = 20) {
    return this.call(this.http.get<Page<Loan>>(`${this.base}/loans/me`, { params: params({ status, page, limit }) }));
  }

  allLoans$(q: { q?: string; status?: string; sort?: string; page?: number; limit?: number }) {
    return this.http.get<Page<Loan>>(`${this.base}/loans`, { params: params(q) });
  }

  returnLoan(id: string) {
    return this.call(
      this.http.post<{ data: Loan; meta: { alreadyReturned: boolean } }>(`${this.base}/loans/${encodeURIComponent(id)}/return`, {})
    );
  }

  dashboard() {
    return this.call(this.http.get<{ data: MemberDashboard | LibrarianDashboard }>(`${this.base}/dashboard`));
  }
}
