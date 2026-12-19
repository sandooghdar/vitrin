-- ============================================================
--  قانون جدید رأی ویترینم — هر کانال فقط یک رأی از هر نفر، در کل زمان
--  (۱۹ آذر ۱۴۰۵) — اجرا: پنل آریانت → SQL Editor → کل فایل یک‌جا.
--  پیش‌نیاز: sql/security_hardening.sql (نسخهٔ ۲) اجرا شده باشد.
--
--  تغییر قانون:
--  قبلاً هر بازدیدکننده در هر روز جدید می‌توانست دوباره به همان کانال
--  رأی بدهد (چک تکرار فقط روی تاریخ امروز بود)؛ این راه تورم روزانهٔ
--  رأی بود. از این پس هر بازدیدکننده به هر کانال فقط یک بار در کل
--  زمان رأی می‌دهد. سقف ۳ رأی روزانه سر جای خودش است (۳ کانال مختلف
--  در روز).
--
--  این فایل idempotent است (اجرای دوباره بی‌ضرر است).
-- ============================================================

-- ── ۱) پاک‌سازی رأی‌های تکراری قدیمی ──
-- از هر جفت (بازدیدکننده، کانال) که بیش از یک ردیف دارد، فقط اولین
-- رأی (کوچک‌ترین id) می‌ماند و بقیه حذف می‌شوند. اجرای دوباره: چیزی
-- برای حذف نمی‌ماند و هیچ ردیفی پاک نمی‌شود.
delete from public.votes v
  using public.votes w
  where v.user_id = w.user_id
    and v.channel_id = w.channel_id
    and v.id > w.id;

-- ── ۲) قفل یکتایی در خود دیتابیس ──
-- از این پس حتی با درخواست هم‌زمان یا درج مستقیم (ادمین)، هیچ
-- بازدیدکننده‌ای نمی‌تواند دو ردیف رأی برای یک کانال داشته باشد.
create unique index if not exists votes_one_per_visitor_channel
  on public.votes (user_id, channel_id);

-- ── ۳) cast_vote: چک رأی تکراری بدون شرط تاریخ + آرگومان‌های متنی ──
-- همان تابع نسخهٔ ۲ است (سقف روزانه + قفل تراکنشی + افزایش شمارندهٔ
-- اتمیک)؛ دو تغییر:
--   الف) چک «vtr_already» از «همین کانال امروز» به «همین کانال در هر
--   روزی» تغییر می‌کند (قانون یک رأی در کل زمان).
--   ب) آرگومان‌ها هر دو text هستند تا REST آریانت بدون هیچ تبدیل نوعی
--   بتواند تابع را تطبیق دهد (عدد JSON با bigint تطبیق نمی‌کرد و خطای
--   42883 می‌داد؛ پارامتر query در POST هم به‌عنوان فیلتر خوانده می‌شد
--   و خطای PGRST100 می‌داد). تبدیل به bigint داخل خود تابع انجام می‌شود.
drop function if exists public.cast_vote(bigint, text);
create or replace function public.cast_vote(p_channel_id text, p_visitor text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date;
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

  v_today := (now() at time zone 'Asia/Tehran')::date;

  -- سقف ۳ رأی در روز برای هر بازدیدکننده (۳ کانال مختلف)
  select count(*) into v_used
    from public.votes
    where user_id = p_visitor and date = v_today;
  if v_used >= 3 then
    raise exception 'vtr_daily_limit';
  end if;

  -- هر کانال فقط یک رأی از هر بازدیدکننده در کل زمان (بدون شرط تاریخ)
  if exists (
    select 1 from public.votes
    where user_id = p_visitor and channel_id = v_channel
  ) then
    raise exception 'vtr_already';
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

-- ── ۴) بروزرسانی شمارندهٔ کانال‌ها بعد از پاک‌سازی ──
-- چون رأی‌های تکراری قدیمی حذف شدند، شمارندهٔ channels.votes باید از
-- نو ساخته شود. این تابع فقط برای مالک قابل اجراست (بعد از این فایل،
-- همین‌جا در SQL Editor اجرا کن):
--
--   select public.sync_vote_counts();
--
-- ── ۵) آزمون سریع بعد از اجرا ──
-- select public.cast_vote(<شناسهٔ یک کانال>, 'test_once_xyz');  ← باید عدد بدهد
-- select public.cast_vote(<همان کانال>, 'test_once_xyz');      ← باید vtr_already بدهد
