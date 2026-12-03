/**
 * Operator-only private provisioning (PRD §2.2, §6.2). Creates/links Supabase Auth users
 * for approved emails and upserts their application profile and role. Public sign-up
 * stays disabled; this script is the ONLY way roles are created or changed.
 *
 * Input never lives in the repo. Provide it via environment or a file outside the repo:
 *
 *   PROVISION_USERS_JSON='[{"email":"a@x.org","displayName":"A","role":"member"}]' npm run provision
 *   npm run provision -- --file /secure/path/users.json
 *   npm run provision -- --deactivate someone@x.org
 *
 * Required env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, MIGRATION_DATABASE_URL.
 * The service-role key is used only here, on the operator's machine. Never in Vercel/frontend.
 */
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { connect, requireEnv } from './lib.js';

const MAX_ACTIVE_PROFILES = 10;

interface Entry {
  email: string;
  displayName: string;
  role: 'member' | 'librarian';
}

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function parseEntries(raw: string): Entry[] {
  const data = JSON.parse(raw) as unknown;
  if (!Array.isArray(data)) throw new Error('Input must be a JSON array');
  return data.map((e, i) => {
    const o = e as Record<string, unknown>;
    const email = String(o.email ?? '').trim().toLowerCase();
    const displayName = String(o.displayName ?? '').trim();
    const role = o.role;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`Entry ${i}: invalid email`);
    if (!displayName || displayName.length > 120) throw new Error(`Entry ${i}: displayName required (max 120)`);
    if (role !== 'member' && role !== 'librarian') throw new Error(`Entry ${i}: role must be member or librarian`);
    return { email, displayName, role };
  });
}

const sql = connect(requireEnv('MIGRATION_DATABASE_URL'));
const supabase = createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SERVICE_ROLE_KEY'), {
  auth: { autoRefreshToken: false, persistSession: false }
});

async function findAuthUserId(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 100 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit) return hit.id;
    if (data.users.length < 100) break;
  }
  return null;
}

async function deactivate(email: string) {
  const [p] = await sql<{ id: string; active: number }[]>`
    select p.id, (select count(*)::int from shelfos.loans l where l.member_id = p.id and l.returned_at is null) as active
    from shelfos.profiles p where p.email = ${email}`;
  if (!p) throw new Error('No profile with that email');
  if (p.active > 0) throw new Error(`Profile has ${p.active} active loan(s); reconcile them before deactivating`);
  await sql`update shelfos.profiles set is_active = false where id = ${p.id}`;
  // Also block sign-in at the provider.
  const { error } = await supabase.auth.admin.updateUserById(p.id, { ban_duration: '876000h' });
  if (error) console.warn('profile deactivated, but auth ban failed:', error.message);
  console.log('deactivated 1 profile');
}

async function provision(entries: Entry[]) {
  for (const e of entries) {
    let id = await findAuthUserId(e.email);
    if (!id) {
      const { data, error } = await supabase.auth.admin.createUser({ email: e.email, email_confirm: true });
      if (error || !data.user) throw new Error(`createUser failed for entry: ${error?.message ?? 'unknown'}`);
      id = data.user.id;
    }
    await sql.begin(async (tx) => {
      await tx`lock table shelfos.profiles in share row exclusive mode`;
      const [c] = await tx<{ n: number }[]>`
        select count(*)::int as n from shelfos.profiles where is_active and id <> ${id}`;
      if ((c?.n ?? 0) >= MAX_ACTIVE_PROFILES) {
        throw new Error(`Pilot cap reached: ${MAX_ACTIVE_PROFILES} active profiles already exist`);
      }
      await tx`
        insert into shelfos.profiles (id, display_name, email, role, is_active)
        values (${id}, ${e.displayName}, ${e.email}, ${e.role}, true)
        on conflict (id) do update set display_name = excluded.display_name, email = excluded.email,
          role = excluded.role, is_active = true`;
    });
    // Do not print emails; keep operator logs free of unnecessary PII.
    console.log(`provisioned 1 ${e.role}`);
  }
}

try {
  const toDeactivate = argValue('--deactivate');
  if (toDeactivate) {
    await deactivate(toDeactivate.trim().toLowerCase());
  } else {
    const file = argValue('--file');
    const raw = file ? readFileSync(file, 'utf8') : process.env.PROVISION_USERS_JSON;
    if (!raw) throw new Error('Provide PROVISION_USERS_JSON or --file <path>');
    await provision(parseEntries(raw));
  }
} catch (err) {
  console.error('provisioning failed:', (err as Error).message);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
