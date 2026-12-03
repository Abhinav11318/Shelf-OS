import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { AuthService } from '../core/auth.service';
import { Icon } from '../shared/icon';

interface NavItem { path: string; label: string; icon: string }

const MEMBER_NAV: NavItem[] = [
  { path: '/home', label: 'Overview', icon: 'dashboard' },
  { path: '/catalogue', label: 'Catalogue', icon: 'book-open' },
  { path: '/my-loans', label: 'My loans', icon: 'list' },
  { path: '/history', label: 'History', icon: 'history' }
];
const LIBRARIAN_NAV: NavItem[] = [
  { path: '/overview', label: 'Overview', icon: 'dashboard' },
  { path: '/books', label: 'Catalogue', icon: 'library' },
  { path: '/loans', label: 'Active loans', icon: 'list' },
  { path: '/circulation-history', label: 'History', icon: 'history' }
];

@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip" href="#main" (click)="skipToMain($event)">Skip to main content</a>
    <div class="shell" [class.shell--open]="navOpen()">
      <aside class="nav" id="app-nav">
        <div class="brand">
          <span class="brand__mark" aria-hidden="true"><app-icon name="book-open" [size]="18" /></span>
          <span class="brand__name">ShelfOS</span>
        </div>
        <nav aria-label="Main navigation">
          <ul>
            @for (item of nav(); track item.path) {
              <li>
                <a [routerLink]="item.path" routerLinkActive="active" ariaCurrentWhenActive="page" (click)="navOpen.set(false)">
                  <app-icon [name]="item.icon" /><span>{{ item.label }}</span>
                </a>
              </li>
            }
          </ul>
        </nav>
        <div class="nav__foot">
          <span class="pill pill--info">Signed in as {{ auth.role() === 'librarian' ? 'Librarian' : 'Member' }}</span>
          @if (auth.demoMode) { <span class="pill pill--warning">Demo mode</span> }
        </div>
      </aside>
      @if (navOpen()) { <button type="button" class="scrim" aria-label="Close navigation" (click)="navOpen.set(false)"></button> }
      <div class="main-col">
        <header class="header">
          <button type="button" class="btn btn--ghost btn--icon menu-btn" (click)="navOpen.set(!navOpen())"
                  [attr.aria-expanded]="navOpen()" aria-controls="app-nav" aria-label="Toggle navigation">
            <app-icon [name]="navOpen() ? 'x' : 'menu'" />
          </button>
          <span class="header__spacer"></span>
          <span class="user" aria-label="Signed in user">
            <span class="avatar" aria-hidden="true">{{ initials() }}</span>
            <span class="user__name">{{ auth.me()?.displayName }}</span>
          </span>
          <button type="button" class="btn btn--ghost btn--sm" (click)="auth.signOut()">
            <app-icon name="log-out" [size]="16" /><span class="hide-sm">Sign out</span>
          </button>
        </header>
        <main id="main" tabindex="-1" class="content fade-in"><router-outlet /></main>
      </div>
    </div>
  `,
  styles: `
    .skip { position: absolute; left: -9999px; top: 8px; z-index: 100; background: var(--c-surface-solid); padding: 8px 12px; border-radius: 8px; }
    .skip:focus { left: 8px; }
    .shell { display: grid; grid-template-columns: var(--nav-w) minmax(0, 1fr); min-height: 100vh; }
    .nav { position: sticky; top: 0; height: 100vh; display: flex; flex-direction: column; gap: var(--s3);
      background: rgba(20, 12, 44, 0.55); backdrop-filter: var(--glass-blur); -webkit-backdrop-filter: var(--glass-blur); border-right: 1px solid var(--c-border); padding: var(--s3) 12px; }
    .brand { display: flex; align-items: center; gap: 10px; padding: 4px 8px 8px; }
    .brand__mark { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: var(--grad-primary); color: #fff; box-shadow: 0 6px 18px rgba(168,85,247,0.45); }
    .brand__name { font-weight: 800; font-size: 17px; letter-spacing: -0.01em; background: var(--grad-text); -webkit-background-clip: text; background-clip: text; color: transparent; }
    ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
    nav a { position: relative; display: flex; align-items: center; gap: 10px; min-height: 44px; padding: 0 12px; border-radius: 10px; color: var(--c-muted); font-weight: 500;
      transition: background var(--t-fast), color var(--t-fast); }
    nav a:hover { background: rgba(255,255,255,0.06); color: var(--c-ink); text-decoration: none; }
    nav a.active { background: linear-gradient(90deg, rgba(139,92,246,0.32), rgba(236,72,153,0.12)); color: #fff; font-weight: 600; box-shadow: inset 0 0 0 1px rgba(196,181,253,0.25); }
    nav a.active::before { content: ''; position: absolute; left: -12px; top: 10px; bottom: 10px; width: 3px; border-radius: 3px; background: var(--grad-primary); }
    .nav__foot { margin-top: auto; display: flex; gap: 6px; flex-wrap: wrap; padding: 0 8px; }
    .main-col { min-width: 0; display: flex; flex-direction: column; }
    .header { position: sticky; top: 0; z-index: 5; height: var(--header-h); display: flex; align-items: center; gap: var(--s2);
      padding: 0 var(--s4); background: rgba(13, 8, 32, 0.55); backdrop-filter: var(--glass-blur); -webkit-backdrop-filter: var(--glass-blur); border-bottom: 1px solid var(--c-border); }
    .header__spacer { flex: 1; }
    .menu-btn { display: none; }
    .user { display: flex; align-items: center; gap: 8px; }
    .avatar { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; background: var(--grad-primary); color: #fff; font-weight: 700; font-size: 12px; }
    .content { padding: var(--s4); max-width: 1280px; width: 100%; margin: 0 auto; outline: none; }
    .scrim { display: none; }
    @media (max-width: 900px) {
      .shell { grid-template-columns: minmax(0, 1fr); }
      .nav { position: fixed; z-index: 20; left: 0; top: 0; width: 260px; transform: translateX(-100%); transition: transform 160ms ease; box-shadow: 0 8px 24px rgba(0,0,0,0.4); background: rgba(20, 12, 44, 0.92); }
      .shell--open .nav { transform: none; }
      .scrim { display: block; position: fixed; inset: 0; z-index: 15; background: rgba(8,4,24,0.5); backdrop-filter: blur(4px); border: 0; }
      .menu-btn { display: inline-flex; }
      .header { padding: 0 var(--s3); }
      .content { padding: var(--s3); }
    }
    @media (max-width: 480px) { .user__name, .hide-sm { display: none; } }
  `
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly navOpen = signal(false);
  protected readonly nav = computed(() => (this.auth.role() === 'librarian' ? LIBRARIAN_NAV : MEMBER_NAV));
  protected readonly initials = computed(() =>
    (this.auth.me()?.displayName ?? '').split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('')
  );

  /** With <base href="/">, a bare #main link would navigate to "/"; focus main directly. */
  protected skipToMain(e: Event): void {
    e.preventDefault();
    document.getElementById('main')?.focus();
  }

  constructor() {
    // Move focus to main content after navigation for screen-reader and keyboard users.
    let first = true;
    inject(Router).events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe(() => {
      if (first) { first = false; return; }
      setTimeout(() => document.getElementById('main')?.focus({ preventScroll: true }));
    });
  }
}
