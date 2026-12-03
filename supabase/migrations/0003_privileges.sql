-- Least privilege (PRD §6.1). The Data API roles (anon, authenticated) get nothing;
-- RLS is enabled with no policies so even an accidental grant exposes no rows.
-- The application connects as `shelfos_app`, which only has the DML it needs.
-- Migrations run with a separate, more privileged credential.

alter table shelfos.profiles     enable row level security;
alter table shelfos.books        enable row level security;
alter table shelfos.loans        enable row level security;
alter table shelfos.audit_events enable row level security;
alter table shelfos.rate_limits  enable row level security;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'public'] loop
    if r = 'public' or exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on schema shelfos from %s', r);
      execute format('revoke all on all tables in schema shelfos from %s', r);
      execute format('revoke all on all sequences in schema shelfos from %s', r);
      execute format('revoke all on all functions in schema shelfos from %s', r);
    end if;
  end loop;

  if not exists (select 1 from pg_roles where rolname = 'shelfos_app') then
    -- NOLOGIN here; the operator sets a password and LOGIN out of band
    -- (see docs/deployment.md) so no credential is ever committed.
    create role shelfos_app nologin;
  end if;
end $$;

grant usage on schema shelfos to shelfos_app;
grant usage on type shelfos.user_role to shelfos_app;
grant select on shelfos.profiles to shelfos_app;
grant select, insert, update on shelfos.books to shelfos_app;
grant select, insert, update on shelfos.loans to shelfos_app;
grant select, insert on shelfos.audit_events to shelfos_app;
grant usage on all sequences in schema shelfos to shelfos_app;
grant select, insert, update, delete on shelfos.rate_limits to shelfos_app;

-- The app role is the table owner's peer only through these grants, so RLS applies
-- to it; give it explicit permissive policies (the API does its own authorization).
do $$
declare t text;
begin
  foreach t in array array['profiles', 'books', 'loans', 'audit_events', 'rate_limits'] loop
    if not exists (select 1 from pg_policies where schemaname = 'shelfos' and tablename = t
                   and policyname = t || '_app_all') then
      execute format('create policy %I on shelfos.%I to shelfos_app using (true) with check (true)',
                     t || '_app_all', t);
    end if;
  end loop;
end $$;
