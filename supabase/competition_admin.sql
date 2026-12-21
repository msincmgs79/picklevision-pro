-- DO NOT RUN on the live PickleVision database: it already has a `matches`
-- table (uploaded videos) that this file would change. Use
-- director_desk_base.sql + desk_live.sql instead. Kept for a future
-- separate competition database.

-- Director Desk (staff admin area) — additions to supabase/competition.sql.
-- NOT YET APPLIED. Run AFTER competition.sql, in the Supabase SQL editor.
--
-- Adds: the "desk" staff role, staff invites, event registrations (entries),
-- per-match referee codes, a score/role audit log, and a custom access token
-- hook that puts each user's club roles into their login token.

-- 1) Roles: owner / admin / td / desk / referee (+ coach, player for later).
alter table club_members drop constraint if exists club_members_role_check;
alter table club_members add constraint club_members_role_check
  check (role in ('owner','admin','td','desk','referee','coach','player'));

-- Owners and admins manage staff; TDs and desk staff run events.
-- Super admins (platform owner): full rights at every club, always.
-- Add yourself once after signing up:
--   insert into platform_admins (user_id)
--   select id from auth.users where email = '<your email>';
create table if not exists platform_admins (
  user_id uuid primary key references auth.users on delete cascade,
  created_at timestamptz default now()
);
alter table platform_admins enable row level security;
drop policy if exists "read own super admin row" on platform_admins;
create policy "read own super admin row" on platform_admins for select using (user_id = auth.uid());
-- No insert/update/delete policy: only the SQL editor (service role) can add or remove one.

create or replace function is_super_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_admins where user_id = auth.uid());
$$;

create or replace function club_role_in(c uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select is_super_admin() or exists (select 1 from club_members m
    where m.club_id = c and m.user_id = auth.uid() and m.role = any(roles));
$$;

-- Desk staff can run event day too (check-in, call matches, scores).
create or replace function is_club_staff(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select club_role_in(c, array['owner','admin','td','desk']);
$$;

-- Only owners/admins may add or change staff (replaces the broader policy).
drop policy if exists "staff write members" on club_members;
drop policy if exists "owners manage members" on club_members;
create policy "owners manage members" on club_members for all
  using (club_role_in(club_id, array['owner','admin']))
  with check (club_role_in(club_id, array['owner','admin']));

-- 2) Event settings the Desk needs.
alter table events add column if not exists status text not null default 'draft'
  check (status in ('draft','published','live','finished'));
alter table events add column if not exists court_ids uuid[] default '{}';
alter table events add column if not exists fee_thb int default 0;
alter table events add column if not exists first_start time default '08:30';
alter table events add column if not exists slot_minutes int default 40;
alter table events add column if not exists rest_minutes int default 20;
alter table events add column if not exists schedule_published boolean default false;

alter table divisions add column if not exists best_of int default 3 check (best_of in (1,3));
alter table divisions add column if not exists cap int default 16;
alter table divisions add column if not exists doubles boolean default true;
alter table divisions add column if not exists max_rating numeric(4,2);
alter table divisions add column if not exists draw_published boolean default false;

alter table players add column if not exists email text;
alter table players add column if not exists phone text;
alter table players add column if not exists gender text check (gender in ('M','F'));
alter table players add column if not exists invited_at timestamptz;

-- Teams double as registrations: paid / checked-in live on the entry.
alter table teams add column if not exists event_id uuid references events on delete cascade;
alter table teams add column if not exists paid boolean default false;
alter table teams add column if not exists checked_in boolean default false;
alter table teams add column if not exists created_at timestamptz default now();

alter table matches add column if not exists disputed boolean default false;
alter table matches add column if not exists forfeit text check (forfeit in ('A','B'));
alter table matches add column if not exists pool text;
alter table matches add column if not exists to_match uuid references matches;
alter table matches add column if not exists to_slot text check (to_slot in ('A','B'));

-- Draft draws stay private: the public sees a division's matches only once published.
drop policy if exists "public read matches" on matches;
create policy "public read matches" on matches for select using (
  is_club_staff(club_id) or exists (select 1 from divisions d where d.id = division_id and d.draw_published)
);

drop policy if exists "staff write teams" on teams;
create policy "staff write teams" on teams for all using (
  exists (select 1 from divisions d join events e on e.id = d.event_id where d.id = division_id and is_club_staff(e.club_id))
);
drop policy if exists "staff write divisions" on divisions;
create policy "staff write divisions" on divisions for all using (
  exists (select 1 from events e where e.id = event_id and is_club_staff(e.club_id))
);

-- 3) Staff invites. The owner types an email; the invite email links to
--    /admin/login. accept_staff_invite() runs when that person signs in.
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

-- 4) Referee codes: one short code per called match, dead at full time.
--    Referees score without an account through score_with_code().
create table if not exists referee_codes (
  code text primary key check (code ~ '^[0-9]{6}$'),
  match_id uuid references matches on delete cascade not null unique,
  club_id uuid references clubs on delete cascade not null,
  created_by uuid references auth.users,
  created_at timestamptz default now(),
  expires_at timestamptz not null default now() + interval '6 hours',
  revoked boolean default false
);
alter table referee_codes enable row level security;
drop policy if exists "staff manage codes" on referee_codes;
create policy "staff manage codes" on referee_codes for all using (is_club_staff(club_id)) with check (is_club_staff(club_id));

