import type { Queryable } from '../db.js';

export type AuditAction =
  | 'book.create'
  | 'book.update'
  | 'book.archive'
  | 'loan.borrow'
  | 'loan.return';

/** Append-only audit trail. Metadata must be non-sensitive (no OTPs, tokens, emails). */
export async function appendAudit(
  q: Queryable,
  actorId: string,
  action: AuditAction,
  resourceId: string,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  await q`
    insert into shelfos.audit_events (actor_id, action, resource_id, metadata)
    values (${actorId}, ${action}, ${resourceId}, ${q.json(metadata as never)})`;
}
