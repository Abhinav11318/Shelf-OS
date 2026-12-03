/**
 * Applies versioned SQL migrations from supabase/migrations in order, once each.
 * Uses MIGRATION_DATABASE_URL (a privileged credential kept separate from the app's
 * least-privilege DATABASE_URL, PRD §6.1). Each file runs in its own transaction.
 *
 *   MIGRATION_DATABASE_URL=postgres://... npm run migrate
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { connect } from './lib.js';

const url = process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error('Set MIGRATION_DATABASE_URL (or DATABASE_URL for local development).');
  process.exit(2);
}

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'migrations');
const files = readdirSync(dir).filter((f) => /^\d{4}_[a-z0-9_]+\.sql$/.test(f)).sort();

const sql = connect(url);
try {
  await sql`create schema if not exists shelfos_meta`;
  await sql`
    create table if not exists shelfos_meta.schema_migrations (
      version text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`;
  await sql`revoke all on schema shelfos_meta from public`;

  for (const file of files) {
    const body = readFileSync(join(dir, file), 'utf8');
    const checksum = createHash('sha256').update(body).digest('hex');
    const [existing] = await sql<{ checksum: string }[]>`
      select checksum from shelfos_meta.schema_migrations where version = ${file}`;
    if (existing) {
      if (existing.checksum !== checksum) {
        throw new Error(`Migration ${file} was modified after being applied. Add a new migration instead.`);
      }
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into shelfos_meta.schema_migrations (version, checksum) values (${file}, ${checksum})`;
    });
    console.log(`applied ${file}`);
  }
  console.log('migrations up to date');
} catch (err) {
  console.error('migration failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
