import { TestBed } from '@angular/core/testing';
import { StatusPill } from './ui';

describe('StatusPill', () => {
  async function render(status: string, dueAt: string | null = null) {
    const f = TestBed.createComponent(StatusPill);
    f.componentRef.setInput('status', status);
    f.componentRef.setInput('dueAt', dueAt);
    await f.whenStable();
    return (f.nativeElement as HTMLElement).textContent?.trim();
  }
  it('never relies on colour alone: every state has a text label', async () => {
    expect(await render('OVERDUE')).toBe('Overdue');
    expect(await render('AVAILABLE')).toBe('Available');
    expect(await render('UNAVAILABLE')).toBe('Unavailable');
    expect(await render('RETURNED')).toBe('Returned');
    expect(await render('ACTIVE', new Date(Date.now() + 86_400_000).toISOString())).toBe('Due soon');
    expect(await render('ACTIVE', new Date(Date.now() + 10 * 86_400_000).toISOString())).toBe('On loan');
  });
});
