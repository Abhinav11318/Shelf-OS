import { describe, expect, it } from 'vitest';
import {
  admin, as, BOOK_IDS, createBookRow, LIBRARIAN_ID, LOANS, MEMBER_ASHA_ID, MEMBER_BEN_ID, MEMBER_CHLOE_ID, useFreshDb, uuid
} from './helpers.js';

useFreshDb();

const chloe = as(MEMBER_CHLOE_ID);
const asha = as(MEMBER_ASHA_ID);
const ben = as(MEMBER_BEN_ID);
const lib = as(LIBRARIAN_ID);
const [B1, B2, B3, B4, , B6, B7, B8, , B10] = BOOK_IDS;

describe('QA-04 borrow', () => {
  it('creates exactly one loan due 14 x 24h after server borrow time', async () => {
    const before = await lib.get(`/api/v1/books/${B2}`);
    const res = await chloe.post('/api/v1/loans', { bookId: B2, operationId: uuid() });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('ACTIVE');
    const borrowed = new Date(res.body.data.borrowedAt).getTime();
    expect(new Date(res.body.data.dueAt).getTime() - borrowed).toBe(336 * 3600 * 1000);
    expect(Math.abs(borrowed - Date.now())).toBeLessThan(10_000);

    const after = await lib.get(`/api/v1/books/${B2}`);
    expect(after.body.data.availableCopies).toBe(before.body.data.availableCopies - 1);
    const [{ n }] = await admin<{ n: number }[]>`select count(*)::int n from shelfos.loans where member_id = ${MEMBER_CHLOE_ID}`;
    expect(n).toBe(1);
  });

  it('rejects the 4th active loan, and overdue loans count toward the 3', async () => {
    // Asha has 2 active (one overdue). Third succeeds, fourth fails.
    expect((await asha.post('/api/v1/loans', { bookId: B2, operationId: uuid() })).status).toBe(201);
    const fourth = await asha.post('/api/v1/loans', { bookId: B4, operationId: uuid() });
    expect(fourth.status).toBe(409);
    expect(fourth.body.error.code).toBe('LOAN_LIMIT_REACHED');
    expect(fourth.body.error.requestId).toBeTruthy();
  });

  it('returning frees a slot', async () => {
    await asha.post('/api/v1/loans', { bookId: B2, operationId: uuid() });
    expect((await asha.post(`/api/v1/loans/${LOANS[1].id}/return`)).status).toBe(200);
    expect((await asha.post('/api/v1/loans', { bookId: B4, operationId: uuid() })).status).toBe(201);
  });

  it('rejects borrowing when no copies are available (BOOK_UNAVAILABLE)', async () => {
    const res = await chloe.post('/api/v1/loans', { bookId: B3, operationId: uuid() }); // single copy, Ben has it
    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ code: 'BOOK_UNAVAILABLE', message: 'This book is no longer available.' });
  });

  it('BR-07: one active loan of the same title per member', async () => {
    const res = await asha.post('/api/v1/loans', { bookId: B1, operationId: uuid() });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE_ACTIVE_LOAN');
  });

  it('rejects archived books and unknown books', async () => {
    await admin`update shelfos.books set archived_at = now() where id = ${B7}`;
    expect((await chloe.post('/api/v1/loans', { bookId: B7, operationId: uuid() })).body.error.code).toBe('BOOK_UNAVAILABLE');
    expect((await chloe.post('/api/v1/loans', { bookId: uuid(), operationId: uuid() })).status).toBe(404);
  });

  it('never accepts memberId, dueAt or role from the payload', async () => {
    for (const extra of [{ memberId: MEMBER_BEN_ID }, { dueAt: '2099-01-01T00:00:00Z' }, { role: 'librarian' }]) {
      const res = await chloe.post('/api/v1/loans', { bookId: B2, operationId: uuid(), ...extra });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_INPUT');
    }
  });

  it('validates the payload (invalid UUIDs, missing fields, malformed JSON)', async () => {
    expect((await chloe.post('/api/v1/loans', { bookId: 'nope', operationId: uuid() })).status).toBe(400);
    expect((await chloe.post('/api/v1/loans', {})).status).toBe(400);
    const bad = await chloe.post('/api/v1/loans').set('Content-Type', 'application/json').send('{"bookId":');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('INVALID_INPUT');
  });

  it('librarians cannot borrow', async () => {
    const res = await lib.post('/api/v1/loans', { bookId: B2, operationId: uuid() });
    expect(res.status).toBe(403);
  });

  it('idempotency: same operationId returns the original loan; different payload is rejected', async () => {
    const opId = uuid();
    const first = await chloe.post('/api/v1/loans', { bookId: B10, operationId: opId });
    const again = await chloe.post('/api/v1/loans', { bookId: B10, operationId: opId });
    expect(again.status).toBe(200);
    expect(again.body.data.id).toBe(first.body.data.id);
    expect(again.body.meta.replayed).toBe(true);
    const mismatch = await chloe.post('/api/v1/loans', { bookId: B2, operationId: opId });
    expect(mismatch.status).toBe(409);
    expect(mismatch.body.error.code).toBe('IDEMPOTENCY_CONFLICT');
  });
});

