// Timestamps are stored in UTC and rendered in the viewer's local time zone (BR-01).
const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit'
});

export const fmtDate = (iso: string | null | undefined) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const fmtDateTime = (iso: string | null | undefined) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');

/** Human hint like "Due in 3 days" / "Overdue by 2 days". */
export function dueHint(dueIso: string, status: string, now = Date.now()): string {
  const diff = new Date(dueIso).getTime() - now;
  const days = Math.round(Math.abs(diff) / 86_400_000);
  if (status === 'RETURNED') return 'Returned';
  if (status === 'OVERDUE') return days <= 0 ? 'Overdue today' : `Overdue by ${days} day${days === 1 ? '' : 's'}`;
  if (days === 0) return 'Due today';
  return `Due in ${days} day${days === 1 ? '' : 's'}`;
}

/** Due within 3 days (amber) but not overdue. */
export function dueSoon(dueIso: string, status: string, now = Date.now()): boolean {
  return status === 'ACTIVE' && new Date(dueIso).getTime() - now <= 3 * 86_400_000;
}
