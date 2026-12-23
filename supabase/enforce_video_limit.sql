-- Enforce the video allowance in the database instead of trusting the browser.
-- Attaching a video to a match now spends the allowance (then a credit) in the
-- same transaction, and is refused when nothing is left.
-- Run once in the Supabase SQL editor, after free_once.sql and BEFORE deploying
-- the app version that stops calling consume_video().

begin;

-- 1) The spending rules, callable only by the trigger below.
create or replace function public.spend_video(uid uuid)
returns text language plpgsql security definer set search_path = public as $BODY$
declare
  p public.profiles%rowtype;
  lim integer;
begin
  select * into p from public.profiles where id = uid for update;
  if not found then return 'none'; end if;

  if p.plan = 'free' then
    if not p.free_video_used then
      update public.profiles
        set free_video_used = true, videos_used = videos_used + 1
        where id = p.id;
      return 'ok';
    end if;
  else
    if p.period_start < now() - interval '1 month' then
      update public.profiles set videos_used = 0, period_start = now() where id = p.id;
      p.videos_used := 0;
    end if;

    lim := case p.plan
      when 'ultra' then 15
      when 'premiumplus' then 7
      when 'premium' then 3
      else 0
    end;

    if p.videos_used < lim then
      update public.profiles set videos_used = videos_used + 1 where id = p.id;
      return 'ok';
    end if;
  end if;

  if p.credits > 0 then
    update public.profiles set credits = credits - 1 where id = p.id;
    return 'ok';
  end if;
  return 'none';
end; $BODY$;

-- Supabase grants new functions to anon and authenticated by default.
revoke all on function public.spend_video(uuid) from public, anon, authenticated;

-- 2) Spend when a match gets a video. Raising here rolls the change back.
create or replace function public.charge_match_video()
returns trigger language plpgsql security definer set search_path = public as $BODY$
begin
  -- Service role and SQL editor changes have no signed-in user: not charged.
  if auth.uid() is null or new.video_path is null then return new; end if;
  if tg_op = 'UPDATE' and new.video_path is not distinct from old.video_path then
    return new;
  end if;

  -- One file per match, so a second match can't reuse a paid-for path.
  if new.video_path not like new.user_id::text || '/' || new.id::text || '.%' then
    raise exception 'invalid_video_path';
  end if;

  if public.spend_video(new.user_id) <> 'ok' then
    raise exception 'out_of_videos';
  end if;
  return new;
end; $BODY$;

revoke all on function public.charge_match_video() from public, anon, authenticated;

drop trigger if exists charge_match_video on public.matches;
create trigger charge_match_video
  before insert or update on public.matches
  for each row execute function public.charge_match_video();

-- 3) App versions that are still open in a browser call this after uploading.
--    The trigger has already charged them, so it must not charge again.
create or replace function public.consume_video()
returns text language sql security definer set search_path = public as $$
  select 'ok'::text;
$$;

commit;
