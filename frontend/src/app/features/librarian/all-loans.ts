import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, OnInit, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { catchError, debounceTime, distinctUntilChanged, map, of, Subject, switchMap, tap } from 'rxjs';
import { ApiError, ApiService, toApiError } from '../../core/api.service';
import { dueHint, fmtDate, fmtDateTime } from '../../core/format';
import type { Loan, Page } from '../../core/models';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';
import { ConfirmDialog, Pager, StateBlock, StatusPill } from '../../shared/ui';

interface Query { q: string; status: string; page: number }

/** FR-06 / FR-07 active loans (overdue first, then nearest due) and FR-10 circulation history. */
@Component({
  selector: 'app-all-loans',
  imports: [FormsModule, RouterLink, Icon, StatusPill, StateBlock, Pager, ConfirmDialog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>{{ history() ? 'Circulation history' : 'Active loans' }}</h1>
          <p class="muted">{{ history() ? 'Returned loans, most recent first.' : 'Overdue first, then nearest due date.' }}</p>
        </div>
      </div>
      <div class="toolbar" role="search">
        <div class="search">
          <app-icon name="search" [size]="16" />
          <label class="sr-only" for="loanq">Search by member or book</label>
          <input id="loanq" class="input" type="search" placeholder="Search member or book" [ngModel]="query().q" (ngModelChange)="search$.next($event)" maxlength="100" />
        </div>
        @if (!history()) {
          <div class="seg" role="group" aria-label="Filter loans">
            <button type="button" class="btn btn--secondary btn--sm" [attr.aria-pressed]="query().status === 'active'" (click)="update({ status: 'active', page: 1 })">All active</button>
            <button type="button" class="btn btn--secondary btn--sm" [attr.aria-pressed]="query().status === 'overdue'" (click)="update({ status: 'overdue', page: 1 })">Overdue</button>
          </div>
        }
      </div>
      <p class="sr-only" role="status" aria-live="polite">{{ announce() }}</p>

      @if (error()) {
        <app-state kind="error" title="We couldn't load loans" [text]="error()!" (retry)="reload()" />
      } @else if (!result()) {
        <app-state kind="loading" />
      } @else if (result()!.data.length === 0) {
        <app-state [title]="history() ? 'No returned loans' : query().status === 'overdue' ? 'No overdue loans' : 'No active loans'" icon="check" />
      } @else {
        <div class="panel" [class.dim]="loading()">
          <table class="table table--stack">
            <caption class="sr-only">{{ history() ? 'Returned loans' : 'Active loans' }}</caption>
            <thead><tr>
              <th scope="col">Member</th><th scope="col">Book</th><th scope="col">Borrowed</th>
              <th scope="col">{{ history() ? 'Returned' : 'Due' }}</th><th scope="col">Status</th>
              @if (history()) { <th scope="col">Returned by</th> } @else { <th scope="col"><span class="sr-only">Actions</span></th> }
            </tr></thead>
            <tbody>
              @for (l of result()!.data; track l.id) {
                <tr [class.overdue]="l.status === 'OVERDUE'">
                  <td data-label="Member" class="row-title">{{ l.member?.displayName }}</td>
                  <td data-label="Book"><a [routerLink]="['/catalogue', l.bookId]">{{ l.book.title }}</a></td>
                  <td data-label="Borrowed" class="tabular">{{ date(l.borrowedAt) }}</td>
                  @if (history()) {
                    <td data-label="Returned" class="tabular">{{ dateTime(l.returnedAt) }}</td>
                  } @else {
                    <td data-label="Due" class="tabular">{{ dateTime(l.dueAt) }}<div class="muted small">{{ hint(l) }}</div></td>
                  }
                  <td data-label="Status"><app-status [status]="l.status" [dueAt]="l.dueAt" /></td>
                  @if (history()) {
                    <td data-label="Returned by">{{ l.returnedBy?.displayName }}</td>
                  } @else {
                    <td data-label="Actions" class="actions">
                      <button type="button" class="btn btn--secondary btn--sm" [disabled]="busyId() === l.id" (click)="ask(l)"
                              [attr.aria-label]="'Mark ' + l.book.title + ' returned for ' + l.member?.displayName">
                        <app-icon name="undo" [size]="16" />{{ busyId() === l.id ? 'Returning…' : 'Return' }}
                      </button>
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
        <app-pager [page]="result()!.page" [limit]="result()!.limit" [total]="result()!.total" (go)="update({ page: $event })" />
      }
    </div>
    <app-confirm heading="Mark as returned?" [body]="'Record that ' + (pending()?.member?.displayName ?? '') + ' returned “' + (pending()?.book?.title ?? '') + '”.'"
                 confirmText="Mark returned" (confirmed)="doReturn()" />
  `,
  styles: `
    .seg { display: flex; gap: 4px; }
    .seg [aria-pressed='true'] { background: var(--c-selected); border-color: var(--c-primary); color: var(--c-primary-ink); }
    .actions { text-align: right; }
    tr.overdue td:first-child { box-shadow: inset 3px 0 0 var(--c-danger); }
    .dim { opacity: 0.6; }
  `
})
export class AllLoans implements OnInit {
  readonly history = input(false);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirm = viewChild.required(ConfirmDialog);

  protected readonly query = signal<Query>({ q: '', status: 'active', page: 1 });
  protected readonly result = signal<Page<Loan> | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly pending = signal<Loan | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly announce = signal('');
  protected readonly search$ = new Subject<string>();
  private readonly load$ = new Subject<Query>();
  protected readonly date = fmtDate;
  protected readonly dateTime = fmtDateTime;
  protected readonly hint = (l: Loan) => dueHint(l.dueAt, l.status);

  ngOnInit() {
    const qp = this.route.snapshot.queryParamMap;
    const status = this.history() ? 'returned' : qp.get('status') === 'overdue' ? 'overdue' : 'active';
    this.query.set({ q: qp.get('q') ?? '', status, page: Math.max(1, Number(qp.get('page')) || 1) });
    this.search$.pipe(debounceTime(250), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef)).subscribe((q) => this.update({ q, page: 1 }));
    this.load$.pipe(
      tap(() => { this.loading.set(true); this.error.set(null); }),
      switchMap((q) => this.api.allLoans$({ q: q.q, status: q.status, page: q.page, limit: 20 })
        .pipe(map((r) => ({ ok: true as const, r })), catchError((e) => of({ ok: false as const, e: toApiError(e) })))),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((res) => {
      this.loading.set(false);
      if (res.ok) { this.result.set(res.r); this.announce.set(`${res.r.total} loans`); }
      else this.error.set(res.e.message);
    });
    this.load$.next(this.query());
  }

  protected update(patch: Partial<Query>) {
    this.query.update((q) => ({ ...q, ...patch }));
    const q = this.query();
    void this.router.navigate([], {
      queryParams: { q: q.q || null, status: !this.history() && q.status === 'overdue' ? 'overdue' : null, page: q.page > 1 ? q.page : null },
      replaceUrl: true
    });
    this.load$.next(q);
  }

  protected reload() {
    this.load$.next(this.query());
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
      this.notify.success(`Marked “${l.book.title}” returned.`);
    } catch (err) {
      this.notify.error((err as ApiError).message);
    } finally {
      this.busyId.set(null);
      this.reload();
    }
  }
}
