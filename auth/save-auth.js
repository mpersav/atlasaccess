#!/usr/bin/env node
'use strict';
// Opens Edge so you can sign in to Atlas, then saves cookies/storage to
// auth-state.json for the runner.
//   node auth/save-auth.js [--url https://atlas.fcps.edu] [--out auth-state.json] [--channel msedge]
const readline = require('node:readline');
const { chromium } = require('playwright');

(async () => {
  const argv = process.argv;
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const url = get('--url', process.env.ATLAS_URL || 'https://atlas.fcps.edu');
  const out = get('--out', 'auth-state.json');
  const channel = get('--channel', 'msedge');

  const browser = await chromium.launch({ headless: false, ...(channel !== 'chromium' ? { channel } : {}) });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  console.log(`Sign in to Atlas in the Edge window. When the Atlas home page has loaded, press Enter here.`);
  await new Promise((r) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    rl.question('> ', () => { rl.close(); r(); });
  });
  await context.storageState({ path: out });
  console.log(`Saved ${out}. Keep this file private; it's in .gitignore.`);
  await browser.close();
})().catch((e) => { console.error(e.message); process.exit(1); });
