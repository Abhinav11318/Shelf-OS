import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';
import { ApiError, ApiService, toApiError } from '../../core/api.service';
import type { Book, Page } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';
import { ConfirmDialog, Pager, StateBlock, StatusPill } from '../../shared/ui';
import { BookForm } from '../books/book-form';

interface Query { q: string; availability: string; page: number }

/** Librarian catalogue: searchable table, create/edit side panel, stock and archive controls. */
@Component({
  selector: 'app-manage-books',
  imports: [FormsModule, RouterLink, Icon, StatusPill, StateBlock, Pager, BookForm, ConfirmDialog],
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
        <div class="panel" [class.dim]="loading()">
          <table class="table table--stack">
            <caption class="sr-only">Catalogue books</caption>
            <thead><tr>
              <th scope="col">Title</th><th scope="col">Author</th><th scope="col" class="num">Copies</th>
              <th scope="col" class="num">On loan</th><th scope="col" class="num">Available</th><th scope="col">Status</th><th scope="col"><span class="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              @for (b of result()!.data; track b.id) {
                <tr>
                  <td data-label="Title"><a class="row-title" [routerLink]="['/catalogue', b.id]">{{ b.title }}</a></td>
                  <td data-label="Author">{{ b.author }}</td>
                  <td data-label="Copies" class="num">{{ b.totalCopies }}</td>
                  <td data-label="On loan" class="num">{{ b.activeLoans }}</td>
                  <td data-label="Available" class="num">{{ b.availableCopies }}</td>
                  <td data-label="Status"><app-status [status]="b.status" /></td>
                  <td data-label="Actions" class="actions">
                    <button type="button" class="btn btn--ghost btn--sm" (click)="form().open(b)" [attr.aria-label]="'Edit ' + b.title"><app-icon name="pencil" [size]="16" />Edit</button>
                    @if (b.status !== 'ARCHIVED') {
                      <button type="button" class="btn btn--ghost btn--sm" [disabled]="b.activeLoans > 0 || busy()" (click)="askArchive(b)"
                              [attr.aria-label]="'Archive ' + b.title" [attr.title]="b.activeLoans > 0 ? 'Cannot archive while copies are on loan' : null">
                        <app-icon name="archive" [size]="16" />Archive
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager [page]="result()!.page" [limit]="result()!.limit" [total]="result()!.total" (go)="update({ page: $event })" />
      }
    </div>
    <app-book-form (saved)="reload()" />
    <app-confirm heading="Archive this book?" [body]="'“' + (pendingArchive()?.title ?? '') + '” will be hidden from members. Loan history is kept.'"
                 confirmText="Archive" [danger]="true" (confirmed)="archive()" />
  `,
  styles: `
    .auto { width: auto; }
    .actions { white-space: nowrap; text-align: right; }
    .dim { opacity: 0.6; }
    @media (max-width: 767px) { .actions { justify-content: flex-start !important; } .actions::before { display: none; } }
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
