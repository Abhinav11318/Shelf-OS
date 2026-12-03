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
