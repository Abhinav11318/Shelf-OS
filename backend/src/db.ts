import postgres from 'postgres';
import type { AppConfig } from './config.js';

export type Sql = postgres.Sql<Record<string, unknown>>;
export type Tx = postgres.TransactionSql<Record<string, unknown>>;
/** Either the pool or a transaction; repositories accept both. */
export type Queryable = Sql | Tx;

let pool: Sql | undefined;

function sslOption(cfg: AppConfig): postgres.Options<Record<string, never>>['ssl'] {
  if (cfg.DB_SSL === 'disable') return false;
  if (cfg.DB_SSL === 'require') return 'require';
  // verify-full: verify the certificate chain and host name. Supabase publishes its CA;
  // pass it via DB_CA_CERT (PEM) when it is not in the system trust store.
  return cfg.DB_CA_CERT
    ? { rejectUnauthorized: true, ca: cfg.DB_CA_CERT.replace(/\\n/g, '\n') }
    : { rejectUnauthorized: true };
}

export function createPool(cfg: AppConfig): Sql {
  return postgres(cfg.DATABASE_URL, {
    // Small module-scoped pool; Supabase transaction pooler does not support
    // prepared statements, so they are disabled (PRD §5).
    max: cfg.DB_POOL_MAX,
    prepare: false,
    ssl: sslOption(cfg),
    idle_timeout: 20,
    connect_timeout: 10,
    connection: { application_name: 'shelfos-api', TimeZone: 'UTC' },
    onnotice: () => undefined,
    transform: { undefined: null }
  }) as unknown as Sql;
}

export function getPool(cfg: AppConfig): Sql {
  pool ??= createPool(cfg);
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    const p = pool;
    pool = undefined;
    await p.end({ timeout: 5 });
  }
}

const TRANSIENT = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected

/**
 * Run `fn` in a READ COMMITTED transaction, retrying a bounded number of times on
 * transient serialization/deadlock failures (PRD §4.1). Those errors abort the
 * transaction before commit, so a retry never replays an ambiguous commit.
 */
export async function withTransaction<T>(sql: Sql, fn: (tx: Tx) => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return (await sql.begin('isolation level read committed', fn)) as T;
    } catch (err) {
      lastErr = err;
      const code = (err as { code?: string }).code;
      if (!code || !TRANSIENT.has(code) || i === attempts - 1) throw err;
      await new Promise((r) => setTimeout(r, 25 * (i + 1) + Math.random() * 25));
    }
  }
  throw lastErr;
}
