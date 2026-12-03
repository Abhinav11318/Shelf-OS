import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';
import { ApiService, toApiError } from '../../core/api.service';
import type { Book, Page } from '../../core/models';
import { Icon } from '../../shared/icon';
import { BookCover, Pager, StateBlock, StatusPill } from '../../shared/ui';

interface Query { q: string; availability: string; page: number; view: 'grid' | 'list' }

/** Member catalogue: search + availability filter, responsive cover grid or list (FR-01). */
@Component({
  selector: 'app-catalogue',
  imports: [FormsModule, RouterLink, Icon, BookCover, StatusPill, StateBlock, Pager],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Catalogue</h1><p class="muted">Search by title or author.</p></div>
      </div>

      <div class="toolbar" role="search">
        <div class="search">
          <app-icon name="search" [size]="16" />
          <label class="sr-only" for="q">Search books</label>
          <input id="q" class="input" type="search" placeholder="Search title or author" [ngModel]="query().q" (ngModelChange)="onSearch($event)" maxlength="100" />
        </div>
        <label class="sr-only" for="avail">Availability</label>
        <select id="avail" class="input auto" [ngModel]="query().availability" (ngModelChange)="update({ availability: $event, page: 1 })">
          <option value="all">All books</option>
          <option value="available">Available now</option>
          <option value="unavailable">Unavailable</option>
        </select>
        <div class="seg" role="group" aria-label="Layout">
          <button type="button" class="btn btn--ghost btn--icon" [attr.aria-pressed]="query().view === 'grid'" (click)="setView('grid')" aria-label="Grid view"><app-icon name="dashboard" /></button>
          <button type="button" class="btn btn--ghost btn--icon" [attr.aria-pressed]="query().view === 'list'" (click)="setView('list')" aria-label="List view"><app-icon name="list" /></button>
        </div>
      </div>

      <p class="sr-only" role="status" aria-live="polite">{{ announce() }}</p>

      @if (error()) {
        <app-state kind="error" title="We couldn't load the catalogue" [text]="error()!" (retry)="reload()" />
      } @else if (!result()) {
        <div class="grid" aria-hidden="true">@for (i of skeletons; track i) { <div class="card"><div class="skeleton" style="aspect-ratio:2/3"></div><div class="skeleton line"></div></div> }</div>
      } @else if (result()!.data.length === 0) {
        <app-state title="No books match your search" text="Try a different title or author, or clear the filters." icon="search" />
      } @else {
        <div [class.loading]="loading()">
          @if (query().view === 'grid') {
            <ul class="grid">
              @for (b of result()!.data; track b.id) {
                <li class="card">
                  <a [routerLink]="['/catalogue', b.id]" class="card__link">
                    <app-cover [src]="b.coverUrl" [title]="b.title" />
                    <span class="card__title">{{ b.title }}</span>
                  </a>
                  <span class="muted small">{{ b.author }}</span>
                  <span class="card__meta"><app-status [status]="b.status" /><span class="muted small tabular">{{ b.availableCopies }} of {{ b.totalCopies }}</span></span>
                </li>
              }
            </ul>
          } @else {
            <div class="panel">
              <table class="table table--stack">
                <caption class="sr-only">Books</caption>
                <thead><tr><th scope="col">Title</th><th scope="col">Author</th><th scope="col" class="num">Available</th><th scope="col">Status</th></tr></thead>
                <tbody>
                  @for (b of result()!.data; track b.id) {
                    <tr>
                      <td data-label="Title"><a class="row-title" [routerLink]="['/catalogue', b.id]">{{ b.title }}</a></td>
                      <td data-label="Author">{{ b.author }}</td>
                      <td data-label="Available" class="num">{{ b.availableCopies }} / {{ b.totalCopies }}</td>
                      <td data-label="Status"><app-status [status]="b.status" /></td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
          <app-pager [page]="result()!.page" [limit]="result()!.limit" [total]="result()!.total" (go)="update({ page: $event })" />
        </div>
      }
    </div>
  `,
  styles: `
    .auto { width: auto; }
    .seg { display: flex; gap: 2px; }
    .seg [aria-pressed='true'] { background: var(--c-selected); color: var(--c-primary-ink); }
    .grid { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--s3); grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); }
    .card { display: grid; gap: 4px; align-content: start; padding: 10px; border-radius: var(--radius); background: var(--c-surface); border: 1px solid var(--c-border); backdrop-filter: var(--glass-blur); transition: transform var(--t-fast), box-shadow var(--t-fast), border-color var(--t-fast); }
    .card:hover { transform: translateY(-3px); border-color: rgba(196,181,253,0.35); box-shadow: 0 18px 40px rgba(76, 29, 149, 0.45); }
    .card__link { display: grid; gap: 8px; color: var(--c-ink); }
    .card__link:hover { text-decoration: none; }
    .card__link:hover .card__title { color: #e9d5ff; }
    .card__title { font-weight: 600; line-height: 1.3; }
    .card__meta { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 4px; }
    .line { height: 14px; margin-top: 8px; }
    .loading { opacity: 0.6; transition: opacity var(--t-fast); }
    @media (max-width: 480px) { .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  `
})
export class Catalogue implements OnInit {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly query = signal<Query>({ q: '', availability: 'all', page: 1, view: 'grid' });
  protected readonly result = signal<Page<Book> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly announce = signal('');
  protected readonly skeletons = [1, 2, 3, 4, 5, 6];
  private readonly search$ = new Subject<string>();
  private readonly load$ = new Subject<Query>();

  ngOnInit(): void {
    const qp = this.route.snapshot.queryParamMap;
    this.query.set({
      q: qp.get('q') ?? '',
      availability: qp.get('availability') ?? 'all',
      page: Math.max(1, Number(qp.get('page')) || 1),
      view: (localStorage.getItem('shelfos.view') as 'grid' | 'list') ?? 'grid'
    });

    // Debounce search ~250ms and cancel stale requests (PRD §9.2).
    this.search$.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((q) => this.update({ q, page: 1 }));

    this.load$.pipe(
      tap(() => { this.loading.set(true); this.error.set(null); }),
      switchMap((q) => this.api.books$({ q: q.q, availability: q.availability, page: q.page, limit: 20 }).pipe(
        map((r) => ({ ok: true as const, r })),
        catchError((e) => of({ ok: false as const, e: toApiError(e) }))
      )),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((res) => {
      this.loading.set(false);
      if (res.ok) {
        this.result.set(res.r);
        this.announce.set(`${res.r.total} book${res.r.total === 1 ? '' : 's'} found`);
      } else {
        this.error.set(res.e.message);
      }
    });
    this.load$.next(this.query());
  }

  protected onSearch(value: string) {
    this.search$.next(value);
  }

  protected setView(view: 'grid' | 'list') {
    localStorage.setItem('shelfos.view', view);
    this.query.update((q) => ({ ...q, view }));
  }

  protected update(patch: Partial<Query>) {
    this.query.update((q) => ({ ...q, ...patch }));
    const q = this.query();
    void this.router.navigate([], {
      queryParams: { q: q.q || null, availability: q.availability === 'all' ? null : q.availability, page: q.page > 1 ? q.page : null },
      replaceUrl: true
    });
    this.load$.next(q);
  }

  protected reload() {
    this.load$.next(this.query());
  }
}