describe('QA-06 return', () => {
  it('member returns own loan; actor and timestamp recorded; stock restored once', async () => {
    const id = LOANS[3].id; // Ben, single-copy book 3
    const res = await ben.post(`/api/v1/loans/${id}/return`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('RETURNED');
    expect(res.body.data.returnedBy.id).toBe(MEMBER_BEN_ID);
    expect((await lib.get(`/api/v1/books/${B3}`)).body.data.availableCopies).toBe(1);

    const again = await ben.post(`/api/v1/loans/${id}/return`);
    expect(again.status).toBe(200);
    expect(again.body.meta.alreadyReturned).toBe(true);
    expect(again.body.data.returnedAt).toBe(res.body.data.returnedAt);
    expect((await lib.get(`/api/v1/books/${B3}`)).body.data.availableCopies).toBe(1);
  });

  it("another member's loan is 404 (existence not confirmed)", async () => {
    const res = await chloe.post(`/api/v1/loans/${LOANS[0].id}/return`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    const [{ r }] = await admin<{ r: Date | null }[]>`select returned_at r from shelfos.loans where id = ${LOANS[0].id}`;
    expect(r).toBeNull();
  });

  it('librarian returns on behalf of a member; actor is the librarian; audit kept', async () => {
    const res = await lib.post(`/api/v1/loans/${LOANS[1].id}/return`);
    expect(res.status).toBe(200);
    expect(res.body.data.returnedBy.id).toBe(LIBRARIAN_ID);
    expect(res.body.data.member.id).toBe(MEMBER_ASHA_ID);
    const audit = await admin`select action, actor_id from shelfos.audit_events where resource_id = ${LOANS[1].id}`;
    expect(audit).toEqual([{ action: 'loan.return', actor_id: LIBRARIAN_ID }]);
    // History retained
    const hist = await asha.get('/api/v1/loans/me?status=returned');
    expect(hist.body.data.map((l: { id: string }) => l.id)).toContain(LOANS[1].id);
  });

  it('rejects client-supplied returnedBy', async () => {
    const res = await ben.post(`/api/v1/loans/${LOANS[3].id}/return`, { returnedBy: LIBRARIAN_ID });
    expect(res.status).toBe(400);
  });

  it('audit events are append-only', async () => {
    await ben.post(`/api/v1/loans/${LOANS[3].id}/return`);
    await expect(admin`update shelfos.audit_events set action = 'x'`).rejects.toThrow(/append-only/);
  });
});

describe('FR-04 / FR-06 loan lists', () => {
  it('member sees only own active loans, with due/overdue status', async () => {
    const res = await asha.get('/api/v1/loans/me');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.data.every((l: { memberId: string }) => l.memberId === MEMBER_ASHA_ID)).toBe(true);
    expect(res.body.data.map((l: { status: string }) => l.status).sort()).toEqual(['ACTIVE', 'OVERDUE']);
  });

  it('member cannot list all loans', async () => {
    expect((await asha.get('/api/v1/loans')).status).toBe(403);
  });

  it('librarian sees all active loans, overdue first then nearest due date', async () => {
    const res = await lib.get('/api/v1/loans');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.data[0].status).toBe('OVERDUE');
    const dues = res.body.data.slice(1).map((l: { dueAt: string }) => l.dueAt);
    expect([...dues].sort()).toEqual(dues);
    expect(res.body.data[0].member.displayName).toBe('Asha Member');
  });

  it('librarian filters overdue and searches by member/book', async () => {
    expect((await lib.get('/api/v1/loans?status=overdue')).body.total).toBe(1);
    expect((await lib.get('/api/v1/loans?q=ben')).body.total).toBe(1);
    expect((await lib.get('/api/v1/loans?q=lantern')).body.data[0].book.id).toBe(B1);
    expect((await lib.get('/api/v1/loans?status=returned')).body.total).toBe(2);
    expect((await lib.get('/api/v1/loans?limit=51')).status).toBe(400);
  });

  it('dashboard counts reflect server state', async () => {
    const m = await asha.get('/api/v1/dashboard');
    expect(m.body.data).toMatchObject({ role: 'member', activeLoans: 2, remainingSlots: 1, overdueLoans: 1, maxActiveLoans: 3 });
    const l = await lib.get('/api/v1/dashboard');
    expect(l.body.data).toMatchObject({ role: 'librarian', catalogueTitles: 12, activeLoans: 3, overdueLoans: 1 });
    expect(l.body.data.availableCopies).toBe(l.body.data.totalCopies - 3);
  });

  it('book detail tells members why they cannot borrow', async () => {
    const d = await asha.get(`/api/v1/books/${B1}`);
    expect(d.body.data.borrow).toMatchObject({ eligible: false, reason: 'DUPLICATE_ACTIVE_LOAN' });
    const ok = await chloe.get(`/api/v1/books/${B6}`);
    expect(ok.body.data.borrow).toMatchObject({ eligible: true, reason: null });
    const none = await chloe.get(`/api/v1/books/${B3}`);
    expect(none.body.data.borrow.reason).toBe('BOOK_UNAVAILABLE');
    const libView = await lib.get(`/api/v1/books/${B8}`);
    expect(libView.body.data.circulation).toMatchObject({ activeLoans: 1, overdueLoans: 1 });
    expect(libView.body.data.borrow).toBeUndefined();
  });

  it('zero-copy book is unavailable but listed', async () => {
    const id = await createBookRow(0, 'Zero Copy');
    const res = await chloe.get('/api/v1/books?q=zero');
    expect(res.body.data[0]).toMatchObject({ id, availableCopies: 0, status: 'UNAVAILABLE' });
  });
});
