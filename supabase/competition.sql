-- DO NOT RUN on the live PickleVision database: it already has a `matches`
-- table (uploaded videos) that this file would change. Use
-- director_desk_base.sql + desk_live.sql instead. Kept for a future
-- separate competition database.

-- Competition platform schema (clubs, events, draws, courts, referee scoring).
-- NOT YET APPLIED. Run in the Supabase SQL editor when the Competition pages
-- move from sample data to live data. Every row carries club_id so one
-- database serves every white-label club, isolated by row-level security.

create table if not exists clubs (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,            -- subdomain: 88.yourplatform.app
  name text not null,
  short_name text not null,
  city text,
  brand_color text default '#a3e635',
  custom_domain text unique,
  powered_by boolean default true,
  created_at timestamptz default now()
);

create table if not exists club_members (
  club_id uuid references clubs on delete cascade,
  user_id uuid references auth.users on delete cascade,
  role text not null check (role in ('owner','admin','td','referee','coach','player')),
  primary key (club_id, user_id, role)
);

-- A club's player record. user_id links it to a PickleVision account when the
-- player has one, which is what joins competition results to AI analysis.
create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references clubs on delete cascade not null,
  user_id uuid references auth.users,
  name text not null,
  short_name text,
  hand text check (hand in ('Right','Left')),
  dupr_id text,
  dupr_doubles numeric(4,2),
  created_at timestamptz default now()
);

create table if not exists courts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references clubs on delete cascade not null,
  number int not null,
  name text not null,
  has_camera boolean default false,
  youtube_stream_key_ref text,          -- reference to a secret, never the key itself
  unique (club_id, number)
);

create table if not exists events (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references clubs on delete cascade not null,
  name text not null,
  kind text not null default 'tournament' check (kind in ('tournament','ladder','league','open_play')),
  starts_on date not null,
  ends_on date,
  published boolean default false
);

create table if not exists divisions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid references events on delete cascade not null,
  code text not null,                    -- "MD 3.5"
  name text not null,
  format text not null default 'sideout11' check (format in ('sideout11','rally15','rally21')),
  draw_type text not null default 'single_elim' check (draw_type in ('single_elim','double_elim','round_robin','pools_to_bracket'))
);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  division_id uuid references divisions on delete cascade not null,
  player_ids uuid[] not null,
  seed int
);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  club_id uuid references clubs on delete cascade not null,
  division_id uuid references divisions on delete cascade not null,
  round text not null,                   -- R16, QF, SF, F, RR1...
  slot int not null,                     -- position in the round
  team_a uuid references teams,
  team_b uuid references teams,
  feeds_from_a uuid references matches,  -- winner of this match fills team_a
  feeds_from_b uuid references matches,
  court_id uuid references courts,
  starts_at timestamptz,
  status text not null default 'scheduled' check (status in ('scheduled','called','warmup','live','final')),
  scorer_user_id uuid references auth.users,
  scorer_code text,                      -- short code the TD gives the referee
  snapshot jsonb,                        -- derived MatchState, for fast reads
  last_seq int not null default 0
);

-- Append-only rally log: the single source of truth for every score.
create table if not exists match_events (
  match_id uuid references matches on delete cascade,
  seq int not null,
  client_id uuid not null unique,        -- makes resends after a Wi-Fi drop safe
  type text not null check (type in ('rally','timeout','undo')),
  payload jsonb not null,
  device_at timestamptz not null,
  created_at timestamptz default now(),
  primary key (match_id, seq)
);

-- RLS: public can read published competition data; only club staff write;
-- only the assigned scorer appends match events.
alter table clubs enable row level security;
alter table club_members enable row level security;
alter table players enable row level security;
alter table courts enable row level security;
alter table events enable row level security;
alter table divisions enable row level security;
alter table teams enable row level security;
alter table matches enable row level security;
alter table match_events enable row level security;

create or replace function is_club_staff(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from club_members m
    where m.club_id = c and m.user_id = auth.uid() and m.role in ('owner','admin','td'));
$$;

create policy "public read clubs" on clubs for select using (true);
create policy "public read courts" on courts for select using (true);
create policy "public read players" on players for select using (true);
create policy "public read events" on events for select using (published or is_club_staff(club_id));
create policy "public read divisions" on divisions for select using (true);
create policy "public read teams" on teams for select using (true);
create policy "public read matches" on matches for select using (true);
create policy "public read match events" on match_events for select using (true);
create policy "members read own membership" on club_members for select using (user_id = auth.uid() or is_club_staff(club_id));

create policy "staff write clubs" on clubs for update using (is_club_staff(id));
create policy "staff write members" on club_members for all using (is_club_staff(club_id));
create policy "staff write players" on players for all using (is_club_staff(club_id));
create policy "staff write courts" on courts for all using (is_club_staff(club_id));
create policy "staff write events" on events for all using (is_club_staff(club_id));
create policy "staff write matches" on matches for all using (is_club_staff(club_id));

-- Scorers do not insert directly: they call submit_match_event(), which accepts
-- only the next sequence number, ignores duplicates and updates the snapshot.
create or replace function submit_match_event(
  p_match uuid, p_seq int, p_client_id uuid, p_type text, p_payload jsonb, p_device_at timestamptz
) returns int
language plpgsql security definer set search_path = public as $$
declare m matches;
begin
  select * into m from matches where id = p_match for update;
  if m.id is null then raise exception 'match not found'; end if;
  if m.scorer_user_id is distinct from auth.uid() and not is_club_staff(m.club_id) then
    raise exception 'not the scorer for this match';
  end if;
  if exists (select 1 from match_events where client_id = p_client_id) then
    return m.last_seq;                   -- duplicate resend: already stored
  end if;
  if p_seq <> m.last_seq + 1 then
    raise exception 'expected seq %, got %', m.last_seq + 1, p_seq;
  end if;
  insert into match_events (match_id, seq, client_id, type, payload, device_at)
    values (p_match, p_seq, p_client_id, p_type, p_payload, p_device_at);
  update matches set last_seq = p_seq, status = case when status in ('scheduled','called','warmup') then 'live' else status end
    where id = p_match;
  -- The snapshot is recomputed by the app with the shared rules engine
  -- (src/lib/competition/scoring.ts) and broadcast on Realtime channel
  -- "match:<id>" and "club:<club_id>".
  return p_seq;
end $$;
