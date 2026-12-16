// تابع نبض زنده ایتا — برای اجرای داخل آریانت (منطقه iran-1)
// سرورهای آریانت داخل ایران هستند، پس صفحهٔ eitaa.com بازدید واقعی را نشان می‌دهد
// و همین تابع views_avg واقعی را مستقیم در جدول channels می‌نویسد.
//
// ── راهنمای استقرار در پنل آریانت ──
// ۱) در تنظیمات Functions، کلید «در دسترس گذاشتن Service Key» را روشن کنید؛
//    با این کار متغیر ARIANET_BAAS_SERVICE_ROLE_KEY خودکار به تابع تزریق می‌شود.
// ۲) در بخش Secrets یک Secret با نام REST_BASE_URL بسازید و مقدارش را بگذارید:
//    https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/rest/v1
//    (نام نباید با ARIANET_ شروع شود؛ این نام رزرو شده است.)
// ۳) روی «Function جدید» بزنید و کل این فایل را در کادر کد بچسبانید و Deploy کنید.
// ۴) یک بار دستی اجرا کنید؛ پاسخ JSON باید برای هر کانال views_avg واقعی نشان دهد.
// ۵) زمان‌بندی: یا Cron خود آریانت، یا گردش‌کار «فراخوانی نبض زنده در آریانت» در گیت‌هاب.
//
// Secret اختیاری EITAA_COOKIE: اگر صفحهٔ عمومی eitaa.com فقط برای کاربر واردشده بازدید
// واقعی نشان دهد، کوکی نشست را در این Secret بگذارید تا تابع با آن صفحه را بگیرد.
// بدون این Secret، تابع ناشناس کار می‌کند (رفتار فعلی).
//
// سهمیهٔ رایگان آریانت: ۵۰۰ اجرا در ماه (اجرای هر ۶ ساعت = ۱۲۰ اجرا)، ۶۰ ثانیه و ۱۲۸MB در هر اجرا.
// توجه: هر بار فراخوانی ?username=... (فرم هوشمند ثبت) هم یکی از ۵۰۰ اجرا را مصرف می‌کند.

const UA = "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫،";
const EN_DIGITS = "01234567890123456789..";

function toInt(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Math.round(value);
  let s = String(value);
  // تبدیل ارقام فارسی/عربی به لاتین
  s = [...s].map((ch) => {
    const i = FA_DIGITS.indexOf(ch);
    return i === -1 ? ch : EN_DIGITS[i];
  }).join("").trim();
  const m = s.match(/([0-9]+(?:\.[0-9]+)?)\s*(هزار|میلیون|[KkMm])?/);
  if (!m) return null;
  let num = parseFloat(m[1]);
  const suffix = m[2] || "";
  if (suffix === "هزار" || suffix === "K" || suffix === "k") num *= 1000;
  else if (suffix === "میلیون" || suffix === "M" || suffix === "m") num *= 1000000;
  return Math.round(num);
}

function extractUsername(link) {
  if (!link) return "";
  const m = String(link).match(/eitaa\.com\/([^/?#]+)/);
  if (!m) return "";
  const username = m[1].replace(/^@/, "");
  if (["", "joinchat", "s"].includes(username.toLowerCase())) return "";
  return username;
}

function extractViews(html) {
  const raw = [];
  let m;
  // الگوی ۱: متن داخل عنصر بازدید (کلاس واقعی ایتا: etme_widget_message_views)
  let re = /class="[^"]*(?:etme|tgme)_widget_message_views[^"]*"[^>]*>([^<]*)</g;
  while ((m = re.exec(html)) !== null) raw.push(m[1]);
  // الگوی ۲: متن «N مشاهده» یا «N بازدید»
  if (raw.length === 0) {
    re = /([۰-۹0-9]+(?:[.,٫][۰-۹0-9]+)?\s*(?:هزار|میلیون|[KkMm])?)\s*(?:مشاهده|بازدید)/g;
    while ((m = re.exec(html)) !== null) raw.push(m[1]);
  }
  // الگوی ۳: ویژگی data-views (فقط وقتی مقدارش عدد ساده باشد)
  if (raw.length === 0) {
    re = /data-views="([^"]+)"/g;
    while ((m = re.exec(html)) !== null) raw.push(m[1]);
  }
  const nums = raw.map(toInt).filter((v) => v !== null);
  console.log(`خام: ${JSON.stringify(raw.slice(0, 10))} → اعداد: ${JSON.stringify(nums.slice(0, 10))}`);
  return nums;
}

// اگر بازدید واقعی خوانده نشد، تکه‌ای از HTML واقعی را در لاگ می‌گذاریم
// تا ساختار دقیق صفحه از داخل ایران دیده شود.
function debugSnippet(html) {
  let i = html.indexOf("widget_message_views");
  if (i === -1) i = html.indexOf("مشاهده");
  if (i === -1) i = 0;
  return html.slice(Math.max(0, i - 150), i + 350).replace(/\s+/g, " ");
}

async function fetchWithTimeout(url, options = {}, ms = 20000) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(ms) });
}

