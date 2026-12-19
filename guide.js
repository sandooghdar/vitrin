// راهنمای تصویری ورود با شناسهٔ ایتا — ۴ گام با آیکون فلت مینیمال
// مشترک بین profile.html (صفحهٔ ورود + تب راهنما) و register.html (گیت ثبت کانال).
// استایل‌های .guide در style.css است.
(function () {
  function faDigits(s) {
    return String(s).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
  }

  // گام ۱: لینک کانال ویترینم در ایتا؛ از آن‌جا برنامهٔ ویترینم را شروع کن.
  const STEPS = [
    {
      color: 'blue',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 18h.01"/></svg>',
      title: 'برنامهٔ ویترینم را باز کن',
      html: 'در ایتا <a href="https://eitaa.com/vitrinam" target="_blank" rel="noopener">کانال ویترینم</a> را باز کن و از آن‌جا برنامهٔ ویترینم را شروع کن.',
    },
    {
      color: 'green',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/><path d="m9 11 2 2 4-4"/></svg>',
      title: 'اجازهٔ ارسال پیام بده',
      html: 'اگر ایتا پرسید، در چت «برنامه‌من» تیک «به برنامه اجازه داده شود تا برای من پیام ارسال کند» را بزن.',
    },
    {
      color: 'orange',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>',
      title: 'شناسهٔ عددی‌ات را بردار',
      html: 'برنامک «شناسهٔ من» ویترین را داخل ایتا باز کن؛ شناسهٔ عددی‌ات را خودش نشان می‌دهد — کپی کن.',
    },
    {
      color: 'purple',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><polyline points="10 17 15 12 10 7"/><line x1="15" y1="12" x2="3" y2="12"/></svg>',
      title: 'وارد شو',
      html: 'در پنل کاربری تب «با شناسهٔ ایتا»: شناسه را بده، کد ۵ رقمی در ایتا می‌آید، وارد شو.',
    },
  ];

  function html() {
    return '<div class="guide">' + STEPS.map((s, i) => `
      <div class="guide-step">
        <div class="guide-ico guide-ico--${s.color}">${s.icon}</div>
        <div class="guide-body">
          <h4>${s.title}<small>گام ${faDigits(i + 1)}</small></h4>
          <p>${s.html}</p>
        </div>
      </div>
    `).join('') + '</div>';
  }

  window.VitrinGuide = { html };
})();
