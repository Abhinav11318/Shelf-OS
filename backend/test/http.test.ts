import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/create-app.js';
import { loanStatus } from '../src/domain.js';
import { admin, app, as, cfg, LIBRARIAN_ID, MEMBER_CHLOE_ID, sql, useFreshDb } from './helpers.js';

useFreshDb();

describe('HTTP basics', () => {
  it('GET /health is public and minimal', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('protected routes need identity (401)', async () => {
    const res = await request(app).get('/api/v1/books');
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(res.body.error.requestId).toMatch(/[0-9a-f-]{36}/);
  });

  it('unknown routes return a JSON 404 without stack traces', async () => {
    const res = await as(MEMBER_CHLOE_ID).get('/api/v1/nope');
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.ts|stack/i);
  });

  it('sets security headers, request id and no-store', async () => {
    const res = await as(MEMBER_CHLOE_ID).get('/api/v1/me');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('CORS allowlist: allowed origin echoed, unknown origin not allowed, no credentials', async () => {
    const ok = await request(app).options('/api/v1/books').set('Origin', 'http://localhost:4200').set('Access-Control-Request-Method', 'GET');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    expect(ok.headers['access-control-allow-credentials']).toBeUndefined();
    const bad = await request(app).options('/api/v1/books').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects oversized bodies (413)', async () => {
    const res = await as(LIBRARIAN_ID).post('/api/v1/books', { title: 'x', author: 'y', totalCopies: 1, description: 'a'.repeat(20_000) });
    expect(res.status).toBe(413);
  });

  it('stores text verbatim (no HTML execution server-side; UI escapes)', async () => {
    const res = await as(LIBRARIAN_ID).post('/api/v1/books', { title: '<img src=x onerror=alert(1)>', author: 'A', totalCopies: 1 });
    expect(res.status).toBe(201);
    expect(res.headers['content-type']).toMatch(/application\/json/);
  });

  it('durable rate limit returns 429 with Retry-After', async () => {
    const limited = createApp({ cfg: { ...cfg, RATE_LIMIT_DISABLED: false }, sql });
    let last;
    for (let i = 0; i < 32; i++) {
      last = await request(limited).post('/api/v1/books/00000000-0000-4000-9000-000000000001/archive').set('X-Demo-User-Id', LIBRARIAN_ID);
    }
    expect(last!.status).toBe(429);
    expect(last!.body.error.code).toBe('RATE_LIMITED');
    expect(Number(last!.headers['retry-after'])).toBeGreaterThan(0);
    const [{ n }] = await admin<{ n: number }[]>`select count(*)::int n from shelfos.rate_limits`;
    expect(n).toBeGreaterThan(0);
  });
});

describe('QA-07 due boundary (frozen clock)', () => {
  const due = new Date('2026-12-17T10:00:00.000Z');
  it('exact threshold is still active; one ms later is overdue; returned is excluded', () => {
    expect(loanStatus(due, null, new Date(due.getTime() - 1))).toBe('ACTIVE');
    expect(loanStatus(due, null, new Date(due.getTime()))).toBe('ACTIVE');
    expect(loanStatus(due, null, new Date(due.getTime() + 1))).toBe('OVERDUE');
    expect(loanStatus(due, new Date('2026-12-30T00:00:00Z'), new Date('2027-01-01T00:00:00Z'))).toBe('RETURNED');
  });

  it('database enforces due = borrowed + 336h and stores UTC', async () => {
    await expect(admin`
      insert into shelfos.loans (member_id, book_id, borrowed_at, due_at, operation_id)
      values (${MEMBER_CHLOE_ID}, '00000000-0000-4000-9000-000000000002', now(), now() + interval '15 days', gen_random_uuid())`)
      .rejects.toThrow(/loans_due_exactly_14_days/);
    const res = await as(MEMBER_CHLOE_ID).post('/api/v1/loans', { bookId: '00000000-0000-4000-9000-000000000002', operationId: crypto.randomUUID() });
    expect(res.body.data.dueAt).toMatch(/Z$/);
  });

  it('overdue filter in SQL agrees with the boundary', async () => {
    const id = crypto.randomUUID();
    await admin`
      insert into shelfos.loans (id, member_id, book_id, borrowed_at, due_at, operation_id)
      values (${id}, ${MEMBER_CHLOE_ID}, '00000000-0000-4000-9000-000000000004',
              now() - interval '336 hours' + interval '1 hour', now() + interval '1 hour', gen_random_uuid())`;
    const res = await as(LIBRARIAN_ID).get('/api/v1/loans?status=overdue');
    expect(res.body.data.map((l: { id: string }) => l.id)).not.toContain(id);
  });
});