// ── حالت پرس‌وجو (برای فرم هوشمند ثبت کانال) ──
// فراخوانی با ?username=<نام کاربری> → فقط اطلاعات عمومی کانال را JSON برمی‌گرداند
// و هیچ چیزی در دیتابیس نمی‌نویسد. رفتار زمان‌بندی‌شده (بدون پارامتر) دست‌نخورده می‌ماند.
const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
};

function metaContent(html: string, prop: string): string {
  let m = html.match(
    new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i"),
  );
  if (m) return m[1];
  m = html.match(
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, "i"),
  );
  return m ? m[1] : "";
}

function extractMemberCount(html: string): number | null {
  const raw: string[] = [];
  let m;
  const re = /([۰-۹0-9][۰-۹0-9.,٫\s]*(?:هزار|میلیون|[KkMm])?)\s*(?:عضو|members?|subscribers?)/gi;
  while ((m = re.exec(html)) !== null) raw.push(m[1]);
  const nums = raw.map(toInt).filter((v) => v !== null && v > 0);
  return nums.length ? Math.max(...nums) : null;
}

async function lookupChannel(username: string): Promise<Response> {
  try {
    const res = await fetchWithTimeout(`https://eitaa.com/${username}`, {
      headers: { "User-Agent": UA, "Accept-Language": "fa,en;q=0.9" },
    });
    if (!res.ok) {
      return new Response(JSON.stringify({
        ok: false,
        error: `کانال در ایتا پیدا نشد (HTTP ${res.status})`,
      }), { status: 404, headers: CORS_HEADERS });
    }
    const html = await res.text();
    let name = metaContent(html, "og:title") || html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || "";
    // پیشوند/پسوند عمومی «ایتا -» را از نام کانال حذف کن
    name = name
      .replace(/^\s*(?:ایتا|Eitaa)\s*[-–—|:]\s*/i, "")
      .replace(/\s*[-–—|:]\s*(?:ایتا|Eitaa)\s*$/i, "")
      .trim();
    const rawDesc = metaContent(html, "og:description") || "";
    // توضیح عمومی خودِ سایت ایتا بیوگرافی کانال نیست؛ آن را برنگردان
    const GENERIC_DESC = /^(?:پیام\s*رسان.*ایتا.*|Eitaa|ایتا|eitaa\.com)$/i;
    const description =
      rawDesc.trim().length >= 10 && !GENERIC_DESC.test(rawDesc.trim()) ? rawDesc : null;
    const avatar = metaContent(html, "og:image");
    const memberCount = extractMemberCount(html);
    return new Response(JSON.stringify({
      ok: true,
      username,
      name: name || null,
      description: description || null,
      avatar_url: avatar || null,
      member_count: memberCount,
      note: memberCount === null ? "تعداد عضو در صفحهٔ عمومی پیدا نشد؛ نبض زنده بعداً پرش می‌کند" : undefined,
    }), { headers: CORS_HEADERS });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), {
      status: 502, headers: CORS_HEADERS,
    });
  }
}

// حالت نوسازی: ?refresh=<username> → بلافاصله بعد از ثبت کانال، member_count را از
// صفحهٔ عمومی می‌خواند و در دیتابیس می‌نویسد (نبض زندهٔ هر ۶ ساعت بقیهٔ فیلدها را پر می‌کند)
async function refreshChannel(username: string, REST: string, KEY: string): Promise<Response> {
  try {
    const res = await fetchWithTimeout(`https://eitaa.com/${username}`, {
      headers: { "User-Agent": UA, "Accept-Language": "fa,en;q=0.9" },
    });
    if (!res.ok) {
      return new Response(JSON.stringify({ ok: false, error: `HTTP ${res.status}` }), {
        status: 404, headers: CORS_HEADERS,
      });
    }
    const html = await res.text();
    const memberCount = extractMemberCount(html);
    if (memberCount === null) {
      return new Response(JSON.stringify({
        ok: true,
        updated: false,
        note: "تعداد عضو در صفحهٔ عمومی نبود؛ نبض زندهٔ هر ۶ ساعت پرش می‌کند",
      }), { headers: CORS_HEADERS });
    }
    const patch = await fetchWithTimeout(
      `${REST}/channels?link=ilike.*${encodeURIComponent(username)}*`,
      {
        method: "PATCH",
        headers: {
          apikey: KEY,
          Authorization: `Bearer ${KEY}`,
          "Content-Type": "application/json",
          Prefer: "return=representation",
        },
        body: JSON.stringify({ member_count: memberCount }),
      },
    );
    return new Response(
      JSON.stringify({ ok: patch.ok, updated: patch.ok, member_count: memberCount }),
      { status: patch.ok ? 200 : 502, headers: CORS_HEADERS },
    );
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), {
      status: 502, headers: CORS_HEADERS,
    });
  }
}

