import type { Queryable, Tx } from '../db.js';
import type { Profile, Role } from '../domain.js';

interface ProfileRow {
  id: string;
  display_name: string;
  email: string;
  role: Role;
  is_active: boolean;
}

const toProfile = (r: ProfileRow): Profile => ({
  id: r.id,
  displayName: r.display_name,
  email: r.email,
  role: r.role,
  isActive: r.is_active
});

export async function findProfileById(q: Queryable, id: string): Promise<Profile | null> {
  const rows = await q<ProfileRow[]>`
    select id, display_name, email, role, is_active from shelfos.profiles where id = ${id}`;
  return rows[0] ? toProfile(rows[0]) : null;
}

/** Lock order rule (PRD §4.1): member profile first, then book, then loan. */
export async function lockProfile(tx: Tx, id: string): Promise<Profile | null> {
  const rows = await tx<ProfileRow[]>`
    select id, display_name, email, role, is_active from shelfos.profiles where id = ${id} for update`;
  return rows[0] ? toProfile(rows[0]) : null;
}

export async function listActiveProfiles(q: Queryable): Promise<Profile[]> {
  const rows = await q<ProfileRow[]>`
    select id, display_name, email, role, is_active from shelfos.profiles
    where is_active order by role desc, display_name`;
  return rows.map(toProfile);
}
