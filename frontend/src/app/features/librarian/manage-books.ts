import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';
import { ApiError, ApiService, toApiError } from '../../core/api.service';
import type { Book, Page } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';
import { BookCover, ConfirmDialog, Pager, StateBlock, StatusPill } from '../../shared/ui';
import { BookForm } from '../books/book-form';

interface Query { q: string; availability: string; page: number }

/** Librarian catalogue: searchable cover grid, create/edit side panel, stock and archive controls. */
@Component({
  selector: 'app-manage-books',
  imports: [FormsModule, RouterLink, Icon, BookCover, StatusPill, StateBlock, Pager, BookForm, ConfirmDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Catalogue</h1><p class="muted">Add, edit and archive books. Availability updates from active loans.</p></div>
        <button type="button" class="btn" (click)="form().open()"><app-icon name="plus" [size]="16" />Add book</button>
      </div>
      <div class="toolbar" role="search">
        <div class="search">
          <app-icon name="search" [size]="16" />
          <label class="sr-only" for="lq">Search books</label>
          <input id="lq" class="input" type="search" placeholder="Search title or author" [ngModel]="query().q" (ngModelChange)="search$.next($event)" maxlength="100" />
        </div>
        <label class="sr-only" for="lavail">Filter</label>
        <select id="lavail" class="input auto" [ngModel]="query().availability" (ngModelChange)="update({ availability: $event, page: 1 })">
          <option value="all">In circulation</option>
          <option value="available">Available</option>
          <option value="unavailable">Unavailable</option>
          <option value="archived">Archived</option>
        </select>
      </div>
      <p class="sr-only" role="status" aria-live="polite">{{ announce() }}</p>

      @if (error()) {
        <app-state kind="error" title="We couldn't load books" [text]="error()!" (retry)="reload()" />
      } @else if (!result()) {
        <app-state kind="loading" />
      } @else if (result()!.data.length === 0) {
        <app-state title="No books found" text="Adjust the search or add a new book." icon="library" />
      } @else {
        <ul class="bgrid" [class.dim]="loading()">
          @for (b of result()!.data; track b.id) {
            <li class="bcard glass fade-in">
              <a class="bcard__cover" [routerLink]="['/catalogue', b.id]" tabindex="-1" aria-hidden="true">
                <app-cover [src]="b.coverUrl" [title]="b.title" />
                <span class="bcard__status"><app-status [status]="b.status" /></span>
              </a>
              <div class="bcard__body">
                <a class="bcard__title" [routerLink]="['/catalogue', b.id]">{{ b.title }}</a>
                <span class="muted small">{{ b.author }}</span>
                <dl class="bcard__stats">
                  <div><dt>Copies</dt><dd class="tabular">{{ b.totalCopies }}</dd></div>
                  <div><dt>On loan</dt><dd class="tabular">{{ b.activeLoans }}</dd></div>
                  <div><dt>Available</dt><dd class="tabular">{{ b.availableCopies }}</dd></div>
                </dl>
                <div class="bcard__actions">
                  <button type="button" class="btn btn--secondary btn--sm" (click)="form().open(b)" [attr.aria-label]="'Edit ' + b.title"><app-icon name="pencil" [size]="15" />Edit</button>
                  @if (b.status !== 'ARCHIVED') {
                    <button type="button" class="btn btn--ghost btn--sm" [disabled]="b.activeLoans > 0 || busy()" (click)="askArchive(b)"
                            [attr.aria-label]="'Archive ' + b.title" [attr.title]="b.activeLoans > 0 ? 'Cannot archive while copies are on loan' : null">
                      <app-icon name="archive" [size]="15" />Archive
                    </button>
                  }
                </div>
              </div>
            </li>
          }
        </ul>
        <app-pager [page]="result()!.page" [limit]="result()!.limit" [total]="result()!.total" (go)="update({ page: $event })" />
      }
    </div>
    <app-book-form (saved)="reload()" />
    <app-confirm heading="Archive this book?" [body]="'“' + (pendingArchive()?.title ?? '') + '” will be hidden from members. Loan history is kept.'"
                 confirmText="Archive" [danger]="true" (confirmed)="archive()" />
  `,
  styles: `
    .auto { width: auto; }
    .dim { opacity: 0.6; transition: opacity var(--t-fast); }
    .bgrid { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s3); grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); }
    .bcard { display: grid; grid-template-rows: auto 1fr; padding: 12px; gap: 12px; transition: transform var(--t-fast), box-shadow var(--t-fast), border-color var(--t-fast); }
    .bcard:hover { transform: translateY(-3px); border-color: rgba(196,181,253,0.35); box-shadow: 0 18px 40px rgba(76, 29, 149, 0.45); }
    .bcard__cover { position: relative; display: block; }
    .bcard__status { position: absolute; left: 8px; top: 8px; }
    .bcard__status .pill { backdrop-filter: blur(10px); background: rgba(13,8,32,0.7); }
    .bcard__body { display: grid; gap: 4px; align-content: start; }
    .bcard__title { color: var(--c-ink); font-weight: 600; line-height: 1.3; }
    .bcard__title:hover { color: #e9d5ff; text-decoration: none; }
    .bcard__stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 8px 0 4px; }
    .bcard__stats div { background: rgba(255,255,255,0.05); border: 1px solid var(--c-border); border-radius: 8px; padding: 6px; text-align: center; }
    .bcard__stats dt { font-size: 11px; color: var(--c-muted); }
    .bcard__stats dd { margin: 0; font-weight: 700; font-size: 15px; }
    .bcard__actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
    @media (max-width: 480px) { .bgrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .bcard__stats dt { font-size: 10px; } }
  `
})
export class ManageBooks implements OnInit {
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly form = viewChild.required(BookForm);
  private readonly confirm = viewChild.required(ConfirmDialog);

  protected readonly query = signal<Query>({ q: '', availability: 'all', page: 1 });
  protected readonly result = signal<Page<Book> | null>(null);
  protected readonly loading = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly announce = signal('');
  protected readonly pendingArchive = signal<Book | null>(null);
  protected readonly search$ = new Subject<string>();
  private readonly load$ = new Subject<Query>();

  ngOnInit() {
    const qp = this.route.snapshot.queryParamMap;
    this.query.set({ q: qp.get('q') ?? '', availability: qp.get('availability') ?? 'all', page: Math.max(1, Number(qp.get('page')) || 1) });
    this.search$.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe((q) => this.update({ q, page: 1 }));
    this.load$.pipe(
      tap(() => { this.loading.set(true); this.error.set(null); }),
      switchMap((q) => this.api.books$({
        q: q.q, page: q.page, limit: 20,
        availability: q.availability,
        includeArchived: q.availability === 'archived'
      }).pipe(map((r) => ({ ok: true as const, r })), catchError((e) => of({ ok: false as const, e: toApiError(e) })))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((res) => {
      this.loading.set(false);
      if (res.ok) { this.result.set(res.r); this.announce.set(`${res.r.total} books`); }
      else this.error.set(res.e.message);
    });
    this.load$.next(this.query());
    if (qp.get('new')) setTimeout(() => this.form().open());
  }

  protected update(patch: Partial<Query>) {
    this.query.update((q) => ({ ...q, ...patch }));
    const q = this.query();
    void this.router.navigate([], { queryParams: { q: q.q || null, availability: q.availability === 'all' ? null : q.availability, page: q.page > 1 ? q.page : null }, replaceUrl: true });
    this.load$.next(q);
  }

  protected reload() {
    this.load$.next(this.query());
  }

  protected askArchive(b: Book) {
    this.pendingArchive.set(b);
    this.confirm().open();
  }

  protected async archive() {
    const b = this.pendingArchive();
    if (!b || this.busy()) return;
    this.busy.set(true);
    try {
      await this.api.archiveBook(b.id);
      this.notify.success(`Archived “${b.title}”.`);
    } catch (err) {
      this.notify.error((err as ApiError).message);
    } finally {
      this.busy.set(false);
      this.reload();
    }
  }
}
