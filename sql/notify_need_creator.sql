-- ============================================================
-- ویترینم — اعلان «نیاز شما پاسخ گرفت» برای سازندهٔ نیاز (۲۹ آذر ۱۴۰۵)
-- ============================================================

-- ۱) ستون سازندهٔ نیاز (فقط از طریق تابع auth-otp و با نشست معتبر پر می‌شود؛
--    کلاینت ناشناس نمی‌تواند آن را جعل کند چون RLS درج ناشناس را بدون این ستون محدود می‌کنیم)
alter table public.needs
  add column if not exists creator_user_id bigint references public.app_users(id) on delete set null;

create index if not exists needs_creator_idx on public.needs (creator_user_id);

-- ۲) سیاست امنیتی: درج ناشناس فقط وقتی مجاز است که creator_user_id خالی بماند
--    (کاربر واردشده از طریق تابع با service key درج می‌کند و ستون را پر می‌کند)
--    همهٔ policyهای درج ناشناس قبلی حذف می‌شوند تا با OR سوراخ نشود
do $$
declare r record;
begin
  for r in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'needs' and cmd = 'INSERT'
  loop
    execute format('drop policy if exists %I on public.needs', r.policyname);
  end loop;
end $$;

create policy "anon insert needs anonymous only" on public.needs
  for insert to anon with check (creator_user_id is null);

-- ۳) تریگر پاسخ: به سازندهٔ نیاز اعلان بده؛ اگر پاسخ کانال دیگری را معرفی کرده،
--    به مالک آن کانال هم اعلان بده (مگر خودِ سازنده باشد)
create or replace function public.notify_need_answer() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_creator bigint;
  v_owner   bigint;
  v_need    text;
begin
  select creator_user_id, title into v_creator, v_need
  from public.needs where id = new.need_id;

  -- الف) سازندهٔ نیاز (اگر کاربر واردشده بوده)
  if v_creator is not null then
    insert into public.notifications (user_id, title, body, kind)
    values (
      v_creator,
      'نیاز شما پاسخ گرفت',
      'نیاز «' || coalesce(v_need, '') || '» یک پاسخ تازه دارد. از صفحهٔ نیاز ببینید.',
      'system'
    );
  end if;

  -- ب) مالک کانالِ معرفی‌شده (وقتی کانال دیگری معرفی می‌شود)
  if new.channel_id is not null then
    select owner_user_id into v_owner from public.channels where id = new.channel_id;
    if v_owner is not null and v_owner is distinct from v_creator then
      insert into public.notifications (user_id, title, body, kind)
      values (
        v_owner,
        'کانال شما در پاسخ به نیازی معرفی شد',
        'یکی از پاسخ‌های نیاز «' || coalesce(v_need, '') || '» کانال شما را معرفی می‌کند.',
        'system'
      );
    end if;
  end if;

  return new;
end $$;

-- ۴) بستن دوبارهٔ تریگر روی تابع جدید (نام تابع همان قبلی است تا تریگر قدیمی هم به‌روز شود)
drop trigger if exists trg_need_answers_notify on public.need_answers;
create trigger trg_need_answers_notify
  after insert on public.need_answers
  for each row execute function public.notify_need_answer();
