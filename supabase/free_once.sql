-- Free plan: one video in total per account, instead of one per month.
-- Paid plans keep their monthly allowance and top-up credits are unchanged.
-- Run once in the Supabase SQL editor, after profiles.sql and tiers.sql.
-- consume_video() here is superseded by enforce_video_limit.sql.

begin;

-- 1) Permanent record that an account has used its free video. It is separate
--    from videos_used because Stripe events and the monthly rollover reset that.
alter table public.profiles
  add column if not exists free_video_used boolean not null default false;

-- 2) Accounts that have already used a video get no further free one. The match
--    check covers accounts whose counter was reset by a subscription.
update public.profiles p
set free_video_used = true
where not p.free_video_used
  and (
    p.videos_used > 0
    or exists (
      select 1 from public.matches m
      where m.user_id = p.id and m.video_path is not null
    )
  );

-- 3) Spend one video: the plan's allowance first, then a top-up credit.
create or replace function public.consume_video()
returns text language plpgsql security definer set search_path = public as $BODY$
declare
  p public.profiles%rowtype;
  lim integer;
begin
  select * into p from public.profiles where id = auth.uid() for update;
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

grant execute on function public.consume_video() to authenticated;

commit;
