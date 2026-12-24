// Renders the static UI prototype to docs/ui/*.png and reports overflow/clipping. Needs `playwright` + Chromium installed.
// Usage: node scripts/ui-screenshots.cjs index.html:home "onboarding.html?step=7:onboarding-7" popup.html:popup:380:620
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const root = path.join(__dirname, '..', 'ui', 'prototype') + '/';
  const out = path.join(__dirname, '..', 'docs', 'ui') + '/';
  const pages = process.argv.slice(2);
  const b = await chromium.launch();
  for (const spec of pages) {
    const [file, name, w, h] = spec.split(':');
    const p = await b.newPage({ viewport: { width: +w || 1280, height: +h || 860 }, deviceScaleFactor: 1 });
    await p.goto('file://' + root + file);
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(200);
    // overflow check: elements wider than their container / clipped text
    const issues = await p.evaluate(() => {
      const r = [];
      const vw = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > vw + 1) r.push('page horizontal overflow ' + document.documentElement.scrollWidth + '>' + vw);
      document.querySelectorAll('body *').forEach(el => {
        const cs = getComputedStyle(el);
        if (el.closest('.table-wrap')) return;
        if (el.scrollWidth > el.clientWidth + 2 && (cs.overflow === 'hidden' || cs.overflowX === 'hidden' || cs.textOverflow === 'ellipsis')) r.push('clipped: ' + el.className + ' ' + (el.textContent||'').trim().slice(0,40));
        const b = el.getBoundingClientRect();
        if (b.width && b.right > vw + 1) r.push('beyond viewport: ' + el.tagName + '.' + el.className + ' ' + (el.textContent||'').trim().slice(0,30));
      });
      const fontOk = document.fonts.check('14px Vazirmatn');
      r.push('font loaded: ' + fontOk);
      return r.slice(0, 15);
    });
    await p.screenshot({ path: out + name + '.png', fullPage: true });
    console.log(name, JSON.stringify(issues));
    await p.close();
  }
  await b.close();
})();
