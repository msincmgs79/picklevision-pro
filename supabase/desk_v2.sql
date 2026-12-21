-- Director Desk v2: online entry payment and "My entries". Run THIRD, after
-- director_desk_base.sql and desk_live.sql. Safe to run again.

-- 1) Entry code lookup now also says whether players pay online.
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
        'payOnline', coalesce((ev->>'payOnline')::boolean, false),
        'clubName', d.state->'settings'->>'name');
    end if;
  end loop;
  return null;
end $$;
grant execute on function entry_event_by_code(text) to anon, authenticated;

-- 2) The signed-in player's entries: waiting for approval, and entered.
create or replace function my_competition_entries() returns jsonb
language sql stable security definer set search_path = public as $$
  with me as (select auth.uid()::text as uid, lower(email) as email from auth.users where id = auth.uid()),
  reqs as (
    select jsonb_build_object('kind', 'request', 'id', r->>'id', 'clubId', d.club_id, 'eventId', ev->>'id',
      'eventName', ev->>'name', 'startDate', ev->>'startDate',
      'division', (select v->>'name' from jsonb_array_elements(ev->'divisions') v where v->>'id' = r->>'divisionId'),
      'partnerName', r->>'partnerName', 'players', case when coalesce(r->>'partnerName', '') = '' then 1 else 2 end,
      'fee', ev->'fee', 'payOnline', coalesce((ev->>'payOnline')::boolean, false), 'paid', r ? 'paidOnline') j
    from desk_state d, me
    cross join jsonb_array_elements(coalesce(d.state->'requests', '[]'::jsonb)) r
    join lateral (select e from jsonb_array_elements(d.state->'events') e where e->>'id' = r->>'eventId') x(ev) on true
    where r->>'pvUserId' = me.uid
  ),
  ents as (
    select jsonb_build_object('kind', 'entry', 'id', n->>'id', 'clubId', d.club_id, 'eventId', ev->>'id',
      'eventName', ev->>'name', 'startDate', ev->>'startDate',
      'division', (select v->>'name' from jsonb_array_elements(ev->'divisions') v where v->>'id' = n->>'divisionId'),
      'players', jsonb_array_length(n->'playerIds'),
      'fee', ev->'fee', 'payOnline', coalesce((ev->>'payOnline')::boolean, false), 'paid', coalesce((n->>'paid')::boolean, false)) j
    from desk_state d, me
    cross join jsonb_array_elements(d.state->'entries') n
    join lateral (select e from jsonb_array_elements(d.state->'events') e where e->>'id' = n->>'eventId') x(ev) on true
    where ev->>'status' <> 'finished'
      and exists (select 1 from jsonb_array_elements_text(n->'playerIds') pid, jsonb_array_elements(d.state->'players') p
                  where p->>'id' = pid and (p->>'pvUserId' = me.uid or (me.email is not null and lower(p->>'email') = me.email)))
  )
  select coalesce(jsonb_agg(j), '[]'::jsonb) from (select j from reqs union all select j from ents) all_rows;
$$;
grant execute on function my_competition_entries() to authenticated;

-- 3) Marks an entry or request paid after Stripe confirms payment. Called by
--    the Stripe webhook with the service role only.
create or replace function mark_entry_paid(p_club uuid, p_kind text, p_id text, p_amount int) returns boolean
language plpgsql security definer set search_path = public as $$
declare doc jsonb; ver int; i int; arr text;
begin
  arr := case when p_kind = 'request' then 'requests' else 'entries' end;
  select state, version into doc, ver from desk_state where club_id = p_club for update;
  if doc is null then return false; end if;
  select ord - 1 into i from jsonb_array_elements(coalesce(doc->arr, '[]'::jsonb)) with ordinality x(e, ord) where e->>'id' = p_id;
  if i is null then return false; end if;
  doc := jsonb_set(doc, array[arr, i::text, 'paidOnline'], to_jsonb(p_amount));
  if arr = 'entries' then doc := jsonb_set(doc, array[arr, i::text, 'paid'], 'true'::jsonb); end if;
  update desk_state set state = doc, version = ver + 1, updated_at = now() where club_id = p_club;
  return true;
end $$;
revoke execute on function mark_entry_paid(uuid, text, text, int) from public, anon, authenticated;
grant execute on function mark_entry_paid(uuid, text, text, int) to service_role;