Deno.serve(async (req) => {
  // پیش‌فراخوانی CORS برای مرورگر
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
      },
    });
  }

  // حالت پرس‌وجو: ?username=... → فقط خواندن اطلاعات عمومی، بدون نوشتن در دیتابیس
  const lookupUser = (new URL(req.url).searchParams.get("username") || "")
    .replace(/^@/, "").trim();
  if (lookupUser) return lookupChannel(lookupUser);

  // حالت نوسازی: بلافاصله بعد از ثبت کانال از فرانت‌اند صدا زده می‌شود
  const refreshUser = (new URL(req.url).searchParams.get("refresh") || "")
    .replace(/^@/, "").trim();
  if (refreshUser) {
    const REST = (Deno.env.get("REST_BASE_URL") || "").replace(/\/+$/, "");
    const KEY = Deno.env.get("ARIANET_BAAS_SERVICE_ROLE_KEY") || "";
    return refreshChannel(refreshUser, REST, KEY);
  }

  const REST = (Deno.env.get("REST_BASE_URL") || "").replace(/\/+$/, "");
  const KEY = Deno.env.get("ARIANET_BAAS_SERVICE_ROLE_KEY") || "";
  const COOKIE = (Deno.env.get("EITAA_COOKIE") || "").trim();
  if (!REST || !KEY) {
    return new Response(JSON.stringify({
      ok: false,
      error: "متغیرهای محیطی تنظیم نشده‌اند (REST_BASE_URL یا Service Key)",
    }), { status: 500, headers: { "Content-Type": "application/json" } });
  }

  const headers = {
    apikey: KEY,
    Authorization: `Bearer ${KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };

  // خواندن کانال‌ها
  let channels;
  try {
    const chRes = await fetchWithTimeout(`${REST}/channels?select=id,name,link`, { headers });
    if (!chRes.ok) throw new Error(`خطای خواندن کانال‌ها: HTTP ${chRes.status}`);
    channels = await chRes.json();
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), {
      status: 500, headers: { "Content-Type": "application/json" },
    });
  }

  let updated = 0;
  const details = [];

  for (const ch of channels) {
    const username = extractUsername(ch.link);
    if (!username) {
      details.push({ id: ch.id, name: ch.name, skipped: "نام کاربری معتبر ایتا ندارد" });
      continue;
    }

    try {
      const res = await fetchWithTimeout(`https://eitaa.com/${username}`, {
        headers: {
          "User-Agent": UA,
          "Accept-Language": "fa,en;q=0.9",
          ...(COOKIE ? { Cookie: COOKIE, Referer: "https://eitaa.com/" } : {}),
        },
      });
      console.log(`[${username}] حالت دریافت: ${COOKIE ? "با کوکی نشست" : "ناشناس"}`);
      if (!res.ok) {
        details.push({ id: ch.id, username, error: `HTTP ${res.status}` });
        continue;
      }
      const html = await res.text();
      const views = extractViews(html);
      const real = views.filter((v) => v > 1);

      if (real.length === 0) {
        console.log(`[${username}] بازدید واقعی خوانده نشد؛ تکه HTML: ${debugSnippet(html)}`);
        details.push({ id: ch.id, username, note: "بازدید واقعی خوانده نشد" });
        continue;
      }

      const avg = Math.round(real.reduce((a, b) => a + b, 0) / real.length);
      const patch = await fetchWithTimeout(`${REST}/channels?id=eq.${ch.id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ views_avg: avg }),
      }, 15000);
      if (patch.ok) {
        updated++;
        details.push({ id: ch.id, username, views_avg: avg, samples: real.slice(0, 5) });
        console.log(`[${username}] ✅ views_avg = ${avg}`);
      } else {
        details.push({ id: ch.id, username, error: `PATCH ${patch.status}` });
      }
    } catch (e) {
      details.push({ id: ch.id, username, error: String(e) });
    }

    // مکث کوتاه بین کانال‌ها تا در سقف ۶۰ ثانیه‌ای اجرا جا نشویم
    await new Promise((r) => setTimeout(r, 800));
  }

  return new Response(JSON.stringify({ ok: true, updated, details }, null, 2), {
    headers: { "Content-Type": "application/json" },
  });
});
