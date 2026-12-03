import type { Sql } from '../db.js';
import { MAX_ACTIVE_LOANS, type Profile } from '../domain.js';
import { listLoans, toLoanDto } from '../repositories/loans.repo.js';

export async function getDashboard(sql: Sql, actor: Profile) {
  if (actor.role === 'librarian') {
    const [c] = await sql<{ titles: number; total_copies: number; active: number; overdue: number; members: number }[]>`
      select
        (select count(*)::int from shelfos.books where archived_at is null) as titles,
        (select coalesce(sum(total_copies), 0)::int from shelfos.books where archived_at is null) as total_copies,
        (select count(*)::int from shelfos.loans where returned_at is null) as active,
        (select count(*)::int from shelfos.loans where returned_at is null and due_at < now()) as overdue,
        (select count(*)::int from shelfos.profiles where is_active and role = 'member') as members`;
    const counts = c!;
    // Active loans on non-archived books (archived books can't have active loans).
    const preview = await listLoans(sql, { scope: 'active', sort: 'urgency', page: 1, limit: 5 });
    return {
      role: 'librarian' as const,
      catalogueTitles: counts.titles,
      totalCopies: counts.total_copies,
      availableCopies: Math.max(0, counts.total_copies - counts.active),
      activeLoans: counts.active,
      overdueLoans: counts.overdue,
      activeMembers: counts.members,
      urgentLoans: preview.rows.map((r) => toLoanDto(r, { includeMember: true }))
    };
  }
  const [c] = await sql<{ active: number; overdue: number }[]>`
    select count(*)::int as active, count(*) filter (where due_at < now())::int as overdue
    from shelfos.loans where member_id = ${actor.id} and returned_at is null`;
  const active = c?.active ?? 0;
  return {
    role: 'member' as const,
    activeLoans: active,
    maxActiveLoans: MAX_ACTIVE_LOANS,
    remainingSlots: Math.max(0, MAX_ACTIVE_LOANS - active),
    overdueLoans: c?.overdue ?? 0
  };
}
