-- ShelfOS core schema (PRD §6).
-- Lending tables live in a private schema (`shelfos`) that is NOT exposed through
-- the Supabase Data API. Only the Express server accesses them, via a
-- least-privilege role (see 0003_privileges.sql).

create extension if not exists pgcrypto;

create schema if not exists shelfos;

do $$
begin
  if not exists (select 1 from pg_type t join pg_namespace n on n.oid = t.typnamespace
                 where t.typname = 'user_role' and n.nspname = 'shelfos') then
    create type shelfos.user_role as enum ('member', 'librarian');
  end if;
end $$;

-- profiles: application identity. In production `id` equals auth.users.id
-- (FK added in 0002 when the Supabase auth schema exists). Role is never
-- writable by clients; only the operator provisioning script changes it.
create table if not exists shelfos.profiles (
  id            uuid primary key,
  display_name  text not null check (length(btrim(display_name)) between 1 and 120),
  email         text not null check (email = lower(btrim(email)) and position('@' in email) > 1),
  role          shelfos.user_role not null,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists profiles_email_uq on shelfos.profiles (email);

-- books: availability is DERIVED (total_copies - active loans); no mutable counter (BR-03).
create table if not exists shelfos.books (
  id               uuid primary key default gen_random_uuid(),
  title            text not null check (length(btrim(title)) between 1 and 300),
  author           text not null check (length(btrim(author)) between 1 and 200),
  description      text check (description is null or length(description) <= 5000),
  category         text check (category is null or length(category) <= 100),
  isbn             text check (isbn is null or isbn ~ '^[0-9X-]{10,17}$'),
  cover_url        text check (cover_url is null or length(cover_url) <= 1000),
  publisher        text check (publisher is null or length(publisher) <= 200),
  published_year   integer check (published_year is null or published_year between 1000 and 2100),
  shelf_location   text check (shelf_location is null or length(shelf_location) <= 50),
  total_copies     integer not null check (total_copies >= 0),
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists books_title_lower_idx on shelfos.books (lower(title));
create index if not exists books_author_lower_idx on shelfos.books (lower(author));

-- loans: due_at is exactly borrowed_at + 14 x 24 hours (BR-01).
-- History is preserved via restrictive FKs (no cascading deletes).
create table if not exists shelfos.loans (
  id            uuid primary key default gen_random_uuid(),
  member_id     uuid not null references shelfos.profiles (id) on delete restrict,
  book_id       uuid not null references shelfos.books (id) on delete restrict,
  borrowed_at   timestamptz not null default now(),
  due_at        timestamptz not null,
  returned_at   timestamptz,
  returned_by   uuid references shelfos.profiles (id) on delete restrict,
  operation_id  uuid not null,
  created_at    timestamptz not null default now(),
  constraint loans_due_exactly_14_days check (due_at = borrowed_at + interval '336 hours'),
  constraint loans_return_after_borrow check (returned_at is null or returned_at >= borrowed_at),
  constraint loans_return_actor check ((returned_at is null) = (returned_by is null)),
  constraint loans_operation_uq unique (member_id, operation_id)
);
-- Active-loan indexes (PRD §6.1).
create index if not exists loans_active_member_idx on shelfos.loans (member_id) where returned_at is null;
create index if not exists loans_active_book_idx   on shelfos.loans (book_id)   where returned_at is null;
create index if not exists loans_active_due_idx    on shelfos.loans (due_at)    where returned_at is null;
create index if not exists loans_history_idx       on shelfos.loans (returned_at desc) where returned_at is not null;
-- BR-07: one active loan of the same title per member.
create unique index if not exists loans_active_member_book_uq
  on shelfos.loans (member_id, book_id) where returned_at is null;

-- audit_events: minimal, append-only (PRD §6). Never stores OTPs or tokens.
create table if not exists shelfos.audit_events (
  id           bigint generated always as identity primary key,
  actor_id     uuid references shelfos.profiles (id) on delete restrict,
  action       text not null,
  resource_id  uuid,
  occurred_at  timestamptz not null default now(),
  metadata     jsonb not null default '{}'::jsonb
);
create index if not exists audit_events_resource_idx on shelfos.audit_events (resource_id, occurred_at desc);

create or replace function shelfos.audit_events_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_events is append-only';
end $$;

drop trigger if exists audit_events_no_update on shelfos.audit_events;
create trigger audit_events_no_update before update or delete on shelfos.audit_events
  for each row execute function shelfos.audit_events_append_only();

-- Durable rate-limit counters (PRD §9.3: not solely function memory).
create table if not exists shelfos.rate_limits (
  key           text not null,
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (key, window_start)
);

-- Keep updated_at honest.
create or replace function shelfos.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists books_touch on shelfos.books;
create trigger books_touch before update on shelfos.books
  for each row execute function shelfos.touch_updated_at();
drop trigger if exists profiles_touch on shelfos.profiles;
create trigger profiles_touch before update on shelfos.profiles
  for each row execute function shelfos.touch_updated_at();
