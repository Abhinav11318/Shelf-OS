import { describe, expect, it } from 'vitest';
import { admin, as, BOOK_IDS, LIBRARIAN_ID, MEMBER_ASHA_ID, MEMBER_CHLOE_ID, useFreshDb } from './helpers.js';

useFreshDb();

const lib = as(LIBRARIAN_ID);
const member = as(MEMBER_CHLOE_ID);

describe('QA-03 catalogue', () => {
  it('lists books with availability, paginated (20 default, max 50)', async () => {
    const res = await member.get('/api/v1/books');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, limit: 20, total: 12 });
    const lantern = res.body.data.find((b: { title: string }) => b.title === 'The Lantern Keeper');
    expect(lantern).toMatchObject({ totalCopies: 3, availableCopies: 2, status: 'AVAILABLE' });
    expect((await member.get('/api/v1/books?limit=5&page=3')).body.data).toHaveLength(2);
    expect((await member.get('/api/v1/books?limit=51')).status).toBe(400);
    expect((await member.get('/api/v1/books?page=0')).status).toBe(400);
  });

  it('searches title/author case-insensitively; LIKE wildcards are literal', async () => {
    expect((await member.get('/api/v1/books?q=LANTERN')).body.total).toBe(1);
    expect((await member.get('/api/v1/books?q=okafor')).body.total).toBe(1);
    expect((await member.get('/api/v1/books?q=%25')).body.total).toBe(0);
    expect((await member.get('/api/v1/books?q=zzzz')).body.data).toEqual([]);
  });

  it('filters by availability', async () => {
    const un = await member.get('/api/v1/books?availability=unavailable');
    expect(un.body.data.map((b: { title: string }) => b.title)).toEqual(['Field Notes on Quiet Rivers']);
    expect((await member.get('/api/v1/books?availability=available')).body.total).toBe(11);
  });

  it('members never see archived books; librarians can', async () => {
    await admin`update shelfos.books set archived_at = now() where id = ${BOOK_IDS[6]}`;
    expect((await member.get('/api/v1/books')).body.total).toBe(11);
    expect((await member.get('/api/v1/books?includeArchived=true')).body.total).toBe(11);
    expect((await member.get(`/api/v1/books/${BOOK_IDS[6]}`)).status).toBe(404);
    expect((await lib.get('/api/v1/books?includeArchived=true')).body.total).toBe(12);
    expect((await lib.get('/api/v1/books?availability=archived')).body.total).toBe(1);
  });

  it('librarian creates a book (201) with validation', async () => {
    const res = await lib.post('/api/v1/books', { title: '  New Book ', author: 'Someone', totalCopies: 2, isbn: '978-0-00-000000-2' });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ title: 'New Book', availableCopies: 2, status: 'AVAILABLE' });
    const audit = await admin`select action from shelfos.audit_events where resource_id = ${res.body.data.id}`;
    expect(audit[0]?.action).toBe('book.create');

    for (const bad of [
      { title: '', author: 'x', totalCopies: 1 },
      { title: 'x', author: 'x', totalCopies: 1.5 },
      { title: 'x', author: 'x', totalCopies: -1 },
      { title: 'x', author: 'x', totalCopies: '2' },
      { title: 'x', author: 'x', totalCopies: 1, coverUrl: 'javascript:alert(1)' },
      { title: 'x', author: 'x', totalCopies: 1, coverUrl: 'http://evil.example/x.png' },
      { title: 'x', author: 'x', totalCopies: 1, availableCopies: 9 }
    ]) {
      const r = await lib.post('/api/v1/books', bad);
      expect(r.status, JSON.stringify(bad)).toBe(400);
    }
    expect((await lib.post('/api/v1/books', { title: 'Ok', author: 'A', totalCopies: 1, coverUrl: '/covers/ok.webp' })).status).toBe(201);
  });

  it('members cannot create, edit or archive', async () => {
    expect((await member.post('/api/v1/books', { title: 'x', author: 'y', totalCopies: 1 })).status).toBe(403);
    expect((await member.patch(`/api/v1/books/${BOOK_IDS[0]}`, { title: 'Hacked' })).status).toBe(403);
    expect((await member.post(`/api/v1/books/${BOOK_IDS[1]}/archive`)).status).toBe(403);
  });

  it('edit cannot reduce copies below active loans (COPIES_BELOW_ACTIVE)', async () => {
    const id = BOOK_IDS[0]; // 3 copies, 1 active
    const bad = await lib.patch(`/api/v1/books/${id}`, { totalCopies: 0 });
    expect(bad.status).toBe(409);
    expect(bad.body.error.code).toBe('COPIES_BELOW_ACTIVE');
    const ok = await lib.patch(`/api/v1/books/${id}`, { totalCopies: 1, title: 'The Lantern Keeper (2nd ed.)' });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ totalCopies: 1, availableCopies: 0, status: 'UNAVAILABLE' });
    expect((await lib.patch(`/api/v1/books/${id}`, {})).status).toBe(400);
  });

  it('archive blocked while active loans exist; allowed after; history preserved', async () => {
    const id = BOOK_IDS[7]; // Asha's overdue loan
    const blocked = await lib.post(`/api/v1/books/${id}/archive`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe('ACTIVE_LOANS_EXIST');
    await admin`update shelfos.loans set returned_at = now(), returned_by = ${LIBRARIAN_ID} where book_id = ${id}`;
    const ok = await lib.post(`/api/v1/books/${id}/archive`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('ARCHIVED');
    const [{ n }] = await admin<{ n: number }[]>`select count(*)::int n from shelfos.loans where book_id = ${id}`;
    expect(n).toBe(1);
    const hist = await as(MEMBER_ASHA_ID).get('/api/v1/loans/me?status=returned');
    expect(hist.body.data.some((l: { bookId: string }) => l.bookId === id)).toBe(true);
  });

  it('books and loans cannot be hard-deleted while referenced (restrictive FKs)', async () => {
    await expect(admin`delete from shelfos.books where id = ${BOOK_IDS[0]}`).rejects.toThrow(/foreign key/);
  });

  it('app DB role has least privilege (cannot delete books or change roles)', async () => {
    const { sql } = await import('./helpers.js');
    await expect(sql`delete from shelfos.books where id = ${BOOK_IDS[4]}`).rejects.toThrow(/permission denied/);
    await expect(sql`update shelfos.profiles set role = 'librarian'`).rejects.toThrow(/permission denied/);
  });

  it('rejects invalid UUID params', async () => {
    const r = await member.get('/api/v1/books/not-a-uuid');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('INVALID_INPUT');
  });
});
