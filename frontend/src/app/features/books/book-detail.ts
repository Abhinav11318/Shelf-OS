import { ChangeDetectionStrategy, Component, computed, inject, input, signal, effect, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { fmtDate, fmtDateTime } from '../../core/format';
import type { BookDetail as Detail } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';
import { BookCover, ConfirmDialog, StateBlock, StatusPill } from '../../shared/ui';
import { BookForm } from './book-form';

/** FR-02: metadata, availability and role-appropriate actions. */
@Component({
  selector: 'app-book-detail',
  imports: [RouterLink, Icon, BookCover, StatusPill, StateBlock, ConfirmDialog, BookForm],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <nav class="crumbs" aria-label="Breadcrumb">
        <a [routerLink]="isLibrarian() ? '/books' : '/catalogue'">Catalogue</a><span aria-hidden="true">/</span>
        <span aria-current="page">{{ book()?.title ?? 'Book' }}</span>
      </nav>

      @if (error()) {
        <app-state kind="error" [title]="notFound() ? 'Book not found' : 'We couldn\\'t load this book'" [text]="error()!" (retry)="load()" />
      } @else if (!book()) {
        <app-state kind="loading" />
      } @else {
        @let b = book()!;
        <div class="detail">
          <app-cover class="cover" [src]="b.coverUrl" [title]="b.title" />
          <div class="info">
            <div>
              <h1>{{ b.title }}</h1>
              <p class="muted author">by {{ b.author }}</p>
            </div>
            <div class="avail">
              <app-status [status]="b.status" />
              <span class="tabular"><strong>{{ b.availableCopies }}</strong> of {{ b.totalCopies }} cop{{ b.totalCopies === 1 ? 'y' : 'ies' }} available</span>
            </div>

            @if (b.borrow; as br) {
              <div class="actions">
                <button type="button" class="btn" [disabled]="!br.eligible || busy()" (click)="confirmBorrow.open()"
                        [attr.aria-describedby]="br.eligible ? null : 'borrow-reason'">
                  <app-icon name="book-open" [size]="16" />Borrow
                </button>
                @if (!br.eligible) { <p id="borrow-reason" class="muted small reason"><app-icon name="info" [size]="14" />{{ br.message }}</p> }
                @else { <p class="muted small">Loans last 14 days. You have {{ br.activeLoanCount }} of 3 active.</p> }
              </div>
            }
            @if (isLibrarian()) {
              <div class="actions">
                <button type="button" class="btn btn--secondary" (click)="form.open(b)"><app-icon name="pencil" [size]="16" />Edit</button>
                @if (b.status !== 'ARCHIVED') {
                  <button type="button" class="btn btn--secondary" [disabled]="b.activeLoans > 0 || busy()" (click)="confirmArchive.open()"
                          [attr.title]="b.activeLoans > 0 ? 'Cannot archive while copies are on loan' : null">
                    <app-icon name="archive" [size]="16" />Archive
                  </button>
                  @if (b.activeLoans > 0) { <p class="muted small">Archive is available once all copies are returned.</p> }
                }
              </div>
            }

            @if (success()) { <div class="alert alert--success" role="status"><app-icon name="check" [size]="16" />{{ success() }}</div> }
            @if (actionError()) { <div class="alert alert--error" role="alert"><app-icon name="alert" [size]="16" />{{ actionError() }}</div> }

            @if (b.description) { <p class="desc">{{ b.description }}</p> }
            <dl class="meta">
              @if (b.category) { <div><dt>Category</dt><dd>{{ b.category }}</dd></div> }
              @if (b.publisher) { <div><dt>Publisher</dt><dd>{{ b.publisher }}</dd></div> }
              @if (b.publishedYear) { <div><dt>Year</dt><dd class="tabular">{{ b.publishedYear }}</dd></div> }
              @if (b.isbn) { <div><dt>ISBN</dt><dd class="tabular">{{ b.isbn }}</dd></div> }
              @if (b.shelfLocation) { <div><dt>Shelf</dt><dd>{{ b.shelfLocation }}</dd></div> }
            </dl>
          </div>
        </div>

        @if (b.circulation; as c) {
          <section class="panel" aria-labelledby="circ-title">
            <div class="panel__head">
              <h2 id="circ-title">Circulation</h2>
              <span class="muted small tabular">{{ c.activeLoans }} active · {{ c.overdueLoans }} overdue</span>
            </div>
            @if (c.loans.length === 0) {
              <app-state title="No copies on loan" icon="check" />
            } @else {
              <table class="table table--stack">
                <caption class="sr-only">Active loans for this book</caption>
                <thead><tr><th scope="col">Member</th><th scope="col">Borrowed</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  @for (l of c.loans; track l.id) {
                    <tr>
                      <td data-label="Member">{{ l.member?.displayName }}</td>
                      <td data-label="Borrowed" class="tabular">{{ date(l.borrowedAt) }}</td>
                      <td data-label="Due" class="tabular">{{ dateTime(l.dueAt) }}</td>
                      <td data-label="Status"><app-status [status]="l.status" [dueAt]="l.dueAt" /></td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </section>
        }
      }
    </div>

    <app-confirm #confirmBorrow heading="Borrow this book?" [body]="'“' + (book()?.title ?? '') + '” will be due in 14 days.'" confirmText="Borrow" (confirmed)="borrow()" />
    <app-confirm #confirmArchive heading="Archive this book?" body="Archived books are hidden from members and cannot be borrowed. Loan history is kept." confirmText="Archive" [danger]="true" (confirmed)="archive()" />
    <app-book-form #form (saved)="onSaved()" />
  `,
  styles: `
    .detail { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: var(--s4); }
    .cover { width: 200px; }
    .info { display: grid; gap: var(--s3); align-content: start; }
    .author { font-size: 15px; margin-top: 4px; }
    .avail { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
    .actions { display: flex; align-items: center; gap: var(--s2); flex-wrap: wrap; }
    .reason { display: inline-flex; align-items: center; gap: 6px; }
    .desc { max-width: 65ch; }
    .meta { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: var(--s2) var(--s3); margin: 0; }
    .meta dt { font-size: 12px; color: var(--c-muted); }
    .meta dd { margin: 0; font-weight: 500; }
    @media (max-width: 640px) { .detail { grid-template-columns: 1fr; } .cover { width: 140px; } }
  `
})
export class BookDetailPage {
  readonly id = input.required<string>();
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotifyService);
  protected readonly book = signal<Detail | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly notFound = signal(false);
  protected readonly busy = signal(false);
  protected readonly success = signal<string | null>(null);
  protected readonly actionError = signal<string | null>(null);
  protected readonly isLibrarian = computed(() => this.auth.role() === 'librarian');
  protected readonly date = fmtDate;
  protected readonly dateTime = fmtDateTime;
  private readonly form = viewChild.required(BookForm);
  /** One operation id per borrow intent, so a double submit or retry never creates two loans. */
  private operationId: string | null = null;

  constructor() {
    effect(() => {
      this.id();
      void this.load();
    });
  }

  async load(): Promise<void> {
    this.error.set(null);
    this.notFound.set(false);
    try {
      this.book.set((await this.api.book(this.id())).data);
    } catch (err) {
      const e = err as ApiError;
      this.notFound.set(e.status === 404 || e.status === 400);
      this.error.set(this.notFound() ? 'This book does not exist or is no longer in circulation.' : e.message);
    }
  }

  protected async borrow(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.actionError.set(null);
    this.success.set(null);
    this.operationId ??= crypto.randomUUID();
    try {
      const { data } = await this.api.borrow(this.id(), this.operationId);
      this.operationId = null;
      this.success.set(`Borrowed. Due ${fmtDateTime(data.dueAt)}.`);
      this.notify.success(`You borrowed “${data.book.title}”.`);
    } catch (err) {
      const e = err as ApiError;
      // A definitive rejection ends this intent; network failures keep the id for a safe retry.
      if (e.status >= 400 && e.status < 500) this.operationId = null;
      this.actionError.set(e.message);
    } finally {
      this.busy.set(false);
      await this.load();
    }
  }

  protected async archive(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await this.api.archiveBook(this.id());
      this.notify.success('Book archived.');
    } catch (err) {
      this.actionError.set((err as ApiError).message);
    } finally {
      this.busy.set(false);
      await this.load();
    }
  }

  protected onSaved(): void {
    void this.load();
  }
}
