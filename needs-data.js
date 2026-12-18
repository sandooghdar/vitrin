// ============================================================
//  لایه داده برای «بازار نیاز ویترینم»
//  فقط REST مستقیم آریانت — صفر مصرف سهمیهٔ ۵۰۰ تایی تابع.
// ============================================================
(function () {
  const cfg = window.APP_CONFIG;
  const LS_UID = 'wv_uid';

  function getVisitor() {
    let v = localStorage.getItem(LS_UID);
    if (!v) {
      v = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem(LS_UID, v);
    }
    return v;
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

  function iso24hAgo() {
    return new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  }

  const NeedsStore = {
    visitor: getVisitor(),

    // فیلتر دسته و جستجو سمت سرور اعمال می‌شود تا صفحه‌بندی درست بماند.
    async getNeeds({ category, status = 'open', query, limit = 20, offset = 0 } = {}) {
      const parts = ['select=*'];
      if (status && status !== 'all') parts.push(`status=eq.${status}`);
      if (category && category !== 'all') parts.push(`category=eq.${encodeURIComponent(category)}`);
      const q = (query || '').trim();
      if (q) {
        const eq = encodeURIComponent(q);
        parts.push(`or=(title.ilike.*${eq}*,description.ilike.*${eq}*)`);
      }
      parts.push('order=created_at.desc');
      parts.push(`limit=${limit}`);
      if (offset) parts.push(`offset=${offset}`);
      const data = await api(`needs?${parts.join('&')}`);
      return data || [];
    },

    async getNeed(id) {
      const data = await api(`needs?id=eq.${encodeURIComponent(id)}&select=*`);
      return Array.isArray(data) && data[0] ? data[0] : null;
    },

    async getNeedAnswers(needId) {
      const data = await api(
        `need_answers?need_id=eq.${encodeURIComponent(needId)}&select=*&order=created_at.desc`
      );
      return data || [];
    },

    // شمارش پاسخ‌های چند نیاز در یک کوئری (برای کارت‌های لیست)
    async getAnswersCounts(needIds) {
      if (!needIds || !needIds.length) return {};
      const ids = needIds.join(',');
      const rows = await api(`need_answers?need_id=in.(${ids})&select=need_id`).catch(() => []);
      const map = {};
      (rows || []).forEach(r => { map[r.need_id] = (map[r.need_id] || 0) + 1; });
      return map;
    },

    async createNeed({ title, description, category, location }) {
      const payload = {
        title: title.trim(),
        description: description ? description.trim() : null,
        category,
        location: location ? location.trim() : null,
        visitor: this.visitor,
        status: 'open',
      };
      const res = await api('needs', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      return Array.isArray(res) ? res[0] : res;
    },

    async answerNeed({ need_id, channel_id, message }) {
      const payload = {
        need_id: Number(need_id),
        channel_id: Number(channel_id),
        message: (message || '').trim() || null,
        visitor: this.visitor,
      };
      const res = await api('need_answers', {
        method: 'POST',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify(payload),
      });
      return Array.isArray(res) ? res[0] : res;
    },

    async reportNeed(needId) {
      try {
        await api('need_reports', {
          method: 'POST',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ need_id: Number(needId), visitor: this.visitor }),
        });
        return true;
      } catch (exc) {
        return false;
      }
    },

    async countNeeds24h() {
      const data = await api(
        `needs?select=id&visitor=eq.${encodeURIComponent(this.visitor)}&created_at=gte.${encodeURIComponent(iso24hAgo())}`
      );
      return Array.isArray(data) ? data.length : 0;
    },

    async getChannelsByCategory(category, limit = 5) {
      const data = await api(
        `channels?category=eq.${encodeURIComponent(category)}&select=*&order=votes.desc&limit=${limit}`
      );
      return data || [];
    },

    async getChannelsByIds(ids) {
      if (!ids || !ids.length) return {};
      const list = ids.join(',');
      const data = await api(`channels?id=in.(${list})&select=*`).catch(() => []);
      const map = {};
      (data || []).forEach(c => { map[c.id] = c; });
      return map;
    },

    async getAllChannels(limit = 100) {
      const data = await api(`channels?select=id,name,avatar_url,avatar_char,category,status&order=name.asc&limit=${limit}`);
      return data || [];
    },
  };

  window.NeedsStore = NeedsStore;
})();
