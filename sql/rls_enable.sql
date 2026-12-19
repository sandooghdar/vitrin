-- ============================================================
--  بستهٔ امن‌سازی RLS ویترینم — نسخهٔ ۱ (۱۹ آذر ۱۴۰۵)
--  اجرا: پنل آریانت → SQL Editor → کل این فایل یک‌جا.
--  همهٔ دستورها idempotent هستند (اجرای دوباره بی‌ضرر است).
--
--  ⚠️ پیش‌نیاز: این فایل را فقط بعد از این اجرا کن که رأی‌گیری
--  در سایت درست کار می‌کند (رفع خطای 42883 با ری‌استارت REST).
--
--  چه می‌کند (دو خطای ERROR گزارش Advisors را می‌بندد):
--  ۱) RLS روی channels و votes روشن می‌شود.
--  ۲) سیاست‌ها دقیقاً هم‌اندازهٔ دسترسی‌های فعلی ساخته می‌شوند تا
--     هیچ چیزی از سایت نشکند:
--     • خواندن channels و votes برای anon/authenticated باز می‌ماند.
--     • ثبت کانال (INSERT با anon از فرم سایت) باز می‌ماند.
--     • UPDATE نبض فقط روی ستون‌های grant-شدهٔ نسخهٔ ۲ می‌ماند
--       (سیاست ردیفی است؛ ستون‌ها همان grant ستونی قبلی‌اند).
--     • نوشتن در votes برای anon/authenticated هیچ سیاستی ندارد
--       → کاملاً بسته می‌شود؛ ثبت رأی فقط از cast_vote می‌گذرد.
--     • service_role (نبض و پنل با Service Key) سیاست کامل دارد؛
--       اگر در آریانت BYPASSRLS داشته باشد این سیاست‌ها بی‌اثرند،
--       اگر نداشته باشد نبض بدون آن‌ها می‌شکست.
--  ۳) هر سه تابع SECURITY DEFINER با search_path سخت‌سازی‌شده
--     بازسازی می‌شوند (pg_temp صریحاً آخر می‌آید تا شیء موقت
--     هم‌نام نتواند توابع داخلی را سایه بگذارد — هشدار Advisors).
--     امضا و رفتار همان قبلی است؛ فقط خط set عوض می‌شود.
--  ۴) در cast_vote ترتیب چک‌ها عوض می‌شود: «قبلاً رأی دادی» قبل از
--     «سقف روزانه» — تا وقتی کاربر سقف را پر کرده و به کانالی که
--     قبلاً رأی داده دوباره می‌زند، پیام درست را بگیرد (نکتهٔ ChatGPT).
--
--  ⚠️ بعد از این فایل، sql/vote_once_per_channel.sql را دوباره اجرا
--  نکنید؛ نسخهٔ قدیمی cast_vote را با search_path قدیمی برمی‌گرداند.
--  جدیدترین نسخهٔ cast_vote از این پس در همین فایل است.
-- ============================================================

-- ── ۱) روشن‌کردن RLS روی دو جدول ──
alter table public.channels enable row level security;
alter table public.votes enable row level security;

-- بیمه: سکانس id کانال‌ها برای anon باز بماند (فرم ثبت کانال به آن
-- نیاز دارد؛ در آریانت معمولاً از قبل باز است، اجرای دوباره بی‌ضرر است).
grant usage, select on sequence public.channels_id_seq to anon;

-- ── ۲) سیاست‌های channels ──
drop policy if exists "channels_select" on public.channels;
create policy "channels_select"
  on public.channels for select
  to anon, authenticated
  using (true);

drop policy if exists "channels_insert" on public.channels;
create policy "channels_insert"
  on public.channels for insert
  to anon, authenticated
  with check (true);

-- UPDATE: سیاست ردیفی برای anon؛ ستون‌ها همان grant ستونی نسخهٔ ۲
-- (member_count, last_post_at, name, description, eitaa_verified,
--  status, avatar_url) می‌مانند و ستون votes همچنان بسته است.
drop policy if exists "channels_update_pulse" on public.channels;
create policy "channels_update_pulse"
  on public.channels for update
  to anon
  using (true)
  with check (true);

