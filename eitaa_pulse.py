"""نبض زنده ویترین: خواندن تازگی پست‌ها، تعداد اعضای واقعی، لوگو،
نام تمیز، بیوگرافی واقعی و تیک تأیید ایتا برای هر کانال و ثبت آن‌ها در جدول
channels آریانت. هر ۶ ساعت با گیت‌هاب اکشنز اجرا می‌شود.

زمان آخرین پست از HTML صفحهٔ وب کانال (تگ time) خوانده می‌شود؛ چون
Eitaa.get_latest_messages روی پست‌های بدون متن کرش می‌کند
(خطای 'NoneType' object has no attribute 'get_text' برای bibi_moon، لاگ ۱۸ آذر).
نام، بیوگرافی، لوگو، اعضا و تیک ایتا از همان یک فراخوانی Eitaa.get_info
می‌آیند؛ اگر خطا داد یا فیلدی خالی بود، fallback از HTML صفحهٔ وب خوانده می‌شود.
بازدید پست‌ها از وب ایتا خواندنی نیست (همیشه ۰ یا ۱) و از کد حذف شد."""

import os
import re
import time
import socket
from datetime import datetime, timezone

import requests
from eitaa import Eitaa

# جلوگیری از هنگ کردن نامحدود تماس‌های داخلی کتابخانه ایتا (که timeout ندارند)
socket.setdefaulttimeout(30)

ARIANET_URL = os.environ.get("ARIANET_URL", "").rstrip("/")
ARIANET_ANON_KEY = os.environ.get("ARIANET_ANON_KEY", "")

if not ARIANET_URL or not ARIANET_ANON_KEY:
    raise SystemExit("خطا: متغیرهای ARIANET_URL یا ARIANET_ANON_KEY در Secrets گیت‌هاب تنظیم نشده‌اند.")
if not ARIANET_URL.startswith("http"):
    raise SystemExit("خطا: ARIANET_URL باید با https:// شروع شود.")

HEADERS = {
    "apikey": ARIANET_ANON_KEY,
    "Authorization": f"Bearer {ARIANET_ANON_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=minimal",
}

WEB_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    "Accept-Language": "fa,en;q=0.9",
}

# ارقام فارسی و عربی + ممیز فارسی
FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫،", "01234567890123456789..")


def to_int(value):
    """تبدیل مقادیر عددی به عدد صحیح.
    «۴۳»، «43 مشاهده»، «1.3هزار مشاهده»، «1.2K» و «۲ میلیون» را می‌فهمد."""
    if value is None:
        return None
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    s = str(value).translate(FA_DIGITS).strip()
    m = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*(هزار|میلیون|[KkMm])?", s)
    if not m:
        return None
    num = float(m.group(1))
    suffix = m.group(2) or ""
    if suffix in ("هزار", "K", "k"):
        num *= 1000
    elif suffix in ("میلیون", "M", "m"):
        num *= 1000000
    return int(round(num))


