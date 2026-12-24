# DaryaGold Smart Copier

افزونهٔ مرورگر برای کپی **یک‌طرفهٔ** معاملات بین دو حساب DaryaGold: Chrome (حساب اصلی، فقط مشاهده) ← Firefox (حساب مقصد، اجرا)، از طریق یک میزبان محلی کوچک (Native Messaging، Go). بدون سرویس ابری.
مستقل از افزونهٔ قدیمی `darya-gold-bot` (نام، gecko id `darya-gold-copier@local`، پیشوند DOM `dgsc-`، ذخیره‌سازی، میزبان `ir.dgsc.copier_host` و آیکون جدا).

> **0.4.2 (بر پایهٔ DOM واقعی دمو):** Firefox فرمان خرید را با «زبانهٔ انتخاب‌شدهٔ «ثبت سفارش» مشخص نیست» رد می‌کرد — زبانه‌های سایت واقعی aria ندارند و انتخاب فقط در کلاس‌های Tailwind دیده می‌شود؛ تشخیص بر همین اساس بازنویسی و با نسخهٔ پاک‌سازی‌شدهٔ صفحهٔ واقعی (`fixtures/real-demo-2026-12-24`، OBSERVED-SANITIZED) آزموده شد. داشبورد Firefox (`NO_ANSWER`)، نصب روی میزبانِ در حال اجرا و هشدار اختلاف نسخه هم رفع/اضافه شد. گزارش: `docs/reports/FIX_0.4.2_REAL_DOM.md`. روی کامپیوتر مالک هنوز آزموده نشده.
>
> **0.4.1 (رفع اشکال ویندوز):** اتصال دو میزبان روی named pipe ویندوز برقرار نمی‌شد (هر دو طرف «hello» را پیش از خواندن می‌نوشتند و لولهٔ بدون بافر قفل می‌شد) — رفع شد و روی CI-Windows (windows-latest) با دو پروسهٔ واقعی آزموده شد؛ روی کامپیوتر مالک هنوز آزموده نشده. گزارش: `docs/reports/FIX_0.4.1_PEER_LINK.md`. لاگ میزبان، `dgsc-host.exe --diag` و `diag.cmd` اضافه شد.
>
> **وضعیت 0.4.0 (فاز ۴):** کپی معاملات «سریع» (باز و بستن) پیاده‌سازی و در **FIXTURE** آزموده شده است. روی سایت واقعی، Chrome/Firefox واقعی و ویندوز **هنوز اجرا نشده**. بازار واقعی قفل است تا مالک مرحلهٔ ۷ را در هر دو مرورگر کامل کند. کپی سفارش در انتظار («اوردر»)، ویرایش حد سود/ضرر و لغو: فقط تشخیص و توقف (به‌زودی — نیاز به کالیبره).

## اسناد
- `docs/INSTALL.fa.md` — **راهنمای نصب ویندوز** (برای غیربرنامه‌نویس)
- `docs/reports/PHASE4_DEVELOPMENT.fa.md` — آنچه ساخته شد، آزمون‌ها، تأخیر FIXTURE، جدول صداقت
- `docs/reports/PHASE1_FEASIBILITY.fa.md` — امکان‌سنجی
- `docs/reports/REAL_MARKET_OBSERVATION_2026-12-24.md` — مشاهدهٔ فقط‌خواندنی صفحهٔ واقعی
- `docs/PHASE2_ARCHITECTURE.fa.md` — معماری
- `docs/PHASE3_UIUX.fa.md` — طراحی رابط؛ تصاویر فاز ۴ در `docs/ui/phase4/`

## ساختار
| مسیر | محتوا |
|---|---|
| `packages/core` | TypeScript بدون DOM: سه جدول، تشخیص، `MasterEngine`، منطق Slave (تأیید، تطبیق، دروازه)، آمار، تنظیمات، قفل واقعی، بدنه‌های wire |
| `extensions/shared` | خواندن صفحه، Executor (فقط در باندل Firefox)، فهرست ممنوع، IndexedDB، NativeTransport، runtimeهای پس‌زمینه، رابط کاربری |
| `extensions/chrome-master`, `extensions/firefox-slave` | manifest و ورودی‌ها |
| `host-go/` | میزبان Native Messaging (Go): قاب‌بندی، جفت‌سازی HMAC، pipe ویندوز / unix socket، نصب‌کننده |
| `tests/` | شبیه‌ساز FIXTURE صفحه، آزمون یکپارچگی، harness |
| `e2e/` | Playwright E2E (FIXTURE) |

## دستورها
```
npm ci
npm run ci                       # typecheck + lint + vitest + build + validate
npx playwright test              # E2E (FIXTURE)
cd host-go && go test ./...      # میزبان
GOOS=windows GOARCH=amd64 go build -o dist/dgsc-host.exe ./cmd/dgsc-host
node scripts/package.mjs release # بسته‌ها + SHA256SUMS
```
