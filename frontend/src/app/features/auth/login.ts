import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { NotifyService } from '../../core/notify.service';
import { Icon } from '../../shared/icon';

const RESEND_SECONDS = 60;

// Supabase sends 6- to 8-digit email codes depending on the project's OTP length setting.
const OTP_MIN = 6;
const OTP_MAX = 8;

@Component({
  selector: 'app-login',
  imports: [FormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="wrap">
      <section class="hero" aria-hidden="true">
        <span class="hero__mark"><app-icon name="book-open" [size]="28" /></span>
        <p class="hero__title grad-text">Your neighbourhood library, beautifully organised.</p>
        <p class="hero__sub">Browse the shelves, borrow in a tap, and never miss a due date.</p>
      </section>
      <section class="card panel fade-in" aria-labelledby="login-title">
        <div class="brand"><span class="mark" aria-hidden="true"><app-icon name="book-open" [size]="20" /></span><span class="grad-text">ShelfOS</span></div>

        @if (step() === 'email') {
          <h1 id="login-title">Sign in</h1>
          <p class="muted">Enter the email your library registered. We'll email you a one-time sign-in code. No password needed.</p>
          <div class="roles" role="note" aria-label="About roles">
            <div class="role"><app-icon name="library" [size]="18" /><div><strong>Librarian</strong><span>Manage books, loans and returns</span></div></div>
            <div class="role"><app-icon name="book-open" [size]="18" /><div><strong>Member</strong><span>Browse, borrow and track your loans</span></div></div>
            <p class="roles__note"><app-icon name="info" [size]="14" />You don't pick a role. Everyone signs in the same way, and ShelfOS opens the right workspace for your account.</p>
          </div>
          @if (expired()) { <div class="alert alert--info" role="status"><app-icon name="info" [size]="16" />Your session ended. Please sign in again.</div> }
          @if (!auth.demoMode && !auth.supabaseConfigured) {
            <div class="alert alert--warning" role="status"><app-icon name="alert" [size]="16" />Email sign-in is not configured for this environment.</div>
          }
          <form (ngSubmit)="send()" class="form" novalidate>
            <div class="field">
              <label for="email">Email address</label>
              <input id="email" name="email" class="input" type="email" autocomplete="email" inputmode="email" required
                     [(ngModel)]="email" [attr.aria-invalid]="!!error()" [attr.aria-describedby]="error() ? 'login-error' : null" />
            </div>
            <button class="btn btn--block" type="submit" [disabled]="busy() || !emailValid()">
              @if (busy()) { <span class="spinner sm" aria-hidden="true"></span> } Send code
            </button>
          </form>
        } @else {
          <h1 id="login-title">Check your email</h1>
          <p class="muted">If <strong>{{ email }}</strong> is registered, a sign-in code is on its way. Check your inbox (and spam) and enter it below.</p>
          <form (ngSubmit)="verify()" class="form" novalidate>
            <div class="field">
              <label for="code">Sign-in code</label>
              <input #codeInput id="code" name="code" class="input code" type="text" inputmode="numeric" autocomplete="one-time-code"
                     maxlength="8" pattern="[0-9]{6,8}" required [ngModel]="code()" (ngModelChange)="onCode($event)" (paste)="onPaste($event)"
                     [attr.aria-invalid]="!!error()" [attr.aria-describedby]="error() ? 'login-error' : 'code-hint'" />
              <span id="code-hint" class="muted small">Paste or type the code from the email. It signs you in automatically.</span>
            </div>
            <button class="btn btn--block" type="submit" [disabled]="busy() || !codeComplete()">
              @if (busy()) { <span class="spinner sm" aria-hidden="true"></span> } Verify and sign in
            </button>
          </form>
          <div class="row">
            <button type="button" class="btn btn--ghost btn--sm" (click)="back()"><app-icon name="arrow-left" [size]="16" />Use a different email</button>
            <button type="button" class="btn btn--ghost btn--sm" (click)="send(true)" [disabled]="busy() || cooldown() > 0">
              {{ cooldown() > 0 ? 'Resend in ' + cooldown() + 's' : 'Resend code' }}
            </button>
          </div>
        }

        <p class="sr-only" role="status" aria-live="polite">{{ status() }}</p>
        @if (error()) {
          <div id="login-error" class="alert alert--error" role="alert"><app-icon name="alert" [size]="16" />{{ error() }}</div>
        }

        @if (auth.demoMode) {
          <hr />
          <section aria-labelledby="demo-title" class="demo">
            <h2 id="demo-title" class="h3">Local demo mode</h2>
            <p class="muted small">Pick a seeded fictional user. Only works against a local API and database.</p>
            <div class="field">
              <label for="demo-user">Demo user</label>
              <select id="demo-user" class="input" [(ngModel)]="demoUser" name="demoUser">
                <option value="" disabled>Select a user…</option>
                @for (u of demoUsers(); track u.id) {
                  <option [value]="u.id">{{ u.displayName }} ({{ u.role }})</option>
                }
              </select>
            </div>
            <button type="button" class="btn btn--secondary btn--block" [disabled]="!demoUser || busy()" (click)="demo()">Continue as demo user</button>
          </section>
        }
      </section>
    </main>
  `,
  styles: `
    .wrap { min-height: 100vh; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 440px); align-items: center; gap: var(--s6); padding: var(--s5) clamp(16px, 6vw, 96px); max-width: 1200px; margin: 0 auto; }
    .hero { display: grid; gap: var(--s3); }
    .hero__mark { width: 56px; height: 56px; border-radius: 16px; display: grid; place-items: center; color: #fff; background: var(--grad-primary); box-shadow: 0 12px 36px rgba(168,85,247,0.55); }
    .hero__title { font-size: clamp(28px, 4vw, 46px); font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; }
    .hero__sub { color: var(--c-muted); font-size: 16px; max-width: 420px; }
    .card { width: 100%; padding: var(--s5) var(--s4); display: grid; gap: var(--s3); }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 17px; }
    .mark { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; background: var(--grad-primary); color: #fff; box-shadow: 0 6px 18px rgba(168,85,247,0.45); }
    .roles { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .role { display: flex; gap: 10px; align-items: flex-start; padding: 10px; border-radius: 12px; background: rgba(255,255,255,0.05); border: 1px solid var(--c-border); color: #d8c8ff; }
    .role div { display: grid; gap: 2px; }
    .role strong { color: var(--c-ink); font-size: 13px; }
    .role span { color: var(--c-muted); font-size: 12px; line-height: 1.35; }
    .roles__note { grid-column: 1 / -1; display: flex; gap: 6px; align-items: flex-start; font-size: 12.5px; color: var(--c-muted); }
    .roles__note app-icon { margin-top: 2px; color: #c4b5fd; }
    @media (max-width: 860px) { .wrap { grid-template-columns: minmax(0, 1fr); justify-items: center; } .hero { display: none; } .card { max-width: 440px; } }
    .form { display: grid; gap: var(--s3); }
    .code { font-size: 22px; letter-spacing: 0.4em; text-align: center; font-variant-numeric: tabular-nums; }
    .row { display: flex; justify-content: space-between; gap: var(--s2); flex-wrap: wrap; }
    hr { border: 0; border-top: 1px solid var(--c-border); margin: var(--s2) 0; width: 100%; }
    .demo { display: grid; gap: var(--s2); }
    .h3 { font-size: 15px; }
    .spinner.sm { width: 16px; height: 16px; }
  `
})
export class Login implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly notify = inject(NotifyService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');

  protected email = '';
  protected demoUser = '';
  protected readonly step = signal<'email' | 'code'>('email');
  protected readonly code = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly status = signal('');
  protected readonly cooldown = signal(0);
  protected readonly demoUsers = signal<{ id: string; displayName: string; role: string }[]>([]);
  protected readonly expired = signal(false);
  private timer?: ReturnType<typeof setInterval>;

  protected emailValid = () => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.email.trim());
  protected readonly canResend = computed(() => this.cooldown() === 0);

  ngOnInit(): void {
    this.expired.set(this.route.snapshot.queryParamMap.get('reason') === 'expired');
    this.destroyRef.onDestroy(() => clearInterval(this.timer));
    if (this.auth.demoMode) {
      this.api.demoUsers().then((r) => this.demoUsers.set(r.data)).catch(() =>
        this.error.set('Demo users could not be loaded. Is the local API running with DEMO_MODE=true?'));
    }
  }

  protected async send(resend = false): Promise<void> {
    if (this.busy() || !this.emailValid()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.sendCode(this.email);
      this.step.set('code');
      this.code.set('');
      this.status.set(resend ? 'A new code was sent.' : 'Code sent. Check your email.');
      this.startCooldown();
      setTimeout(() => this.codeInput()?.nativeElement.focus());
    } catch (err) {
      this.error.set((err as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected onCode(value: string): void {
    this.code.set((value ?? '').replace(/\D/g, '').slice(0, OTP_MAX));
    if (this.code().length === OTP_MAX) void this.verify();
  }

  protected codeComplete(): boolean {
    const n = this.code().length;
    return n >= OTP_MIN && n <= OTP_MAX;
  }

  protected onPaste(e: ClipboardEvent): void {
    const text = e.clipboardData?.getData('text') ?? '';
    const digits = text.replace(/\D/g, '').slice(0, OTP_MAX);
    if (digits) {
      e.preventDefault();
      this.code.set(digits);
      if (digits.length >= OTP_MIN) void this.verify();
    }
  }

  protected async verify(): Promise<void> {
    if (this.busy() || !this.codeComplete()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.verifyCode(this.email, this.code());
      this.status.set('Signed in.');
      this.notify.success(`Welcome, ${this.auth.me()?.displayName ?? ''}. You're signed in as ${this.auth.role() === 'librarian' ? 'a librarian' : 'a member'}.`);
      await this.router.navigateByUrl(this.auth.homeRoute());
    } catch (err) {
      const e = err as ApiError;
      this.error.set(e.status === 403 ? 'This account is not authorized to use the library. Contact your librarian.' : e.message);
      this.code.set('');
    } finally {
      this.busy.set(false);
    }
  }

  protected async demo(): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await this.auth.signInDemo(this.demoUser);
      await this.router.navigateByUrl(this.auth.homeRoute());
    } catch (err) {
      this.error.set((err as ApiError).message);
    } finally {
      this.busy.set(false);
    }
  }

  protected back(): void {
    this.step.set('email');
    this.error.set(null);
  }

  private startCooldown(): void {
    clearInterval(this.timer);
    this.cooldown.set(RESEND_SECONDS);
    this.timer = setInterval(() => {
      this.cooldown.update((c) => Math.max(0, c - 1));
      if (this.cooldown() === 0) clearInterval(this.timer);
    }, 1000);
  }
}
