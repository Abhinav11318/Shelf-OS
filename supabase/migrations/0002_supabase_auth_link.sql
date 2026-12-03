-- Link profiles to Supabase Auth users when running on Supabase (PRD §6: profiles.id
-- references auth.users in production). Plain local/test Postgres has no auth schema,
-- so the identity mapping is handled by the demo/test adapter there.
do $$
begin
  if to_regclass('auth.users') is not null
     and not exists (select 1 from pg_constraint where conname = 'profiles_auth_user_fk') then
    alter table shelfos.profiles
      add constraint profiles_auth_user_fk foreign key (id) references auth.users (id) on delete restrict;
  end if;
end $$;
