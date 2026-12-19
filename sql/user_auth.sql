-- ============================================================
--  ویترینم — احراز هویت کاربر با شماره تلفن (بستهٔ اول: ورود و پنل)
--  اجرا: پنل آریانت → SQL Editor → کل این فایل یک‌جا → Run
--
--  چه می‌سازد:
--   • app_users  : کاربران (شناسه + شماره تلفن یکتا)
--   • otp_codes  : کدهای یکبارمصرف ورود (هش‌شده، با انقضا و شمارندهٔ تلاش)
--   • sessions   : نشست‌های ورود (توکن تصادفی، ۳۰ روز)
--   • channels.owner_user_id : اتصال کانال به مالک (برای کانال‌های قدیمی null می‌ماند)
--
--  امنیت:
--   • RLS روی هر سه جدول جدید روشن می‌شود و هیچ سیاستی برای anon/authenticated
--     تعریف نمی‌شود؛ یعنی مرورگر به این جدول‌ها هیچ دسترسی‌ای ندارد.
--   • تنها راه خواندن/نوشتن، تابع auth-otp است که با Service Key کار می‌کند.
--   • کد ورود هرگز به‌صورت متن ذخیره نمی‌شود؛ فقط هش SHA-256 آن.
-- ============================================================

-- ۱) کاربران
create table if not exists public.app_users (
  id           bigint generated always as identity primary key,
  phone        text        unique,
  eitaa_user_id bigint     unique,          -- شناسهٔ عددی ایتا (ورود با برنامک initData)
  display_name text,
  created_at   timestamptz not null default now()
);

-- ۲) کدهای یکبارمصرف ورود
create table if not exists public.otp_codes (
  id         bigint generated always as identity primary key,
  phone      text        not null,
  code_hash  text        not null,
  expires_at timestamptz not null,
  used       boolean     not null default false,
  attempts   int         not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists otp_codes_phone_created_idx
  on public.otp_codes (phone, created_at desc);

-- ۳) نشست‌ها
create table if not exists public.sessions (
  token      text        primary key,
  user_id    bigint      not null references public.app_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on public.sessions (user_id);

-- ۴) اتصال کانال به مالک
alter table public.channels
  add column if not exists owner_user_id bigint references public.app_users(id) on delete set null;
create index if not exists channels_owner_idx on public.channels (owner_user_id);

-- ۵) اتصال ایتا: شماره تلفن → آیدی عددی ایتا (chat_id)
--    وقتی این اتصال وجود دارد، کد ورود اول در ایتا ارسال می‌شود (رایگان)
--    و فقط اگر ایتا نشد، پیامک.
create table if not exists public.eitaa_links (
  phone      text        not null unique,
  chat_id    text        not null,
  created_at timestamptz not null default now()
);

-- ۶) درخواست‌های اتصال ایتا (کد تأیید که به chat_id در ایتا می‌رود)
create table if not exists public.eitaa_binds (
  id         bigint generated always as identity primary key,
  phone      text        not null,
  chat_id    text        not null,
  code_hash  text        not null,
  expires_at timestamptz not null,
  used       boolean     not null default false,
  created_at timestamptz not null default now()
);

-- ۷) بستن جدول‌های جدید برای مرورگر (RLS بدون هیچ policy = دسترسی کامل بسته)
alter table public.app_users   enable row level security;
alter table public.otp_codes   enable row level security;
alter table public.sessions    enable row level security;
alter table public.eitaa_links enable row level security;
alter table public.eitaa_binds enable row level security;

-- پایان. گام بعدی: استقرار تابع auth-otp در پنل (راهنما سرِ فایل arianet-function/auth-otp.ts)
