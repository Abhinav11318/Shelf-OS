import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { NotifyService } from './core/notify.service';
import { Icon } from './shared/icon';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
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
    .toast { display: flex; align-items: center; gap: 8px; padding: 4px 4px 4px 14px; border-radius: 10px; background: var(--c-ink); color: #fff; box-shadow: 0 8px 24px rgba(24,39,51,0.2); }
    .toast span { flex: 1; }
    .toast--error { background: var(--c-danger); }
    .close { color: inherit; width: 36px; min-height: 36px; }
    .close:hover { background: rgba(255,255,255,0.12) !important; }
  `
})
export class App {
  protected readonly notify = inject(NotifyService);
}
