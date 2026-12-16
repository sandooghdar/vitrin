"""نبض زنده ویترین: خواندن بازدید و تازگی پست‌ها و تعداد اعضای واقعی هر کانال
و ثبت آن‌ها در جدول channels آریانت. هر ۶ ساعت با گیت‌هاب اکشنز اجرا می‌شود."""

import os
import re
import time
import socket
from datetime import datetime, timezone

import requests
from eitaa import Eitaa

# جلوگیری از هنگ کردن نامحدود تماس‌های داخلی کتابخانه ایتا (که timeout ندارند)
socket.setdefaulttimeout(15)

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


def get_channels():
    url = f"{ARIANET_URL}/channels?select=id,name,link,member_count,views_avg,last_post_at"
    print(f"→ دریافت لیست کانال‌ها از آریانت: {url}", flush=True)
    res = requests.get(url, headers=HEADERS, timeout=15)
    res.raise_for_status()
    print(f"✓ اتصال به آریانت برقرار شد (کد {res.status_code})", flush=True)
    return res.json()


def patch_channel(channel_id: int, payload: dict):
    url = f"{ARIANET_URL}/channels?id=eq.{channel_id}"
    res = requests.patch(url, headers=HEADERS, json=payload, timeout=15)
    res.raise_for_status()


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

        # ۱) آخرین پیام‌ها: میانگین بازدید و زمان آخرین پست
        messages = []
        try:
            messages = Eitaa.get_latest_messages(username) or []
        except Exception as e:
            print(f"   ⚠ خطا در get_latest_messages برای {username}: {e}", flush=True)

        # برای دیدن فرمت واقعی در لاگ گیت‌هاب؛ بعد از رفع مشکل می‌توان حذفش کرد
        raw_views = [m.get("views") if isinstance(m, dict) else None for m in messages[:10]]
        print(f"   [دیباگ] بازدیدهای خام: {raw_views}", flush=True)

        views_list = []
        latest_time = None

        for msg in messages[:10]:
            if not isinstance(msg, dict):
                continue
            v = to_int(msg.get("views"))
            if v is not None and v >= 0:
                views_list.append(v)
            # کلید واقعی زمان در کتابخانه iso_time است؛ time هم برای احتیاط
            dt = parse_time(msg.get("iso_time") or msg.get("time"))
            if dt and (latest_time is None or dt > latest_time):
                latest_time = dt

        views_avg = int(round(sum(views_list) / len(views_list))) if views_list else 0
        last_post_at = latest_time.isoformat() if latest_time else None

        # ۲) تعداد اعضای واقعی از صفحه کانال
        member_count = to_int(ch.get("member_count")) or 0
        try:
            info = Eitaa.get_info(username)
            if isinstance(info, dict):
                users = to_int(info.get("users"))
                if users is not None:
                    member_count = users
        except Exception as e:
            print(f"   ⚠ خطا در get_info برای {username}: {e}", flush=True)

        payload = {
            "views_avg": views_avg,
            "member_count": member_count,
            "last_post_at": last_post_at,
        }

        try:
            patch_channel(ch["id"], payload)
            print(f"   ✅ به‌روزرسانی شد | اعضا: {member_count} | میانگین بازدید: {views_avg} | آخرین پست: {last_post_at}", flush=True)
        except Exception as e:
            print(f"   ❌ خطا در ثبت در آریانت برای {username}: {e}", flush=True)

        # مکث کوتاه بین کانال‌ها برای فشار نیامدن به ایتا
        time.sleep(1.5)

    print("اجرای نبض زنده پایان یافت.", flush=True)


if __name__ == "__main__":
    main()
