// ============================================================
//  تابع ادمین ویترینم — برای اجرای داخل آریانت (منطقه iran-1)
//  همهٔ عملیات مدیریتی از همین تابع یک نقطه رد می‌شود تا
//  Service Key هرگز در مرورگر دیده نشود و RLS دست‌نخورده بماند.
//
// ── راهنمای استقرار در پنل آریانت ──
// ۱) Secretها (بخش Functions → Secrets):
//    ADMIN_PASSWORD ← رمز قوی ادمین (کاربر ساخته؛ هرگز در چت/ریپو نوشته نمی‌شود)
//    REST_BASE_URL  ← از قبل برای eitaa-pulse ساخته شده:
//                     https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/rest/v1
// ۲) در تنظیمات Functions، کلید «در دسترس گذاشتن Service Key» روشن باشد
//    (متغیر ARIANET_BAAS_SERVICE_ROLE_KEY خودکار تزریق می‌شود).
// ۳) کل این فایل را در کادر کد تابع admin بچسبانید و Deploy کنید.
// ۴) تست: درخواست بدون رمز باید 401 بدهد؛ با رمز درست، اکشن stats باید JSON بدهد.
//
// ── قواعد امنیتی الزامی (دست نزدنی) ──
// • چک رمز ادمین اولین خط منطق تابع است؛ هیچ اکشنی بدون آن جواب نمی‌گیرد.
// • لیست اکشن‌ها بسته است؛ هیچ اکشن SQL عمومی وجود ندارد و ساخته نمی‌شود.
// • verify_jwt در پنل روشن بماند (هدر Authorization با Anon Key لازم است)
//   ولی سد واقعی همین چک X-Admin-Password است، چون Anon Key عمومی است.
// • حذف کانال و نیاز آبشاری است (رأی/کلیک/پاسخ/گزارش‌های یتیم هم پاک می‌شوند).
//
// ── سهمیه ──
// هر فراخوانی = ۱ invocation از ۵۰۰ تای ماهانه. بودجهٔ پنل: حداکثر ۱۵۰ در ماه
// (نبض ۱۲۰ + برنده ۳۰ + پنل ≤ ۱۵۰ = زیر ۵۰۰). سمت مرورگر کش ۶۰ ثانیه‌ای
// sessionStorage و رفرش دستی دارد؛ هر اکشن همهٔ داده‌های خودش را در یک
// فراخوانی برمی‌گرداند (داخل تابع چند فراخوانی REST موازی انجام می‌شود که
// هیچ‌کدام invocation حساب نمی‌شوند).
// ============================================================

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-admin-password",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// لیست بستهٔ اکشن‌ها — افزودن اکشن جدید فقط با بازبینی امنیتی
const ACTIONS = [
  "stats",
  "listChannels",
  "updateChannel",
  "setChannelStatus",
  "deleteChannel",
  "listNeeds",
  "setNeedStatus",
  "deleteNeed",
  "listReports",
];

const CATEGORIES = ["shopping", "service", "education", "entertainment", "news"];
const CHANNEL_STATUSES = ["pending", "verified", "reported"];
const NEED_STATUSES = ["open", "hidden"];