-- ── ۳) سیاست votes: فقط خواندن ستون‌های grant-شده ──
-- (grant ستونی نسخهٔ ۲: channel_id, date, created_at — بدون user_id)
drop policy if exists "votes_select" on public.votes;
create policy "votes_select"
  on public.votes for select
  to anon, authenticated
  using (true);

-- ── ۴) سیاست کامل سرویس (نبض زنده و پنل با Service Key) ──
drop policy if exists "channels_service_all" on public.channels;
create policy "channels_service_all"
  on public.channels for all
  to service_role
  using (true) with check (true);

drop policy if exists "votes_service_all" on public.votes;
create policy "votes_service_all"
  on public.votes for all
  to service_role
  using (true) with check (true);

-- ── ۵) بازسازی سه تابع SECURITY DEFINER با search_path سخت‌سازی‌شده ──

-- ۵-۱) cast_vote — امضای (text, text) فعلی + ترتیب چک‌ها اصلاح شد
create or replace function public.cast_vote(p_channel_id text, p_visitor text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  -- نکتهٔ مهم (۱۹ آذر): ستون date جدول votes در دیتابیس واقعی آریانت از نوع
  -- text است؛ مقایسهٔ آن با مقدار date خطای «operator does not exist:
  -- text = date» می‌دهد (42883). پس v_today هم text است و مقایسه متنی.
  v_today text;
  v_used int;
  v_new_votes int;
  v_channel bigint;
begin
  if p_visitor is null or length(trim(p_visitor)) = 0 or length(p_visitor) > 64 then
    raise exception 'vtr_bad_visitor';
  end if;
  if p_channel_id is null or p_channel_id !~ '^[0-9]+$' then
    raise exception 'vtr_no_channel';
  end if;
  v_channel := p_channel_id::bigint;

  -- قفل تراکنشی: رأی‌های هم‌زمانِ یک بازدیدکننده سری می‌شوند
  perform pg_advisory_xact_lock(hashtext('vtr:' || p_visitor));

  v_today := to_char((now() at time zone 'Asia/Tehran'), 'YYYY-MM-DD');

  -- هر کانال فقط یک رأی از هر بازدیدکننده در کل زمان.
  -- این چک قبل از چک سقف روزانه است تا پیام درست برسد.
  if exists (
    select 1 from public.votes
    where user_id = p_visitor and channel_id = v_channel
  ) then
    raise exception 'vtr_already';
  end if;

  -- سقف ۳ رأی در روز برای هر بازدیدکننده (۳ کانال مختلف)
  select count(*) into v_used
    from public.votes
    where user_id = p_visitor and date = v_today;
  if v_used >= 3 then
    raise exception 'vtr_daily_limit';
  end if;

  if not exists (select 1 from public.channels where id = v_channel) then
    raise exception 'vtr_no_channel';
  end if;

  insert into public.votes (channel_id, user_id, date)
    values (v_channel, p_visitor, v_today);

  update public.channels
    set votes = coalesce(votes, 0) + 1
    where id = v_channel
    returning votes into v_new_votes;

  return v_new_votes;
end;
$$;

revoke all on function public.cast_vote(text, text) from public;
grant execute on function public.cast_vote(text, text) to anon, authenticated;

-- ۵-۲) channel_click_stats — همان نسخهٔ ۲، فقط خط set
create or replace function public.channel_click_stats(p_since timestamptz default null)
returns table (channel_id bigint, unique_clicks bigint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.channel_id, count(distinct c.visitor)::bigint as unique_clicks
    from public.clicks c
   where (p_since is null or c.created_at >= p_since)
   group by c.channel_id
$$;

revoke all on function public.channel_click_stats(timestamptz) from public;
grant execute on function public.channel_click_stats(timestamptz) to anon, authenticated;

-- ۵-۳) sync_vote_counts — همان نسخهٔ ۲، فقط خط set (مدیریتی می‌ماند)
create or replace function public.sync_vote_counts()
returns table (channel_id bigint, votes integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  return query
    update public.channels ch
       set votes = coalesce((
             select count(*)::int from public.votes v where v.channel_id = ch.id
           ), 0)
    returning ch.id, ch.votes;
end;
$$;

revoke all on function public.sync_vote_counts() from public;
revoke execute on function public.sync_vote_counts() from anon, authenticated;

-- ── ۶) دستور بعد از اجرا (در همان SQL Editor) ──
-- select public.sync_vote_counts();
