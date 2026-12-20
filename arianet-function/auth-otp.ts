// ============================================================
//  تابع احراز هویت ویترینم (auth-otp) — برای اجرای داخل آریانت (منطقهٔ iran-1)
//  ورود با شماره تلفن: کد ۵ رقمی با وب‌سرویس پیامک آریانت ارسال می‌شود.
//
// ── راهنمای استقرار در پنل آریانت ──
// ۱) اجرای sql/user_auth.sql در SQL Editor (جدول‌ها و RLS).
// ۲) Secretها (بخش Functions → Secrets):
//      EITAA_APP_TOKEN ← توکن «برنامه» (برنامک) ایتایار → اعتبارسنجی initData
//                        + ارسال پیام به کاربر (مسیر app؛ توکن بات آن‌جا کار نمی‌کند)
//      SMS_TOKEN       ← توکن API پیامک آریانت با sms:messages:write (fallback)
//      SMS_TEMPLATE    ← نام قالب پیامک (پیش‌فرض: vitrin)
//      (EITAA_PANEL_TOKEN دیگر توسط این تابع خوانده نمی‌شود؛ توکن بات فقط
//       برای ارسال به کانال/گروه است که اسکریپت پخش روزانه انجام می‌دهد)
//      REST_BASE_URL   ← از قبل برای eitaa-pulse ساخته شده:
//        https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/rest/v1
//      OTP_PEPPER      ← اختیاری؛ رشتهٔ تصادفی برای هش قوی‌تر کدها
// ۳) در تنظیمات Functions، «در دسترس گذاشتن Service Key» روشن بماند.
// ۴) Function جدید با نام auth-otp بسازید و کل این فایل را Deploy کنید.
// ۵) تست: POST با اکشن request باید کد را (اول ایتا، بعد پیامک) بفرستد.
//
// ── اولویت ارسال کد (خواستهٔ کاربر): اول ایتا، بعد پیامک ──
// اگر شماره در جدول eitaa_links به آیدی ایتا وصل باشد، کد با ایتایار
// (api/app/sendMessage) در ایتا ارسال می‌شود که رایگان است؛ هر پیام برنامه
// به کاربر از اعتبار روزانهٔ برنامه کم می‌شود. فقط اگر ایتا نبود یا خطا داد،
// پیامک آریانت فرستاده می‌شود. اتصال ایتا: کاربر واردشده در پنل، آیدی عددی
// ایتایش را می‌دهد، کد اتصال در ایتا برایش می‌آید و با تأییدش اتصال ثبت می‌شود.
// (API ایتا به شماره تلفن پیام خصوصی نمی‌دهد؛ اتصال یک‌بار لازم است.)
//
// ── اکشن‌ها (همه POST) ──
//   request  {phone} | {chat_id}        → کد ورود: اول ایتا، بعد پیامک (سقف: ۱ در دقیقه، ۵ در شبانه‌روز)؛
//                                         با chat_id ورود فقط با شناسه — بدون نیاز به اتصال قبلی (نسخهٔ ۱۳)
//   verify   {phone, code} | {chat_id, code} → ساخت نشست + ثبت خودکار اتصال ایتا؛ برگشت {token, user}
//   me       {token}                    → کاربر + کانال‌های او با کد مالکیت
//   claim    {token, channel_id, verify_code} → ادعای مالکیت کانال قدیمی
//   eitaa_bind_request {token, chat_id} → ارسال کد اتصال در ایتا
//   eitaa_bind_verify  {token, code}    → ثبت اتصال ایتا (شماره → chat_id)
//   eitaa_status {token}                → آیا ایتای کاربر وصل است؟
//   channel_register {token, name, category, description, link, avatar_char}
//                                       → ثبت کانال فقط با نشست معتبر (نسخهٔ ۱۴)؛
//                                         کد مالکیت سمت سرور ساخته می‌شود و کانال
//                                         بلافاصله به حساب کاربر وصل می‌شود
//   update_phone {token, phone}         → ثبت/ویرایش شماره در پنل (فقط اگر شماره
//                                         آزاد باشد؛ راستی‌آزمایی با فعال‌شدن پیامک)
//   eitaa_initdata_login {init_data}    → ورود داخل برنامک ایتا با initData
//                                         (راستی‌آزمایی HMAC-SHA256 با توکن برنامه؛
//                                         بدون شماره، بدون پیامک — تجربهٔ کافه ایتا)
//
// ── سهمیه ──
// هر فراخوانی = ۱ invocation از ۵۰۰ تای ماهانه. ورود هر کاربر ۲ فراخوانی
// مصرف می‌کند (request + verify)؛ me و claim هم هرکدام یکی. بودجه کافی است
// ولی me را در profile.html فقط با رفرش دستی صدا بزنید، نه در هر تایمر.
//
// ── مسیر ایتا (فاز ۲) ──
// ارسال کد در ایتا فقط برای کسی ممکن است که به بات ویترین پیام داده باشد
// (API ایتا به شماره تلفن پیام خصوصی نمی‌دهد و دریافت پیام بات وب‌هوک می‌خواهد).
// ساختار تابع طوری است که بعداً در اکشن request قبل از SMS چک شود.
// ============================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SMS_API = "https://api.ariaservice.net/sms/v1/verify/lookup";
const OTP_TTL_MIN = 10;          // اعتبار کد
const SESSION_DAYS = 30;         // اعتبار نشست
const RESEND_COOLDOWN_SEC = 60;  // فاصلهٔ حداقل دو ارسال
// سقف روزانه برای هر «کلید کاربر» جداگانه است (شمارهٔ حساب، و اگر کاربر شماره
// نداشت شناسهٔ ایتای خودش): هیچ دو کاربری سهمیهٔ مشترک ندارند و تمام‌شدن
// سهمیهٔ یک نفر سهمیهٔ دیگری را نمی‌بندد.
const DAILY_LIMIT = 5;           // سقف ارسال روزانه برای هر کاربر
const MAX_ATTEMPTS = 5;          // سقف حدس کد

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function fail(code: string, message: string, status = 400): Response {
  return json({ ok: false, code, error: message }, status);
}