// تاریخ امروز به وقت تهران (YYYY-MM-DD) برای «برندهٔ امروز»
function tehranDate(): string {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tehran" });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") {
    return json({ ok: false, error: "فقط POST" }, 405);
  }

  const REST = (Deno.env.get("REST_BASE_URL") || "").replace(/\/+$/, "");
  const KEY = Deno.env.get("ARIANET_BAAS_SERVICE_ROLE_KEY") || "";
  const ADMIN_PASSWORD = Deno.env.get("ADMIN_PASSWORD") || "";

  if (!REST || !KEY) {
    return json({ ok: false, error: "REST_BASE_URL یا Service Key تنظیم نشده است" }, 500);
  }

  // ── اولین خط منطق: چک رمز ادمین ──
  if (!ADMIN_PASSWORD) {
    return json({ ok: false, error: "Secret ADMIN_PASSWORD در آریانت تنظیم نشده است" }, 500);
  }
  const pwd = req.headers.get("x-admin-password") || "";
  if (pwd !== ADMIN_PASSWORD) {
    return json({ ok: false, error: "رمز ادمین نادرست است" }, 401);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "بدنهٔ JSON نامعتبر" }, 400);
  }
  const action = String(body.action || "");
  if (!ACTIONS.includes(action)) {
    return json({ ok: false, error: `اکشن ناشناخته: ${action}` }, 400);
  }

  // ── کمک‌تابع‌های REST (داخل تابع؛ هیچ‌کدام invocation حساب نمی‌شوند) ──
  const baseHeaders = {
    apikey: KEY,
    Authorization: `Bearer ${KEY}`,
    "Content-Type": "application/json",
  };

  async function restSelect(table: string, query: string): Promise<unknown[]> {
    const res = await fetch(`${REST}/${table}?${query}`, { headers: baseHeaders });
    if (!res.ok) throw new Error(`خواندن ${table}: HTTP ${res.status}`);
    return res.json();
  }

  async function restCount(table: string, query: string): Promise<number> {
    const res = await fetch(`${REST}/${table}?${query}`, {
      headers: { ...baseHeaders, Prefer: "count=exact", "Range-Unit": "items" },
    });
    if (!res.ok) throw new Error(`شمارش ${table}: HTTP ${res.status}`);
    const range = res.headers.get("content-range") || "";
    const total = range.split("/")[1];
    return total ? parseInt(total, 10) : 0;
  }

  async function restPatch(table: string, query: string, payload: unknown): Promise<void> {
    const res = await fetch(`${REST}/${table}?${query}`, {
      method: "PATCH",
      headers: { ...baseHeaders, Prefer: "return=minimal" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`ویرایش ${table}: HTTP ${res.status}`);
  }

  async function restDelete(table: string, query: string): Promise<void> {
    const res = await fetch(`${REST}/${table}?${query}`, {
      method: "DELETE",
      headers: { ...baseHeaders, Prefer: "return=minimal" },
    });
    if (!res.ok) throw new Error(`حذف از ${table}: HTTP ${res.status}`);
  }

  function toId(value: unknown): number | null {
    const n = parseInt(String(value), 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }

  try {
    switch (action) {
      // ── داشبورد: همهٔ آمارها در یک فراخوانی ──
      case "stats": {
        const today = tehranDate();
        const [channels, votesTotal, clicksTotal, needs, reports, recentVotes, recentClicks] =
          await Promise.all([
            restSelect("channels", "select=id,name,category,status,member_count,votes,created_at&order=id.asc"),
            restCount("votes", "select=*"),
            restCount("clicks", "select=*"),
            restSelect("needs", "select=id,title,category,status,created_at&order=created_at.desc"),
            restSelect("need_reports", "select=need_id"),
            restSelect("votes", "select=channel_id,date,created_at&order=created_at.desc&limit=10"),
            restSelect("clicks", "select=channel_id,visitor,created_at&order=created_at.desc&limit=10"),
          ]);

        const ch = channels as Array<Record<string, unknown>>;
        const byStatus = { pending: 0, verified: 0, reported: 0 };
        const byLeague = { nou: 0, ost: 0, sep: 0, unknown: 0 };
        for (const c of ch) {
          const st = String(c.status || "pending");
          if (st in byStatus) byStatus[st as keyof typeof byStatus]++;
          const m = Number(c.member_count) || 0;
          if (m <= 0) byLeague.unknown++;
          else if (m < 500) byLeague.nou++;
          else if (m < 5000) byLeague.ost++;
          else byLeague.sep++;
        }

        const needRows = needs as Array<Record<string, unknown>>;
        const needsOpen = needRows.filter((n) => n.status === "open").length;
        const needsHidden = needRows.length - needsOpen;

        // گزارش‌ها به ازای هر نیاز؛ ۳ گزارش یا بیشتر یعنی «گزارش‌شده»
        const reportCount = new Map<number, number>();
        for (const r of reports as Array<Record<string, unknown>>) {
          const id = Number(r.need_id);
          reportCount.set(id, (reportCount.get(id) || 0) + 1);
        }
        let reportedNeeds = 0;
        for (const [, cnt] of reportCount) if (cnt >= 3) reportedNeeds++;

        // برندهٔ امروز: بیشترین رأی با تاریخ امروز تهران؛ اگر نبود، پیشتاز کل
        const todayVotes = (recentVotes as Array<Record<string, unknown>>).filter(
          (v) => String(v.date) === today,
        );
        const tally = new Map<number, number>();
        for (const v of todayVotes) {
          const id = Number(v.channel_id);
          tally.set(id, (tally.get(id) || 0) + 1);
        }
        let winnerId: number | null = null;
        let winnerVotes = 0;
        for (const [id, cnt] of tally) {
          if (cnt > winnerVotes) { winnerVotes = cnt; winnerId = id; }
        }
        let winner: Record<string, unknown> | null = null;
        if (winnerId !== null) {
          const w = ch.find((c) => Number(c.id) === winnerId);
          if (w) winner = { id: w.id, name: w.name, votes_today: winnerVotes };
        }
        if (!winner && ch.length) {
          const top = [...ch].sort((a, b) => (Number(b.votes) || 0) - (Number(a.votes) || 0))[0];
          winner = { id: top.id, name: top.name, votes_today: 0, fallback: true };
        }

        // نام کانال برای فعالیت اخیر
        const nameOf = (id: unknown) => {
          const c = ch.find((x) => Number(x.id) === Number(id));
          return c ? String(c.name) : `کانال #${String(id)}`;
        };
        const recent = {
          votes: (recentVotes as Array<Record<string, unknown>>).map((v) => ({
            channel: nameOf(v.channel_id), date: v.date, at: v.created_at,
          })),
          clicks: (recentClicks as Array<Record<string, unknown>>).map((c) => ({
            channel: nameOf(c.channel_id), visitor: c.visitor, at: c.created_at,
          })),
          needs: needRows.slice(0, 10).map((n) => ({
            id: n.id, title: n.title, category: n.category, status: n.status, at: n.created_at,
          })),
        };

        return json({
          ok: true,
          stats: {
            channels_total: ch.length,
            channels_by_status: byStatus,
            channels_by_league: byLeague,
            votes_total: votesTotal,
            clicks_unique: clicksTotal,
            needs_total: needRows.length,
            needs_open: needsOpen,
            needs_hidden: needsHidden,
            reported_needs: reportedNeeds,
            today: today,
            winner: winner,
            recent: recent,
          },
        });
      }

      // ── لیست کامل کانال‌ها ──
      case "listChannels": {
        const rows = await restSelect("channels", "select=*&order=id.asc");
        return json({ ok: true, channels: rows });
      }

      // ── ویرایش کانال (فقط فیلدهای فرستاده‌شده) ──
      case "updateChannel": {
        const id = toId(body.id);
        if (id === null) return json({ ok: false, error: "شناسهٔ کانال نامعتبر" }, 400);
        const payload: Record<string, string> = {};
        if (body.name !== undefined) {
          const name = String(body.name).trim();
          if (!name || name.length > 80) return json({ ok: false, error: "نام نامعتبر" }, 400);
          payload.name = name;
        }
        if (body.description !== undefined) {
          const d = String(body.description).trim();
          if (d.length > 500) return json({ ok: false, error: "توضیح بیش از حد بلند است" }, 400);
          payload.description = d;
        }
        if (body.category !== undefined) {
          const cat = String(body.category);
          if (!CATEGORIES.includes(cat)) return json({ ok: false, error: "دستهٔ نامعتبر" }, 400);
          payload.category = cat;
        }
        if (body.link !== undefined) {
          const link = String(body.link).trim();
          if (!/eitaa\.com\/[^/?#]+/.test(link)) {
            return json({ ok: false, error: "لینک باید آدرس معتبر eitaa.com باشد" }, 400);
          }
          payload.link = link;
        }
        if (!Object.keys(payload).length) {
          return json({ ok: false, error: "هیچ فیلدی برای ویرایش فرستاده نشده" }, 400);
        }
        await restPatch("channels", `id=eq.${id}`, payload);
        return json({ ok: true });
      }

      // ── تغییر وضعیت کانال (تأیید مالکیت دستی هم با همین است) ──
      case "setChannelStatus": {
        const id = toId(body.id);
        const status = String(body.status || "");
        if (id === null || !CHANNEL_STATUSES.includes(status)) {
          return json({ ok: false, error: "شناسه یا وضعیت نامعتبر" }, 400);
        }
        await restPatch("channels", `id=eq.${id}`, { status });
        return json({ ok: true });
      }

      // ── حذف آبشاری کانال: رأی، کلیک و پاسخ‌هایش هم پاک می‌شوند ──
      case "deleteChannel": {
        const id = toId(body.id);
        if (id === null) return json({ ok: false, error: "شناسهٔ کانال نامعتبر" }, 400);
        await restDelete("votes", `channel_id=eq.${id}`);
        await restDelete("clicks", `channel_id=eq.${id}`);
        await restDelete("need_answers", `channel_id=eq.${id}`);
        await restDelete("channels", `id=eq.${id}`);
        return json({ ok: true });
      }

      // ── لیست نیازها با شمارش پاسخ و گزارش هر نیاز ──
      case "listNeeds": {
        const [needs, reports, answers] = await Promise.all([
          restSelect("needs", "select=*&order=created_at.desc"),
          restSelect("need_reports", "select=need_id"),
          restSelect("need_answers", "select=need_id"),
        ]);
        const repCount = new Map<number, number>();
        for (const r of reports as Array<Record<string, unknown>>) {
          const id = Number(r.need_id);
          repCount.set(id, (repCount.get(id) || 0) + 1);
        }
        const ansCount = new Map<number, number>();
        for (const a of answers as Array<Record<string, unknown>>) {
          const id = Number(a.need_id);
          ansCount.set(id, (ansCount.get(id) || 0) + 1);
        }
        const rows = (needs as Array<Record<string, unknown>>).map((n) => ({
          ...n,
          reports: repCount.get(Number(n.id)) || 0,
          answers: ansCount.get(Number(n.id)) || 0,
        }));
        return json({ ok: true, needs: rows });
      }

      // ── پنهان/نمایش نیاز ──
      case "setNeedStatus": {
        const id = toId(body.id);
        const status = String(body.status || "");
        if (id === null || !NEED_STATUSES.includes(status)) {
          return json({ ok: false, error: "شناسه یا وضعیت نامعتبر" }, 400);
        }
        await restPatch("needs", `id=eq.${id}`, { status });
        return json({ ok: true });
      }

      // ── حذف آبشاری نیاز: پاسخ‌ها و گزارش‌هایش هم پاک می‌شوند ──
      case "deleteNeed": {
        const id = toId(body.id);
        if (id === null) return json({ ok: false, error: "شناسهٔ نیاز نامعتبر" }, 400);
        await restDelete("need_answers", `need_id=eq.${id}`);
        await restDelete("need_reports", `need_id=eq.${id}`);
        await restDelete("needs", `id=eq.${id}`);
        return json({ ok: true });
      }

      // ── گزارش‌های نیازها: هر نیاز با تعداد گزارشش ──
      case "listReports": {
        const [reports, needs] = await Promise.all([
          restSelect("need_reports", "select=need_id,visitor,created_at&order=created_at.desc"),
          restSelect("needs", "select=id,title,status"),
        ]);
        const grouped = new Map<number, { count: number; last: string; visitors: string[] }>();
        for (const r of reports as Array<Record<string, unknown>>) {
          const id = Number(r.need_id);
          const g = grouped.get(id) || { count: 0, last: "", visitors: [] };
          g.count++;
          if (!g.last || String(r.created_at) > g.last) g.last = String(r.created_at);
          if (g.visitors.length < 5) g.visitors.push(String(r.visitor));
          grouped.set(id, g);
        }
        const needTitle = new Map<number, Record<string, unknown>>();
        for (const n of needs as Array<Record<string, unknown>>) {
          needTitle.set(Number(n.id), n);
        }
        const rows = [...grouped.entries()]
          .map(([needId, g]) => ({
            need_id: needId,
            title: needTitle.get(needId)?.title || `نیاز #${needId}`,
            need_status: needTitle.get(needId)?.status || null,
            count: g.count,
            last_report: g.last,
            visitors: g.visitors,
          }))
          .sort((a, b) => b.count - a.count);
        return json({ ok: true, reports: rows });
      }

      default:
        return json({ ok: false, error: "اکشن ناشناخته" }, 400);
    }
  } catch (e) {
    console.error("خطای اکشن", action, e);
    return json({ ok: false, error: `خطای اجرا: ${String(e)}` }, 500);
  }
});
