-- Director Desk live data. Run THIRD, after competition.sql and
-- competition_admin.sql, in the Supabase SQL editor.
--
-- The Desk saves each club's event data as one versioned document
-- (desk_state, staff only) plus a public copy without private details
-- (public_state, readable by everyone). Two staff editing at once is safe:
-- every save names the version it started from, and a stale save is
-- refused, so the Desk reloads and re-applies the change.
-- Referees without an account update the score through referee_score(),
-- which checks the 6-digit code for that match.

-- 1) The launch club. Change the names if needed; slug is the subdomain.
insert into clubs (slug, name, short_name, city)
values ('88', '88 Pickleball Pattaya', '88 Pickleball', 'Pattaya')
on conflict (slug) do nothing;

-- 2) Documents.
create table if not exists desk_state (
  club_id uuid primary key references clubs on delete cascade,
  version int not null default 0,
  state jsonb not null,
  updated_at timestamptz default now(),
  updated_by uuid references auth.users
);
create table if not exists public_state (
  club_id uuid primary key references clubs on delete cascade,
  version int not null default 0,
  state jsonb not null,
  updated_at timestamptz default now()
);
alter table desk_state enable row level security;
alter table public_state enable row level security;
drop policy if exists "staff read desk" on desk_state;
create policy "staff read desk" on desk_state for select using (is_club_staff(club_id));
drop policy if exists "public read public state" on public_state;
create policy "public read public state" on public_state for select using (true);
-- No write policies: writes go through the functions below.

-- 3) Save with a version check. Returns the new version.
create or replace function save_desk_state(p_club uuid, p_expected int, p_state jsonb, p_public jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare cur int;
begin
  if not is_club_staff(p_club) then raise exception 'not staff for this club' using errcode = '42501'; end if;
  select version into cur from desk_state where club_id = p_club for update;
  if cur is null then
    if p_expected <> 0 then raise exception 'version_conflict' using errcode = 'P0001'; end if;
    insert into desk_state (club_id, version, state, updated_by) values (p_club, 1, p_state, auth.uid());
    insert into public_state (club_id, version, state) values (p_club, 1, p_public)
      on conflict (club_id) do update set version = 1, state = excluded.state, updated_at = now();
    return 1;
  end if;
  if cur <> p_expected then raise exception 'version_conflict' using errcode = 'P0001'; end if;
  update desk_state set version = cur + 1, state = p_state, updated_at = now(), updated_by = auth.uid() where club_id = p_club;
  insert into public_state (club_id, version, state) values (p_club, cur + 1, p_public)
    on conflict (club_id) do update set version = cur + 1, state = excluded.state, updated_at = now();
  return cur + 1;
end $$;
grant execute on function save_desk_state(uuid, int, jsonb, jsonb) to authenticated;

-- 4) Referee code -> court, for the "Score a match" screen.
create or replace function match_by_code(p_code text)
returns table (club_id uuid, match_id text, court_number int)
language sql stable security definer set search_path = public as $$
  select d.club_id, m->>'id', (c->>'number')::int
  from desk_state d,
       jsonb_array_elements(d.state->'matches') m,
       jsonb_array_elements(d.state->'courts') c
  where m->>'refCode' = p_code and m->>'status' <> 'final' and c->>'id' = m->>'courtId'
  limit 1;
$$;
grant execute on function match_by_code(text) to anon, authenticated;

-- 5) Live score from the referee phone. Sends the whole current score, so a
--    resend after a Wi-Fi drop is harmless. Needs the match's code, or staff.
create or replace function referee_score(
  p_club uuid, p_match text, p_code text, p_games jsonb, p_serving text, p_server int, p_final boolean
) returns int language plpgsql security definer set search_path = public as $$
declare
  doc jsonb; pub jsonb; i int; j int; m jsonb; t jsonb; ver int;
  a int := 0; b int := 0; g jsonb; win text; team text;
