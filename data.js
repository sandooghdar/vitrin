(function () {
  const cfg = window.APP_CONFIG;
  const LS = { cache: 'wv_cache_v2', userId: 'wv_uid' };

  function getUserId() {
    let id = localStorage.getItem(LS.userId);
    if (!id) {
      id = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(LS.userId, id);
    }
    return id;
  }

  function todayKey(d = new Date()) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function headers(extra = {}) {
    return {
      apikey: cfg.ANON_KEY,
      Authorization: `Bearer ${cfg.ANON_KEY}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async function api(path, options = {}) {
    const res = await fetch(`${cfg.API_URL}/${path}`, {
      ...options,
      headers: headers(options.headers || {}),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`API ${res.status}: ${text}`);
    }
    const txt = await res.text();
    return txt ? JSON.parse(txt) : null;
  }

  function loadCache() {
    try { return JSON.parse(localStorage.getItem(LS.cache) || 'null'); } catch { return null; }
  }

  function saveCache(data) {
    try { localStorage.setItem(LS.cache, JSON.stringify(data)); } catch {}
  }

  // اتصال اختیاری به ایتا برای اطلاع‌رسانی کانال جدید یا برندگان
  async function notifyEitaa(text) {
    if (!cfg.EITAA || !cfg.EITAA.ENABLED) return { ok: false, reason: 'disabled' };

    const target = cfg.EITAA.PROXY_URL || 'https://eitaayar.ir/api/' + (cfg.EITAA.TOKEN || '') + '/sendMessage';
    const payload = {
      chat_id: cfg.EITAA.CHAT_ID,
      text,
    };

    try {
      if (!cfg.EITAA.PROXY_URL) {
        // اگر مستقیم به eitaayar ارسال شود، ممکن است CORS یا افشای توکن رخ دهد؛
        // پس فقط در صورت تنظیم PROXY_URL توصیه می‌شود.
        await fetch(target, {
          method: 'POST',
          mode: 'no-cors',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        return { ok: true, mode: 'no-cors' };
      }

      const res = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return { ok: res.ok };
    } catch (e) {
      console.warn('ارسال به ایتا ناموفق بود:', e);
      return { ok: false, error: String(e) };
    }
  }

  const Store = {
    userId: getUserId(),
    data: { channels: [], votes: [] },
    online: false,

    async init() {
      return this.load();
    },

    async load() {
      try {
        // کانال‌های نمونهٔ اولیه حذف شده‌اند؛ دیگر به‌صورت خودکار Seed نمی‌شود
        const channels = (await api('channels?select=*&order=votes.desc')) || [];

        const votes = (await api('votes?select=*')) || [];

        // شمارش کلیک‌های واقعی (هر بازدیدکننده یک بار برای هر کانال)
        let clicks = [];
        try { clicks = (await api('clicks?select=channel_id,visitor')) || []; } catch (e) { clicks = []; }
        const seen = new Set();
        const clickCounts = {};
        for (const c of clicks) {
          const key = c.channel_id + '|' + (c.visitor || '');
          if (seen.has(key)) continue;
          seen.add(key);
          clickCounts[c.channel_id] = (clickCounts[c.channel_id] || 0) + 1;
        }
        for (const ch of channels) ch.clicks = clickCounts[ch.id] || 0;
        this.computeScores(channels);

        this.data = { channels, votes };
        this.online = true;
        saveCache(this.data);
      } catch (e) {
        console.warn('اتصال به آریانت ناموفق بود؛ استفاده از حافظه محلی:', e);
        const local = loadCache();
        this.data = local || { channels: [], votes: [] };
        this.computeScores(this.data.channels);
        this.online = false;
        saveCache(this.data);
      }
      return this.data;
    },

    hasVotedToday(channelId) {
      const d = todayKey();
      return this.data.votes.some(
        v =>
          String(v.user_id) === this.userId &&
          String(v.channel_id) === String(channelId) &&
          v.date === d
      );
    },

    usedVotesToday() {
      const d = todayKey();
      return this.data.votes.filter(v => String(v.user_id) === this.userId && v.date === d).length;
    },

    remainingVotes() {
      return Math.max(0, cfg.VOTES_PER_DAY - this.usedVotesToday());
    },

    async castVote(channelId) {
      await this.load();
      if (this.hasVotedToday(channelId)) return { ok: false, reason: 'already' };
      if (this.remainingVotes() <= 0) return { ok: false, reason: 'no-votes' };

      const ch = this.data.channels.find(c => String(c.id) === String(channelId));
      const nextVotes = (ch?.votes || 0) + 1;

      try {
        await api('votes', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({
            channel_id: Number(channelId),
            user_id: this.userId,
            date: todayKey(),
          }),
        });

        await api(`channels?id=eq.${encodeURIComponent(channelId)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ votes: nextVotes }),
        });
      } catch (e) {
        console.warn('ثبت آنلاین رأی ناموفق بود؛ ذخیره محلی:', e);
      }

      this.data.votes.push({
        channel_id: Number(channelId),
        user_id: this.userId,
        date: todayKey(),
        created_at: new Date().toISOString(),
      });
      if (ch) ch.votes = nextVotes;

      saveCache(this.data);
      return { ok: true };
    },

    // کد یکبارمصرف تأیید مالکیت: کانال‌دار آن را در کانال خود پست می‌کند
    // و نبض زنده (eitaa_pulse.py) با دیدن کد در صفحهٔ کانال، status را verified می‌کند.
    generateVerifyCode() {
      const code = 'VTR-' + String(Math.floor(1000 + Math.random() * 9000));
      const taken = new Set(this.data.channels.map(c => c.verify_code).filter(Boolean));
      return taken.has(code) ? this.generateVerifyCode() : code;
    },

    async registerChannel(channel) {
      await this.load();
      const payload = {
        name: channel.name,
        category: channel.category,
        description: channel.description || channel.desc || '',
        link: channel.link,
        avatar_char: channel.avatar_char || channel.avatarChar || channel.name.slice(0, 1),
        status: 'pending',
        votes: 0,
        verify_code: this.generateVerifyCode(),
      };

      let newCh = null;
      try {
        const res = await api('channels', {
          method: 'POST',
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(payload),
        });
        newCh = Array.isArray(res) ? res[0] : res;
      } catch (e) {
        console.warn('ثبت آنلاین کانال ناموفق بود:', e);
      }

      if (!newCh) {
        newCh = { id: Date.now(), ...payload, created_at: new Date().toISOString() };
      }

      this.data.channels.push(newCh);
      saveCache(this.data);

      // اطلاع‌رسانی اختیاری به ایتا (اگر در config فعال شده باشد)
      notifyEitaa(
        `📢 کانال جدید در ویترین ثبت شد:\n${payload.name}\nدسته: ${payload.category}\n${payload.description}\n${payload.link}`
      );

      return newCh;
    },

    // امتیاز ویترینم: ۴۰٪ رأی + ۳۰٪ کلیک یکتا + ۲۰٪ تازگی آخرین پست + ۱۰٪ تأیید مالکیت
    computeScores(channels) {
      const maxVotes = Math.max(1, ...channels.map(c => Number(c.votes || 0)));
      const maxClicks = Math.max(1, ...channels.map(c => Number(c.clicks || 0)));
      const now = Date.now();
      for (const c of channels) {
        const votesPart = 40 * (Number(c.votes || 0) / maxVotes);
        const clicksPart = 30 * (Number(c.clicks || 0) / maxClicks);
        let freshPart = 0;
        if (c.last_post_at) {
          const days = (now - new Date(c.last_post_at).getTime()) / 86400000;
          freshPart = Math.max(0, Math.min(20, 20 * (1 - days / 30)));
        }
        const verifiedPart = c.status === 'verified' ? 10 : 0;
        c.score = Math.round(votesPart + clicksPart + freshPart + verifiedPart);
      }
      return channels;
    },

    getRankings(period = 'day') {
      const now = new Date();
      const cutoff = new Date(now);
      if (period === 'day') cutoff.setHours(0, 0, 0, 0);
      else if (period === 'week') cutoff.setDate(now.getDate() - 7);
      else cutoff.setDate(now.getDate() - 30);

      const counts = {};
      this.data.votes.forEach(v => {
        const t = new Date(v.created_at || v.ts || Date.now());
        if (t >= cutoff) {
          counts[v.channel_id] = (counts[v.channel_id] || 0) + 1;
        }
      });

      return this.data.channels
        .map(c => ({ ...c, periodVotes: counts[c.id] || 0, score: c.score || 0 }))
        .filter(c => c.periodVotes > 0)
        .sort((a, b) => b.periodVotes - a.periodVotes)
        .slice(0, 10);
    },

    topToday() {
      const r = this.getRankings('day');
      return r[0] || null;
    },

    notifyEitaa,
  };

  window.Store = Store;
})();
