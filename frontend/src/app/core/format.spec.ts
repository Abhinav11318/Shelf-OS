import { dueHint, dueSoon } from './format';

describe('due formatting', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  it('describes upcoming, today and overdue loans', () => {
    expect(dueHint('2026-12-06T10:00:00Z', 'ACTIVE', now)).toBe('Due in 3 days');
    expect(dueHint('2026-12-03T12:00:00Z', 'ACTIVE', now)).toBe('Due today');
    expect(dueHint('2026-12-01T10:00:00Z', 'OVERDUE', now)).toBe('Overdue by 2 days');
    expect(dueHint('2026-12-01T10:00:00Z', 'RETURNED', now)).toBe('Returned');
  });
  it('flags due-soon only for active loans within 3 days', () => {
    expect(dueSoon('2026-12-05T10:00:00Z', 'ACTIVE', now)).toBe(true);
    expect(dueSoon('2026-12-10T10:00:00Z', 'ACTIVE', now)).toBe(false);
    expect(dueSoon('2026-12-01T10:00:00Z', 'OVERDUE', now)).toBe(false);
  });
});
