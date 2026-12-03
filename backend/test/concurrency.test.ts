// QA-05: real SQL transactions against Postgres (no mock database).
import { describe, expect, it } from 'vitest';
import { admin, as, BOOK_IDS, createBookRow, createMember, LIBRARIAN_ID, useFreshDb, uuid } from './helpers.js';

useFreshDb();

describe('QA-05 concurrency', () => {
  it('two members race for the last copy: exactly one 201, the other 409 BOOK_UNAVAILABLE', async () => {
    for (let round = 0; round < 5; round++) {
      const book = await createBookRow(1, `Last Copy ${round}`);
      const m1 = await createMember('Racer One');
      const m2 = await createMember('Racer Two');
      const results = await Promise.all([
        as(m1).post('/api/v1/loans', { bookId: book, operationId: uuid() }),
        as(m2).post('/api/v1/loans', { bookId: book, operationId: uuid() })
      ]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409]);
      expect(results.find((r) => r.status === 409)!.body.error.code).toBe('BOOK_UNAVAILABLE');
      const [{ n }] = await admin<{ n: number }[]>`select count(*)::int n from shelfos.loans where book_id = ${book} and returned_at is null`;
      expect(n).toBe(1);
    }
  });

  it('many members race for a few copies: never over-lent', async () => {
    const book = await createBookRow(3, 'Popular');
    const members = await Promise.all(Array.from({ length: 8 }, (_, i) => createMember(`M${i}`)));
    const results = await Promise.all(members.map((m) => as(m).post('/api/v1/loans', { bookId: book, operationId: uuid() })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(3);
    expect(results.filter((r) => r.status === 409)).toHaveLength(5);
  });

  it('same member at 2 active loans races for two books: only one succeeds', async () => {
    const m = await createMember('Greedy');
    const [b1, b2, b3, b4] = BOOK_IDS.filter((_, i) => [5, 9, 11, 0].includes(i));
    expect((await as(m).post('/api/v1/loans', { bookId: b1, operationId: uuid() })).status).toBe(201);
    expect((await as(m).post('/api/v1/loans', { bookId: b2, operationId: uuid() })).status).toBe(201);
    const results = await Promise.all([
      as(m).post('/api/v1/loans', { bookId: b3, operationId: uuid() }),
      as(m).post('/api/v1/loans', { bookId: b4, operationId: uuid() })
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)!.body.error.code).toBe('LOAN_LIMIT_REACHED');
  });

  it('concurrent duplicate operationId creates one loan and returns the original to both', async () => {
    const m = await createMember('Double Click');
    const book = await createBookRow(5, 'Dup Op');
    const opId = uuid();
    const results = await Promise.all(
      Array.from({ length: 4 }, () => as(m).post('/api/v1/loans', { bookId: book, operationId: opId }))
    );
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
    const [{ n }] = await admin<{ n: number }[]>`select count(*)::int n from shelfos.loans where member_id = ${m}`;
    expect(n).toBe(1);
  });

  it('concurrent returns of the same loan free only one copy', async () => {
    const m = await createMember('Returner');
    const book = await createBookRow(1, 'Return Race');
    const loan = (await as(m).post('/api/v1/loans', { bookId: book, operationId: uuid() })).body.data.id;
    const results = await Promise.all([
      as(m).post(`/api/v1/loans/${loan}/return`),
      as(LIBRARIAN_ID).post(`/api/v1/loans/${loan}/return`),
      as(m).post(`/api/v1/loans/${loan}/return`)
    ]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => r.body.meta.alreadyReturned === false)).toHaveLength(1);
    const detail = await as(LIBRARIAN_ID).get(`/api/v1/books/${book}`);
    expect(detail.body.data.availableCopies).toBe(1);
  });

  it('copy reduction racing a borrow never drops total below active loans', async () => {
    for (let round = 0; round < 5; round++) {
      const book = await createBookRow(2, `Shrink ${round}`);
      const m = await createMember('Shrink Racer');
      const [borrow, shrink] = await Promise.all([
        as(m).post('/api/v1/loans', { bookId: book, operationId: uuid() }),
        as(LIBRARIAN_ID).patch(`/api/v1/books/${book}`, { totalCopies: 0 })
      ]);
      const [row] = await admin<{ total: number; active: number }[]>`
        select total_copies total, (select count(*)::int from shelfos.loans where book_id = ${book} and returned_at is null) active
        from shelfos.books where id = ${book}`;
      expect(row!.total).toBeGreaterThanOrEqual(row!.active);
      expect([borrow.status, shrink.status]).not.toEqual([201, 200]);
    }
  });
});
