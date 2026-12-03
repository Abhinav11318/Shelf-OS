import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';
import { ApiError, ApiService } from './api.service';
import type { Me } from './models';

const DEMO_KEY = 'shelfos.demoUserId';

let lockChain: Promise<unknown> = Promise.resolve();
/** Serializes auth operations inside this page without the Navigator Locks API. */
function inPageLock<R>(_name: string, _acquireTimeout: number, fn: () => Promise<R>): Promise<R> {
  const run = lockChain.then(fn, fn);
  lockChain = run.catch(() => undefined);
  return run;
}

/**
 * Session state. Production: Supabase passwordless email OTP (SDK handles session renewal
 * and logout; no custom token handling). Local demo mode: a seeded fake user id chosen from
 * a dropdown, honoured only by a local API running with DEMO_MODE=true.
 *
 * Angular guards only hide/redirect UI; the API is authoritative for every permission.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private supabase?: SupabaseClient;

  readonly me = signal<Me | null>(null);
  readonly ready = signal(false);
  readonly role = computed(() => this.me()?.role ?? null);
  readonly demoMode = environment.demoMode;
  private demoUserId: string | null = null;
  private initPromise?: Promise<void>;

  /** Supabase SDK is loaded lazily so it stays out of the initial bundle. */
  private async client(): Promise<SupabaseClient> {
    if (!this.supabase) {
      const { createClient } = await import('@supabase/supabase-js');
      if (!environment.supabaseUrl || !environment.supabasePublishableKey) {
        throw new ApiError(503, 'AUTH_NOT_CONFIGURED', 'Sign-in is not configured for this environment.');
      }
      this.supabase = createClient(environment.supabaseUrl, environment.supabasePublishableKey, {
        auth: {
          persistSession: true, autoRefreshToken: true, detectSessionInUrl: false,
          // The default cross-tab Navigator lock can stall every getSession() call for
          // seconds (it waits on a lock timeout), which made each save feel stuck. A single
          // in-page queue keeps token refreshes serialized without that wait.
          lock: inPageLock
        }
      });
      this.supabase.auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') {
          this.me.set(null);
        }
      });
    }
    return this.supabase;
  }

  get supabaseConfigured(): boolean {
    return !!environment.supabaseUrl && !!environment.supabasePublishableKey;
  }

  /** Restore an existing session once at startup. */
  init(): Promise<void> {
    this.initPromise ??= (async () => {
      try {
        if (this.demoMode) {
          this.demoUserId = sessionStorage.getItem(DEMO_KEY);
          if (this.demoUserId) await this.loadProfile();
        } else if (this.supabaseConfigured) {
          const { data } = await (await this.client()).auth.getSession();
          if (data.session) await this.loadProfile();
        }
      } catch {
        await this.clearLocal();
      } finally {
        this.ready.set(true);
      }
    })();
    return this.initPromise;
  }

  /** Current bearer token (SDK refreshes it when needed). */
  async accessToken(): Promise<string | null> {
    if (this.demoMode || !this.supabaseConfigured) return null;
    const { data } = await (await this.client()).auth.getSession();
    return data.session?.access_token ?? null;
  }

  demoHeader(): string | null {
    return this.demoMode ? this.demoUserId : null;
  }

  async sendCode(email: string): Promise<void> {
    const { error } = await (await this.client()).auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      // Public sign-up is disabled: only pre-provisioned accounts receive a code.
      options: { shouldCreateUser: false }
    });
    if (error) throw this.authError(error);
  }

  async verifyCode(email: string, token: string): Promise<Me> {
    const { error } = await (await this.client()).auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' });
    if (error) throw this.authError(error);
    return this.loadProfile();
  }

  async signInDemo(userId: string): Promise<Me> {
    if (!this.demoMode) throw new ApiError(403, 'FORBIDDEN', 'Demo mode is not available.');
    this.demoUserId = userId;
    sessionStorage.setItem(DEMO_KEY, userId);
    return this.loadProfile();
  }

  async loadProfile(): Promise<Me> {
    try {
      const { data } = await this.api.me();
      this.me.set(data);
      return data;
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await this.clearLocal();
      }
      throw err;
    }
  }

  homeRoute(): string {
    return this.role() === 'librarian' ? '/overview' : '/home';
  }

  async signOut(): Promise<void> {
    await this.clearLocal();
    await this.router.navigateByUrl('/login');
  }

  /** Called on a 401 from the API: the session is gone or invalid. */
  async handleUnauthenticated(): Promise<void> {
    if (!this.me()) return;
    await this.clearLocal();
    await this.router.navigate(['/login'], { queryParams: { reason: 'expired' } });
  }

  private async clearLocal(): Promise<void> {
    this.me.set(null);
    this.demoUserId = null;
    sessionStorage.removeItem(DEMO_KEY);
    if (this.supabase) {
      try {
        await this.supabase.auth.signOut();
      } catch {
        /* already signed out */
      }
    }
  }

  /** Generic messages only: never reveal whether an account exists. */
  private authError(error: { status?: number; code?: string; message?: string }): ApiError {
    if (error.status === 429 || error.code === 'over_email_send_rate_limit' || error.code === 'over_request_rate_limit') {
      return new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Please wait a minute and try again.');
    }
    if (error.code === 'otp_expired' || /expired|invalid/i.test(error.message ?? '')) {
      return new ApiError(400, 'INVALID_CODE', 'That code is invalid or has expired. Request a new code and try again.');
    }
    if ((error.status ?? 0) >= 500 || error.status === 0) {
      return new ApiError(503, 'SERVICE_UNAVAILABLE', 'Sign-in is temporarily unavailable. Please try again shortly.');
    }
    return new ApiError(400, 'SIGN_IN_FAILED', 'We could not sign you in with those details.');
  }
}
