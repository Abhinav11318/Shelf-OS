import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

/** Lightweight status messages announced to screen readers via an aria-live region. */
@Injectable({ providedIn: 'root' })
export class NotifyService {
  readonly toasts = signal<Toast[]>([]);
  private seq = 0;

  show(kind: Toast['kind'], text: string, ms = 5000): void {
    const id = ++this.seq;
    this.toasts.update((t) => [...t.slice(-2), { id, kind, text }]);
    setTimeout(() => this.dismiss(id), ms);
  }

  success(text: string) {
    this.show('success', text);
  }
  error(text: string) {
    this.show('error', text, 8000);
  }

  dismiss(id: number): void {
    this.toasts.update((t) => t.filter((x) => x.id !== id));
  }
}

/** Counts in-flight API requests so the app can show one global animated progress bar. */
@Injectable({ providedIn: 'root' })
export class LoadingService {
  private readonly count = signal(0);
  readonly active = signal(false);
  private timer?: ReturnType<typeof setTimeout>;
  start(): void {
    this.count.update((c) => c + 1);
    // Only show the bar for requests slower than 120 ms, so fast calls don't flicker.
    this.timer ??= setTimeout(() => { if (this.count() > 0) this.active.set(true); }, 120);
  }
  stop(): void {
    this.count.update((c) => Math.max(0, c - 1));
    if (this.count() === 0) { clearTimeout(this.timer); this.timer = undefined; this.active.set(false); }
  }
}