begin
  select state, version into doc, ver from desk_state where club_id = p_club for update;
  if doc is null then raise exception 'club not found'; end if;
  select ord - 1, e into i, m from jsonb_array_elements(doc->'matches') with ordinality x(e, ord) where e->>'id' = p_match;
  if m is null then raise exception 'match not found'; end if;
  if m->>'status' = 'final' then raise exception 'match is finished'; end if;
  if not (is_club_staff(p_club) or (p_code is not null and m->>'refCode' = p_code)) then
    raise exception 'code not valid' using errcode = '42501';
  end if;

  m := m || jsonb_build_object('games', p_games, 'servingTeam', p_serving, 'serverNumber', p_server,
                               'status', case when p_final then 'final' else 'live' end);
  if p_final then
    m := m - 'refCode';
    for g in select * from jsonb_array_elements(p_games) loop
      if (g->>0)::int > (g->>1)::int then a := a + 1; elsif (g->>1)::int > (g->>0)::int then b := b + 1; end if;
    end loop;
    win := case when a > b then 'A' when b > a then 'B' end;
  end if;
  doc := jsonb_set(doc, array['matches', i::text], m);

  -- Winner moves into the next round.
  if win is not null and m ? 'toMatch' then
    team := case when win = 'A' then m->>'teamA' else m->>'teamB' end;
    select ord - 1, e into j, t from jsonb_array_elements(doc->'matches') with ordinality x(e, ord) where e->>'id' = m->>'toMatch';
    if t is not null then
      doc := jsonb_set(doc, array['matches', j::text, case when m->>'toSlot' = 'A' then 'teamA' else 'teamB' end], to_jsonb(team));
    end if;
  end if;

  update desk_state set state = doc, version = ver + 1, updated_at = now() where club_id = p_club;

  -- Mirror into the public copy (no codes there).
  select state into pub from public_state where club_id = p_club for update;
  if pub is not null then
    select ord - 1 into j from jsonb_array_elements(pub->'matches') with ordinality x(e, ord) where e->>'id' = p_match;
    if j is not null then pub := jsonb_set(pub, array['matches', j::text], m - 'refCode'); end if;
    if win is not null and m ? 'toMatch' then
      select ord - 1 into j from jsonb_array_elements(pub->'matches') with ordinality x(e, ord) where e->>'id' = m->>'toMatch';
      if j is not null then
        pub := jsonb_set(pub, array['matches', j::text, case when m->>'toSlot' = 'A' then 'teamA' else 'teamB' end], to_jsonb(team));
      end if;
    end if;
    update public_state set state = pub, version = ver + 1, updated_at = now() where club_id = p_club;
  end if;
  return ver + 1;
end $$;
grant execute on function referee_score(uuid, text, text, jsonb, text, int, boolean) to anon, authenticated;

-- 6b) Players claim their club profile: when a signed-in player's email
--     matches a player record the club entered, link it to their account.
--     Called by the app after sign-in; safe to call any time.
create or replace function claim_player_profiles() returns int
language plpgsql security definer set search_path = public as $$
declare
  my_email text; d record; i int; p jsonb; n int := 0; changed boolean; pub jsonb; j int;
begin
  if auth.uid() is null then return 0; end if;
  select lower(email) into my_email from auth.users where id = auth.uid();
  if my_email is null then return 0; end if;
  for d in select club_id, state, version from desk_state for update loop
    changed := false;
    for p, i in select e, (ord - 1)::int from jsonb_array_elements(d.state->'players') with ordinality x(e, ord) loop
      if lower(p->>'email') = my_email and coalesce(p->>'pvUserId', '') = '' then
        d.state := jsonb_set(d.state, array['players', i::text, 'pvUserId'], to_jsonb(auth.uid()::text));
        changed := true;
        n := n + 1;
        -- Mirror into the public copy if the player is shown there.
        select state into pub from public_state where club_id = d.club_id;
        if pub is not null then
          select (ord - 1)::int into j from jsonb_array_elements(pub->'players') with ordinality x(e, ord) where e->>'id' = p->>'id';
          if j is not null then
            update public_state set state = jsonb_set(state, array['players', j::text, 'pvUserId'], to_jsonb(auth.uid()::text)),
              version = d.version + 1, updated_at = now() where club_id = d.club_id;
          end if;
        end if;
      end if;
    end loop;
    if changed then
      update desk_state set state = d.state, version = d.version + 1, updated_at = now() where club_id = d.club_id;
    end if;
  end loop;
  return n;
end $$;
grant execute on function claim_player_profiles() to authenticated;

