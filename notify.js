/* ویترینم — زنگولهٔ اعلان (۱۹ آذر ۱۴۰۵)
 * در هدر همهٔ صفحات سوار می‌شود: دکمهٔ زنگوله + نشان نخوانده + ورقهٔ اعلان‌ها.
 * اعلان همگانی: مستقیم از REST (رایگان). کاربر واردشده: اکشن notif_list تابع auth-otp.
 * خوانده‌شدن: کاربر → اکشن notif_read؛ ناشناس → localStorage.
 */
(function () {
  "use strict";
  var cfg = window.APP_CONFIG || {};
  if (!cfg.API_URL || !cfg.ANON_KEY) return;

  var FA = "۰۱۲۳۴۵۶۷۸۹";
  function fa(n) { return String(n).replace(/[0-9]/g, function (d) { return FA[+d]; }); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function getSession() {
    // نشست از VitrinAuth (صفحات با auth.js) یا مستقیم از localStorage —
    // زنگوله در همهٔ صفحات کاربر واردشده را بشناسد، نه فقط profile/register.
    try {
      if (window.VitrinAuth && window.VitrinAuth.current) {
        var s = window.VitrinAuth.current();
        if (s && s.token) return s;
      }
      var raw = localStorage.getItem("vtr_session");
      if (!raw) return null;
      var sess = JSON.parse(raw);
      return (sess && sess.token && sess.user && sess.user.id) ? sess : null;
    } catch (e) { return null; }
  }
  function lsGet(k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  var SEEN_KEY = "vtr_notif_seen";       // ناشناس: شناسه‌های دیده‌شده
  var CACHE_MS = 10 * 60 * 1000;
  // کش notif_list (۱۰ دقیقه) — کلید به‌ازای حساب است تا سوییچ حساب، کشِ
  // حساب قبلی را نشان ندهد. v2: بعد از فیکس FN_AUTH.
  function cacheKey() {
    var s = getSession();
    return (s && s.user && s.user.id) ? "vtr_notif_cache_v2_u" + s.user.id : "vtr_notif_cache_v2_anon";
  }

  function callFn(action, body) {
    return fetch(cfg.AUTH_FUNCTION_URL, {
      method: "POST",
      headers: { "apikey": cfg.ANON_KEY, "Authorization": "Bearer " + cfg.ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ action: action }, body || {}))
    }).then(function (r) { return r.json(); });
  }
  function restPublic() {
    return fetch(cfg.API_URL + "/notifications?select=id,title,body,kind,created_at&user_id=is.null&order=created_at.desc&limit=50", {
      headers: { "apikey": cfg.ANON_KEY, "Authorization": "Bearer " + cfg.ANON_KEY }
    }).then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; });
  }

  function seenIds() { return lsGet(SEEN_KEY, []); }
  function markSeenLocal(ids) {
    var s = seenIds();
    ids.forEach(function (i) { if (s.indexOf(i) < 0) s.push(i); });
    if (s.length > 500) s = s.slice(-500);
    lsSet(SEEN_KEY, s);
  }

  function timeAgo(iso) {
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return "";
    var m = Math.floor((Date.now() - t) / 60000);
    if (m < 1) return "الان";
    if (m < 60) return fa(m) + " دقیقه پیش";
    var h = Math.floor(m / 60);
    if (h < 24) return fa(h) + " ساعت پیش";
    var d = Math.floor(h / 24);
    if (d === 1) return "دیروز";
    if (d < 30) return fa(d) + " روز پیش";
    try {
      return new Intl.DateTimeFormat("fa-IR", { day: "numeric", month: "long" }).format(new Date(iso));
    } catch (e) { return ""; }
  }

  function fetchList(fresh) {
    var s = getSession();
    if (s && s.token) {
      var c = lsGet(cacheKey(), null);
      // کش: اگر اعلان خوانده‌نشده دارد ۱۰ دقیقه، وگرنه فقط ۲ دقیقه — تا
      // اعلان تازه بی‌صدا نماند و نشان زنگوله تا ۲ دقیقه تازه شود.
      var ttl = (c && c.ttl) || CACHE_MS;
      if (!fresh && c && Date.now() - c.at < ttl && Array.isArray(c.items)) {
        return Promise.resolve({ items: c.items, authed: true });
      }
      return callFn("notif_list", { token: s.token }).then(function (j) {
        if (j && j.ok && Array.isArray(j.notifications)) {
          var unread = 0;
          j.notifications.forEach(function (n) { if (!n.read) unread++; });
          lsSet(cacheKey(), {
            at: Date.now(),
            items: j.notifications,
            ttl: unread > 0 ? CACHE_MS : 2 * 60 * 1000,
          });
          return { items: j.notifications, authed: true };
        }
        return { items: [], authed: true };
      }).catch(function () { return { items: [], authed: true }; });
    }
    return restPublic().then(function (rows) {
      var seen = {};
      seenIds().forEach(function (i) { seen[i] = true; });
      rows = (rows || []).map(function (n) { return Object.assign({}, n, { read: !!seen[n.id] }); });
      return { items: rows, authed: false };
    });
  }

  function unreadCount(items) {
    var n = 0;
    (items || []).forEach(function (x) { if (!x.read) n++; });
    return n;
  }

  /* ---------- ظاهر ---------- */
  var CSS = ""
    + ".vtr-bell{flex:0 0 auto;width:38px;height:38px;"
    + "border:1px solid var(--border,#e5e7eb);border-radius:5px;background:var(--card,#fff);display:flex;"
    + "align-items:center;justify-content:center;cursor:pointer;color:var(--ink,#111);padding:0;"
    + "position:relative}"
    + ".vtr-bell svg{width:20px;height:20px;pointer-events:none}"
    + ".vtr-bell-badge{position:absolute;top:-6px;left:-6px;min-width:17px;height:17px;border-radius:9px;"
    + "background:var(--danger,#e11d48);color:#fff;font-size:11px;font-weight:700;line-height:17px;"
    + "text-align:center;padding:0 4px;font-family:inherit;pointer-events:none}"
    + ".vtr-sheet-bg{position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:90;opacity:0;"
    + "pointer-events:none;transition:opacity .2s}"
    + ".vtr-sheet-bg.on{opacity:1;pointer-events:auto}"
    + ".vtr-sheet{position:fixed;left:0;right:0;bottom:0;z-index:91;background:var(--card,#fff);"
    + "border-radius:5px 5px 0 0;max-height:78vh;display:flex;flex-direction:column;"
    + "transform:translateY(100%);transition:transform .25s ease;font-family:inherit;pointer-events:none}"
    + ".vtr-sheet.on{transform:translateY(0);pointer-events:auto}"
    + ".vtr-sheet-head{display:flex;align-items:center;justify-content:space-between;"
    + "padding:14px 16px;border-bottom:1px solid var(--line,#e5e7eb)}"
    + ".vtr-sheet-head b{font-size:15px}"
    + ".vtr-sheet-close{background:none;border:none;font-size:20px;cursor:pointer;color:var(--ink-soft,#666);padding:4px 8px}"
    + ".vtr-sheet-list{overflow-y:auto;padding:8px 12px 20px}"
    + ".vtr-notif{padding:12px;border-radius:5px;margin-bottom:8px;background:var(--surface,#f7f7f8);position:relative}"
    + ".vtr-notif.unread{background:var(--surface-2,#eef4ff)}"
    + ".vtr-notif .nt{font-size:14px;font-weight:700;margin-bottom:3px}"
    + ".vtr-notif .nb{font-size:13px;color:var(--ink-soft,#555);line-height:1.9}"
    + ".vtr-notif .nd{font-size:11px;color:var(--ink-soft,#999);margin-top:5px}"
    + ".vtr-notif .dot{position:absolute;top:12px;left:12px;width:8px;height:8px;border-radius:50%;background:var(--danger,#e11d48)}"
    + ".vtr-empty{text-align:center;color:var(--ink-soft,#888);font-size:13px;padding:28px 0}";

  var BELL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>';

  var btn, badge, bg, sheet, listEl, open = false, currentItems = [], currentAuthed = false;

  function build() {
    var st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);

    btn = document.createElement("button");
    btn.className = "vtr-bell";
    btn.type = "button";
    btn.setAttribute("aria-label", "اعلان‌ها");
    btn.innerHTML = BELL_SVG + '<span class="vtr-bell-badge" style="display:none"></span>';
    badge = btn.querySelector(".vtr-bell-badge");
    btn.addEventListener("click", function () { open ? closeSheet() : showSheet(); });

    bg = document.createElement("div");
    bg.className = "vtr-sheet-bg";
    bg.addEventListener("click", closeSheet);

    sheet = document.createElement("div");
    sheet.className = "vtr-sheet";
    sheet.setAttribute("role", "dialog");
    sheet.innerHTML = '<div class="vtr-sheet-head"><b>اعلان‌ها</b>'
      + '<button type="button" class="vtr-sheet-close" aria-label="بستن">✕</button></div>'
      + '<div class="vtr-sheet-list"></div>';
    listEl = sheet.querySelector(".vtr-sheet-list");
    sheet.querySelector(".vtr-sheet-close").addEventListener("click", closeSheet);

    document.body.appendChild(bg);
    document.body.appendChild(sheet);
  }

  function mount() {
    // زنگوله عضو ردیف هدر است (کنار عنوان، سمت چپ)؛ نه روی جستجو
    var host = document.querySelector(".header-row")
      || document.querySelector(".needs-head")
      || (document.querySelector(".app-header") || document.querySelector("header"));
    if (!host) return false;
    build();
    host.appendChild(btn);
    refreshBadge();
    return true;
  }

  function renderList(items) {
    if (!items.length) {
      listEl.innerHTML = '<div class="vtr-empty">اعلانی نیست؛ همه‌چیز آرام است.</div>';
      return;
    }
    listEl.innerHTML = items.map(function (n) {
      return '<div class="vtr-notif' + (n.read ? "" : " unread") + '">'
        + (n.read ? "" : '<span class="dot"></span>')
        + '<div class="nt">' + esc(n.title) + "</div>"
        + (n.body ? '<div class="nb">' + esc(n.body) + "</div>" : "")
        + '<div class="nd">' + esc(timeAgo(n.created_at)) + "</div></div>";
    }).join("");
  }

  function showSheet() {
    open = true;
    bg.classList.add("on");
    sheet.classList.add("on");
    listEl.innerHTML = '<div class="vtr-empty">در حال بارگیری…</div>';
    fetchList(true).then(function (r) {
      currentItems = r.items; currentAuthed = r.authed;
      renderList(currentItems);
      var un = unreadCount(currentItems);
      if (un > 0) {
        var ids = currentItems.filter(function (x) { return !x.read; }).map(function (x) { return x.id; });
        if (currentAuthed) {
          callFn("notif_read", { token: (getSession() || {}).token, ids: ids }).catch(function () {});
        } else {
          markSeenLocal(ids);
        }
        currentItems.forEach(function (x) { x.read = true; });
        setBadge(0);
        lsSet(cacheKey(), { at: Date.now(), items: currentItems });
      }
    });
  }

  function closeSheet() {
    open = false;
    bg.classList.remove("on");
    sheet.classList.remove("on");
  }

  function setBadge(n) {
    if (!badge) return;
    if (n > 0) { badge.textContent = fa(n > 9 ? "۹+" : n); badge.style.display = "block"; }
    else badge.style.display = "none";
  }

  function refreshBadge() {
    fetchList(false).then(function (r) { setBadge(unreadCount(r.items)); });
  }

  function start() {
    if (!mount()) {
      // هدر ممکن است بعد از اسکریپت‌های دیگر ساخته شود
      var tries = 0;
      var iv = setInterval(function () {
        if (mount() || ++tries > 20) clearInterval(iv);
      }, 250);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  // وقتی کاربر وارد/خارج شد، نشان تازه شود
  window.addEventListener("vtr:auth", refreshBadge);
  // برگشت به صفحه از حافظهٔ مرورگر (bfcache): صفحه ریلود نمی‌شود، پس نشان
  // دستی تازه شود (کشِ کوتاهِ «۰ خوانده‌نشده» جلوی سهمیه‌خوری را می‌گیرد)
  window.addEventListener("pageshow", function (e) {
    if (e.persisted) refreshBadge();
  });
})();
