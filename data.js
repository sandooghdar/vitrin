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

        // شمارش کلیک‌ها: اول تابع تجمیعی SQL (فقط نتیجهٔ گروه‌بندی‌شده؛
        // بدون دانلود ردیف‌ها و شناسهٔ بازدیدکننده‌ها). اگر تابع هنوز
        // ساخته نشده باشد، مسیر قدیمی (دانلود همهٔ کلیک‌ها) fallback است.
        const clickStats = await this.fetchClickStats();
        let clicks = [];
        if (clickStats) {
          for (const ch of channels) ch.clicks = clickStats.total[String(ch.id)] || 0;
        } else {
          try { clicks = (await api('clicks?select=channel_id,visitor,created_at')) || []; } catch (e) { clicks = []; }
          const seen = new Set();
          const clickCounts = {};
          for (const c of clicks) {
            const key = c.channel_id + '|' + (c.visitor || '');
            if (seen.has(key)) continue;
            seen.add(key);
            clickCounts[c.channel_id] = (clickCounts[c.channel_id] || 0) + 1;
          }
          for (const ch of channels) ch.clicks = clickCounts[ch.id] || 0;
        }
        this.computeScores(channels);

        // خودترازی شمارندهٔ رأی: اگر channels.votes با تعداد ردیف‌های votes
        // فرق داشت (ردّ باگ‌های قبلی)، یک بار با تابع sync_vote_counts اصلاح می‌شود
        const voteRowCounts = {};
        for (const v of votes) voteRowCounts[v.channel_id] = (voteRowCounts[v.channel_id] || 0) + 1;
        if (channels.some(c => Number(c.votes || 0) !== (voteRowCounts[c.id] || 0))) {
          try {
            const fixed = await api('rpc/sync_vote_counts');
            for (const row of (Array.isArray(fixed) ? fixed : [])) {
              const c = channels.find(x => Number(x.id) === Number(row.channel_id));
              if (c) c.votes = Number(row.votes) || 0;
            }
            this.computeScores(channels);
          } catch (e) { console.warn('sync_vote_counts در دسترس نیست:', e); }
        }

        this.data = { channels, votes, clicks, clickStats };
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

    // آمار تجمیعی کلیک (کل + امروز + ۷ روز + ۳۰ روز) از تابع SQL؛
    // null یعنی تابع هنوز ساخته نشده و باید از مسیر قدیمی رفت
    async fetchClickStats() {
      try {
        const now = new Date();
        const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
        const weekAgo = new Date(now.getTime() - 7 * 86400000);
        const monthAgo = new Date(now.getTime() - 30 * 86400000);
        const [t, d, w, m] = await Promise.all([
          api('rpc/channel_click_stats'),
          api('rpc/channel_click_stats?p_since=' + encodeURIComponent(dayStart.toISOString())),
          api('rpc/channel_click_stats?p_since=' + encodeURIComponent(weekAgo.toISOString())),
          api('rpc/channel_click_stats?p_since=' + encodeURIComponent(monthAgo.toISOString())),
        ]);
        const toMap = rows => {
          const map = {};
          for (const r of (Array.isArray(rows) ? rows : [])) {
            map[String(r.channel_id)] = Number(r.unique_clicks) || 0;
          }
          return map;
        };
        return { total: toMap(t), day: toMap(d), week: toMap(w), month: toMap(m) };
      } catch (e) {
        return null;
      }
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
      const voteRow = {
        channel_id: Number(channelId),
        user_id: this.userId,
        date: todayKey(),
        created_at: new Date().toISOString(),
      };

      // مسیر امن: تابع اتمیک cast_vote (سقف روزانه در خود دیتابیس + افزایش
      // شمارنده در همان تراکنش). خطای ۴۰۴ یعنی تابع هنوز ساخته نشده و
      // به مسیر قدیمی می‌افتیم.
      try {
        const res = await api(
          `rpc/cast_vote?p_channel_id=${encodeURIComponent(channelId)}&p_visitor=${encodeURIComponent(this.userId)}`
        );
        const newCount = Array.isArray(res)
          ? Number(res[0]?.cast_vote ?? res[0]?.votes ?? res[0])
          : Number(res);
        this.data.votes.push(voteRow);
        if (ch) ch.votes = Number.isFinite(newCount) ? newCount : (ch.votes || 0) + 1;
        saveCache(this.data);
        return { ok: true };
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (msg.includes('vtr_daily_limit')) return { ok: false, reason: 'no-votes' };
        if (msg.includes('vtr_already')) return { ok: false, reason: 'already' };
        if (!/404|PGRST202/i.test(msg)) {
          // تابع هست ولی خطای دیگری داد؛ رأی ثبت نشده است
          console.warn('cast_vote خطا داد:', msg);
          return { ok: false, reason: 'error' };
        }
        console.warn('cast_vote در دسترس نیست؛ مسیر قدیمی:', msg);
      }

      // مسیر قدیمی (فقط تا وقتی sql/security_hardening.sql اجرا نشده)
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

      this.data.votes.push(voteRow);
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

    // رتبه‌بندی بازه‌ای: امتیاز ۰ تا ۱۰۰
    //   ۳۵ رأی بازه + ۲۵ کلیک یکتای بازه + ۲۰ تازگی آخرین پست + ۱۰ تأیید اعتبار + ۱۰ انگیجمنت
    // انگیجمنت = نرخ کلیک یکتای بازه به عضو؛ مخرج حداقل ۲۰ تا کانال‌های خیلی کوچک
    // تورم نگیرند و سقف اشباع ۲۵٪ اعضا = نمرهٔ کامل.
    // جای آینده: اگر روزی views_avg واقعی از ایتا قابل استخراج شد، می‌تواند با نرخ
    // کلیک ترکیب شود (مثلاً ۵۰٪ کلیک به عضو + ۵۰٪ بازدید به عضو).
    getRankings(period = 'day') {
      const now = new Date();
      const dayStr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const cutoff = new Date(now);
      if (period === 'day') cutoff.setHours(0, 0, 0, 0);
      else if (period === 'week') cutoff.setDate(now.getDate() - 7);
      else cutoff.setDate(now.getDate() - 30);
      const cutoffDay = dayStr(cutoff);

      // رأی بازه: بر اساس ستون date (تاریخ محلی ثبت رأی)
      const voteCounts = {};
      this.data.votes.forEach(v => {
        const d = String(v.date || '');
        if (d && d >= cutoffDay) voteCounts[v.channel_id] = (voteCounts[v.channel_id] || 0) + 1;
      });

      // کلیک یکتای بازه: از آمار تجمیعی تابع SQL؛ اگر نبود، از ردیف‌های خام
      const statMap = this.data.clickStats
        ? (period === 'day' ? this.data.clickStats.day
          : period === 'week' ? this.data.clickStats.week
          : this.data.clickStats.month)
        : null;
      const clickVisitors = {};
      if (!statMap) {
        (this.data.clicks || []).forEach(c => {
          const t = new Date(c.created_at || Date.now());
          if (t < cutoff) return;
          const key = String(c.channel_id);
          if (!clickVisitors[key]) clickVisitors[key] = new Set();
          clickVisitors[key].add(c.visitor || '');
        });
      }

      // تازگی آخرین پست (۲۰ نمره): ≤۱ روز کامل؛ ۱ تا ۷ روز نزولی تا ۵؛ ۷ تا ۳۰ روز نزولی تا ۰
      function freshnessScore(lastPostAt) {
        if (!lastPostAt) return 0;
        const days = (Date.now() - new Date(lastPostAt).getTime()) / 86400000;
        if (days <= 1) return 20;
        if (days <= 7) return 20 - ((days - 1) / 6) * 15;
        if (days <= 30) return 5 - ((days - 7) / 23) * 5;
        return 0;
      }

      // تأیید اعتبار (۱۰ نمره): هر دو تیک ۱۰؛ فقط ویترینم ۸؛ فقط ایتا ۶؛ در انتظار ۲؛ گزارش‌شده ۰
      function trustScore(c) {
        const v = c.status === 'verified';
        const e = c.eitaa_verified === true;
        if (v && e) return 10;
        if (v) return 8;
        if (e) return 6;
        if (c.status === 'reported') return 0;
        return 2;
      }

      return this.data.channels
        .map(c => {
          const votesPeriod = voteCounts[c.id] || 0;
          const clicksPeriod = statMap
            ? (statMap[String(c.id)] || 0)
            : (clickVisitors[String(c.id)] || new Set()).size;

          // انگیجمنت: اگر اعضا هنوز همگام نشده‌اند (member_count=0) نمره‌اش صفر است
          const members = Number(c.member_count || 0);
          let engagementRate = 0, engagementScore = 0, membersSynced = false;
          if (members > 0) {
            membersSynced = true;
            const effectiveMembers = Math.max(members, 20);
            engagementRate = clicksPeriod / effectiveMembers;
            engagementScore = Math.min(engagementRate / 0.25, 1) * 10;
          }

          const breakdown = {
            votes: Math.min(votesPeriod / 10, 1) * 35,
            clicks: Math.min(clicksPeriod / 25, 1) * 25,
            freshness: freshnessScore(c.last_post_at),
            verification: trustScore(c),
            engagement: engagementScore,
          };
          const totalScore = Math.round(
            breakdown.votes + breakdown.clicks + breakdown.freshness +
            breakdown.verification + breakdown.engagement
          );

          return {
            ...c,
            periodVotes: votesPeriod,
            periodClicks: clicksPeriod,
            engagementRate,
            engagementScore,
            membersSynced,
            totalScore,
            scoreBreakdown: breakdown,
          };
        })
        .filter(c => c.periodVotes > 0 || c.periodClicks > 0)
        .sort((a, b) => b.totalScore - a.totalScore || b.periodVotes - a.periodVotes)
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
