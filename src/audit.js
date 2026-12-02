#!/usr/bin/env node
'use strict';
// Phase 1 runner: one browser, N tabs, smart wait, state classification,
// auth guard, per-page SQLite writes, resume and retries.
//
//   node src/audit.js [--urls data/urls.txt] [--limit 50] [--concurrency 6]
//                     [--db data/audit.sqlite] [--auth auth-state.json]
//                     [--channel msedge|chromium] [--new-run] [--headed]
//                     [--ready-timeout 20000] [--max-attempts 3]
//                     [--on-auth-expired prompt|exit] [--checks all|headings]
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const { chromium } = require('playwright');

const { readUrlList } = require('./lib/urls');
const { parseAtlasUrl } = require('./lib/pageType');
const { loadAndClassify, AuthExpiredError } = require('./lib/pageState');
const { runHeadingCheck } = require('./checks/headings');
const { runContentChecks } = require('./checks/content');
const { runAxe } = require('./checks/axe');
const { expandCollapsed } = require('./lib/expand');
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const db = require('./lib/db');
const { printSummary } = require('./summary');

const TERMINAL_STATES = new Set(['ok', 'page_unavailable', 'event_unavailable', 'page_not_found', 'site_deactivated']);
const RETRYABLE = new Set(['timeout', 'network']);
const BLOCKED_TYPES = new Set(['image', 'media', 'font']);
const ANALYTICS = /google-analytics\.com|googletagmanager\.com|analytics\.|segment\.(io|com)|pendo\.io|hotjar\.com|newrelic\.com|nr-data\.net|mixpanel\.com|amplitude\.com|fullstory\.com|heap(analytics)?\.(io|com)|clarity\.ms|doubleclick\.net|sentry\.io/i;

