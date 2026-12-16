"""نبض زنده ویترین: خواندن بازدید و تازگی پست‌ها و تعداد اعضای واقعی هر کانال
و ثبت آن‌ها در جدول channels آریانت. هر ۶ ساعت با گیت‌هاب اکشنز اجرا می‌شود."""

import os
import re
import time as time_mod
from datetime import datetime, timezone

import requests
from eitaa import Eitaa

ARIANET_URL = os.environ["ARIANET_URL"].rstrip("/")
ARIANET_ANON_KEY = os.environ["ARIANET_ANON_KEY"]

HEADERS = {
    "apikey": ARIANET_ANON_KEY,
    "Authorization": f"Bearer {ARIANET_ANON_KEY}",
    "Content-Type": "application/json",
    "Prefer": "return=minimal",
}

# ارقام فارسی و عربی + ممیز فارسی
FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫،", "01234567890123456789..")


def to_int(value):
    """تبدیل مقادیر عددی (رقم فارسی، ممیز فارسی، پسوند K/M) به عدد صحیح"""
    if value is None:
        return None
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return int(value)
    s = str(value).translate(FA_DIGITS).strip().replace(",", "")
    if not s:
        return None
    mult = 1
    if s.endswith(("K", "k")):
        mult = 1000
        s = s[:-1]
    elif s.endswith(("M", "m")):
        mult = 1000000
        s = s[:-1]
    try:
        return int(float(s) * mult)
    except ValueError:
        return None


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
    m = re.search(r"eitaa\.com/([^/?#]+)", str(link))
    if m:
        username = m.group(1).strip().lstrip("@")
        # لینک‌هایی مثل joinchat شناسه دعوت هستند و برای خواندن پست‌ها مناسب نیستند
        if username.lower() in ("", "joinchat", "s"):
            return ""
        return username
    return str(link).strip().lstrip("@")


def get_channels():
    url = f"{ARIANET_URL}/channels?select=id,name,link,member_count,views_avg,last_post_at"
    res = requests.get(url, headers=HEADERS, timeout=30)
    res.raise_for_status()
    return res.json()


def patch_channel(channel_id: int, payload: dict):
    url = f"{ARIANET_URL}/channels?id=eq.{channel_id}"
    res = requests.patch(url, headers=HEADERS, json=payload, timeout=30)
    res.raise_for_status()


def main():
    channels = get_channels()
    print(f"تعداد کانال‌ها برای بررسی نبض: {len(channels)}")

    for ch in channels:
        username = extract_username(ch.get("link", ""))
        if not username:
            print(f"⏭ کانال «{ch.get('name')}» نام کاربری معتبر ایتا ندارد؛ رد شد.")
            continue

        print(f"🔍 بررسی نبض کانال: {ch.get('name')} (@{username})")

        # ۱) آخرین پیام‌ها: میانگین بازدید و زمان آخرین پست
        messages = []
        try:
            messages = Eitaa.get_latest_messages(username) or []
        except Exception as e:
            print(f"   ⚠ خطا در get_latest_messages برای {username}: {e}")

        views_list = []
        latest_time = None

        for msg in messages[:10]:
            if not isinstance(msg, dict):
                continue
            v = to_int(msg.get("views"))
            if v is not None and v >= 0:
                views_list.append(v)
            # کلید زمان در EitaaPyKit «iso_time» است
            dt = parse_time(msg.get("iso_time"))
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
            print(f"   ⚠ خطا در get_info برای {username}: {e}")

        payload = {
            "views_avg": views_avg,
            "member_count": member_count,
            "last_post_at": last_post_at,
        }

        try:
            patch_channel(ch["id"], payload)
            print(f"   ✅ به‌روزرسانی شد | اعضا: {member_count} | میانگین بازدید: {views_avg} | آخرین پست: {last_post_at}")
        except Exception as e:
            print(f"   ❌ خطا در ثبت در آریانت برای {username}: {e}")

        # مکث کوتاه بین کانال‌ها تا به سایت ایتا فشار نیاید
        time_mod.sleep(2)

    print("اجرای نبض زنده پایان یافت.")


if __name__ == "__main__":
    main()
