import { ChangeDetectionStrategy, Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { dueSoon } from '../core/format';
import { Icon } from './icon';

/** Status pill: colour is never the only signal; text + icon always present. */
@Component({
  selector: 'app-status',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="pill" [class]="'pill pill--' + tone()"><app-icon [name]="iconName()" [size]="13" />{{ label() }}</span>`
})
export class StatusPill {
  readonly status = input.required<string>();
  readonly dueAt = input<string | null>(null);
  protected readonly tone = computed(() => {
    const s = this.status();
    if (s === 'OVERDUE' || s === 'UNAVAILABLE') return s === 'OVERDUE' ? 'danger' : 'neutral';
    if (s === 'AVAILABLE' || s === 'RETURNED') return 'success';
    if (s === 'ARCHIVED') return 'neutral';
    if (s === 'ACTIVE' && this.dueAt() && dueSoon(this.dueAt()!, s)) return 'warning';
    return 'info';
  });
  protected readonly label = computed(() => {
    const s = this.status();
    if (s === 'ACTIVE') return this.tone() === 'warning' ? 'Due soon' : 'On loan';
    return { OVERDUE: 'Overdue', AVAILABLE: 'Available', UNAVAILABLE: 'Unavailable', RETURNED: 'Returned', ARCHIVED: 'Archived' }[s] ?? s;
  });
  protected readonly iconName = computed(() =>
    ({ danger: 'alert', success: 'check', warning: 'clock', info: 'clock', neutral: 'info' })[this.tone()]
  );
}

/** Fixed-aspect cover with lazy loading and a neutral generated fallback. */
@Component({
  selector: 'app-cover',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (src() && !failed()) {
      <img [src]="src()" [alt]="''" loading="lazy" decoding="async" width="120" height="180" (error)="failed.set(true)" />
    } @else {
      <div class="cover-fallback" [style.--hue]="hue()" aria-hidden="true">
        <span>{{ initials() }}</span>
      </div>
    }
  `,
  styles: `
    :host { display: block; container-type: inline-size; aspect-ratio: 2 / 3; border-radius: 12px; overflow: hidden; background: #1a1236; border: 1px solid var(--c-border); box-shadow: 0 12px 28px rgba(5,2,20,0.55); }
    img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cover-fallback { position: relative; width: 100%; height: 100%; display: grid; place-items: center; overflow: hidden;
      background: radial-gradient(circle at 80% 10%, hsl(var(--hue) 90% 70% / 0.55), transparent 55%), linear-gradient(160deg, hsl(calc(var(--hue) + 250) 60% 28%), #0b0618); color: #fff; }
    .cover-fallback::before { content: ''; position: absolute; width: 70%; aspect-ratio: 1; border-radius: 50%; border: 2px solid hsl(var(--hue) 90% 75% / 0.5); top: 18%; }
    .cover-fallback::after { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 6%; background: rgba(0,0,0,0.25); }
    span { position: relative; font-family: Georgia, serif; font-weight: 700; font-size: clamp(11px, 24cqw, 40px); letter-spacing: 0.04em; text-shadow: 0 2px 12px rgba(0,0,0,0.4); }
  `
})
export class BookCover {
  readonly src = input<string | null>(null);
  readonly title = input.required<string>();
  protected readonly failed = signal(false);
  protected readonly initials = computed(() =>
    this.title().split(/\s+/).filter((w) => /^[A-Za-z0-9]/.test(w) && !['the', 'a', 'of', 'and', 'an'].includes(w.toLowerCase()))
      .slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')
  );
  protected readonly hue = computed(() => [...this.title()].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7));
}

@Component({
  selector: 'app-state',
  imports: [Icon, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="state" [class.state--error]="kind() === 'error'" [attr.role]="kind() === 'error' ? 'alert' : 'status'">
      @if (kind() === 'loading') {
        <span class="loader" aria-hidden="true"></span><span>{{ title() || 'Loading…' }}</span>
      } @else {
        <app-icon [name]="kind() === 'error' ? 'alert' : icon()" [size]="28" />
        <p class="state__title">{{ title() }}</p>
        @if (text()) { <p class="muted">{{ text() }}</p> }
        @if (kind() === 'error') { <button type="button" class="btn btn--secondary" (click)="retry.emit()"><app-icon name="refresh" [size]="16" />Try again</button> }
        @if (linkTo()) { <a class="btn btn--secondary" [routerLink]="linkTo()">{{ linkText() }}</a> }
      }
    </div>
  `
})
export class StateBlock {
  readonly kind = input<'loading' | 'empty' | 'error'>('empty');
  readonly title = input('');
  readonly text = input('');
  readonly icon = input('info');
  readonly linkTo = input<string | null>(null);
  readonly linkText = input('');
  readonly retry = output<void>();
}

@Component({
  selector: 'app-pager',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pages() > 1) {
      <nav class="pager" aria-label="Pagination">
        <button type="button" class="btn btn--ghost btn--icon" [disabled]="page() <= 1" (click)="go.emit(page() - 1)" aria-label="Previous page">
          <app-icon name="chevron-left" />
        </button>
        <span class="tabular">Page {{ page() }} of {{ pages() }}</span>
        <button type="button" class="btn btn--ghost btn--icon" [disabled]="page() >= pages()" (click)="go.emit(page() + 1)" aria-label="Next page">
          <app-icon name="chevron-right" />
        </button>
      </nav>
    }
  `
})
export class Pager {
  readonly page = input.required<number>();
  readonly limit = input.required<number>();
  readonly total = input.required<number>();
  readonly go = output<number>();
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));
}

/** Accessible confirmation built on the native <dialog> (focus trap + Esc for free). */
@Component({
  selector: 'app-confirm',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="dialog" (close)="onClose()" [attr.aria-labelledby]="id + '-t'" [attr.aria-describedby]="id + '-d'">
      <h2 [id]="id + '-t'" class="dialog__title">{{ heading() }}</h2>
      <p [id]="id + '-d'" class="muted">{{ body() }}</p>
      <div class="dialog__actions">
        <button type="button" class="btn btn--secondary" (click)="dlg.close('cancel')">Cancel</button>
        <button type="button" class="btn" [class.btn--danger]="danger()" (click)="dlg.close('ok')" autofocus>{{ confirmText() }}</button>
      </div>
    </dialog>
  `
})
export class ConfirmDialog {
  private static seq = 0;
  protected readonly id = `confirm-${++ConfirmDialog.seq}`;
  readonly heading = input('Are you sure?');
  readonly body = input('');
  readonly confirmText = input('Confirm');
  readonly danger = input(false);
  readonly confirmed = output<void>();
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  open(): void {
    this.dlg().nativeElement.returnValue = '';
    this.dlg().nativeElement.showModal();
  }
  protected onClose(): void {
    if (this.dlg().nativeElement.returnValue === 'ok') this.confirmed.emit();
  }
}
