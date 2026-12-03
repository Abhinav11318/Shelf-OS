/**
 * Idempotent fictional seed (PRD §6.2).
 *
 *   npm run seed                       # local dev/test DB: demo users, catalogue, loans
 *   npm run seed -- --reset            # local dev/test only: wipe lending data first
 *   npm run seed -- --catalogue-only --confirm-remote-catalogue
 *                                      # acceptance: fictional catalogue only, never users/loans,
 *                                      # never a reset; allowed against a hosted DB when confirmed
 *
 * Production is never reset. Real pilot users are provisioned with provision-users.ts.
 */
import { assertDevOrTestDatabase, connect, hasFlag, isLocalUrl } from './lib.js';
import { BOOKS, LIBRARIAN_ID, LOANS, PROFILES } from './seed-data.js';

const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error('Set DATABASE_URL (local) or MIGRATION_DATABASE_URL.');
  process.exit(2);
}

const catalogueOnly = hasFlag('--catalogue-only');
const reset = hasFlag('--reset');

if (catalogueOnly) {
  if (reset) {
    console.error('Refusing: --reset cannot be combined with --catalogue-only.');
    process.exit(3);
  }
  if (!isLocalUrl(url) && !hasFlag('--confirm-remote-catalogue')) {
    console.error('Refusing: pass --confirm-remote-catalogue to add the fictional catalogue to a hosted database.');
    process.exit(3);
  }
} else {
  assertDevOrTestDatabase(url);
}

const sql = connect(url);
try {
  await sql.begin(async (tx) => {
    if (reset) {
      await tx`truncate shelfos.loans, shelfos.audit_events, shelfos.rate_limits, shelfos.books, shelfos.profiles restart identity cascade`;
      console.log('reset local lending data');
    }

    for (const book of BOOKS) {
      await tx`
        insert into shelfos.books (id, title, author, description, category, total_copies, shelf_location, published_year, cover_url)
        values (${book.id}, ${book.title}, ${book.author}, ${book.description}, ${book.category},
                ${book.total_copies}, ${book.shelf_location}, ${book.published_year}, ${'/covers/book-' + book.id.slice(-2) + '.svg'})
        on conflict (id) do update set
          title = excluded.title, author = excluded.author, description = excluded.description,
          category = excluded.category, shelf_location = excluded.shelf_location,
          published_year = excluded.published_year, cover_url = coalesce(shelfos.books.cover_url, excluded.cover_url),
          total_copies = greatest(excluded.total_copies,
            (select count(*) from shelfos.loans l where l.book_id = excluded.id and l.returned_at is null))`;
    }
    console.log(`seeded ${BOOKS.length} fictional books`);
    if (catalogueOnly) return;

    // On a local Supabase stack, profiles reference auth.users: create matching
    // fictional auth users (dev only; guarded above).
    const [authUsers] = await tx<{ present: boolean }[]>`select to_regclass('auth.users') is not null as present`;
    for (const p of PROFILES) {
      if (authUsers?.present) {
        await tx`
          insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at,
                                  raw_app_meta_data, raw_user_meta_data)
          values (${p.id}, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${p.email},
                  now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}')
          on conflict (id) do nothing`;
      }
      await tx`
        insert into shelfos.profiles (id, display_name, email, role, is_active)
        values (${p.id}, ${p.display_name}, ${p.email}, ${p.role}, true)
        on conflict (id) do update set display_name = excluded.display_name, role = excluded.role, is_active = true`;
    }
    console.log(`seeded ${PROFILES.length} fictional users`);

    for (const loan of LOANS) {
      await tx`
        with t as (select now() - make_interval(days => ${loan.borrowed_days_ago}) as borrowed)
        insert into shelfos.loans (id, member_id, book_id, borrowed_at, due_at, returned_at, returned_by, operation_id)
        select ${loan.id}, ${loan.member_id}, ${loan.book_id}, t.borrowed, t.borrowed + interval '336 hours',
               ${loan.returned_days_ago === null ? null : tx`now() - make_interval(days => ${loan.returned_days_ago})`},
               ${loan.returned_days_ago === null ? null : LIBRARIAN_ID},
               ${loan.operation_id}
        from t
        on conflict do nothing`;
    }
    console.log(`seeded ${LOANS.length} loans (active, overdue and returned)`);
  });
} catch (err) {
  console.error('seed failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
