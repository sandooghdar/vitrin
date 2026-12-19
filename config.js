window.APP_CONFIG = {
  // ===== آریانت (Arianet BaaS) =====
  API_URL: 'https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/rest/v1',
  // آدرس تابع ادمین (فقط آدرس عمومی؛ رمز ادمین هرگز اینجا نیست):
  ADMIN_FUNCTION_URL: 'https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/functions/v1/admin',
  // آدرس تابع احراز هویت (ورود با شماره تلفن):
  AUTH_FUNCTION_URL: 'https://h7vdv9we9nv5u1bnhw5g.baas.arianet.app/functions/v1/auth-otp',
  // کلید کامل Anon Key را از پنل آریانت (بخش API Keys و اتصال) کپی و اینجا قرار بده:
  ANON_KEY: 'eyJhbGciOiJFUzI1NiIsImtpZCI6ImtfMGZjMDE1ZmEwZDQzZmQxOCIsInR5cCI6IkpXVCJ9.eyJleHAiOjIxMTI3MTkyMzcsImlhdCI6MTc5NzM1OTIzNywiaXNzIjoiaHR0cHM6Ly9oN3Zkdjl3ZTludjV1MWJuaHc1Zy5iYWFzLmFyaWFuZXQuYXBwL2F1dGgvdjEiLCJyZWYiOiJoN3Zkdjl3ZTludjV1MWJuaHc1ZyIsInJvbGUiOiJhbm9uIn0.XyPF_vC25rTIpsD7-oCtdl8AFEBAUaFB7Fglc7PLCzrd_1T38Ml7x0It0YPMx3lHd79f1GIgd0m_5S0ECzSBSA',

  // ===== منطق رأی‌گیری =====
  VOTES_PER_DAY: 3,
  POLL_INTERVAL: 30000,

  // ===== دسته‌بندی‌ها =====
  CATEGORIES: {
    shopping:      { label: 'فروشگاهی', color: '#F97316' },
    service:       { label: 'خدمات',    color: '#3B82F6' },
    education:     { label: 'آموزشی',   color: '#10B981' },
    entertainment: { label: 'سرگرمی',   color: '#8B5CF6' },
    news:          { label: 'خبری',     color: '#6B7280' },
  },

  // ===== ایتا (آماده برای اطلاع‌رسانی خودکار در فاز بعد) =====
  EITAA: {
    ENABLED: false,
    // توکن دریافتی از eitaayar.ir یا واسط دلخواه:
    TOKEN: '',
    // شناسه کانال یا گروه مقصد (مثلاً eitaa_faq یا chat_id عددی):
    CHAT_ID: '',
    // آدرس واسط/پروکسی برای جلوگیری از افشای توکن در فرانت‌اند یا خطای CORS:
    PROXY_URL: '',
  },

  // ===== داده اولیه (Seed) برای وقتی جدول channels خالی است =====
  // توجه: طبق ساختار واقعی آریانت، id و created_at را نمی‌فرستیم (خود دیتابیس می‌سازد)
  SEED_CHANNELS: [
    {
      name: 'فروشگاه دیجی‌کالا',
      category: 'shopping',
      description: 'لوازم دیجیتال اصل با گارانتی، ارسال سریع به سراسر کشور، پشتیبانی ۷ روز هفته.',
      link: 'https://eitaa.com/',
      avatar_char: 'ف',
      status: 'verified',
      votes: 48,
    },
    {
      name: 'آکادمی برنامه‌نویسی',
      category: 'education',
      description: 'آموزش پایتون، جاوااسکریپت و طراحی سایت از صفر تا پروژه واقعی، با پشتیبانی رایگان.',
      link: 'https://eitaa.com/',
      avatar_char: 'آ',
      status: 'verified',
      votes: 32,
    },
    {
      name: 'خدمات فنی محلی',
      category: 'service',
      description: 'تعمیر لوازم خانگی با ۱۰ سال سابقه، گارانتی ۶ ماهه و پشتیبانی ۲۴ ساعته در منطقه شما.',
      link: 'https://eitaa.com/',
      avatar_char: 'خ',
      status: 'pending',
      votes: 21,
    },
    {
      name: 'کانال طنز و سرگرمی',
      category: 'entertainment',
      description: 'کلیپ‌ها و جوک‌های روز، بدون تبلیغات، هر شب ساعت ۹ منتشر می‌شود.',
      link: 'https://eitaa.com/',
      avatar_char: 'س',
      status: 'verified',
      votes: 56,
    },
    {
      name: 'اخبار محلی',
      category: 'news',
      description: 'آخرین رویدادهای شهر شما، هر روز صبح ساعت ۸ به‌روزرسانی می‌شود.',
      link: 'https://eitaa.com/',
      avatar_char: 'خ',
      status: 'pending',
      votes: 12,
    },
    {
      name: 'صنایع دستی بومی',
      category: 'shopping',
      description: 'محصولات دست‌ساز اصیل از هنرمندان محلی، با ارسال رایگان به سراسر کشور.',
      link: 'https://eitaa.com/',
      avatar_char: 'ص',
      status: 'pending',
      votes: 3,
    },
  ],
};