def parse_time(value):
    """تبدیل زمان برگشتی ایتا به datetime با منطقه زمانی UTC"""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        ts = value / 1000 if value > 1e12 else value
        return datetime.fromtimestamp(ts, tz=timezone.utc)
    s = str(value).translate(FA_DIGITS).strip()
    if s.isdigit():
        ts = int(s)
        if ts > 1e12:
            ts = ts / 1000
        return datetime.fromtimestamp(ts, tz=timezone.utc)
    try:
        return datetime.fromisoformat(s.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def extract_username(link: str) -> str:
    if not link:
        return ""
    link = str(link).strip()
    m = re.search(r"eitaa\.com/([^/?#]+)", link)
    if not m:
        # اگر لینک اصلاً دامنه ایتا ندارد، رد کن
        return ""
    username = m.group(1).strip().lstrip("@")
    # لینک‌های عمومی که نام کاربری واقعی نیستند
    if username.lower() in ("", "joinchat", "s"):
        return ""
    return username


def request_with_retry(method, url, retries=4, backoff=5, timeout=(10, 45), headers=None, **kwargs):
    """ارسال درخواست با تلاش مجدد در صورت تایم‌اوت یا خطای موقت.
    فقط خطاهای شبکه و کدهای 5xx دوباره تلاش می‌شوند؛ خطاهای 4xx یعنی مشکل از
    درخواست ماست و تلاش مجدد بی‌فایده است."""
    use_headers = headers if headers is not None else HEADERS
    last_exc = None
    for attempt in range(1, retries + 1):
        try:
            print(f"   → تلاش {attempt}/{retries}: {method} {url}", flush=True)
            res = requests.request(method, url, headers=use_headers, timeout=timeout, **kwargs)
            res.raise_for_status()
            return res
        except requests.exceptions.HTTPError as e:
            status = e.response.status_code if e.response is not None else 0
            if 400 <= status < 500:
                print(f"   ✖ خطای 4xx ({status})؛ بدون تلاش مجدد رد شد.", flush=True)
                raise
            last_exc = e
            print(f"   ⚠ خطای موقت در تلاش {attempt}: {e}", flush=True)
            if attempt < retries:
                wait = backoff * attempt
                print(f"   ⏳ {wait} ثانیه صبر و تلاش مجدد...", flush=True)
                time.sleep(wait)
        except (requests.exceptions.Timeout, requests.exceptions.ConnectionError) as e:
            last_exc = e
            print(f"   ⚠ خطای موقت در تلاش {attempt}: {e}", flush=True)
            if attempt < retries:
                wait = backoff * attempt
                print(f"   ⏳ {wait} ثانیه صبر و تلاش مجدد...", flush=True)
                time.sleep(wait)
    raise last_exc


def get_channels():
    url = f"{ARIANET_URL}/channels?select=id,name,link,member_count,last_post_at,status,verify_code"
    print(f"→ دریافت لیست کانال‌ها از آریانت: {url}", flush=True)
    res = request_with_retry("GET", url)
    data = res.json()
    print(f"✓ اتصال به آریانت برقرار شد (تعداد کانال‌ها: {len(data)})", flush=True)
    return data


def patch_channel(channel_id: int, payload: dict):
    url = f"{ARIANET_URL}/channels?id=eq.{channel_id}"
    request_with_retry("PATCH", url, json=payload)


def is_default_avatar(url) -> bool:
    """تشخیص لوگوی پیش‌فرض خود ایتا (e_logo.png) و هر تصویر عمومی دیگر.
    نام واقعی لوگوی پیش‌فرض e_logo.png است و کلمه‌های eitaa_logo یا default را ندارد؛
    برای همین باید جداگانه چک شود (اشتباه ثبت‌شده در جدول، اسکرین‌شات ۱۷ آذر)."""
    if not url:
        return True
    u = str(url).lower()
    return (
        "e_logo.png" in u
        or "eitaa_logo" in u
        or "/img/logo" in u
        or "default" in u
    )


def normalize_url(url):
    """پاک‌سازی آدرس لوگو: پیش‌فرض ایتا → None، مسیر نسبی → کامل با دامنه.
    اگر بعد از پاک‌سازی آدرس کامل http نبود، None برمی‌گردد."""
    if not url:
        return None
    url = str(url).strip()
    if is_default_avatar(url):
        return None
    if url.startswith("/"):
        url = "https://eitaa.com" + url
    if not url.startswith("http"):
        return None
    return url


def extract_avatar_url(html: str):
    """استخراج لوگوی کانال از HTML صفحهٔ وب ایتا.
    اول og:image (اگر تصویر اختصاصی کانال باشد، نه لوگوی پیش‌فرض ایتا)،
    بعد تصویر پروفایل در ساختار وب ایتا. اگر هیچ‌کدام نبود None برمی‌گردد."""
    # ۱) og:image
    m = re.search(r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)["\']', html, re.I)
    if not m:
        m = re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image["\']', html, re.I)
    if m:
        url = normalize_url(m.group(1))
        if url:
            return url

    # ۲) تصویر پروفایل کانال در ساختار وب ایتا (کلاس‌های etme_/tgme_)
    m = re.search(
        r'<img[^>]+class=["\'][^"\']*(?:etme_page_photo_image|tgme_page_photo_image)[^"\']*["\'][^>]+src=["\']([^"\']+)["\']',
        html, re.I,
    )
    if not m:
        # ترتیب برعکس ویژگی‌ها: src قبل از class
        m = re.search(
            r'<img[^>]+src=["\']([^"\']+)["\'][^>]+class=["\'][^"\']*(?:etme_page_photo_image|tgme_page_photo_image)[^"\']*["\']',
            html, re.I,
        )
    if m:
        return normalize_url(m.group(1))

    return None


def strip_tags(s: str) -> str:
    """حذف تگ‌های HTML و فشرده‌سازی فاصله‌ها"""
    s = re.sub(r"<[^>]+>", " ", s or "")
    return " ".join(s.replace("&nbsp;", " ").split())


def extract_channel_meta(html: str):
    """Fallback نام و توضیح کانال از HTML صفحهٔ وب ایتا (سلکتورهای واقعی ایتا).
    اگر get_info خطا داد یا فیلدی خالی بود، از همین‌جا پر می‌شود."""
    name = desc = None
    m = (
        re.search(r'etme_channel_info_header_title[^>]*>\s*<span[^>]*>([^<]+)<', html)
        or re.search(r'etme_page_title[^>]*>\s*<span[^>]*>([^<]+)<', html)
    )
    if m:
        name = " ".join(m.group(1).split())
    m = re.search(r'etme_channel_info_description[^>]*>(.*?)</div>', html, re.S)
    if m:
        desc = " ".join(strip_tags(m.group(1)).split())
    return name, desc


def clean_name(raw: str) -> str:
    """حذف پیشوند «ایتا - » از نام کانال"""
    return re.sub(r"^ایتا\s*-\s*", "", (raw or "").strip()).strip()


GENERIC_DESC = "پیام‌رسان ایرانی ایتا"  # توضیح عمومی سایت؛ بیوگرافی واقعی نیست


def fetch_page_html(username: str) -> str:
    """یک بار دریافت HTML صفحهٔ وب کانال ایتا با هدر مرورگر موبایل.
    این HTML برای زمان آخرین پست، لوگو و fallback نام/بیوگرافی استفاده می‌شود.
    بازدید پست‌ها از این صفحه خواندنی نیست (همیشه ۰ یا ۱) و دیگر استخراج نمی‌شود."""
    url = f"https://eitaa.com/{username}"
    print(f"   🌐 دریافت صفحه وب کانال: {url}", flush=True)
    res = request_with_retry("GET", url, headers=WEB_HEADERS, timeout=(10, 30))
    return res.text


def check_ownership_code(html: str, code) -> bool:
    """بررسی تأیید مالکیت: آیا کد یکبارمصرف (مثل VTR-8492) در صفحهٔ وب کانال
    (بیوگرافی یا پست‌ها) دیده می‌شود؟ ارقام فارسی صفحه به لاتین تبدیل می‌شوند
    و جست‌وجو به بزرگی و کوچکی حروف حساس نیست."""
    if not html or not code:
        return False
    text = str(html).translate(FA_DIGITS).lower()
    return str(code).translate(FA_DIGITS).strip().lower() in text


def extract_last_post_time(html: str):
    """زمان آخرین پست از HTML صفحهٔ وب کانال (تگ time با صفت datetime).
    جایگزین Eitaa.get_latest_messages که روی پست‌های بدون متن کرش می‌کند."""
    candidates = []
    for m in re.finditer(r'<time[^>]+datetime=["\']([^"\']+)["\']', html, re.I):
        dt = parse_time(m.group(1))
        if dt:
            candidates.append(dt)
    if not candidates:
        # fallback: صفت datetime در هر تگ دیگری (اگر ساختار صفحه تغییر کند)
        for m in re.finditer(r'datetime=["\']([^"\']+)["\']', html, re.I):
            dt = parse_time(m.group(1))
            if dt:
                candidates.append(dt)
    return max(candidates) if candidates else None


def main():
    channels = get_channels()
    print(f"تعداد کانال‌ها برای بررسی نبض: {len(channels)}", flush=True)

    for ch in channels:
        name = ch.get("name")
        username = extract_username(ch.get("link", ""))
        if not username:
            print(f"⏭ کانال «{name}» نام کاربری معتبر ایتا ندارد؛ رد شد.", flush=True)
            continue

        print(f"🔍 بررسی نبض کانال: {name} (@{username})", flush=True)

        # ۱) HTML صفحهٔ وب کانال: برای زمان آخرین پست، لوگو و fallback نام/بیو
        page_html = ""
        try:
            page_html = fetch_page_html(username)
        except Exception as e:
            print(f"   ⚠ خطا در دریافت HTML وب برای {username}: {e}", flush=True)

        # ۲) زمان آخرین پست از HTML (تگ time)؛ بدون وابستگی به get_latest_messages
        # که روی پست‌های بدون متن کرش می‌کند (خطای bibi_moon در لاگ ۱۸ آذر)
        latest_time = None
        if page_html:
            try:
                latest_time = extract_last_post_time(page_html)
            except Exception as e:
                print(f"   ⚠ خطا در استخراج زمان آخرین پست برای {username}: {e}", flush=True)

        last_post_at = latest_time.isoformat() if latest_time else None

        # ۲.۵) تأیید مالکیت با کد یکبارمصرف: اگر کانال در انتظار است و کد
        # (مثل VTR-8492) در بیوگرافی یا پست‌های صفحهٔ کانال دیده شد، تأیید می‌شود.
        new_status = None
        verify_note = ""
        if ch.get("status") == "pending" and ch.get("verify_code"):
            if page_html and check_ownership_code(page_html, ch.get("verify_code")):
                new_status = "verified"
                verify_note = " | ✅ مالکیت تأیید شد (کد در کانال پیدا شد)"
            else:
                verify_note = " | ⏳ کد تأیید هنوز در کانال دیده نشده"

        # ۳) مشخصات کامل کانال از get_info: اعضا، نام، بیوگرافی، تیک ایتا
        # (لوگو از image_url همان خروجی در بخش ۴ خوانده می‌شود؛ بدون درخواست اضافه)
        member_count = to_int(ch.get("member_count")) or 0
        info = None
        info_name = None       # نام تمیزِ کانال (بدون پیشوند «ایتا - »)
        info_desc = None       # بیوگرافی واقعی؛ توضیح عمومی سایت فیلتر می‌شود
        info_verified = None   # تیک تأیید خود ایتا (True/False)؛ در خطا None می‌ماند
        try:
            info = Eitaa.get_info(username)
            if isinstance(info, dict):
                print(
                    f"   [دیباگ get_info] name={info.get('name')!r} | "
                    f"users={info.get('users')!r} | is_verified={info.get('is_verified')!r}",
                    flush=True,
                )
                users = to_int(info.get("users"))
                if users is not None:
                    member_count = users
                info_name = clean_name(info.get("name") or "") or None
                raw_desc = " ".join((info.get("description") or "").split())
                info_desc = raw_desc or None
                if info_desc == GENERIC_DESC:
                    info_desc = None
                info_verified = bool(info.get("is_verified"))
        except Exception as e:
            print(f"   ⚠ خطا در get_info برای {username}: {e}", flush=True)

        # fallback: اگر get_info خطا داد یا فیلدی خالی بود، نام/بیو از HTML صفحهٔ وب
        if page_html and (info_name is None or info_desc is None):
            try:
                fb_name, fb_desc = extract_channel_meta(page_html)
                if info_name is None and fb_name:
                    info_name = clean_name(fb_name)
                if info_desc is None and fb_desc and fb_desc != GENERIC_DESC:
                    info_desc = fb_desc
            except Exception as e:
                print(f"   ⚠ خطا در استخراج نام/بیوگرافی از HTML برای {username}: {e}", flush=True)

        payload = {
            "member_count": member_count,
            "last_post_at": last_post_at,
        }
        if info_name:
            payload["name"] = info_name
        if info_desc:
            payload["description"] = info_desc
        if info_verified is not None:
            payload["eitaa_verified"] = info_verified
        if new_status:
            payload["status"] = new_status

        # ۴) لوگوی کانال: اول image_url از get_info (بدون درخواست اضافه)، بعد HTML صفحهٔ وب
        avatar_note = "لوگو خوانده نشد؛ avatar_char می‌ماند"
        avatar_url = None
        if isinstance(info, dict):
            avatar_url = normalize_url(info.get("image_url"))
            if avatar_url:
                avatar_note = "لوگوی کانال ثبت شد (از get_info)"
        if not avatar_url and page_html:
            try:
                avatar_url = extract_avatar_url(page_html)
                if avatar_url:
                    avatar_note = "لوگوی کانال ثبت شد (از HTML)"
            except Exception as e:
                print(f"   ⚠ خطا در استخراج لوگو برای {username}: {e}", flush=True)
        if avatar_url:
            payload["avatar_url"] = avatar_url

        try:
            patch_channel(ch["id"], payload)
            print(f"   ✅ به‌روزرسانی شد | اعضا: {member_count} | {avatar_note} | آخرین پست: {last_post_at}{verify_note}", flush=True)
        except Exception as e:
            print(f"   ❌ خطا در ثبت در آریانت برای {username}: {e}", flush=True)

        # مکث بین کانال‌ها برای فشار نیامدن به ایتا (۲.۵ ثانیه طبق توصیهٔ نرخ درخواست)
        time.sleep(2.5)

    print("اجرای نبض زنده پایان یافت.", flush=True)


if __name__ == "__main__":
    main()