-- Resolves a code to its match for the referee screen (no account needed).
create or replace function match_for_code(p_code text) returns uuid
language sql stable security definer set search_path = public as $$
  select r.match_id from referee_codes r join matches m on m.id = r.match_id
  where r.code = p_code and not r.revoked and r.expires_at > now() and m.status <> 'final';
$$;

-- Same rules as submit_match_event(), authorised by a live referee code.
create or replace function submit_match_event_with_code(
  p_code text, p_seq int, p_client_id uuid, p_type text, p_payload jsonb, p_device_at timestamptz
) returns int
language plpgsql security definer set search_path = public as $$
declare mid uuid; m matches;
begin
  mid := match_for_code(p_code);
  if mid is null then raise exception 'code not valid'; end if;
  select * into m from matches where id = mid for update;
  if exists (select 1 from match_events where client_id = p_client_id) then return m.last_seq; end if;
  if p_seq <> m.last_seq + 1 then raise exception 'expected seq %, got %', m.last_seq + 1, p_seq; end if;
  insert into match_events (match_id, seq, client_id, type, payload, device_at)
    values (mid, p_seq, p_client_id, p_type, p_payload, p_device_at);
  update matches set last_seq = p_seq, status = case when status in ('scheduled','called','warmup') then 'live' else status end
    where id = mid;
  return p_seq;
end $$;
grant execute on function match_for_code(text) to anon, authenticated;
grant execute on function submit_match_event_with_code(text,int,uuid,text,jsonb,timestamptz) to anon, authenticated;

-- 5) Audit log: who changed what. Written by triggers, never by the client.
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  club_id uuid references clubs on delete cascade not null,
  actor uuid references auth.users,
  action text not null,
  target text,
  before jsonb,
  after jsonb,
  at timestamptz default now()
);
alter table audit_log enable row level security;
drop policy if exists "staff read audit" on audit_log;
create policy "staff read audit" on audit_log for select using (is_club_staff(club_id));

create or replace function audit_matches() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (old.snapshot is distinct from new.snapshot and old.status = 'final')
     or old.forfeit is distinct from new.forfeit
     or old.court_id is distinct from new.court_id
     or old.disputed is distinct from new.disputed then
    insert into audit_log (club_id, actor, action, target, before, after)
    values (new.club_id, auth.uid(), 'match_update', new.id::text,
      jsonb_build_object('status', old.status, 'court', old.court_id, 'forfeit', old.forfeit, 'snapshot', old.snapshot),
      jsonb_build_object('status', new.status, 'court', new.court_id, 'forfeit', new.forfeit, 'snapshot', new.snapshot));
  end if;
  return new;
end $$;
drop trigger if exists audit_matches on matches;
create trigger audit_matches after update on matches for each row execute function audit_matches();

create or replace function audit_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (club_id, actor, action, target, before, after)
  values (coalesce(new.club_id, old.club_id), auth.uid(), 'role_' || lower(tg_op), coalesce(new.user_id, old.user_id)::text,
    case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;
drop trigger if exists audit_members on club_members;
create trigger audit_members after insert or update or delete on club_members for each row execute function audit_members();

-- 6) Custom access token hook: adds {"club_roles": {"<club_id>": ["td", ...]}}
--    to each login token so pages know the role without a database call.
--    Enable in Supabase: Authentication → Hooks → Custom Access Token →
--    public.custom_access_token_hook. The database still checks every write.
create or replace function public.custom_access_token_hook(event jsonb) returns jsonb
language plpgsql stable as $$
declare claims jsonb; roles jsonb;
begin
  select coalesce(jsonb_object_agg(club_id, rs), '{}'::jsonb) into roles
  from (select club_id, jsonb_agg(role) rs from public.club_members
        where user_id = (event->>'user_id')::uuid group by club_id) t;
  claims := coalesce(event->'claims', '{}'::jsonb);
  claims := jsonb_set(claims, '{club_roles}', roles);
  claims := jsonb_set(claims, '{super_admin}',
    to_jsonb(exists (select 1 from public.platform_admins where user_id = (event->>'user_id')::uuid)));
  return jsonb_set(event, '{claims}', claims);
end $$;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.custom_access_token_hook to supabase_auth_admin;
revoke execute on function public.custom_access_token_hook from authenticated, anon, public;
grant select on public.club_members to supabase_auth_admin;
grant select on public.platform_admins to supabase_auth_admin;
drop policy if exists "auth admin reads super admins" on platform_admins;
create policy "auth admin reads super admins" on platform_admins as permissive for select to supabase_auth_admin using (true);
drop policy if exists "auth admin reads members" on club_members;
create policy "auth admin reads members" on club_members as permissive for select to supabase_auth_admin using (true);
