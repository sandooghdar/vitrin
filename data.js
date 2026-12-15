(function () {
  const cfg = window.APP_CONFIG;
  const LS = {
    cache: 'wv_cache',
    userId: 'wv_uid',
  };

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

  async function fetchRemote() {
    if (!cfg.STORAGE_BIN_ID) throw new Error('storage not configured');
    const res = await fetch(`${cfg.API_BASE}/${cfg.STORAGE_BIN_ID}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('fetch ' + res.status);
    const json = await res.json();
    return json && json.data !== undefined ? json.data : json;
  }

  async function saveRemote(data) {
    if (!cfg.STORAGE_BIN_ID) throw new Error('storage not configured');
    const res = await fetch(`${cfg.API_BASE}/${cfg.STORAGE_BIN_ID}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('save ' + res.status);
  }

  function loadCache() {
    try { return JSON.parse(localStorage.getItem(LS.cache) || 'null'); } catch { return null; }
  }
  function saveCache(data) {
    try { localStorage.setItem(LS.cache, JSON.stringify(data)); } catch {}
  }

  const Store = {
    userId: getUserId(),
    data: { channels: [], votes: [] },
    remote: false,

    async init() {
      this.remote = !!cfg.STORAGE_BIN_ID;
      return this.load();
    },

    async load() {
      let data = null;
      if (this.remote) {
        try { data = await fetchRemote(); } catch (e) { console.warn('remote load failed', e); }
      }
      if (!data || !Array.isArray(data.channels)) {
        data = loadCache();
      }
      if (!data || !Array.isArray(data.channels)) {
        data = { channels: [], votes: [], version: 1 };
      }
      if (!Array.isArray(data.votes)) data.votes = [];
      this.data = data;
      saveCache(data);
      return data;
    },

    async save() {
      this.data.updatedAt = new Date().toISOString();
      saveCache(this.data);
      if (this.remote) {
        try { await saveRemote(this.data); } catch (e) { console.warn('remote save failed', e); }
      }
    },

    hasVotedToday(channelId) {
      const d = todayKey();
      return this.data.votes.some(v =>
        v.userId === this.userId && v.channelId === channelId && v.date === d
      );
    },

    usedVotesToday() {
      const d = todayKey();
      return this.data.votes.filter(v => v.userId === this.userId && v.date === d).length;
    },

    remainingVotes() {
      return Math.max(0, cfg.VOTES_PER_DAY - this.usedVotesToday());
    },

    async castVote(channelId) {
      // قبل از رأی، تازه‌سازی برای کاهش خطای هم‌زمانی
      if (this.remote) {
        try { await this.load(); } catch {}
      }
      if (this.hasVotedToday(channelId)) return { ok: false, reason: 'already' };
      if (this.remainingVotes() <= 0) return { ok: false, reason: 'no-votes' };

      const vote = {
        userId: this.userId,
        channelId,
        date: todayKey(),
        ts: Date.now(),
      };
      this.data.votes.push(vote);
      const ch = this.data.channels.find(c => c.id === channelId);
      if (ch) ch.votes = (ch.votes || 0) + 1;

      await this.save();
      return { ok: true };
    },

    async registerChannel(channel) {
      if (this.remote) { try { await this.load(); } catch {} }
      const newCh = {
        id: 'ch_' + Math.random().toString(36).slice(2, 8),
        ...channel,
        status: 'pending',
        votes: 0,
        createdAt: new Date().toISOString(),
      };
      this.data.channels.push(newCh);
      await this.save();
      return newCh;
    },

    getRankings(period = 'day') {
      const now = new Date();
      const cutoff = new Date(now);
      if (period === 'day') cutoff.setHours(0, 0, 0, 0);
      else if (period === 'week') cutoff.setDate(now.getDate() - 7);
      else cutoff.setDate(now.getDate() - 30);

      const counts = {};
      this.data.votes.forEach(v => {
        if (new Date(v.ts) >= cutoff) {
          counts[v.channelId] = (counts[v.channelId] || 0) + 1;
        }
      });

      return this.data.channels
        .map(c => ({ ...c, periodVotes: counts[c.id] || 0 }))
        .filter(c => c.periodVotes > 0)
        .sort((a, b) => b.periodVotes - a.periodVotes)
        .slice(0, 10);
    },

    topToday() {
      const r = this.getRankings('day');
      return r[0] || null;
    },
  };

  window.Store = Store;
})();