function parseArgs(argv) {
  const a = {
    urls: 'data/urls.txt', db: 'data/audit.sqlite', auth: 'auth-state.json',
    concurrency: 6, limit: 0, channel: 'msedge', newRun: false, headed: false,
    readyTimeout: 20000, maxAttempts: 3, onAuthExpired: process.stdin.isTTY ? 'prompt' : 'exit',
    executablePath: process.env.ATLAS_BROWSER_PATH || null,
    checks: 'all', // all | headings
  };
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    const v = () => argv[++i];
    switch (k) {
      case '--urls': a.urls = v(); break;
      case '--db': a.db = v(); break;
      case '--auth': a.auth = v(); break;
      case '--concurrency': a.concurrency = Number(v()); break;
      case '--limit': a.limit = Number(v()); break;
      case '--channel': a.channel = v(); break;
      case '--new-run': a.newRun = true; break;
      case '--headed': a.headed = true; break;
      case '--ready-timeout': a.readyTimeout = Number(v()); break;
      case '--max-attempts': a.maxAttempts = Number(v()); break;
      case '--on-auth-expired': a.onAuthExpired = v(); break;
      case '--checks': a.checks = v(); break;
      case '-h': case '--help':
        console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(2, 11).join('\n').replace(/^\/\/ ?/gm, ''));
        process.exit(0);
      default: throw new Error(`Unknown option ${k}`);
    }
  }
  return a;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = parseArgs(process.argv);
  if (!fs.existsSync(args.urls)) throw new Error(`URL file not found: ${args.urls}`);
  if (!fs.existsSync(args.auth)) throw new Error(`Auth state not found: ${args.auth}. Run "npm run auth" first.`);

  const { urls: allUrls, skipped } = readUrlList(args.urls);
  const store = db.openDb(args.db);

  // Resume the latest run unless --new-run.
  let runId = args.newRun ? null : db.latestRunId(store);
  const resumed = runId != null;
  if (!resumed) {
    runId = db.createRun(store, { urlsFile: path.resolve(args.urls), urlCount: allUrls.length, concurrency: args.concurrency, browser: args.channel });
  }
  const existing = db.getPageRows(store, runId);
  let pending = allUrls.filter((u) => {
    const r = existing.get(u);
    if (!r) return true;
    if (TERMINAL_STATES.has(r.state)) return false;
    return RETRYABLE.has(r.state) && r.attempts < args.maxAttempts;
  });
  if (args.limit > 0) pending = pending.slice(0, args.limit);

  console.log(`Run #${runId} (${resumed ? 'resumed' : 'new'}) — ${allUrls.length} URLs in list` +
    (Object.keys(skipped).length ? `, skipped ${JSON.stringify(skipped)}` : '') +
    `; ${pending.length} to audit with ${args.concurrency} tabs.`);
  if (!pending.length) { printSummary(store, runId); return; }

  const browser = await chromium.launch({
    headless: !args.headed,
    ...(args.executablePath ? { executablePath: args.executablePath } : args.channel && args.channel !== 'chromium' ? { channel: args.channel } : {}),
  });

  // Shared browser context, replaceable after re-authentication.
  const ctx = { context: null, gen: 0 };
  async function newContext() {
    if (ctx.context) await ctx.context.close().catch(() => {});
    ctx.context = await browser.newContext({ storageState: args.auth, viewport: { width: 1366, height: 900 }, bypassCSP: true });
    await ctx.context.route('**/*', (route) => {
      const req = route.request();
      if (ANALYTICS.test(req.url())) return route.abort('blockedbyclient');
      // Images: a 1×1 placeholder instead of the download, so Atlas shows the image element as loaded.
      if (req.resourceType() === 'image') return route.fulfill({ status: 200, contentType: 'image/gif', body: PIXEL });
      if (BLOCKED_TYPES.has(req.resourceType())) return route.abort('blockedbyclient');
      return route.continue();
    });
    ctx.gen++;
  }
  await newContext();

  // Auth gate: one prompt at a time, everyone else waits.
  let authPause = null;
  let stopRequested = false;
  async function handleAuthExpired(finalUrl) {
    if (authPause) return authPause;
    authPause = (async () => {
      console.log(`\n⚠  Sign-in expired (redirected to ${new URL(finalUrl).hostname}). Run paused.`);
      if (args.onAuthExpired !== 'prompt') {
        console.log('   Not interactive: stopping. Refresh auth with "npm run auth", then re-run to resume.');
        stopRequested = true;
        return;
      }
      console.log('   In another terminal run:  npm run auth   then press Enter here to continue (or type q to stop).');
      const answer = await ask('> ');
      if (/^q/i.test(answer.trim())) { stopRequested = true; return; }
      await newContext();
      console.log('   Reloaded auth state. Resuming.\n');
    })().finally(() => { authPause = null; });
    return authPause;
  }

  const queue = pending.map((url) => ({ url, attempts: existing.get(url)?.attempts || 0 }));
  const total = queue.length;
  let done = 0;
  const started = Date.now();
  let interrupted = false;
  process.on('SIGINT', () => {
    if (interrupted) process.exit(130);
    interrupted = true; stopRequested = true;
    console.log('\nStopping after pages in flight finish (Ctrl+C again to quit now)…');
  });

  async function auditOne(task) {
    const { siteId, contentId, pageType } = parseAtlasUrl(task.url);
    while (true) {
      if (authPause) await authPause;
      if (stopRequested) return 'stopped';
      const gen = ctx.gen;
      const page = await ctx.context.newPage();
      const t0 = Date.now();
      let res;
      try {
        res = await loadAndClassify(page, task.url, { readyTimeout: args.readyTimeout, pageType });
        if (res.state === 'ok') {
          await expandCollapsed(page); // check text inside closed accordions too
          const h = await runHeadingCheck(page, pageType);
          res = { ...res, ...h, platform: [], documents: [], docTitle: await page.title().catch(() => null) };
          if (args.checks === 'all') {
            // A failing check must not lose the page: note it and keep the rest.
            try {
              const c = await runContentChecks(page, pageType);
              res.issues = res.issues.concat(c.issues);
              res.platform = c.platform;
              res.documents = c.documents;
            } catch (e) { res.platform.push({ type: 'CHECK_ERROR', details: `content checks: ${String(e.message).split('\n')[0]}` }); }
            try {
              res.issues = res.issues.concat(await runAxe(page));
            } catch (e) { res.platform.push({ type: 'CHECK_ERROR', details: `axe: ${String(e.message).split('\n')[0]}` }); }
          }
        }
      } catch (e) {
        await page.close().catch(() => {});
        if (e instanceof AuthExpiredError) { await handleAuthExpired(e.finalUrl); continue; } // not recorded, not counted
        if (gen !== ctx.gen) continue; // context was swapped under us during re-auth
        res = { state: 'network', errorText: String(e.message).split('\n')[0].slice(0, 300) };
      }
      await page.close().catch(() => {});
      if (res.state === 'network' && gen !== ctx.gen) continue; // tab closed by re-auth, not a real failure
      task.attempts++;
      const seconds = (Date.now() - t0) / 1000;

      if (RETRYABLE.has(res.state) && task.attempts < args.maxAttempts && !stopRequested) {
        log(`retry ${task.attempts}/${args.maxAttempts - 1}`, task.url, `${res.state}: ${res.errorText || ''}`);
        await sleep(5000 * task.attempts);
        continue;
      }

      const ok = res.state === 'ok';
      const issues = ok ? res.issues : [];
      db.savePage(store, runId, {
        url: task.url, site_id: siteId, content_id: contentId,
        page_type: ok && pageType === 'other' ? res.detectedType : pageType,
        state: res.state,
        // Fail = a WCAG failure; Review = a person must decide; Advice = best practice only.
        status: !ok ? 'Not audited'
          : issues.some((x) => x.conformance === 'wcag_failure') ? 'Fail'
          : issues.some((x) => x.conformance === 'needs_review') ? 'Review'
          : issues.length ? 'Advice' : 'Pass',
        attempts: task.attempts, http_status: res.httpStatus ?? null, final_url: res.finalUrl ?? null,
        doc_title: res.docTitle ?? null, page_title: ok ? res.headings.find((x) => x.region === 'title' || x.region === 'site_title')?.text ?? null : null,
        h1_count: ok ? res.h1Count : null, heading_count: ok ? res.headingCount : null,
        hidden_heading_count: ok ? res.hiddenCount : null, issue_count: ok ? issues.length : null,
        admin_bar: ok ? (res.adminBar ? 1 : 0) : null, widget_count: ok ? res.widgetCount : null,
        error_text: res.errorText ?? null, seconds,
        headings: ok ? res.headings : [], issues,
        platform: ok ? res.platform : [], documents: ok ? res.documents : [],
      });
      done++;
      log(`${done}/${total}`, task.url, `${res.state}${ok ? ` · ${issues.length} issue(s)` : ''} · ${seconds.toFixed(1)}s`);
      return res.state;
    }
  }

  function log(prefix, url, msg) { console.log(`[${prefix}] ${msg}  ${url}`); }

  let unfinished = 0;
  async function worker() {
    while (queue.length && !stopRequested) {
      if ((await auditOne(queue.shift())) === 'stopped') unfinished++;
    }
  }
  await Promise.all(Array.from({ length: Math.min(args.concurrency, queue.length) }, worker));

  const wall = (Date.now() - started) / 1000;
  db.finishRun(store, runId, wall);
  await browser.close();
  console.log(`\nAudited ${done} page(s) in ${wall.toFixed(0)}s wall-clock (${done ? (wall / done).toFixed(2) : '-'} s/page throughput at ${args.concurrency} tabs).`);
  printSummary(store, runId);
  unfinished += queue.length;
  if (stopRequested && unfinished) {
    console.log(`\n${unfinished} page(s) not audited yet. Re-run the same command to resume run #${runId}.`);
    process.exitCode = 2;
  }
}

function ask(q) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((r) => rl.question(q, (a) => { rl.close(); r(a); }));
}

main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
