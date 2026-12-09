begin;

create table public.laser_team_members (
  email text primary key check (length(email) between 3 and 254 and email = lower(btrim(email))),
  role text not null default 'member' check (role in ('admin','member')),
  active boolean not null default true
);

create table public.laser_team_records (
  author_id uuid not null default auth.uid(),
  source_id text not null check (length(source_id) between 1 and 250),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 32768),
  after_photo text not null default '' check (
    octet_length(after_photo) <= 2000000 and
    (after_photo = '' or after_photo ~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$')
  ),
  has_after boolean generated always as (after_photo <> '') stored,
  updated_at timestamptz not null default now(),
  primary key (author_id, source_id)
);

create index laser_team_records_updated_idx
  on public.laser_team_records (updated_at desc, author_id, source_id);

alter table public.laser_team_members enable row level security;
alter table public.laser_team_records enable row level security;

revoke all on public.laser_team_members, public.laser_team_records from public, anon, authenticated;
grant select, insert (email), update (active) on public.laser_team_members to authenticated;
grant select, insert (author_id, source_id, payload, after_photo, updated_at),
  update (author_id, source_id, payload, after_photo, updated_at) on public.laser_team_records to authenticated;

-- Check the current verified identity and active membership on every request.
-- A stopped account therefore loses access even with an existing session.
create function public.laser_team_role() returns text
language sql stable security definer
set search_path = ''
as $$
  select member.role
  from auth.users as account
  join public.laser_team_members as member on member.email = lower(account.email)
  where account.id = (select auth.uid())
    and account.email_confirmed_at is not null
    and member.active
$$;

revoke all on function public.laser_team_role() from public, anon, authenticated;
grant execute on function public.laser_team_role() to authenticated;

create policy laser_admin_read_members on public.laser_team_members
  for select to authenticated using ((select public.laser_team_role()) = 'admin');

create policy laser_admin_add_members on public.laser_team_members
  for insert to authenticated with check ((select public.laser_team_role()) = 'admin' and role = 'member');

create policy laser_admin_change_members on public.laser_team_members
  for update to authenticated
  using ((select public.laser_team_role()) = 'admin' and role = 'member')
  with check ((select public.laser_team_role()) = 'admin' and role = 'member');

create policy laser_member_read_records on public.laser_team_records
  for select to authenticated using ((select public.laser_team_role()) is not null);

create policy laser_member_add_own_records on public.laser_team_records
  for insert to authenticated with check (
    (select public.laser_team_role()) is not null and author_id = (select auth.uid())
  );

create policy laser_member_update_own_records on public.laser_team_records
  for update to authenticated
  using ((select public.laser_team_role()) is not null and author_id = (select auth.uid()))
  with check ((select public.laser_team_role()) is not null and author_id = (select auth.uid()));

commit;
