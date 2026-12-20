-- ============================================================
-- ویترینم — مایگریشن زنگولهٔ اعلان (۱۹ آذر ۱۴۰۵)
-- اجرا در پنل آریانت → SQL Editor (کل فایل یک‌جا)
-- ============================================================

-- ۱) جدول اعلان‌ها (user_id خالی = اعلان همگانی برای همه)
create table if not exists public.notifications (
  id          bigint generated always as identity primary key,
  user_id     bigint references public.app_users(id) on delete cascade,
  title       text not null,
  body        text not null default '',
  kind        text not null default 'info',   -- info | system | admin
  created_at  timestamptz not null default now()
);

-- ۲) جدول خوانده‌شدن اعلان‌ها (هر کاربر هر اعلان را یک‌بار)
create table if not exists public.notification_reads (
  notification_id  bigint not null references public.notifications(id) on delete cascade,
  user_id          bigint not null references public.app_users(id) on delete cascade,
  read_at          timestamptz not null default now(),
  primary key (notification_id, user_id)
);

create index if not exists notifications_created_idx on public.notifications (created_at desc);
create index if not exists notifications_user_idx    on public.notifications (user_id);
create index if not exists notification_reads_user_idx on public.notification_reads (user_id);

-- ۳) RLS: همگانی برای همهٔ ناشناس‌ها خواندنی است؛ شخصی فقط از طریق تابع (service key)
alter table public.notifications       enable row level security;
alter table public.notification_reads  enable row level security;

drop policy if exists "anon read global notifications" on public.notifications;
create policy "anon read global notifications" on public.notifications
  for select to anon using (user_id is null);

-- ۴) تریگر سیستمی: تأیید کانال → اعلان به مالکش
create or replace function public.notify_channel_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'verified' and coalesce(old.status, '') <> 'verified'
     and new.owner_user_id is not null then
    insert into public.notifications (user_id, title, body, kind)
    values (
      new.owner_user_id,
      'کانال شما تأیید شد',
      'کانال «' || coalesce(new.name, '') || '» در ویترینم تأیید شد و از این به بعد با نشان تأیید نمایش داده می‌شود.',
      'system'
    );
  end if;
  return new;
end $$;

drop trigger if exists trg_channels_verified on public.channels;
create trigger trg_channels_verified
  after update on public.channels
  for each row execute function public.notify_channel_verified();

-- ۵) تریگر سیستمی: پاسخ به نیاز با معرفی کانال من → اعلان به مالک کانال
create or replace function public.notify_need_answer() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_owner bigint;
  v_need  text;
begin
  if new.channel_id is not null then
    select owner_user_id into v_owner from public.channels where id = new.channel_id;
    if v_owner is not null then
      select title into v_need from public.needs where id = new.need_id;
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

drop trigger if exists trg_need_answers_notify on public.need_answers;
create trigger trg_need_answers_notify
  after insert on public.need_answers
  for each row execute function public.notify_need_answer();

-- ۶) اعلان خوش‌آمد همگانی (فقط بار اول)
insert into public.notifications (title, body, kind)
select 'به ویترینم خوش آمدید', 'از این‌جا خبرهای مهم ویترینم را با زنگوله می‌بینید.', 'info'
where not exists (select 1 from public.notifications);