-- 5c) Entry codes. A PickleVision account is only entered when the player
--     asks: they type the event's entry code, and the request waits in the
--     Desk for the director to approve. Players the director added can also
--     link their account with their personal claim code.
create or replace function entry_event_by_code(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  d record; ev jsonb; divs jsonb;
begin
  if length(c) <> 6 then return null; end if;
  for d in select club_id, state from desk_state loop
    select e into ev from jsonb_array_elements(d.state->'events') e
      where upper(e->>'entryCode') = c and (e->>'entryCodeOn')::boolean is true and e->>'status' <> 'finished';
    if ev is not null then
      select coalesce(jsonb_agg(jsonb_build_object(
          'id', v->>'id', 'code', v->>'code', 'name', v->>'name', 'doubles', (v->>'doubles')::boolean,
          'maxRating', v->'maxRating', 'cap', (v->>'cap')::int,
          'count', (select count(*) from jsonb_array_elements(d.state->'entries') n where n->>'divisionId' = v->>'id' and n->>'eventId' = ev->>'id')
        )), '[]'::jsonb) into divs
      from jsonb_array_elements(ev->'divisions') v;
      return jsonb_build_object('clubId', d.club_id, 'eventId', ev->>'id', 'name', ev->>'name',
        'startDate', ev->>'startDate', 'endDate', ev->>'endDate', 'fee', ev->'fee', 'divisions', divs,
        'clubName', d.state->'settings'->>'name');
    end if;
  end loop;
  return null;
end $$;
grant execute on function entry_event_by_code(text) to anon, authenticated;

create or replace function request_entry(
  p_code text, p_division text, p_name text, p_dupr numeric, p_partner_name text, p_partner_email text, p_note text
) returns text language plpgsql security definer set search_path = public as $$
declare
  info jsonb; doc jsonb; ver int; my_email text; div jsonb; req jsonb; n int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  info := entry_event_by_code(p_code);
  if info is null then return 'bad_code'; end if;
  if coalesce(trim(p_name), '') = '' or length(p_name) > 80 or length(coalesce(p_partner_name, '')) > 80
     or length(coalesce(p_partner_email, '')) > 120 or length(coalesce(p_note, '')) > 280 then
    return 'bad_input';
  end if;
  select d into div from jsonb_array_elements(info->'divisions') d where d->>'id' = p_division;
  if div is null then return 'bad_division'; end if;
  if (div->>'count')::int >= (div->>'cap')::int then return 'full'; end if;

  select state, version into doc, ver from desk_state where club_id = (info->>'clubId')::uuid for update;
  select lower(email) into my_email from auth.users where id = auth.uid();

  -- Already asked, or already entered in this division?
  if exists (select 1 from jsonb_array_elements(coalesce(doc->'requests', '[]'::jsonb)) r
             where r->>'pvUserId' = auth.uid()::text and r->>'divisionId' = p_division and r->>'eventId' = info->>'eventId') then
    return 'already_requested';
  end if;
  select count(*) into n
  from jsonb_array_elements(doc->'entries') e, jsonb_array_elements_text(e->'playerIds') pid,
       jsonb_array_elements(doc->'players') p
  where e->>'divisionId' = p_division and e->>'eventId' = info->>'eventId' and p->>'id' = pid
    and (p->>'pvUserId' = auth.uid()::text or (my_email is not null and lower(p->>'email') = my_email));
  if n > 0 then return 'already_entered'; end if;
  if jsonb_array_length(coalesce(doc->'requests', '[]'::jsonb)) >= 500 then return 'full'; end if;

  req := jsonb_strip_nulls(jsonb_build_object(
    'id', 'rq-' || substr(md5(random()::text), 1, 8),
    'eventId', info->>'eventId', 'divisionId', p_division, 'at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'pvUserId', auth.uid()::text, 'name', trim(p_name), 'email', my_email, 'dupr', p_dupr,
    'partnerName', nullif(trim(coalesce(p_partner_name, '')), ''),
    'partnerEmail', nullif(lower(trim(coalesce(p_partner_email, ''))), ''),
    'note', nullif(trim(coalesce(p_note, '')), '')));
  update desk_state set state = jsonb_set(state, '{requests}', coalesce(state->'requests', '[]'::jsonb) || req),
    version = ver + 1, updated_at = now()
  where club_id = (info->>'clubId')::uuid;
  return 'requested';
end $$;
grant execute on function request_entry(text, text, text, numeric, text, text, text) to authenticated;

-- What the signed-in player has asked for and been entered in (for "My entries").
create or replace function my_entry_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', r->>'id', 'eventName', ev->>'name', 'startDate', ev->>'startDate',
    'division', (select v->>'name' from jsonb_array_elements(ev->'divisions') v where v->>'id' = r->>'divisionId'),
    'partnerName', r->>'partnerName', 'at', r->>'at')), '[]'::jsonb)
  from desk_state d
  cross join jsonb_array_elements(coalesce(d.state->'requests', '[]'::jsonb)) r
  left join lateral (select e from jsonb_array_elements(d.state->'events') e where e->>'id' = r->>'eventId') x(ev) on true
  where auth.uid() is not null and r->>'pvUserId' = auth.uid()::text;
$$;
grant execute on function my_entry_requests() to authenticated;

create or replace function claim_with_code(p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare
  c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  d record; i int; p jsonb; pub jsonb; j int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if length(c) <> 6 then return null; end if;
  for d in select club_id, state, version from desk_state for update loop
    select ord - 1, e into i, p from jsonb_array_elements(d.state->'players') with ordinality x(e, ord)
      where upper(e->>'claimCode') = c and coalesce(e->>'pvUserId', '') = '';
    if p is not null then
      update desk_state set state = jsonb_set(state, array['players', i::text, 'pvUserId'], to_jsonb(auth.uid()::text)),
        version = d.version + 1, updated_at = now() where club_id = d.club_id;
      select state into pub from public_state where club_id = d.club_id;
      if pub is not null then
        select (ord - 1)::int into j from jsonb_array_elements(pub->'players') with ordinality x(e, ord) where e->>'id' = p->>'id';
        if j is not null then
          update public_state set state = jsonb_set(state, array['players', j::text, 'pvUserId'], to_jsonb(auth.uid()::text)),
            version = d.version + 1, updated_at = now() where club_id = d.club_id;
        end if;
      end if;
      return p->>'name';
    end if;
  end loop;
  return null;
end $$;
grant execute on function claim_with_code(text) to authenticated;

-- 6) Live updates to the Desk, public pages, TVs and overlay.
do $$ begin
  alter publication supabase_realtime add table public_state;
exception when others then null; end $$;
do $$ begin
  alter publication supabase_realtime add table desk_state;
exception when others then null; end $$;

-- 7) Make yourself super admin (replace the email, then run this line):
-- insert into platform_admins (user_id) select id from auth.users where email = 'you@example.com' on conflict do nothing;
