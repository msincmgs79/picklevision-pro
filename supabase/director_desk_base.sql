-- Director Desk base tables. Run FIRST, then desk_live.sql, in the Supabase
-- SQL editor. Safe to run again.
--
-- This replaces competition.sql + competition_admin.sql for the live app:
-- those create relational tables (events, players, matches...) and the app's
-- database already has its own `matches` table for uploaded videos, so they
-- must not be run there. The Desk keeps event data in desk_state instead.

-- 1) Clubs (one row per venue; slug is the subdomain).
create table if not exists clubs (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  short_name text not null,
  city text,
  brand_color text default '#c6fb50',
  custom_domain text unique,
  powered_by boolean default true,
  created_at timestamptz default now()
);

-- 2) Staff roles per club.
create table if not exists club_members (
  club_id uuid references clubs on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null check (role in ('owner','admin','td','desk','referee','coach','player')),
  primary key (club_id, user_id, role)
);

-- 3) Super admins (platform owner): full rights at every club, always.
create table if not exists platform_admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz default now()
);

create or replace function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;

create or replace function club_role_in(c uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select is_super_admin() or exists (select 1 from club_members m
    where m.club_id = c and m.user_id = auth.uid() and m.role = any(roles));
$$;

create or replace function is_club_staff(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select club_role_in(c, array['owner','admin','td','desk']);
$$;

alter table clubs enable row level security;
alter table club_members enable row level security;
alter table platform_admins enable row level security;

drop policy if exists "public read clubs" on clubs;
create policy "public read clubs" on clubs for select using (true);
drop policy if exists "staff write clubs" on clubs;
create policy "staff write clubs" on clubs for update using (club_role_in(id, array['owner','admin']));

drop policy if exists "members read own membership" on club_members;
create policy "members read own membership" on club_members for select using (user_id = auth.uid() or is_club_staff(club_id));
drop policy if exists "owners manage members" on club_members;
create policy "owners manage members" on club_members for all
  using (club_role_in(club_id, array['owner','admin']))
  with check (club_role_in(club_id, array['owner','admin']));

drop policy if exists "read own super admin row" on platform_admins;
create policy "read own super admin row" on platform_admins for select using (user_id = auth.uid());
-- No write policy: only the SQL editor can add or remove a super admin.

-- 4) Staff invites. The owner types an email in Staff; when that person
--    signs in, accept_staff_invites() gives them the role.
create table if not exists staff_invites (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references clubs on delete cascade not null,
  email text not null,
  name text,
  role text not null check (role in ('admin','td','desk','referee')),
  invited_by uuid references auth.users,
  created_at timestamptz default now(),
  accepted_at timestamptz,
  unique (club_id, email)
);
alter table staff_invites enable row level security;
drop policy if exists "owners manage invites" on staff_invites;
create policy "owners manage invites" on staff_invites for all
  using (club_role_in(club_id, array['owner','admin']))
  with check (club_role_in(club_id, array['owner','admin']));

create or replace function accept_staff_invites() returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; inv staff_invites; my_email text;
begin
  select email into my_email from auth.users where id = auth.uid();
  for inv in select * from staff_invites where lower(email) = lower(my_email) and accepted_at is null loop
    insert into club_members (club_id, user_id, role) values (inv.club_id, auth.uid(), inv.role)
      on conflict do nothing;
    update staff_invites set accepted_at = now() where id = inv.id;
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function accept_staff_invites() to authenticated;
