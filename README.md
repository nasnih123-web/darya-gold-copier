# DaryaGold Smart Copier

افزونهٔ مرورگر برای کپی **یک‌طرفهٔ** معاملات بین دو حساب DaryaGold: Chrome (حساب اصلی، فقط مشاهده) ← Firefox (حساب مقصد).
مستقل از افزونهٔ قدیمی `darya-gold-bot` (نام، gecko id `darya-gold-copier@local`، پیشوند DOM `dgsc-`، ذخیره‌سازی و آیکون جدا).

> **وضعیت (0.1.0-dev، فاز ۱ تا ۳):** فقط مشاهده. هیچ کدی روی بازار (دمو یا واقعی) کلیک یا تایپ نمی‌کند. ارتباط دو مرورگر هنوز پیاده‌سازی نشده است.

## اسناد
- `docs/reports/PHASE1_FEASIBILITY.fa.md` — امکان‌سنجی، روش‌ها، ریسک قوانین، جدول صداقت
- `docs/reports/REAL_MARKET_OBSERVATION_2026-12-24.md` — مشاهدهٔ فقط‌خواندنی صفحهٔ واقعی و فرم «اوردر»
- `docs/PHASE2_ARCHITECTURE.fa.md` — معماری، انتقال محلی، مدل رویداد، پایگاه داده، بازیابی، قفل بازار واقعی
- `docs/PHASE3_UIUX.fa.md` — طراحی رابط؛ نمونهٔ اولیهٔ ایستا در `ui/prototype/`، تصاویر در `docs/ui/`

## ساختار
| مسیر | محتوا |
|---|---|
| `packages/core` | TypeScript بدون DOM: ارقام فارسی، سه جدول جدا («معاملات باز»، «اوردرها»، «تاریخچه»)، تشخیص تغییر، تأیید بستن، شناسه‌ها، تأخیر، ماشین حالت، قفل واقعی، پاکت HMAC |
| `extensions/chrome-master` | MV3، service worker، فقط مشاهده |
| `extensions/firefox-slave` | MV3، `background.scripts`، فقط مشاهده در این فاز |
| `extensions/shared` | مشاهده‌گر DOM، پنجرهٔ افزونه، آیکون‌ها |
| `host/` | قاب‌بندی Native Messaging و manifestهای میزبان (پل named pipe هنوز ساخته نشده) |

## دستورها
```
npm ci
npm run typecheck && npm run lint && npm test
npm run build      # dist/chrome-master و dist/firefox-slave
npm run validate
```
