import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { dueHint, fmtDate } from '../../core/format';
import type { Loan, MemberDashboard } from '../../core/models';
import { Icon } from '../../shared/icon';
import { BookCover, StateBlock, StatusPill } from '../../shared/ui';

@Component({
  selector: 'app-member-home',
  imports: [RouterLink, Icon, StateBlock, StatusPill, BookCover],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div>
          <h1>Hello, {{ firstName() }}</h1>
          <p class="muted">Here's a quick look at your loans.</p>
        </div>
        <a class="btn" routerLink="/catalogue"><app-icon name="search" [size]="16" />Browse catalogue</a>
      </div>

      @if (error()) {
        <app-state kind="error" title="We couldn't load your overview" [text]="error()!" (retry)="load()" />
      } @else {
        <section class="stats" aria-label="Your loan summary">
          <div class="panel stat"><div class="stat__label">Active loans</div>
            <div class="stat__value tabular">@if (dash(); as d) { {{ d.activeLoans }}<span class="muted of"> / {{ d.maxActiveLoans }}</span> } @else { <span class="skeleton sk"></span> }</div></div>
          <div class="panel stat"><div class="stat__label">Slots remaining</div>
            <div class="stat__value tabular">@if (dash(); as d) { {{ d.remainingSlots }} } @else { <span class="skeleton sk"></span> }</div></div>
          <div class="panel stat"><div class="stat__label">Overdue</div>
            <div class="stat__value tabular" [class.stat__value--danger]="(dash()?.overdueLoans ?? 0) > 0">@if (dash(); as d) { {{ d.overdueLoans }} } @else { <span class="skeleton sk"></span> }</div></div>
        </section>

        @if ((dash()?.overdueLoans ?? 0) > 0) {
          <div class="alert alert--error" role="status"><app-icon name="alert" [size]="16" />
            You have {{ dash()!.overdueLoans }} overdue loan{{ dash()!.overdueLoans === 1 ? '' : 's' }}. Please return {{ dash()!.overdueLoans === 1 ? 'it' : 'them' }} as soon as you can.</div>
        }

        <section class="panel" aria-labelledby="due-title">
          <div class="panel__head"><h2 id="due-title">Coming due</h2><a routerLink="/my-loans">View all</a></div>
          @if (loans() === null) {
            <app-state kind="loading" />
          } @else if (loans()!.length === 0) {
            <app-state title="No books on loan" text="Find something to read in the catalogue." icon="book-open" linkTo="/catalogue" linkText="Browse catalogue" />
          } @else {
            <ul class="due-list">
              @for (l of loans(); track l.id) {
                <li>
                  <app-cover class="mini" [src]="l.book.coverUrl" [title]="l.book.title" />
                  <div class="grow">
                    <a class="row-title" [routerLink]="['/catalogue', l.bookId]">{{ l.book.title }}</a>
                    <div class="muted small">{{ l.book.author }}</div>
                  </div>
                  <div class="right">
                    <app-status [status]="l.status" [dueAt]="l.dueAt" />
                    <div class="muted small tabular">{{ hint(l) }} · {{ date(l.dueAt) }}</div>
                  </div>
                </li>
              }
            </ul>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .of { font-size: 16px; }
    .sk { display: inline-block; width: 48px; height: 26px; }
    .due-list { list-style: none; margin: 0; padding: 0; }
    .due-list li { display: flex; align-items: center; gap: var(--s3); padding: 12px var(--s3); border-bottom: 1px solid var(--c-border); }
    .due-list li:last-child { border-bottom: 0; }
    .mini { width: 36px; flex-shrink: 0; }
    .grow { flex: 1; min-width: 0; }
    .right { text-align: right; display: grid; gap: 4px; justify-items: end; }
  `
})
export class MemberHome implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  protected readonly dash = signal<MemberDashboard | null>(null);
  protected readonly loans = signal<Loan[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly date = fmtDate;
  protected firstName = () => (this.auth.me()?.displayName ?? '').split(' ')[0];
  protected hint = (l: Loan) => dueHint(l.dueAt, l.status);

  ngOnInit() {
    void this.load();
  }

  async load() {
    this.error.set(null);
    try {
      const [d, l] = await Promise.all([this.api.dashboard(), this.api.myLoans('active', 1, 5)]);
      this.dash.set(d.data as MemberDashboard);
      this.loans.set(l.data);
    } catch (err) {
      this.error.set((err as ApiError).message);
    }
  }
}
