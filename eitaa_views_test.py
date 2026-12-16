"""تست یک‌باره: آیا بازدید واقعی پست‌های ایتا با رندر مرورگر (جاوااسکریپت) ظاهر می‌شود؟
با workflow_dispatch در گیت‌هاب اکشنز اجرا می‌شود و نتیجه را در لاگ چاپ می‌کند."""

import os
import re

from playwright.sync_api import sync_playwright

USERNAME = os.environ.get("EITAA_USERNAME", "arzoonee")
URL = f"https://eitaa.com/{USERNAME}"

UA = ("Mozilla/5.0 (Linux; Android 10; SM-G975F) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36")


def snippet(text: str, needle: str, width: int = 300) -> str:
    idx = text.find(needle)
    if idx == -1:
        return "(پیدا نشد)"
    return text[max(0, idx - 150): idx + width].replace("\n", " ")


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(user_agent=UA, viewport={"width": 390, "height": 844})

        # ثبت درخواست‌های شبکه که ممکن است بازدید را بگیرند
        api_hits = []

        def on_response(resp):
            try:
                url = resp.url
                if any(k in url.lower() for k in ("view", "stat", "count", "message")):
                    body = resp.text()[:300] if resp.status == 200 else f"HTTP {resp.status}"
                    api_hits.append(f"{resp.status} {url} → {body}")
            except Exception:
                pass

        page.on("response", on_response)

        print(f"→ بازکردن {URL}", flush=True)
        page.goto(URL, wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(6000)  # فرصت برای درخواست‌های دیرهنگام جاوااسکریپت

        # ۱) عناصر دارای data-views بعد از رندر
        rendered = page.eval_on_selector_all(
            "[data-views]",
            "els => els.map(e => ({dv: e.getAttribute('data-views'), txt: (e.textContent || '').trim()}))",
        )
        print(f"عناصر data-views بعد از رندر ({len(rendered)} عدد):", flush=True)
        for item in rendered[:10]:
            print(f"   data-views={item['dv']!r} | متن={item['txt']!r}", flush=True)

        # ۲) الگوی متنی «N مشاهده» در متن رندرشدهٔ صفحه
        body_text = page.inner_text("body")
        m = re.findall(r"([0-9۰-۹٠-٩]+(?:[.,٫][0-9۰-۹٠-٩]+)?\s*(?:هزار|میلیون|[KkMm])?)\s*(?:مشاهده|بازدید)", body_text)
        print(f"الگوی متنی «مشاهده» در متن رندرشده: {m[:15]}", flush=True)

        # ۳) عناصر با کلاس views
        cls_hits = page.eval_on_selector_all(
            "[class*='view']",
            "els => els.slice(0, 10).map(e => e.className + ' → ' + (e.textContent || '').trim().slice(0, 60))",
        )
        print("عناصر با کلاس view:", flush=True)
        for line in cls_hits:
            print(f"   {line}", flush=True)

        # ۴) درخواست‌های شبکه‌ای که شامل view/stat/count/message بودند
        print(f"درخواست‌های مشکوک شبکه ({len(api_hits)} عدد):", flush=True)
        for line in api_hits[:15]:
            print(f"   {line}", flush=True)

        # ۵) ذخیرهٔ HTML رندرشده و چاپ تکهٔ اطراف data-views
        html = page.content()
        with open("rendered.html", "w", encoding="utf-8") as f:
            f.write(html)
        print(f"HTML رندرشده ذخیره شد ({len(html)} کاراکتر).", flush=True)
        print(f"تکهٔ اطراف data-views: {snippet(html, 'data-views')}", flush=True)
        print(f"تکهٔ اطراف «مشاهده»: {snippet(html, 'مشاهده')}", flush=True)

        browser.close()

    print("پایان تست Playwright.", flush=True)


if __name__ == "__main__":
    main()
