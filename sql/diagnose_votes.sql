-- ─────────────────────────────────────────────────────────────
-- تشخیص رأی‌گیری ویترینم — فقط خواندنی، هیچ تغییری نمی‌دهد
-- کل فایل را یک‌جا در SQL Editor پنل آریانت اجرا کن و از خروجی
-- هر چهار بخش اسکرین‌شات بگیر (یا متنش را کپی کن).
-- هیچ user_id یا دادهٔ شخصی در خروجی نیست.
-- ─────────────────────────────────────────────────────────────

-- ۱) توابع نصب‌شده: امضای واقعی هر کدام
--    انتظار: فقط یک cast_vote با آرگومان‌های «p_channel_id text, p_visitor text»
select p.proname as "تابع",
       pg_get_function_identity_arguments(p.oid) as "آرگومان‌ها",
       pg_get_function_result(p.oid) as "خروجی",
       p.provolatile as "نوع",
       p.prosecdef as "سکوریتی_دیفاینر"
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('cast_vote','sync_vote_counts','channel_click_stats');

-- ۲) مجوز اجرا برای هر امضای cast_vote و sync_vote_counts
select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as "تابع",
       has_function_privilege('anon', p.oid, 'execute') as "anon",
       has_function_privilege('authenticated', p.oid, 'execute') as "authenticated",
       has_function_privilege('public', p.oid, 'execute') as "public"
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in ('cast_vote','sync_vote_counts');

-- ۳) آمار رأی‌ها: کل رکوردها، جفت‌های تکراری، ایندکس یکتا
select (select count(*) from public.votes) as "کل رأی‌ها",
       (select count(*) from
          (select user_id, channel_id from public.votes group by 1,2 having count(*) > 1) d
       ) as "جفت‌های_تکراری",
       (select coalesce(string_agg(c.relname || ' (معتبر=' || ix.indisvalid::text || ')', ' , '), 'هیچ')
          from pg_index ix
          join pg_class c on c.oid = ix.indexrelid
          join pg_class t on t.oid = ix.indrelid
         where t.relname = 'votes'
           and t.relnamespace = 'public'::regnamespace
       ) as "ایندکس‌های_جدول_votes";

-- ۴) اختلاف شمارندهٔ هر کانال با رأی واقعی (فقط کانال‌های دارای اختلاف)
--    انتظار: صفر سطر
select ch.id as "کانال",
       ch.votes as "شمارنده",
       coalesce(vc.c, 0) as "رأی_واقعی"
from public.channels ch
left join (select channel_id, count(*) as c from public.votes group by 1) vc
       on vc.channel_id = ch.id
where coalesce(ch.votes, 0) <> coalesce(vc.c, 0);
