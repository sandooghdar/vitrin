window.APP_CONFIG = {
  // شناسه‌ی bin که از ExtendsClass گرفتید. اگر خالی باشد، فقط محلی کار می‌کند.
  STORAGE_BIN_ID: '',
  API_BASE: 'https://extendsclass.com/api/json-storage/bin',

  VOTES_PER_DAY: 3,
  POLL_INTERVAL: 30000, // ۳۰ ثانیه

  CATEGORIES: {
    shopping:      { label: 'فروشگاهی', color: '#F97316' },
    service:       { label: 'خدمات',    color: '#3B82F6' },
    education:     { label: 'آموزشی',   color: '#10B981' },
    entertainment: { label: 'سرگرمی',   color: '#8B5CF6' },
    news:          { label: 'خبری',     color: '#6B7280' },
  },

  // داده‌ی اولیه‌ی نمونه؛ فقط وقتی bin خالی باشد استفاده می‌شود.
  SEED_CHANNELS: [
    { id: 'c1', name: 'فروشگاه دیجی‌کالا', category: 'shopping',
      desc: 'لوازم دیجیتال اصل با گارانتی، ارسال سریع به سراسر کشور، پشتیبانی ۷ روز هفته.',
      link: 'https://eitaa.com/', avatarChar: 'ف', status: 'verified', votes: 48,
      createdAt: '2026-12-10T10:00:00Z' },
    { id: 'c2', name: 'آکادمی برنامه‌نویسی', category: 'education',
      desc: 'آموزش پایتون، جاوااسکریپت و طراحی سایت از صفر تا پروژه واقعی، با پشتیبانی رایگان.',
      link: 'https://eitaa.com/', avatarChar: 'آ', status: 'verified', votes: 32,
      createdAt: '2026-12-09T10:00:00Z' },
    { id: 'c3', name: 'خدمات فنی محلی', category: 'service',
      desc: 'تعمیر لوازم خانگی با ۱۰ سال سابقه، گارانتی ۶ ماهه و پشتیبانی ۲۴ ساعته در منطقه شما.',
      link: 'https://eitaa.com/', avatarChar: 'خ', status: 'pending', votes: 21,
      createdAt: '2026-12-08T10:00:00Z' },
    { id: 'c4', name: 'کانال طنز و سرگرمی', category: 'entertainment',
      desc: 'کلیپ‌ها و جوک‌های روز، بدون تبلیغات، هر شب ساعت ۹ منتشر می‌شود.',
      link: 'https://eitaa.com/', avatarChar: 'س', status: 'verified', votes: 56,
      createdAt: '2026-12-07T10:00:00Z' },
    { id: 'c5', name: 'اخبار محلی', category: 'news',
      desc: 'آخرین رویدادهای شهر شما، هر روز صبح ساعت ۸ به‌روزرسانی می‌شود.',
      link: 'https://eitaa.com/', avatarChar: 'خ', status: 'pending', votes: 12,
      createdAt: '2026-12-06T10:00:00Z' },
    { id: 'c6', name: 'صنایع دستی بومی', category: 'shopping',
      desc: 'محصولات دست‌ساز اصیل از هنرمندان محلی، با ارسال رایگان به سراسر کشور.',
      link: 'https://eitaa.com/', avatarChar: 'ص', status: 'pending', votes: 3,
      createdAt: '2026-12-14T10:00:00Z' },
  ],
};
