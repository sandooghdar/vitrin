import os
import io
from collections import Counter
from datetime import datetime
from zoneinfo import ZoneInfo

import requests
import arabic_reshaper
import jdatetime
from bidi.algorithm import get_display
from PIL import Image, ImageDraw, ImageFont, features
from eitaa import Eitaa

# اگر پیلو کتابخانهٔ Raqm دارد (وایل‌های رسمی پیلو دارند)، خودش اتصال حروف و
# راست‌به‌چپ را انجام می‌دهد و نباید متن از قبل reshape/bidi شود؛ پردازش دوباره
# متن را وارونه می‌کرد (باگ کارت برنده، ۲۷ آذر).
HAS_RAQM = features.check("raqm")

JALALI_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور",
                 "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"]
FA_DIGITS_MAP = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa_num(value):
    """تبدیل ارقام لاتین به فارسی — همهٔ اعداد کارت باید فارسی باشند"""
    return str(value).translate(FA_DIGITS_MAP)

# ---------- تنظیمات ----------
EITAA_TOKEN = os.environ.get("EITAA_TOKEN", "")
EITAA_CHAT_ID = os.environ.get("EITAA_CHAT_ID", "")
ARIANET_URL = os.environ.get("ARIANET_URL", "").rstrip("/")
ARIANET_ANON_KEY = os.environ.get("ARIANET_ANON_KEY", "")

FONT_BOLD_PATH = "Vazirmatn-Bold.ttf"
FONT_REG_PATH = "Vazirmatn-Regular.ttf"

CATEGORIES = {
    "shopping": {"label": "فروشگاهی", "color": (249, 115, 22)},
    "service": {"label": "خدمات", "color": (59, 130, 246)},
    "education": {"label": "آموزشی", "color": (16, 185, 129)},
    "entertainment": {"label": "سرگرمی", "color": (139, 92, 246)},
    "news": {"label": "خبری", "color": (107, 114, 128)},
}

WEB_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
}


def fetch_avatar_image(url):
    """دانلود لوگوی کانال برای چاپ روی کارت؛ در هر خطا None (حرف آواتار می‌ماند)"""
    if not url:
        return None
    try:
        res = requests.get(url, headers=WEB_HEADERS, timeout=(10, 30))
        res.raise_for_status()
        return Image.open(io.BytesIO(res.content)).convert("RGB")
    except Exception as exc:
        print(f"⚠ دانلود لوگوی کانال ناموفق بود: {exc}")
        return None


def fa(text: str) -> str:
    """آماده‌سازی متن فارسی برای چاپ روی تصویر.
    با Raqm متن خام داده می‌شود (خودش شکل می‌دهد)؛ بدون Raqm پردازش دستی."""
    if not text:
        return ""
    if HAS_RAQM:
        return str(text)
    return get_display(arabic_reshaper.reshape(str(text)))


def headers():
    return {
        "apikey": ARIANET_ANON_KEY,
        "Authorization": f"Bearer {ARIANET_ANON_KEY}",
    }


def get_today_votes(today_str: str):
    url = f"{ARIANET_URL}/votes?date=eq.{today_str}&select=channel_id"
    res = requests.get(url, headers=headers(), timeout=20)
    res.raise_for_status()
    return res.json()


def get_channel(channel_id: int):
    url = f"{ARIANET_URL}/channels?id=eq.{channel_id}&select=*"
    res = requests.get(url, headers=headers(), timeout=20)
    res.raise_for_status()
    data = res.json()
    return data[0] if data else None


def get_top_channel_fallback():
    """در صورت نبود رأی امروز، کانال پیشتاز کل را برمی‌گرداند"""
    url = f"{ARIANET_URL}/channels?select=*&order=votes.desc&limit=1"
    res = requests.get(url, headers=headers(), timeout=20)
    res.raise_for_status()
    data = res.json()
    return data[0] if data else None


def wrap_text(draw, text, font, max_width):
    words = text.split()
    lines = []
    current = ""
    for w in words:
        trial = (current + " " + w).strip()
        box = draw.textbbox((0, 0), fa(trial), font=font)
        if box[2] - box[0] <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = w
    if current:
        lines.append(current)
    return lines[:3]  # حداکثر سه خط


