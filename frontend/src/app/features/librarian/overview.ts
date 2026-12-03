import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { dueHint, fmtDate } from '../../core/format';
import type { LibrarianDashboard, Loan } from '../../core/models';
import { Icon } from '../../shared/icon';
import { StateBlock, StatusPill } from '../../shared/ui';

/** Librarian overview: compact counts + urgent loans preview. No chart dependency (PRD §8.2). */
@Component({
  selector: 'app-librarian-overview',
  imports: [RouterLink, Icon, StateBlock, StatusPill],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="page-head">
        <div><h1>Overview</h1><p class="muted">Today's state of the library.</p></div>
        <div class="toolbar">
          <a class="btn btn--secondary" routerLink="/loans" [queryParams]="{ status: 'overdue' }"><app-icon name="alert" [size]="16" />Overdue loans</a>
          <a class="btn" routerLink="/books" [queryParams]="{ new: 1 }"><app-icon name="plus" [size]="16" />Add book</a>
        </div>
      </div>

      @if (error()) {
        <app-state kind="error" title="We couldn't load the overview" [text]="error()!" (retry)="load()" />
      } @else {
        <section class="stats" aria-label="Library summary">
          @for (s of stats(); track s.label) {
            <a class="panel stat link" [routerLink]="s.link" [queryParams]="s.query">
              <div class="stat__label">{{ s.label }}</div>
              <div class="stat__value tabular" [class.stat__value--danger]="s.danger && s.value > 0">
                @if (d()) { {{ s.value }} } @else { <span class="skeleton sk"></span> }
              </div>
            </a>
          }
        </section>

        <section class="panel" aria-labelledby="urgent-title">
          <div class="panel__head"><h2 id="urgent-title">Needs attention</h2><a routerLink="/loans">All active loans</a></div>
          @if (!d()) {
            <app-state kind="loading" />
          } @else if (d()!.urgentLoans.length === 0) {
            <app-state title="No active loans" text="Everything is on the shelf." icon="check" />
          } @else {
            <table class="table table--stack">
              <caption class="sr-only">Most urgent active loans</caption>
              <thead><tr><th scope="col">Book</th><th scope="col">Member</th><th scope="col">Due</th><th scope="col">Status</th></tr></thead>
              <tbody>
                @for (l of d()!.urgentLoans; track l.id) {
                  <tr>
                    <td data-label="Book"><a class="row-title" [routerLink]="['/catalogue', l.bookId]">{{ l.book.title }}</a></td>
                    <td data-label="Member">{{ l.member?.displayName }}</td>
                    <td data-label="Due" class="tabular">{{ date(l.dueAt) }} <span class="muted small">· {{ hint(l) }}</span></td>
                    <td data-label="Status"><app-status [status]="l.status" [dueAt]="l.dueAt" /></td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </section>
      }
    </div>
  `,
  styles: `
    .link { color: inherit; transition: border-color var(--t-fast); }
    .link:hover { text-decoration: none; border-color: #c9d6e2; }
    .sk { display: inline-block; width: 48px; height: 26px; }
  `
})
export class LibrarianOverview implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly d = signal<LibrarianDashboard | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly date = fmtDate;
  protected readonly hint = (l: Loan) => dueHint(l.dueAt, l.status);

  protected stats() {
    const d = this.d();
    return [
      { label: 'Catalogue titles', value: d?.catalogueTitles ?? 0, link: '/books', query: {}, danger: false },
      { label: 'Available copies', value: d?.availableCopies ?? 0, link: '/books', query: { availability: 'available' }, danger: false },
      { label: 'Active loans', value: d?.activeLoans ?? 0, link: '/loans', query: {}, danger: false },
      { label: 'Overdue loans', value: d?.overdueLoans ?? 0, link: '/loans', query: { status: 'overdue' }, danger: true }
    ];
  }

  ngOnInit() {
    void this.load();
  }

  async load() {
    this.error.set(null);
    try {
      this.d.set((await this.api.dashboard()).data as LibrarianDashboard);
    } catch (err) {
      this.error.set((err as ApiError).message);
    }
  }
}
