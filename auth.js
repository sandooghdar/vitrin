// احراز هویت ویترینم — ورود با شماره تلفن (سمت مرورگر)
// توکن نشست در localStorage نگه داشته می‌شود و همهٔ تماس‌ها از تابع auth-otp می‌گذرد.
(function () {
  const cfg = window.APP_CONFIG;
  const LS = 'vtr_session';
  const URL = cfg.AUTH_FUNCTION_URL;

  function baseHeaders() {
    return {
      apikey: cfg.ANON_KEY,
      Authorization: `Bearer ${cfg.ANON_KEY}`,
      'Content-Type': 'application/json',
    };
  }

  async function call(action, payload = {}) {
    const res = await fetch(URL, {
      method: 'POST',
      headers: baseHeaders(),
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || `خطا ${res.status}`);
      err.code = data.code || '';
      throw err;
    }
    return data;
  }

  function save(sess) {
    try { localStorage.setItem(LS, JSON.stringify(sess)); } catch {}
  }

  function load() {
    try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch { return null; }
  }

  // شماره تلفن: ارقام فارسی/عربی → لاتین، +98/۰۰۹۸ → 0 (پیش‌چک سمت مرورگر؛
  // سد واقعی در تابع است)
  function normalizePhone(raw) {
    const fa = '۰۱۲۳۴۵۶۷۸۹', ar = '٠١٢٣٤٥٦٧٨٩';
    let s = [...String(raw || '').trim()].map((ch) => {
      const i = fa.indexOf(ch), j = ar.indexOf(ch);
      return i >= 0 ? String(i) : j >= 0 ? String(j) : ch;
    }).join('').replace(/[\s-]/g, '');
    if (s.startsWith('+98')) s = '0' + s.slice(3);
    else if (s.startsWith('0098')) s = '0' + s.slice(4);
    else if (s.startsWith('98') && s.length === 12) s = '0' + s.slice(2);
    return /^09\d{9}$/.test(s) ? s : null;
  }

  async function request(phone) {
    const p = normalizePhone(phone);
    if (!p) { const e = new Error('شمارهٔ موبایل معتبر نیست (الگو: 09xxxxxxxxx)'); e.code = 'bad_phone'; throw e; }
    return call('request', { phone: p });
  }

  async function verify(phone, code) {
    const p = normalizePhone(phone);
    if (!p) { const e = new Error('شمارهٔ موبایل معتبر نیست'); e.code = 'bad_phone'; throw e; }
    const r = await call('verify', { phone: p, code: String(code || '').replace(/\D/g, '') });
    save({ token: r.token, user: r.user });
    return r;
  }

  // ورود با شناسهٔ عددی ایتا (بدون شماره): فقط برای حساب‌هایی که اتصال ایتا دارند؛
  // کد ورود مستقیم در ایتا می‌آید.
  async function requestByChat(chatId) {
    const c = String(chatId || '').trim();
    if (!/^\d{4,20}$/.test(c)) { const e = new Error('آیدی عددی ایتا معتبر نیست'); e.code = 'bad_chat_id'; throw e; }
    return call('request', { chat_id: c });
  }
  async function verifyByChat(chatId, code) {
    const c = String(chatId || '').trim();
    if (!/^\d{4,20}$/.test(c)) { const e = new Error('آیدی عددی ایتا معتبر نیست'); e.code = 'bad_chat_id'; throw e; }
    const r = await call('verify', { chat_id: c, code: String(code || '').replace(/\D/g, '') });
    save({ token: r.token, user: r.user });
    return r;
  }

  // ورود داخل برنامک ایتا: initData امضاشدهٔ ایتا؛ بدون شماره و بدون پیامک.
  // فقط وقتی کار می‌کند که صفحه داخل ایتا باز شده باشد.
  async function loginWithInitData(initData) {
    const r = await call('eitaa_initdata_login', { init_data: String(initData || '') });
    save({ token: r.token, user: r.user });
    return r;
  }

  async function me() {
    const s = load();
    if (!s) return null;
    try {
      return await call('me', { token: s.token });
    } catch (e) {
      if (e.code === 'bad_session') logout();
      throw e;
    }
  }

  async function claim(channelId, verifyCode) {
    const s = load();
    if (!s) { const e = new Error('اول وارد شو'); e.code = 'bad_session'; throw e; }
    return call('claim', { token: s.token, channel_id: channelId, verify_code: verifyCode });
  }

  function logout() {
    try { localStorage.removeItem(LS); } catch {}
  }

  function current() { return load(); }

  // اتصال ایتا: کد اتصال به گفتگوی ایتای کاربر می‌رود و با تأییدش،
  // کدهای ورود بعدی اول در ایتا (رایگان) و بعد پیامک می‌روند.
  async function eitaaStatus() {
    const s = load();
    if (!s) return { linked: false };
    return call('eitaa_status', { token: s.token });
  }
  async function eitaaBindRequest(chatId) {
    const s = load();
    if (!s) { const e = new Error('اول وارد شو'); e.code = 'bad_session'; throw e; }
    return call('eitaa_bind_request', { token: s.token, chat_id: String(chatId).trim() });
  }
  async function eitaaBindVerify(code) {
    const s = load();
    if (!s) { const e = new Error('اول وارد شو'); e.code = 'bad_session'; throw e; }
    return call('eitaa_bind_verify', { token: s.token, code: String(code || '').replace(/\D/g, '') });
  }

  // ثبت/ویرایش شمارهٔ موبایل در پنل (برای کاربرانی که بدون شماره وارد شده‌اند).
  // تا فعال‌شدن پیامک، شماره بدون راستی‌آزمایی ثبت می‌شود؛ فقط اگر آزاد باشد.
  async function updatePhone(phone) {
    const s = load();
    if (!s) { const e = new Error('اول وارد حساب کاربری شو'); e.code = 'bad_session'; throw e; }
    const p = normalizePhone(phone);
    if (!p) { const e = new Error('شمارهٔ موبایل معتبر نیست (الگو: 09xxxxxxxxx)'); e.code = 'bad_phone'; throw e; }
    const r = await call('update_phone', { token: s.token, phone: p });
    s.user.phone = r.phone;
    save(s);
    return r;
  }

  // ثبت کانال: از نسخهٔ ۱۴ فقط از طریق تابع با نشست معتبر (مسیر عمومی حذف شد).
  // کد مالکیت سمت سرور ساخته می‌شود و کانال بلافاصله به حساب وصل می‌شود.
  async function registerChannel(payload) {
    const s = load();
    if (!s) { const e = new Error('برای ثبت کانال اول وارد حساب کاربری شو'); e.code = 'bad_session'; throw e; }
    return call('channel_register', { token: s.token, ...payload });
  }

  window.VitrinAuth = { request, requestByChat, verify, verifyByChat, loginWithInitData, me, claim, logout, current, normalizePhone, eitaaStatus, eitaaBindRequest, eitaaBindVerify, updatePhone, registerChannel };
})();
