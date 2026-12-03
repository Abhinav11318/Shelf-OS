import { ChangeDetectionStrategy, Component, computed, DestroyRef, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiError, ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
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
      <section class="card panel" aria-labelledby="login-title">
        <div class="brand"><span class="mark" aria-hidden="true"><app-icon name="book-open" [size]="20" /></span>ShelfOS</div>

        @if (step() === 'email') {
          <h1 id="login-title">Sign in</h1>
          <p class="muted">Enter the email address your library registered. We'll email you a sign-in code.</p>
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
    .wrap { min-height: 100vh; display: grid; place-items: center; padding: var(--s3); }
    .card { width: min(400px, 100%); padding: var(--s5) var(--s4); display: grid; gap: var(--s3); }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 16px; }
    .mark { width: 34px; height: 34px; border-radius: 9px; display: grid; place-items: center; background: var(--c-primary); color: #fff; }
    .form { display: grid; gap: var(--s3); }
    .code { font-size: 22px; letter-spacing: 0.4em; text-align: center; font-variant-numeric: tabular-nums; }
    .row { display: flex; justify-content: space-between; gap: var(--s2); flex-wrap: wrap; }
    hr { border: 0; border-top: 1px solid var(--c-border); margin: var(--s2) 0; width: 100%; }
    .demo { display: grid; gap: var(--s2); }
    .h3 { font-size: 15px; }
    .spinner.sm { width: 16px; height: 16px; border-width: 2px; border-color: rgba(255,255,255,0.4); border-top-color: #fff; }
  `
})
export class Login implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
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
