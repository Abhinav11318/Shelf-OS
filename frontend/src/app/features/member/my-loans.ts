import { ChangeDetectionStrategy, Component, computed, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { dueHint, fmtDate, fmtDateTime } from '../../core/format';
import type { Loan, Page } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';
import { BookCover, ConfirmDialog, Pager, StateBlock, StatusPill } from '../../shared/ui';

/** FR-04 / FR-05 (active) and FR-10 member history (returned). */
@Component({
  selector: 'app-my-loans',
  imports: [RouterLink, Icon, BookCover, StatusPill, StateBlock, ConfirmDialog, Pager],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>{{ history() ? 'Loan history' : 'My loans' }}</h1>
          <p class="muted">{{ history() ? 'Books you have returned.' : 'Books you currently have out.' }}</p>
        </div>
        @if (!history() && result()) {
          <div class="count panel" aria-label="Active loans out of three">
            <span class="tabular"><strong>{{ result()!.total }}</strong> / 3</span><span class="muted small">active</span>
          </div>
        }
      </div>
      <p class="sr-only" role="status" aria-live="polite">{{ announce() }}</p>

      @if (error()) {
        <app-state kind="error" title="We couldn't load your loans" [text]="error()!" (retry)="load()" />
      } @else if (!result()) {
        <app-state kind="loading" />
      } @else if (result()!.data.length === 0) {
        @if (history()) {
          <app-state title="No returned loans yet" icon="history" />
        } @else {
          <app-state title="You have no books on loan" text="You can borrow up to 3 books at a time." icon="book-open" linkTo="/catalogue" linkText="Browse catalogue" />
        }
      } @else {
        <ul class="loans">
          @for (l of result()!.data; track l.id) {
            <li class="panel loan" [class.loan--overdue]="l.status === 'OVERDUE'">
              <app-cover class="cover" [src]="l.book.coverUrl" [title]="l.book.title" />
              <div class="body">
                <a class="row-title" [routerLink]="['/catalogue', l.bookId]">{{ l.book.title }}</a>
                <span class="muted small">{{ l.book.author }}</span>
                <dl class="dates small">
                  <div><dt>Borrowed</dt><dd class="tabular">{{ date(l.borrowedAt) }}</dd></div>
                  @if (l.returnedAt) { <div><dt>Returned</dt><dd class="tabular">{{ date(l.returnedAt) }}</dd></div> }
                  @else { <div><dt>Due</dt><dd class="tabular">{{ dateTime(l.dueAt) }}</dd></div> }
                </dl>
              </div>
              <div class="side">
                <app-status [status]="l.status" [dueAt]="l.dueAt" />
                @if (!l.returnedAt) {
                  <span class="small tabular" [class.danger]="l.status === 'OVERDUE'">{{ hint(l) }}</span>
                  <button type="button" class="btn btn--secondary btn--sm" [disabled]="busyId() === l.id" (click)="ask(l)">
                    <app-icon name="undo" [size]="16" />{{ busyId() === l.id ? 'Returning…' : 'Return' }}
                  </button>
                }
              </div>
            </li>
          }
        </ul>
        <app-pager [page]="result()!.page" [limit]="result()!.limit" [total]="result()!.total" (go)="page.set($event); load()" />
      }
    </div>
    <app-confirm heading="Return this book?" [body]="'Confirm you are returning “' + (pending()?.book?.title ?? '') + '”.'" confirmText="Return book" (confirmed)="doReturn()" />
  `,
  styles: `
    .count { display: grid; justify-items: center; padding: 8px 16px; font-size: 20px; }
    .loans { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s2); }
    .loan { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: var(--s3); align-items: center; padding: 12px var(--s3); }
    .loan--overdue { border-color: #f3c3bd; }
    .cover { width: 56px; }
    .body { display: grid; gap: 2px; min-width: 0; }
    .dates { display: flex; gap: var(--s3); margin: 6px 0 0; }
    .dates dt { color: var(--c-muted); }
    .dates dd { margin: 0; }
    .side { display: grid; justify-items: end; gap: 6px; }
    .danger { color: var(--c-danger); font-weight: 600; }
    @media (max-width: 560px) { .loan { grid-template-columns: 44px minmax(0, 1fr); } .cover { width: 44px; } .side { grid-column: 1 / -1; justify-items: start; grid-auto-flow: column; align-items: center; } }
  `
})
export class MyLoans implements OnInit {
  /** Route data: history=true shows returned loans. */
  readonly history = input(false);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly confirm = viewChild.required(ConfirmDialog);
  protected readonly result = signal<Page<Loan> | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly pending = signal<Loan | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly announce = signal('');
  protected readonly page = signal(1);
  protected readonly date = fmtDate;
  protected readonly dateTime = fmtDateTime;
  protected readonly hint = (l: Loan) => dueHint(l.dueAt, l.status);
  protected readonly status = computed(() => (this.history() ? 'returned' : 'active'));

  ngOnInit() {
    void this.load();
  }

  async load() {
    this.error.set(null);
    try {
      this.result.set(await this.api.myLoans(this.status(), this.page(), 20));
    } catch (err) {
      this.error.set((err as ApiError).message);
    }
  }

  protected ask(l: Loan) {
    this.pending.set(l);
    this.confirm().open();
  }

  protected async doReturn() {
    const l = this.pending();
    if (!l || this.busyId()) return;
    this.busyId.set(l.id);
    try {
      await this.api.returnLoan(l.id);
      this.notify.success(`Returned “${l.book.title}”.`);
      this.announce.set(`Returned ${l.book.title}.`);
    } catch (err) {
      this.notify.error((err as ApiError).message);
    } finally {
      this.busyId.set(null);
      await this.load();
    }
  }
}
