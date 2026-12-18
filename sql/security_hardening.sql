-- ============================================================
--  بستهٔ سخت‌سازی امنیت ویترینم — نسخهٔ ۱ (۱۸ آذر ۱۴۰۵)
--  اجرا: پنل آریانت → SQL Editor → کل این فایل یک‌جا.
--  همهٔ دستورها idempotent هستند (اجرای دوباره بی‌ضرر است).
--
--  چه چیزی را می‌بندد (هر دو در کد فرانت راستی‌آزمایی شده):
--  ۱) دست‌کاری رأی: تا امروز مرورگر شمارندهٔ channels.votes را با
--     PATCH مستقیم با Anon Key می‌نویسد؛ یعنی هر کسی با همان کلید
--     عمومی می‌توانست رأی هر کانال را به هر عددی تغییر دهد.
--     راه‌حل: ستون votes از anon گرفته می‌شود و افزایش رأی فقط از
--     تابع اتمیک cast_vote می‌گذرد (سقف ۳ رأی در روز در خود دیتابیس).
--  ۲) دانلود همهٔ کلیک‌ها با شناسهٔ بازدیدکننده در مرورگر هر کاربر:
--     از این پس شمارش کلیک با تابع تجمیعی channel_click_stats انجام
--     می‌شود و فرانت فقط نتیجهٔ گروه‌بندی‌شده را می‌گیرد.
--
--  چه چیزی عمداً دست نمی‌خورد:
--  • نبض زنده با Anon Key روی این ستون‌ها می‌نویسد:
--    member_count, last_post_at, name, description, eitaa_verified,
--    status, avatar_url  → اجازهٔ UPDATE همین ستون‌ها باقی می‌ماند.
--  • ثبت کانال (INSERT در channels) و ثبت کلیک (INSERT در clicks)
--    و بازار نیاز (INSERT در needs/need_answers/need_reports) سرِ
--    جای خودشان هستند.
--  • خواندن clicks برای پنل مدیریت (REST مستقیم و رایگان) باقی است.
-- ============================================================

-- ── ۱) بستن نوشتن‌های بی‌دلیل anon روی جدول‌ها ──
-- هیچ‌کجا برای anon UPDATE/DELETE لازم نیست؛ INSERTها می‌مانند.
revoke update, delete on public.channels from anon;
revoke update, delete on public.votes from anon;
revoke update, delete on public.clicks from anon;
revoke update, delete on public.needs from anon;
revoke update, delete on public.need_answers from anon;
revoke update, delete on public.need_reports from anon;

-- اما ستون‌هایی که نبض زنده می‌نویسد دوباره باز می‌شوند (ستون‌سطح):
-- votes عمداً در این فهرست نیست؛ افزایشش فقط از cast_vote می‌گذرد.
grant update (member_count, last_post_at, name, description,
              eitaa_verified, status, avatar_url)
  on public.channels to anon;

-- ── ۲) رأی اتمیک با سقف روزانه در خود دیتابیس ──
-- فراخوانی از فرانت: GET /rest/v1/rpc/cast_vote?p_channel_id=..&p_visitor=..
-- خروجی: شمارندهٔ جدید votes همان کانال (عدد).
-- خطاها: vtr_daily_limit (سقف ۳ رأی روز تمام)، vtr_already (همین کانال
-- امروز رأی داده)، vtr_no_channel، vtr_bad_visitor.
create or replace function public.cast_vote(p_channel_id bigint, p_visitor text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date;
  v_used int;
  v_new_votes int;
begin
  if p_visitor is null or length(trim(p_visitor)) = 0 or length(p_visitor) > 64 then
    raise exception 'vtr_bad_visitor';
  end if;

  v_today := (now() at time zone 'Asia/Tehran')::date;

  -- سقف ۳ رأی در روز برای هر بازدیدکننده (این بار در دیتابیس، نه فقط مرورگر)
  select count(*) into v_used
    from public.votes
    where user_id = p_visitor and date = v_today;
  if v_used >= 3 then
    raise exception 'vtr_daily_limit';
  end if;

  -- هر کانال فقط یک رأی در روز از هر بازدیدکننده
  if exists (
    select 1 from public.votes
    where user_id = p_visitor and channel_id = p_channel_id and date = v_today
  ) then
    raise exception 'vtr_already';
  end if;

  if not exists (select 1 from public.channels where id = p_channel_id) then
    raise exception 'vtr_no_channel';
  end if;

  insert into public.votes (channel_id, user_id, date)
    values (p_channel_id, p_visitor, v_today);

  update public.channels
    set votes = coalesce(votes, 0) + 1
    where id = p_channel_id
    returning votes into v_new_votes;

  return v_new_votes;
end;
$$;

revoke all on function public.cast_vote(bigint, text) from public;
grant execute on function public.cast_vote(bigint, text) to anon, authenticated;

-- ── ۳) شمارش تجمیعی کلیک‌ها (به‌جای دانلود همهٔ ردیف‌ها در مرورگر) ──
-- فراخوانی از فرانت: GET /rest/v1/rpc/channel_click_stats
--                یا: GET /rest/v1/rpc/channel_click_stats?p_since=ISO-8601
-- خروجی: یک ردیف به ازای هر کانال {channel_id, unique_clicks}
-- (هر visitor برای هر کانال فقط یک بار؛ دقیقاً همان تعریف کلیک یکتا).
create or replace function public.channel_click_stats(p_since timestamptz default null)
returns table (channel_id bigint, unique_clicks bigint)
language sql
stable
security definer
set search_path = public
as $$
  select c.channel_id, count(distinct c.visitor)::bigint as unique_clicks
    from public.clicks c
   where (p_since is null or c.created_at >= p_since)
   group by c.channel_id
$$;

revoke all on function public.channel_click_stats(timestamptz) from public;
grant execute on function public.channel_click_stats(timestamptz) to anon, authenticated;

-- ── ۴) خودترازی شمارندهٔ رأی (پاک کردن ردّ تاریخی) ──
-- شمارندهٔ channels.votes ممکن است به‌خاطر باگ‌های قبلی با تعداد واقعی
-- ردیف‌های votes فرق داشته باشد. این تابع شمارنده را از خود جدول رأی
-- بازمی‌سازد و مقدار اصلاح‌شدهٔ همهٔ کانال‌ها را برمی‌گرداند. فرانت فقط
-- وقتی ناهم‌خوانی دید یک بار صدایش می‌زند.
create or replace function public.sync_vote_counts()
returns table (channel_id bigint, votes integer)
language plpgsql
security definer
set search_path = public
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
grant execute on function public.sync_vote_counts() to anon, authenticated;

-- ── ۵) آزمون سریع بعد از اجرا (در SQL Editor جداگانه) ──
-- select * from public.channel_click_stats();
-- select public.cast_vote(1, 'test_visitor_xyz');   ← باید عدد بدهد
-- select public.cast_vote(1, 'test_visitor_xyz');   ← باید vtr_already بدهد
