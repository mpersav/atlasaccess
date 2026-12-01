#!/usr/bin/env node
'use strict';
// Prints a landing page's widget structure: nesting, each widget's own title,
// and the headings in its rich text. For checking how the heading rules apply.
//   node src/inspect-landing.js <landing page URL> [--auth auth-state.json] [--channel msedge]
const { chromium } = require('playwright');
const { loadAndClassify } = require('./lib/pageState');

(async () => {
  const argv = process.argv.slice(2);
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const url = argv.find((a) => /^https?:\/\//.test(a));
  if (!url) { console.log('Usage: node src/inspect-landing.js <landing page URL>'); process.exit(1); }
  const channel = get('--channel', 'msedge');
  const browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
  const context = await browser.newContext({ storageState: get('--auth', 'auth-state.json'), viewport: { width: 1366, height: 900 } });
  const page = await context.newPage();
  const res = await loadAndClassify(page, url, { pageType: 'landing' });
  console.log(`State: ${res.state}`);
  if (res.state === 'ok') {
    const lines = await page.evaluate(() => {
      const out = [];
      const site = document.querySelector('.SiteHeader-title-text h1');
      out.push(`H1  ${site ? site.textContent.trim() : '(no site title)'}`);
      const items = [...document.querySelectorAll('.grid-stack-item')];
      items.forEach((item, i) => {
        let depth = 0;
        for (let a = item.parentElement && item.parentElement.closest('.grid-stack-item'); a; a = a.parentElement && a.parentElement.closest('.grid-stack-item')) depth++;
        const pad = '  '.repeat(depth + 1);
        const own = [...item.querySelectorAll('[id^="tile-widget-heading-"]')].find((t) => t.closest('.grid-stack-item') === item);
        out.push(`${pad}[widget ${i}] title: ${own ? `${own.tagName} "${own.textContent.trim().slice(0, 50)}"` : '(none)'}`);
        for (const b of item.querySelectorAll('[data-testid="tiptap-content"] .ProseMirror')) {
          if (b.closest('.grid-stack-item') !== item) continue;
          for (const h of b.querySelectorAll('h1,h2,h3,h4,h5,h6')) out.push(`${pad}    ${h.tagName} "${h.textContent.trim().slice(0, 50)}"`);
        }
      });
      return out;
    });
    console.log(lines.join('\n'));
  }
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