def build_winner_card(channel: dict, votes_count: int, date_label: str = "") -> io.BytesIO:
    """ساخت تصویر کارت برنده روز با ابعاد ۱۲۰۰ در ۶۷۵"""
    W, H = 1200, 675
    cat = CATEGORIES.get(channel.get("category", "news"), CATEGORIES["news"])
    r, g, b = cat["color"]

    # پس‌زمینهٔ روشن بر اساس رنگ دسته
    bg = (255, 255, 255)
    tint = (min(255, int(255 - (255 - r) * 0.12)),
            min(255, int(255 - (255 - g) * 0.12)),
            min(255, int(255 - (255 - b) * 0.12)))

    img = Image.new("RGB", (W, H), tint)
    draw = ImageDraw.Draw(img)

    font_title = ImageFont.truetype(FONT_BOLD_PATH, 46)
    font_name = ImageFont.truetype(FONT_BOLD_PATH, 54)
    font_cat = ImageFont.truetype(FONT_REG_PATH, 28)
    font_desc = ImageFont.truetype(FONT_REG_PATH, 30)
    font_footer = ImageFont.truetype(FONT_REG_PATH, 24)
    font_avatar = ImageFont.truetype(FONT_BOLD_PATH, 64)

    # کادر سفید اصلی
    draw.rounded_rectangle((40, 40, W - 40, H - 40), radius=32, fill=bg, outline=cat["color"], width=4)

    # نوار رنگی بالا
    draw.rounded_rectangle((40, 40, W - 40, 130), radius=32, fill=cat["color"])
    draw.rectangle((40, 100, W - 40, 130), fill=cat["color"])

    # عنوان بالا: وسط نوار رنگی، نه چسبیده به لبهٔ آن
    header_text = fa("برنده امروز ویترینم")
    draw.text((W - 80, 85), header_text, font=font_title, fill=(255, 255, 255), anchor="rm")

    # تاریخ روز برنده شدن در سمت چپ نوار، با ارقام فارسی (مثلاً ۲۶ آذر ۱۴۰۵)
    if date_label:
        draw.text((80, 85), fa(date_label), font=font_cat, fill=(255, 255, 255), anchor="lm")

    # آواتار کانال: لوگوی واقعی اگر باشد، وگرنه حرف آواتار
    ax, ay, asize = W - 230, 190, 140
    avatar_img = fetch_avatar_image(channel.get("avatar_url"))
    if avatar_img is not None:
        mask = Image.new("L", (asize, asize), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, asize, asize), radius=24, fill=255)
        img.paste(avatar_img.resize((asize, asize)), (ax, ay), mask)
    else:
        draw.rounded_rectangle((ax, ay, ax + asize, ay + asize), radius=24, fill=cat["color"])
        char = channel.get("avatar_char") or channel.get("name", "ک")[:1]
        draw.text((ax + asize // 2, ay + asize // 2), fa(char), font=font_avatar, fill=(255, 255, 255), anchor="mm")

    # نام کانال
    name_text = fa(channel.get("name", ""))
    draw.text((W - 260, 205), name_text, font=font_name, fill=(26, 29, 35), anchor="ra")

    # برچسب دسته‌بندی
    cat_label = fa(cat["label"])
    draw.text((W - 260, 280), cat_label, font=font_cat, fill=cat["color"], anchor="ra")

    # تعداد رأی امروز (ارقام فارسی)
    votes_text = fa(f"امروز: {fa_num(votes_count)} رأی")
    draw.text((80, 210), votes_text, font=font_cat, fill=(75, 85, 99), anchor="la")

    # توضیح کانال
    desc = channel.get("description", "") or ""
    lines = wrap_text(draw, desc, font_desc, W - 160)
    y = 350
    for line in lines:
        draw.text((W - 80, y), fa(line), font=font_desc, fill=(55, 65, 81), anchor="ra")
        y += 48

    # خط جداکننده
    draw.line((80, H - 130, W - 80, H - 130), fill=(229, 231, 235), width=2)

    # لینک و نام برنامک
    link = channel.get("link", "")
    draw.text((W - 80, H - 105), fa(link), font=font_footer, fill=cat["color"], anchor="ra")
    draw.text((80, H - 105), fa("ساخته‌شده با ویترینم"), font=font_footer, fill=(107, 114, 128), anchor="la")

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return buf


def main():
    if not (EITAA_TOKEN and EITAA_CHAT_ID and ARIANET_URL and ARIANET_ANON_KEY):
        print("خطا: یکی از متغیرهای محیطی تنظیم نشده است.")
        return

    tehran = ZoneInfo("Asia/Tehran")
    now_tehran = datetime.now(tehran)
    today_str = now_tehran.date().isoformat()
    print(f"تاریخ امروز به وقت تهران: {today_str}")

    # تاریخ امروز به شمسی با ارقام فارسی (مثلاً ۲۶ آذر ۱۴۰۵) برای چاپ روی کارت
    j_today = jdatetime.date.fromgregorian(date=now_tehran.date())
    date_label = f"{fa_num(j_today.day)} {JALALI_MONTHS[j_today.month - 1]} {fa_num(j_today.year)}"
    print(f"تاریخ شمسی روی کارت: {date_label}")

    # خواندن رأی‌های امروز
    try:
        votes = get_today_votes(today_str)
    except Exception as exc:
        print(f"خطا در دریافت رأی‌ها از آریانت: {exc}")
        return

    winner = None
    votes_count = 0

    if votes:
        counts = Counter(v["channel_id"] for v in votes)
        winner_id, votes_count = counts.most_common(1)[0]
        try:
            winner = get_channel(winner_id)
        except Exception as exc:
            print(f"خطا در دریافت اطلاعات کانال برنده: {exc}")
            return
    else:
        print("امروز رأیی ثبت نشده است؛ استفاده از کانال پیشتاز کل.")
        try:
            winner = get_top_channel_fallback()
            votes_count = winner.get("votes", 0) if winner else 0
        except Exception as exc:
            print(f"خطا در دریافت کانال پیشتاز: {exc}")
            return

    if not winner:
        print("کانال برنده‌ای پیدا نشد.")
        return

    print(f"کانال برنده: {winner.get('name')} با {votes_count} رأی")

    # ساخت کارت تصویری
    try:
        image_buf = build_winner_card(winner, votes_count, date_label)
    except Exception as exc:
        print(f"خطا در ساخت تصویر: {exc}")
        image_buf = None

    e = Eitaa(EITAA_TOKEN)

    # ارسال تصویر
    # کتابخانهٔ ایتا برای send_file مسیر فایل می‌خواهد (نه BytesIO)،
    # پس تصویر اول در فایل موقت ذخیره می‌شود.
    if image_buf is not None:
        tmp_path = "winner_card.png"
        try:
            with open(tmp_path, "wb") as f:
                f.write(image_buf.getvalue())
            resp = e.send_file(
                chat_id=EITAA_CHAT_ID,
                file=tmp_path,
                caption=f"🏆 برنده امروز ویترینم: {winner.get('name')}"
            )
            print("پاسخ ارسال تصویر:", resp)
        except Exception as exc:
            print(f"خطا در ارسال تصویر به ایتا: {exc}")

    # ارسال متن کامل
    cat_label = CATEGORIES.get(winner.get("category", "news"), {}).get("label", winner.get("category", ""))
    text_message = (
        "🏆 برنده امروز ویترینم 🏆\n\n"
        f"📌 کانال: {winner.get('name')}\n"
        f"📂 دسته: {cat_label}\n"
        f"📝 توضیح: {winner.get('description', '')}\n"
        f"🔗 لینک: {winner.get('link', '')}\n"
        f"❤️ رأی امروز: {fa_num(votes_count)}\n\n"
        "از همهٔ کسانی که امروز رأی دادند سپاسگزاریم!"
    )

    try:
        resp = e.send_message(
            chat_id=EITAA_CHAT_ID,
            text=text_message,
            pin=False
        )
        print("پاسخ ارسال متن:", resp)
    except Exception as exc:
        print(f"خطا در ارسال متن به ایتا: {exc}")

    print("اجرای ارسال روزانه پایان یافت.")


if __name__ == "__main__":
    main()
