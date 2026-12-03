import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LoadingService, NotifyService } from './core/notify.service';
import { Icon } from './shared/icon';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (loading.active()) { <div class="top-progress" role="progressbar" aria-label="Loading"></div> }
    <div class="aurora" aria-hidden="true"><span></span><span></span></div>
    <router-outlet />
    <div class="toasts" aria-live="polite" aria-atomic="false">
      @for (t of notify.toasts(); track t.id) {
        <div class="toast" [class]="'toast toast--' + t.kind" [attr.role]="t.kind === 'error' ? 'alert' : 'status'">
          <app-icon [name]="t.kind === 'error' ? 'alert' : 'check'" [size]="16" />
          <span>{{ t.text }}</span>
          <button type="button" class="btn btn--ghost btn--icon close" (click)="notify.dismiss(t.id)" aria-label="Dismiss"><app-icon name="x" [size]="14" /></button>
        </div>
      }
    </div>
  `,
  styles: `
    .toasts { position: fixed; right: 16px; bottom: 16px; z-index: 50; display: grid; gap: 8px; width: min(380px, calc(100vw - 32px)); }
    .toast { display: flex; align-items: center; gap: 8px; padding: 4px 4px 4px 14px; border-radius: 10px; background: rgba(30, 20, 60, 0.85); color: var(--c-ink); border: 1px solid var(--c-border); backdrop-filter: blur(16px); box-shadow: 0 12px 32px rgba(5,2,20,0.5); animation: fadeIn 220ms ease both; }
    .toast--success { border-color: rgba(110,231,168,0.35); }
    .toast span { flex: 1; }
    .toast--error { background: rgba(127, 29, 29, 0.85); border-color: rgba(252,165,165,0.4); }
    .aurora { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; }
    .aurora span { position: absolute; width: 520px; height: 520px; border-radius: 50%; filter: blur(90px); opacity: 0.35; animation: drift 18s ease-in-out infinite alternate; }
    .aurora span:first-child { background: #7c3aed; top: -160px; left: -120px; }
    .aurora span:last-child { background: #db2777; bottom: -200px; right: -140px; animation-delay: -9s; opacity: 0.22; }
    @keyframes drift { to { transform: translate(80px, 60px) scale(1.15); } }
    .close { color: inherit; width: 36px; min-height: 36px; }
    .close:hover { background: rgba(255,255,255,0.12) !important; }
  `
})
export class App {
  protected readonly notify = inject(NotifyService);
  protected readonly loading = inject(LoadingService);
}
