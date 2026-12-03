import postgres from 'postgres';
import request from 'supertest';
import { afterAll, beforeEach } from 'vitest';
import { createApp } from '../src/create-app.js';
import { loadConfig, type AppConfig } from '../src/config.js';
import { createPool, type Sql } from '../src/db.js';
import { BOOKS, LIBRARIAN_ID, LOANS, PROFILES } from '../../scripts/seed-data.js';

export * from '../../scripts/seed-data.js';

export const cfg: AppConfig = loadConfig();
export const sql: Sql = createPool(cfg);
export const admin = postgres(process.env.ADMIN_DATABASE_URL!, { max: 2, onnotice: () => undefined });
export const app = createApp({ cfg, sql });

/** Reset to the deterministic fictional seed (local test DB only). */
export async function resetDb(): Promise<void> {
  const host = new URL(process.env.ADMIN_DATABASE_URL!).hostname;
  if (host !== 'localhost' && host !== '127.0.0.1') throw new Error('tests only run against a local database');
  await admin.begin(async (tx) => {
    await tx`truncate shelfos.loans, shelfos.audit_events, shelfos.rate_limits, shelfos.books, shelfos.profiles restart identity cascade`;
    for (const p of PROFILES) {
      await tx`insert into shelfos.profiles (id, display_name, email, role) values (${p.id}, ${p.display_name}, ${p.email}, ${p.role})`;
    }
    for (const b of BOOKS) {
      await tx`insert into shelfos.books (id, title, author, category, total_copies) values (${b.id}, ${b.title}, ${b.author}, ${b.category}, ${b.total_copies})`;
    }
    for (const l of LOANS) {
      await tx`
        with t as (select now() - make_interval(days => ${l.borrowed_days_ago}) as b)
        insert into shelfos.loans (id, member_id, book_id, borrowed_at, due_at, returned_at, returned_by, operation_id)
        select ${l.id}, ${l.member_id}, ${l.book_id}, t.b, t.b + interval '336 hours',
          ${l.returned_days_ago === null ? null : tx`now() - make_interval(days => ${l.returned_days_ago})`},
          ${l.returned_days_ago === null ? null : LIBRARIAN_ID}, ${l.operation_id} from t`;
    }
  });
}

export function useFreshDb() {
  beforeEach(resetDb);
  afterAll(async () => {
    await sql.end({ timeout: 5 });
    await admin.end({ timeout: 5 });
  });
}

export const as = (userId: string) => ({
  get: (url: string) => request(app).get(url).set('X-Demo-User-Id', userId),
  post: (url: string, body?: object) => {
    const r = request(app).post(url).set('X-Demo-User-Id', userId);
    return body === undefined ? r : r.send(body);
  },
  patch: (url: string, body: object) => request(app).patch(url).set('X-Demo-User-Id', userId).send(body)
});

export const uuid = () => crypto.randomUUID();

/** Make a member with a fresh id (for tests needing extra members). */
export async function createMember(name = 'Extra Member'): Promise<string> {
  const id = uuid();
  await admin`insert into shelfos.profiles (id, display_name, email, role) values (${id}, ${name}, ${`${id}@example.com`}, 'member')`;
  return id;
}

export async function createBookRow(copies: number, title = 'Race Book'): Promise<string> {
  const [r] = await admin<{ id: string }[]>`insert into shelfos.books (title, author, total_copies) values (${title}, 'Test Author', ${copies}) returning id`;
  return r!.id;
}
