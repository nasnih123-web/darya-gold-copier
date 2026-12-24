// Prototype shell: SVG icon sprite, sidebar navigation and i18n (fa default, en ready).
// Static prototype only — no extension APIs, no network.
(function () {
  "use strict";
  const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    users: '<rect x="3" y="4" width="8" height="16" rx="2"/><rect x="13" y="4" width="8" height="16" rx="2"/><path d="M6 8h2M16 8h2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    flag: '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    check: '<path d="M4 12l5 5L20 6"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    arrow: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    plug: '<path d="M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0z"/><path d="M12 16v5"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    file: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5"/><path d="M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
  };
  window.icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ""}</svg>`;

  const STRINGS = {
    fa: {
      brand: "دریاگلد اسمارت کپیر", brandSub: "کپی هوشمند معاملات", navHome: "وضعیت", navAccounts: "حساب‌ها", navTrades: "معاملات",
      navStats: "آمار و گزارش", navSettings: "تنظیمات", navOnboarding: "راهنمای شروع", footMode: "حالت فعلی", footModeVal: "دمو — شبیه‌سازی",
      sample: "داده‌ی نمونه — پیش‌نمایش طراحی",
    },
    en: {
      brand: "DaryaGold Smart Copier", brandSub: "Smart trade copier", navHome: "Status", navAccounts: "Accounts", navTrades: "Trades",
      navStats: "Statistics", navSettings: "Settings", navOnboarding: "Get started", footMode: "Current mode", footModeVal: "Demo — simulation",
      sample: "Sample data — design preview",
    },
  };
  const lang = new URLSearchParams(location.search).get("lang") === "en" ? "en" : "fa";
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "fa" ? "rtl" : "ltr";
  window.t = (k) => (STRINGS[lang] && STRINGS[lang][k]) || STRINGS.fa[k] || k;

  const NAV = [
    ["index.html", "home", "navHome"], ["accounts.html", "users", "navAccounts"], ["trades.html", "list", "navTrades"],
    ["stats.html", "chart", "navStats"], ["settings.html", "settings", "navSettings"], ["onboarding.html", "flag", "navOnboarding"],
  ];
  const here = location.pathname.split("/").pop() || "index.html";
  const sb = document.querySelector("[data-sidebar]");
  if (sb) {
    sb.innerHTML = `
      <div class="brand"><div class="brand-mark">DG</div><div><div class="brand-name">${t("brand")}</div><div class="brand-sub">${t("brandSub")}</div></div></div>
      <nav class="nav">${NAV.map(([h, ic, k]) => `<a href="${h}" class="${h === here ? "active" : ""}">${icon(ic)}<span>${t(k)}</span></a>`).join("")}</nav>
      <div class="sidebar-foot">${t("footMode")}: <b>${t("footModeVal")}</b></div>`;
  }
  document.querySelectorAll("[data-i]").forEach((el) => { el.insertAdjacentHTML("afterbegin", icon(el.getAttribute("data-i"))); });
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.getAttribute("data-i18n")); });
  if (new URLSearchParams(location.search).get("theme") === "light") document.documentElement.dataset.theme = "light";
})();