function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // ارقام فارسی/عربی → لاتین، +98/۰۰۹۸/98 → 0
  const fa = "۰۱۲۳۴۵۶۷۸۹", ar = "٠١٢٣٤٥٦٧٨٩";
  let s = [...raw.trim()].map((ch) => {
    const i = fa.indexOf(ch), j = ar.indexOf(ch);
    return i >= 0 ? String(i) : j >= 0 ? String(j) : ch;
  }).join("").replace(/[\s-]/g, "");
  if (s.startsWith("+98")) s = "0" + s.slice(3);
  else if (s.startsWith("0098")) s = "0" + s.slice(4);
  else if (s.startsWith("98") && s.length === 12) s = "0" + s.slice(2);
  return /^09\d{9}$/.test(s) ? s : null;
}

async function sha256(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ── کمک‌کارهای PostgREST با Service Key ──
function restHeaders(KEY: string): Record<string, string> {
  return {
    apikey: KEY,
    Authorization: `Bearer ${KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
}

async function restSelect(REST: string, KEY: string, table: string, query: string): Promise<unknown[]> {
  const res = await fetch(`${REST}/${table}?${query}`, { headers: restHeaders(KEY) });
  if (!res.ok) throw new Error(`rest select ${table}: ${res.status} ${await res.text()}`);
  return res.json();
}

async function restInsert(REST: string, KEY: string, table: string, row: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${REST}/${table}`, {
    method: "POST",
    headers: restHeaders(KEY),
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`rest insert ${table}: ${res.status} ${await res.text()}`);
  const arr = await res.json();
  return Array.isArray(arr) ? arr[0] : arr;
}

async function restPatch(REST: string, KEY: string, table: string, query: string, patch: unknown): Promise<void> {
  const res = await fetch(`${REST}/${table}?${query}`, {
    method: "PATCH",
    headers: { ...restHeaders(KEY), Prefer: "return=minimal" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`rest patch ${table}: ${res.status} ${await res.text()}`);
}

async function restDelete(REST: string, KEY: string, table: string, query: string): Promise<void> {
  const res = await fetch(`${REST}/${table}?${query}`, {
    method: "DELETE",
    headers: { ...restHeaders(KEY), Prefer: "return=minimal" },
  });
  if (!res.ok) throw new Error(`rest delete ${table}: ${res.status} ${await res.text()}`);
}

// ── ارسال کد با وب‌سرویس پیامک آریانت ──
async function sendSms(phone: string, code: string, idempotencyKey: string): Promise<void> {
  const SMS_TOKEN = Deno.env.get("SMS_TOKEN") || "";
  const TEMPLATE = Deno.env.get("SMS_TEMPLATE") || "vitrin";
  if (!SMS_TOKEN) throw new Error("SMS_TOKEN تنظیم نشده است");
  const res = await fetch(SMS_API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SMS_TOKEN}`,
      "Content-Type": "application/json",
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify({ receptor: phone, template: TEMPLATE, tokens: { code } }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`ارسال پیامک ناموفق: ${res.status} ${text.slice(0, 200)}`);
  }
}

// ── ارسال کد در ایتا: پیام «برنامه» به کاربر از طریق ایتایار ──
// مستند رسمی (developer.eitaa.com → «ارسال پیام به کاربر از طریق برنامه»):
//   POST https://eitaayar.ir/api/app/sendMessage
//   بدنه: { token: توکن برنامه، chat_id: آیدی عددی ایتای کاربر، text }
//   موفقیت: {"ok":true,"result":"success"}
// سه درس آزمون‌شدهٔ ۱۹ آذر (هر سه خطا واقعاً دیده شد):
//   • توکن بات (تب API) در این مسیر → «token invalid»؛ توکن برنامه اجباری است.
//   • توکن برنامه ولی بدون اجازهٔ کاربر → 403 «not allow write access»؛
//     اجازه با «شروع» برنامه یا تیک «به برنامه اجازه داده شود تا برای من
//     پیام ارسال کند» در چت «برنامه‌من» داده می‌شود.
//   • مسیر باتی ‎/api/{token}/sendMessage‎ (که پخش روزانه کانال با آن کار می‌کند)
//     برای پیام خصوصی به کاربر → «chat not found»؛ مال کانال/گروه است نه DM.
//   • هر پیام یک عدد از اعتبار روزانهٔ ارسال برنامه کم می‌کند (مستند رسمی).
async function sendEitaa(chatId: string, text: string): Promise<void> {
  const APP_TOKEN = (Deno.env.get("EITAA_APP_TOKEN") || "").trim();
  if (!APP_TOKEN) throw new Error("EITAA_APP_TOKEN تنظیم نشده است (توکن برنامک ایتایار)");
  const res = await fetch("https://eitaayar.ir/api/app/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: APP_TOKEN, chat_id: chatId, text }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok !== true) {
    throw new Error(`ارسال در ایتا ناموفق: ${res.status} ${JSON.stringify(data).slice(0, 200)}`);
  }
}

// اول ایتا، بعد پیامک: اگر شماره به ایتا وصل بود کد در ایتا می‌رود (رایگان)؛
// وگرنه یا خطای ایتا، پیامک فرستاده می‌شود. برگشت: کدام مسیر رفت.
async function sendCodeEverywhere(REST: string, KEY: string, phone: string, code: string, idempotencyKey: string): Promise<string> {
  try {
    const links = await restSelect(REST, KEY, "eitaa_links", `select=chat_id&phone=eq.${phone}&limit=1`);
    if (links.length) {
      const chatId = String((links[0] as Record<string, unknown>).chat_id);
      await sendEitaa(chatId, `کد ورود ویترینم: ${code}\nاین کد تا ۱۰ دقیقه اعتبار دارد.`);
      return "eitaa";
    }
  } catch (e) {
    console.error("ارسال ایتا ناموفق، fallback به پیامک:", e);
  }
  await sendSms(phone, code, idempotencyKey);
  return "sms";
}

// ── نشست معتبر؟ ──
async function sessionUser(REST: string, KEY: string, token: unknown): Promise<Record<string, unknown> | null> {
  if (typeof token !== "string" || token.length < 32) return null;
  const now = new Date().toISOString();
  const rows = await restSelect(
    REST, KEY, "sessions",
    `select=expires_at,user_id&token=eq.${token}&expires_at=gte.${encodeURIComponent(now)}&limit=1`,
  );
  if (!rows.length) return null;
  const users = await restSelect(REST, KEY, "app_users", `id=eq.${(rows[0] as Record<string, unknown>).user_id}&limit=1`);
  return users.length ? users[0] as Record<string, unknown> : null;
}

// ── اعتبارسنجی initData برنامک ایتا (ورود بدون شماره و بدون پیامک) ──
// الگوی رسمی کیت ایتا (github.com/eitaa-dev/kit):
//   secret = HMAC-SHA256(key="WebAppData", msg=توکن برنامه) به‌صورت بایت خام
//   hash   = HMAC-SHA256(key=secret, msg=data_check_string)
// data_check_string = جفت‌های key=value (بدون hash) مرتب بر اساس کلید، جدا با \n
// اگر امضای رسمی نخواند، یک واریانت جایگزین (توکن مستقیم به‌عنوان کلید) هم
// امتحان می‌شود و نتیجه در لاگ ثبت می‌شود تا الگوریتم واقعی ایتا معلوم بماند.
// برگشت: { ok, user?, reason? } — reason برای پیام دقیق به کاربر:
//   no_token | bad_format | bad_hash | stale | no_user | bad_user_id
async function hmacBytes(key: Uint8Array, msg: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg));
  return new Uint8Array(sig);
}

function hex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const INITDATA_MAX_AGE_MS = 60 * 60 * 1000;      // توصیهٔ رسمی کیت: ۳۶۰۰ ثانیه
const INITDATA_CLOCK_SKEW_MS = 60 * 1000;        // رواداری ساعت

async function verifyEitaaInitData(initData: string): Promise<{ ok: boolean; user?: Record<string, unknown>; reason?: string }> {
  const APP_TOKEN = Deno.env.get("EITAA_APP_TOKEN") || "";
  if (!APP_TOKEN) return { ok: false, reason: "no_token" };
  if (typeof initData !== "string" || initData.length < 10) return { ok: false, reason: "bad_format" };

  const parts = initData.split("&").filter(Boolean);
  const hashPair = parts.find((p) => p.startsWith("hash="));
  if (!hashPair) return { ok: false, reason: "bad_format" };
  const receivedHash = decodeURIComponent(hashPair.slice(5)).toLowerCase();
  const bodyPairs = parts.filter((p) => !p.startsWith("hash="));
  bodyPairs.sort((a, b) => {
    const ka = a.slice(0, a.indexOf("=")), kb = b.slice(0, b.indexOf("="));
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  const dataCheckString = bodyPairs.join("\n");

  // واریانت ۱ (رسمی کیت): secret = HMAC("WebAppData", token)
  const secretOfficial = await hmacBytes(new TextEncoder().encode("WebAppData"), APP_TOKEN);
  const computedOfficial = hex(await hmacBytes(secretOfficial, dataCheckString));
  if (computedOfficial !== receivedHash) {
    // واریانت ۲: توکن مستقیم به‌عنوان کلید (اگر ایتا الگوی دیگری پیاده کرده باشد)
    const computedDirect = hex(await hmacBytes(new TextEncoder().encode(APP_TOKEN), dataCheckString));
    if (computedDirect !== receivedHash) {
      console.error("initData امضا تأیید نشد (bad_hash)؛ طول توکن:", APP_TOKEN.length);
      return { ok: false, reason: "bad_hash" };
    }
    console.warn("initData با واریانت توکن‌مستقیم تأیید شد (الگوریتم ایتا با کیت فرق دارد)");
  }

  const fields: Record<string, string> = {};
  for (const p of bodyPairs) {
    const i = p.indexOf("=");
    if (i > 0) fields[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1));
  }
  // تازگی داده: طبق توصیهٔ کیت، بیش از ۱ ساعت (با رواداری ۶۰ ثانیه) قبول نیست
  if (fields.auth_date) {
    const ts = Number(fields.auth_date) * 1000;
    if (!Number.isFinite(ts) || Date.now() - ts > INITDATA_MAX_AGE_MS + INITDATA_CLOCK_SKEW_MS) {
      return { ok: false, reason: "stale" };
    }
  }
  if (!fields.user) return { ok: false, reason: "no_user" };
  try {
    const user = JSON.parse(fields.user) as Record<string, unknown>;
    // شناسه: عدد یا رشتهٔ عددی هر دو قبول است
    const idOk = typeof user.id === "number" || (typeof user.id === "string" && /^\d+$/.test(user.id));
    if (!idOk) return { ok: false, reason: "bad_user_id" };
    return { ok: true, user };
  } catch {
    return { ok: false, reason: "no_user" };
  }
}

// ── ادغام دو حساب یک آدم: «یک آدم، یک حساب» ──
// وقتی همان شناسهٔ ایتا هم به حسابِ بدون شماره (ساختهٔ برنامک) و هم به حسابِ
// شماره‌دار رسیده باشد، همهٔ ردیف‌های حساب مبدأ (کانال‌ها، نیازها، اعلان‌ها،
// نشست‌ها) به مقصد منتقل و حساب مبدأ حذف می‌شود. مقصد همیشه حساب شماره‌دار است.
async function mergeUsers(REST: string, KEY: string, fromId: unknown, toId: unknown): Promise<void> {
  if (fromId == null || toId == null || String(fromId) === String(toId)) return;
  await restPatch(REST, KEY, "channels", `owner_user_id=eq.${fromId}`, { owner_user_id: toId });
  await restPatch(REST, KEY, "needs", `creator_user_id=eq.${fromId}`, { creator_user_id: toId });
  await restPatch(REST, KEY, "notifications", `user_id=eq.${fromId}`, { user_id: toId });
  await restPatch(REST, KEY, "sessions", `user_id=eq.${fromId}`, { user_id: toId });
  await restDelete(REST, KEY, "app_users", `id=eq.${fromId}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail("bad_method", "فقط POST", 405);

  const REST = (Deno.env.get("REST_BASE_URL") || "").replace(/\/+$/, "");
  const KEY = Deno.env.get("ARIANET_BAAS_SERVICE_ROLE_KEY") || "";
  if (!REST || !KEY) return fail("no_config", "REST_BASE_URL یا Service Key تنظیم نشده است", 500);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("bad_json", "بدنهٔ JSON نامعتبر است");
  }
  const action = body.action;
  // در تب Logs پنل، هر فراخوانی با نام اکشنش دیده می‌شود تا مشخص باشد
  // سهمیه صرف چه چیزی می‌شود (notif_list، verify، me، …)
  console.log("auth-otp action:", action);

  try {
    // ─────────────── request: ارسال کد ───────────────
    // دو حالت: {phone} ورود عادی، یا {chat_id} ورود فقط با شناسهٔ ایتا (بدون شماره).
    // از نسخهٔ ۱۳ حالت شناسه به اتصال قبلی نیاز ندارد: دریافت خودِ کد در چت،
    // مالکیت شناسه را ثابت می‌کند. اگر شمارهٔ متصل پیدا شود (eitaa_links یا
    // app_users.eitaa_user_id) حساب با آن یکی می‌شود؛ کلید کد (otpKey) همان
    // شماره است و اگر نبود خودِ شناسه (ستون phone جدول otp_codes کلید OTP است:
    // شماره یا شناسهٔ ایتا).
    if (action === "request") {
      let phone: string | null = null;
      let otpKey: string;
      const chatIdRaw = typeof body.chat_id === "string" ? body.chat_id.trim() : "";
      if (chatIdRaw) {
        if (!/^\d{4,20}$/.test(chatIdRaw)) return fail("bad_chat_id", "آیدی عددی ایتا معتبر نیست");
        const links = await restSelect(REST, KEY, "eitaa_links", `select=phone&chat_id=eq.${chatIdRaw}&limit=1`);
        phone = links.length ? String((links[0] as Record<string, unknown>).phone) : null;
        if (!phone) {
          const us = await restSelect(REST, KEY, "app_users", `select=phone&eitaa_user_id=eq.${chatIdRaw}&phone=not.is.null&limit=1`);
          if (us.length) phone = String((us[0] as Record<string, unknown>).phone);
        }
        otpKey = phone || chatIdRaw;
      } else {
        phone = normalizePhone(body.phone);
        if (!phone) return fail("bad_phone", "شمارهٔ موبایل معتبر نیست (الگو: 09xxxxxxxxx)");
        otpKey = phone;
      }

      // پاک‌سازی کدها و نشست‌های منقضی (کم‌هزینه و هر بار)
      const now = new Date().toISOString();
      restDelete(REST, KEY, "otp_codes", `expires_at=lt.${encodeURIComponent(now)}`).catch(() => {});

      // سقف ارسال: ۱ در دقیقه، ۵ در شبانه‌روز
      const recent = await restSelect(
        REST, KEY, "otp_codes",
        `select=created_at&phone=eq.${otpKey}&order=created_at.desc&limit=${DAILY_LIMIT}`,
      );
      if (recent.length) {
        const last = new Date(recent[0].created_at as string).getTime();
        if (Date.now() - last < RESEND_COOLDOWN_SEC * 1000) {
          return fail("resend_cooldown", "کد تازه فرستاده شده؛ یک دقیقه صبر کن", 429);
        }
        if (recent.length >= DAILY_LIMIT) {
          return fail("daily_limit", "سقف ارسال روزانهٔ کد پر شده است", 429);
        }
      }

      const code = String(Math.floor(10000 + Math.random() * 90000));
      const pepper = Deno.env.get("OTP_PEPPER") || "";
      const codeHash = await sha256(`${otpKey}:${code}:${pepper}`);
      const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();
      const row = await restInsert(REST, KEY, "otp_codes", {
        phone: otpKey, code_hash: codeHash, expires_at: expiresAt,
      });

      // ورود با شناسهٔ ایتا: ارسال فقط در ایتا؛ اگر خطا داد متن واقعی‌اش به کاربر
      // می‌رسد (نه fallback پیامکی) تا علت (توکن/دسترسی/اعتبار) مشخص شود.
      let channel: string;
      if (chatIdRaw) {
        await sendEitaa(chatIdRaw, `کد ورود ویترینم: ${code}\nاین کد تا ۱۰ دقیقه اعتبار دارد.`);
        channel = "eitaa";
      } else {
        channel = await sendCodeEverywhere(REST, KEY, phone, code, `vtr-otp-${row.id}`);
      }
      return json({ ok: true, channel, expires_in: OTP_TTL_MIN * 60 });
    }

    // ─────────────── verify: ساخت نشست ───────────────
    // {phone, code} یا {chat_id, code} (ورود با شناسهٔ ایتا — از نسخهٔ ۱۳ بدون
    // نیاز به اتصال قبلی). در حالت شناسه: اگر شمارهٔ متصل پیدا شود حساب همان
    // شماره‌ای است، وگرنه حسابِ شناسه (حتی بدون شماره) پیدا یا ساخته می‌شود و
    // اتصال ایتا هم خودکار ثبت می‌شود.
    if (action === "verify") {
      let phone: string | null = null;
      let otpKey: string;
      const chatIdRaw = typeof body.chat_id === "string" ? body.chat_id.trim() : "";
      if (chatIdRaw) {
        if (!/^\d{4,20}$/.test(chatIdRaw)) return fail("bad_chat_id", "آیدی عددی ایتا معتبر نیست");
        const links = await restSelect(REST, KEY, "eitaa_links", `select=phone&chat_id=eq.${chatIdRaw}&limit=1`);
        phone = links.length ? String((links[0] as Record<string, unknown>).phone) : null;
        if (!phone) {
          const us = await restSelect(REST, KEY, "app_users", `select=phone&eitaa_user_id=eq.${chatIdRaw}&phone=not.is.null&limit=1`);
          if (us.length) phone = String((us[0] as Record<string, unknown>).phone);
        }
        otpKey = phone || chatIdRaw;
      } else {
        phone = normalizePhone(body.phone);
        if (!phone) return fail("bad_phone", "شمارهٔ موبایل معتبر نیست");
        otpKey = phone;
      }
      const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
      if (code.length !== 5) return fail("bad_code", "کد ۵ رقمی را کامل وارد کن");

      const now = new Date().toISOString();
      const rows = await restSelect(
        REST, KEY, "otp_codes",
        `select=id,code_hash,attempts,expires_at&phone=eq.${otpKey}&used=eq.false` +
        `&expires_at=gte.${encodeURIComponent(now)}&order=created_at.desc&limit=1`,
      );
      if (!rows.length) return fail("no_code", "کدی برای این شناسه پیدا نشد؛ دوباره درخواست بده");
      const row = rows[0] as Record<string, unknown>;

      if ((row.attempts as number) >= MAX_ATTEMPTS) {
        return fail("too_many", "تلاش‌های زیادی انجام شده؛ کد تازه بگیر");
      }

      const pepper = Deno.env.get("OTP_PEPPER") || "";
      const hash = await sha256(`${otpKey}:${code}:${pepper}`);
      if (hash !== row.code_hash) {
        await restPatch(REST, KEY, "otp_codes", `id=eq.${row.id}`, { attempts: (row.attempts as number) + 1 });
        return fail("wrong_code", "کد درست نیست");
      }

      await restPatch(REST, KEY, "otp_codes", `id=eq.${row.id}`, { used: true });

      // کاربر: پیدا یا ساختن — اول شماره، بعد هویت ایتا، بعد ساخت تازه.
      // اگر همان شناسه هم به حساب شماره‌دار و هم به حساب برنامکی (بدون شماره)
      // رسیده باشد، دو حساب یکی می‌شوند (ادغام در حساب شماره‌دار) تا «یک آدم
      // یک حساب» بماند و پچ هویت به ۴۰۹ نخورد.
      let user: Record<string, unknown> | null = null;
      if (phone) {
        const byPhone = await restSelect(REST, KEY, "app_users", `phone=eq.${phone}&limit=1`);
        if (byPhone.length) user = byPhone[0] as Record<string, unknown>;
      }
      if (chatIdRaw) {
        const byEitaa = await restSelect(REST, KEY, "app_users", `eitaa_user_id=eq.${chatIdRaw}&limit=1`);
        if (byEitaa.length) {
          const eitaaUser = byEitaa[0] as Record<string, unknown>;
          if (!user) {
            user = eitaaUser;
          } else if (String(eitaaUser.id) !== String(user.id)) {
            await mergeUsers(REST, KEY, eitaaUser.id, user.id);
          }
        }
      }
      if (!user) {
        user = await restInsert(REST, KEY, "app_users",
          phone ? { phone } : { phone: null, eitaa_user_id: chatIdRaw });
      }
      // اتصال ایتا خودکار ثبت می‌شود (ورود با شناسه خودش اتصال می‌سازد)
      if (chatIdRaw) {
        if (phone) {
          const linked = await restSelect(REST, KEY, "eitaa_links", `phone=eq.${phone}&limit=1`);
          if (linked.length) {
            await restPatch(REST, KEY, "eitaa_links", `phone=eq.${phone}`, { chat_id: chatIdRaw });
          } else {
            await restInsert(REST, KEY, "eitaa_links", { phone, chat_id: chatIdRaw });
          }
        }
        if (!user.eitaa_user_id) {
          await restPatch(REST, KEY, "app_users", `id=eq.${user.id}`, { eitaa_user_id: chatIdRaw });
          user.eitaa_user_id = chatIdRaw;
        }
      }

      const token = randomToken();
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
      await restInsert(REST, KEY, "sessions", { token, user_id: user.id, expires_at: expiresAt });

      return json({
        ok: true,
        token,
        user: { id: user.id, phone: user.phone, display_name: user.display_name },
      });
    }

    // ─────────────── me: پروفایل + کانال‌های من ───────────────
    if (action === "me") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);

      const channels = await restSelect(
        REST, KEY, "channels",
        `select=id,name,link,category,status,verify_code,member_count,votes,owner_user_id` +
        `&owner_user_id=eq.${user.id}&order=id.desc`,
      );
      return json({ ok: true, user: { id: user.id, phone: user.phone, display_name: user.display_name }, channels });
    }

    // ─────────────── claim: ادعای مالکیت کانال ───────────────
    if (action === "claim") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const channelId = Number(body.channel_id);
      const verifyCode = typeof body.verify_code === "string" ? body.verify_code.trim().toUpperCase() : "";
      if (!channelId || !verifyCode) return fail("bad_claim", "شناسهٔ کانال و کد مالکیت لازم است");

      const rows = await restSelect(
        REST, KEY, "channels",
        `select=id,name,verify_code,owner_user_id&id=eq.${channelId}&limit=1`,
      );
      if (!rows.length) return fail("no_channel", "کانالی با این شناسه پیدا نشد");
      const ch = rows[0] as Record<string, unknown>;
      if (ch.owner_user_id && ch.owner_user_id !== user.id) {
        return fail("already_owned", "این کانال به حساب دیگری وصل است");
      }
      if (String(ch.verify_code || "").trim().toUpperCase() !== verifyCode) {
        return fail("wrong_code", "کد مالکیت با کانال نمی‌خواند");
      }

      await restPatch(REST, KEY, "channels", `id=eq.${channelId}`, { owner_user_id: user.id });
      return json({ ok: true });
    }

    // ─────────────── eitaa_bind_request: ارسال کد اتصال در ایتا ───────────────
    // کاربر واردشده آیدی عددی ایتایش (chat_id) را می‌دهد؛ کد تأیید به همان گفتگو
    // در ایتا می‌رود تا ثابت شود گفتگو واقعاً مال اوست.
    if (action === "eitaa_bind_request") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const chatId = String(body.chat_id || "").trim();
      if (!/^\d{4,20}$/.test(chatId)) return fail("bad_chat_id", "آیدی عددی ایتا معتبر نیست");

      const phone = String(user.phone);
      const code = String(Math.floor(10000 + Math.random() * 90000));
      const pepper = Deno.env.get("OTP_PEPPER") || "";
      const codeHash = await sha256(`${phone}:${chatId}:${code}:${pepper}`);
      const expiresAt = new Date(Date.now() + OTP_TTL_MIN * 60 * 1000).toISOString();
      await restInsert(REST, KEY, "eitaa_binds", { phone, chat_id: chatId, code_hash: codeHash, expires_at: expiresAt });

      await sendEitaa(chatId, `کد اتصال ایتا به ویترینم: ${code}\nاین کد را در پنل کاربری وارد کن.`);
      return json({ ok: true, expires_in: OTP_TTL_MIN * 60 });
    }

    // ─────────────── eitaa_bind_verify: ثبت اتصال ایتا ───────────────
    if (action === "eitaa_bind_verify") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const code = typeof body.code === "string" ? body.code.replace(/\D/g, "") : "";
      if (code.length !== 5) return fail("bad_code", "کد ۵ رقمی را کامل وارد کن");

      const phone = String(user.phone);
      const now = new Date().toISOString();
      const rows = await restSelect(
        REST, KEY, "eitaa_binds",
        `select=id,chat_id,code_hash&phone=eq.${phone}&used=eq.false` +
        `&expires_at=gte.${encodeURIComponent(now)}&order=created_at.desc&limit=1`,
      );
      if (!rows.length) return fail("no_bind", "درخواست اتصالی پیدا نشد؛ دوباره کد بگیر");
      const row = rows[0] as Record<string, unknown>;

      const pepper = Deno.env.get("OTP_PEPPER") || "";
      const hash = await sha256(`${phone}:${row.chat_id}:${code}:${pepper}`);
      if (hash !== row.code_hash) return fail("wrong_code", "کد درست نیست");

      await restPatch(REST, KEY, "eitaa_binds", `id=eq.${row.id}`, { used: true });
      // اتصال قبلی همان شماره (در صورت وجود) به‌روز می‌شود
      const existing = await restSelect(REST, KEY, "eitaa_links", `phone=eq.${phone}&limit=1`);
      if (existing.length) {
        await restPatch(REST, KEY, "eitaa_links", `phone=eq.${phone}`, { chat_id: row.chat_id });
      } else {
        await restInsert(REST, KEY, "eitaa_links", { phone, chat_id: row.chat_id });
      }
      // هویت ایتا روی خود کاربر هم ثبت می‌شود (برای ورود با برنامک)؛ اگر همان
      // شناسه به حساب دیگری (برنامکیِ بدون شماره) رسیده باشد، ادغام می‌شوند.
      if (!user.eitaa_user_id) {
        const holder = await restSelect(REST, KEY, "app_users", `eitaa_user_id=eq.${row.chat_id}&limit=1`);
        if (holder.length && String((holder[0] as Record<string, unknown>).id) !== String(user.id)) {
          await mergeUsers(REST, KEY, (holder[0] as Record<string, unknown>).id, user.id);
        }
        await restPatch(REST, KEY, "app_users", `id=eq.${user.id}`, { eitaa_user_id: row.chat_id });
      }
      return json({ ok: true, chat_id: row.chat_id });
    }

    // ─────────────── eitaa_initdata_login: ورود با برنامک ایتا (بدون شماره، بدون پیامک) ──
    // فقط داخل ایتا کار می‌کند: initData امضاشدهٔ ایتا با توکن برنامه راستی‌آزمایی
    // می‌شود؛ اگر کاربر با این شناسه نبود، ساخته می‌شود و نشست می‌گیرد.
    if (action === "eitaa_initdata_login") {
      const initData = typeof body.init_data === "string" ? body.init_data : "";
      const v = await verifyEitaaInitData(initData);
      if (!v.ok || !v.user) {
        const why: Record<string, string> = {
          no_token: "توکن برنامه (EITAA_APP_TOKEN) در تنظیمات تابع نیست",
          bad_format: "دادهٔ برنامک ناقص است؛ این صفحه باید داخل ایتا باز شود",
          bad_hash: "امضای initData با توکن برنامه تأیید نشد؛ احتمالاً توکن EITAA_APP_TOKEN مال برنامه‌ای نیست که این برنامک زیر آن ثبت شده",
          stale: "دادهٔ برنامک کهنه است؛ برنامک را ببند و دوباره باز کن",
          no_user: "دادهٔ کاربر در initData نیست",
          bad_user_id: "شناسهٔ کاربر در initData معتبر نیست",
        };
        return fail("bad_initdata", why[v.reason || "bad_format"] || "دادهٔ برنامک معتبر نیست", 401);
      }
      const eitaaUser = v.user;
      const rawId = eitaaUser.id;
      const chatId = String(typeof rawId === "number" ? rawId : String(rawId).trim());
      const name = [eitaaUser.first_name, eitaaUser.last_name].filter(Boolean).join(" ").trim() || null;

      // ۱) کاربر با همین هویت ایتا یا حساب شماره‌دارِ متصل به همان شناسه —
      // اگر هر دو بودند و جدا بودند، ادغام در حساب شماره‌دار («یک آدم یک حساب»)
      let user: Record<string, unknown> | null = null;
      const byEitaa = await restSelect(REST, KEY, "app_users", `eitaa_user_id=eq.${chatId}&limit=1`);
      const links = await restSelect(REST, KEY, "eitaa_links", `select=phone&chat_id=eq.${chatId}&limit=1`);
      let byPhone: Record<string, unknown> | null = null;
      if (links.length) {
        const linkPhone = String((links[0] as Record<string, unknown>).phone);
        const rows = await restSelect(REST, KEY, "app_users", `phone=eq.${linkPhone}&limit=1`);
        if (rows.length) byPhone = rows[0] as Record<string, unknown>;
      }
      if (byPhone && byEitaa.length && String((byEitaa[0] as Record<string, unknown>).id) !== String(byPhone.id)) {
        await mergeUsers(REST, KEY, (byEitaa[0] as Record<string, unknown>).id, byPhone.id);
        user = byPhone;
      } else if (byEitaa.length) {
        user = byEitaa[0] as Record<string, unknown>;
      } else if (byPhone) {
        user = byPhone;
      }
      // ۲) کاربر تازهٔ بدون شماره
      if (!user) {
        user = await restInsert(REST, KEY, "app_users", { phone: null, eitaa_user_id: chatId, display_name: name });
      }
      // هویت ایتا روی حساب نهایی ثبت باشد (بعد از ادغام ممکن است خالی باشد)
      if (!user.eitaa_user_id) {
        await restPatch(REST, KEY, "app_users", `id=eq.${user.id}`, { eitaa_user_id: chatId });
        user.eitaa_user_id = chatId;
      }
      if (name && !user.display_name) {
        await restPatch(REST, KEY, "app_users", `id=eq.${user.id}`, { display_name: name });
        user.display_name = name;
      }

      const token = randomToken();
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
      await restInsert(REST, KEY, "sessions", { token, user_id: user.id, expires_at: expiresAt });
      return json({
        ok: true,
        token,
        user: { id: user.id, phone: user.phone, display_name: user.display_name, chat_id: chatId },
      });
    }

    // ─────────────── eitaa_status: اتصال ایتای کاربر ───────────────
    if (action === "eitaa_status") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const links = await restSelect(REST, KEY, "eitaa_links", `select=chat_id&phone=eq.${String(user.phone)}&limit=1`);
      // کاربرِ ساخته‌شده از برنامک، خودش هویت ایتا دارد حتی بدون ردیف در eitaa_links
      const linked = links.length > 0 || user.eitaa_user_id != null;
      const chatId = links.length ? (links[0] as Record<string, unknown>).chat_id : (user.eitaa_user_id ?? null);
      return json({ ok: true, linked, chat_id: chatId });
    }

    // ─────────────── channel_register: ثبت کانال فقط برای واردشده‌ها ───────────────
    // از نسخهٔ ۱۴ تنها مسیر ثبت کانال همین‌جاست (سیاست insert عمومی جدول حذف
    // شد): نشست معتبر لازم است، کد مالکیت سمت سرور ساخته می‌شود و کانال
    // بلافاصله به حساب کاربر (owner_user_id) وصل می‌شود.
    if (action === "channel_register") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "برای ثبت کانال اول وارد حساب کاربری شو", 401);
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const category = typeof body.category === "string" ? body.category.trim() : "";
      const link = typeof body.link === "string" ? body.link.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const avatarChar = typeof body.avatar_char === "string" ? body.avatar_char.trim().slice(0, 2) : "";
      if (name.length < 2 || name.length > 40) return fail("bad_name", "نام کانال باید ۲ تا ۴۰ حرف باشد");
      if (!category) return fail("bad_category", "دسته را انتخاب کن");
      if (!/^https:\/\/.+/.test(link)) return fail("bad_link", "لینک کانال باید با https:// شروع شود");
      if (description.length < 20 || description.length > 200) return fail("bad_description", "توضیح باید ۲۰ تا ۲۰۰ حرف باشد");
      // جلوگیری از ثبت تکراری همان لینک
      const dupe = await restSelect(REST, KEY, "channels", `select=id&link=eq.${encodeURIComponent(link)}&limit=1`);
      if (dupe.length) return fail("duplicate", "این لینک قبلاً ثبت شده است");
      // کد مالکیت یکتا — ساخت سمت سرور (جایگزین ساخت مرورگری)
      let verifyCode = "";
      for (let i = 0; i < 5; i++) {
        const cand = "VTR-" + String(Math.floor(1000 + Math.random() * 9000));
        const taken = await restSelect(REST, KEY, "channels", `select=id&verify_code=eq.${cand}&limit=1`);
        if (!taken.length) { verifyCode = cand; break; }
      }
      if (!verifyCode) return fail("code_fail", "ساخت کد مالکیت ناموفق بود؛ دوباره تلاش کن", 500);
      const row = await restInsert(REST, KEY, "channels", {
        name, category, description, link,
        avatar_char: avatarChar || name.slice(0, 1),
        status: "pending", votes: 0, verify_code: verifyCode,
        owner_user_id: user.id,
      });
      return json({ ok: true, channel: row });
    }

    // ─────────────── update_phone: ثبت/ویرایش شماره در پنل ───────────────
    // برای کاربرانی که بدون شماره وارد شده‌اند (برنامک/شناسه). تا وقتی سرویس
    // پیامک فعال نیست شماره بدون راستی‌آزمایی ثبت می‌شود؛ فقط وقتی اجازه داده
    // می‌شود که هیچ حساب دیگری با آن شماره نباشد. با فعال‌شدن پیامک،
    // راستی‌آزمایی با کد به همین اکشن اضافه خواهد شد.
    if (action === "update_phone") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const phone = normalizePhone(body.phone);
      if (!phone) return fail("bad_phone", "شمارهٔ موبایل معتبر نیست (الگو: 09xxxxxxxxx)");
      const taken = await restSelect(REST, KEY, "app_users", `select=id&phone=eq.${phone}&limit=1`);
      if (taken.length && String((taken[0] as Record<string, unknown>).id) !== String(user.id)) {
        return fail("phone_taken", "این شماره به حساب دیگری وصل است");
      }
      await restPatch(REST, KEY, "app_users", `id=eq.${user.id}`, { phone });
      return json({ ok: true, phone });
    }

    // ─────────────── need_create: ثبت نیاز برای کاربر واردشده (سازنده شناسایی‌شده) ───────────────
    if (action === "need_create") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "برای ثبت نیاز اول وارد حساب کاربری شو", 401);
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const category = typeof body.category === "string" ? body.category.trim() : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const location = typeof body.location === "string" ? body.location.trim() : "";
      const visitor = typeof body.visitor === "string" && body.visitor.length <= 40 ? body.visitor : null;
      if (title.length < 5 || title.length > 80) return fail("bad_title", "عنوان باید ۵ تا ۸۰ حرف باشد");
      if (!category) return fail("bad_category", "دسته را انتخاب کن");
      if (description.length > 300) return fail("bad_description", "توضیح حداکثر ۳۰۰ حرف است");
      if (location.length > 60) return fail("bad_location", "موقعیت حداکثر ۶۰ حرف است");
      // سقف ۳ نیاز در ۲۴ ساعت، این‌بار سمت سرور و بر پایهٔ حساب واقعی
      const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      const mine = await restSelect(REST, KEY, "needs",
        `select=id&creator_user_id=eq.${user.id}&created_at=gte.${encodeURIComponent(since)}`);
      if (mine.length >= 3) return fail("daily_limit", "سهمیهٔ امروزت پر شد. فردا برگرد!", 429);
      const created = await restInsert(REST, KEY, "needs", {
        title,
        description: description || null,
        category,
        location: location || null,
        visitor,
        status: "open",
        creator_user_id: user.id,
      });
      return json({ ok: true, need: created });
    }

    // ─────────────── notif_list: اعلان‌های کاربر (همگانی + شخصی) ───────────────
    if (action === "notif_list") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const notifs = await restSelect(REST, KEY, "notifications",
        `select=id,title,body,kind,created_at&or=(user_id.is.null,user_id.eq.${user.id})&order=created_at.desc&limit=50`);
      const reads = await restSelect(REST, KEY, "notification_reads",
        `select=notification_id&user_id=eq.${user.id}`);
      const readSet = new Set(reads.map((r) => r.notification_id));
      return json({
        ok: true,
        notifications: notifs.map((n) => ({
          id: n.id, title: n.title, body: n.body, kind: n.kind,
          created_at: n.created_at, read: readSet.has(n.id),
        })),
      });
    }

    // ─────────────── notif_read: علامت‌گذاری اعلان‌ها به‌عنوان خوانده‌شده ───────────────
    if (action === "notif_read") {
      const user = await sessionUser(REST, KEY, body.token);
      if (!user) return fail("bad_session", "نشست معتبر نیست؛ دوباره وارد شو", 401);
      const ids = Array.isArray(body.ids)
        ? body.ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)
        : [];
      if (!ids.length) return fail("bad_ids", "شناسهٔ اعلان لازم است");
      // فقط اعلان‌هایی که واقعاً همگانی‌اند یا مال همین کاربرند
      const owned = await restSelect(REST, KEY, "notifications",
        `select=id&id=in.(${ids.join(",")})&or=(user_id.is.null,user_id.eq.${user.id})`);
      if (!owned.length) return json({ ok: true, marked: 0 });
      const resp = await fetch(`${REST}/notification_reads`, {
        method: "POST",
        headers: { ...restHeaders(KEY), Prefer: "resolution=ignore-duplicates,return=minimal" },
        body: JSON.stringify(owned.map((n) => ({ notification_id: n.id, user_id: user.id }))),
      });
      if (!resp.ok) throw new Error(`rest insert notification_reads: ${resp.status} ${await resp.text()}`);
      return json({ ok: true, marked: owned.length });
    }

    return fail("bad_action", "اکشن ناشناخته است");
  } catch (e) {
    console.error("auth-otp خطا:", e);
    return fail("server_error", e instanceof Error ? e.message.slice(0, 220) : "خطای ناشناخته", 500);
  }
});
