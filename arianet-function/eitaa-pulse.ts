// تابع نبض زنده برای اجرای داخل آریانت (منطقه iran-1)
// چون سرورهای آریانت داخل ایران هستند، صفحهٔ ایتا بازدید واقعی را نشان می‌دهد
// و همین تابع می‌تواند views_avg واقعی را در جدول channels بنویسد.
//
// استقرار: در پنل آریانت بخش Functions یک تابع جدید بسازید و این کد را بگذارید.
// متغیرهای محیطی تابع:
//   ARIANET_REST_URL  → مثل https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/rest/v1
//   SERVICE_ROLE_KEY  → کلید service role (فقط سمت سرور، هرگز در فرانت‌اند نیست)
// زمان‌بندی: با Cron خود آریانت هر ۶ ساعت به این تابع درخواست بزند.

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
  const views = [];
  // الگوی ۱: عنصر بازدید (کلاس واقعی ایتا: etme_widget_message_views)
  let re = /etme(?:_widget)?_message_views[^>]*>\s*([^<]+?)\s*</g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const v = toInt(m[1]);
    if (v !== null) views.push(v);
  }
  if (views.length > 0) return views;
  // الگوی ۲: متن «N مشاهده» یا «N بازدید»
  re = /([0-9]+(?:[.,٫][0-9]+)?\s*(?:هزار|میلیون|[KkMm])?)\s*(?:مشاهده|بازدید)/g;
  while ((m = re.exec(html)) !== null) {
    const v = toInt(m[1]);
    if (v !== null) views.push(v);
  }
  return views;
}

Deno.serve(async (req) => {
  const REST = (Deno.env.get("ARIANET_REST_URL") || "").replace(/\/$/, "");
  const KEY = Deno.env.get("SERVICE_ROLE_KEY") || "";
  if (!REST || !KEY) {
    return new Response(JSON.stringify({ ok: false, error: "متغیرهای محیطی تنظیم نشده‌اند" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  const headers = {
    apikey: KEY,
    Authorization: `Bearer ${KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };

  // خواندن کانال‌ها
  const chRes = await fetch(`${REST}/channels?select=id,name,link`, { headers });
  if (!chRes.ok) {
    return new Response(JSON.stringify({ ok: false, error: `خطای خواندن کانال‌ها: ${chRes.status}` }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
  const channels = await chRes.json();

  let updated = 0;
  const details = [];

  for (const ch of channels) {
    const username = extractUsername(ch.link);
    if (!username) continue;

    try {
      const res = await fetch(`https://eitaa.com/${username}`, {
        headers: { "User-Agent": UA, "Accept-Language": "fa,en;q=0.9" },
      });
      if (!res.ok) {
        details.push({ username, error: `HTTP ${res.status}` });
        continue;
      }
      const html = await res.text();
      const views = extractViews(html);
      if (!views.some((v) => v > 1)) {
        details.push({ username, note: "بازدید واقعی خوانده نشد" });
        continue;
      }
      const avg = Math.round(views.reduce((a, b) => a + b, 0) / views.length);
      const patch = await fetch(`${REST}/channels?id=eq.${ch.id}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({ views_avg: avg }),
      });
      if (patch.ok) {
        updated++;
        details.push({ username, views_avg: avg, samples: views.slice(0, 5) });
      } else {
        details.push({ username, error: `PATCH ${patch.status}` });
      }
    } catch (e) {
      details.push({ username, error: String(e) });
    }
  }

  return new Response(JSON.stringify({ ok: true, updated, details }), {
    headers: { "Content-Type": "application/json" },
  });
});
