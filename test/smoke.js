'use strict';
// End-to-end smoke test against the mock Atlas server. Uses bundled Chromium
// (or ATLAS_BROWSER_PATH) instead of Edge so it runs anywhere.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const { start } = require('./mock-atlas/server');

const ROOT = path.join(__dirname, '..');
const TMP = path.join(__dirname, 'tmp');

// Async spawn: the mock server lives in this process, so we must not block the event loop.
function audit(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', path.join(ROOT, 'src/audit.js'),
      '--channel', 'chromium', '--auth', path.join(TMP, 'auth.json'), '--db', path.join(TMP, 'audit.sqlite'),
      '--ready-timeout', '3000', '--on-auth-expired', 'exit', '--concurrency', '4', ...args],
    { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => {
      if (process.env.VERBOSE) console.log(stdout, stderr);
      resolve({ status, stdout, stderr });
    });
  });
}

(async () => {
  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.writeFileSync(path.join(TMP, 'auth.json'), JSON.stringify({ cookies: [], origins: [] }));
  const server = await start();
  const base = `http://127.0.0.1:${server.address().port}`;
  const urls = ['/site/s1/page/p1', '/site/s1/event/e1', '/site/s1/dashboard', '/site/s2/page/gone',
    '/site/s2/event/gone', '/site/s3/page/x', '/site/s1/page/slow', '/site/s1/page/flaky', '/site/s4/dashboard', '/site/s5/dashboard', '/site/s1/page/mentions', '/site/s1/album/a1', '/site/s6/page/p2',
    '/site/s1/page/p1/', '/site/s1', '/site/s1/landing-page/dashboard/', '/site/s1/file/abc', '/docs/handbook.pdf', '# comment', ''].map((u) => (u.startsWith('/') ? base + u : u));
  fs.writeFileSync(path.join(TMP, 'urls.txt'), urls.join('\n'));
  fs.writeFileSync(path.join(TMP, 'expired.txt'), `${base}/site/s1/page/expired\n`);

  try {
    // Run 1: everything, max 2 attempts.
    let r = await audit(['--urls', path.join(TMP, 'urls.txt'), '--max-attempts', '2']);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    const db = new DatabaseSync(path.join(TMP, 'audit.sqlite'));
    const page = (p) => db.prepare('SELECT * FROM pages WHERE url = ?').get(base + p);
    // Heading issues only (Phase 2 checks are asserted separately).
    const issues = (p) => db.prepare("SELECT issue_type, region, heading_level, details FROM issues WHERE url = ? AND check_area = 'headings' ORDER BY seq").all(base + p);
    const count = db.prepare('SELECT COUNT(*) n FROM pages').get().n;
    assert.equal(count, 13, 'dedupe + skip rules (incl. 3 landing-page forms): 13 unique page URLs');

    const states = Object.fromEntries(db.prepare('SELECT url, state FROM pages').all().map((x) => [x.url.replace(base, ''), x.state]));
    assert.deepEqual(states, {
      '/site/s1/page/p1': 'ok', '/site/s1/event/e1': 'ok', '/site/s1/dashboard': 'ok',
      '/site/s2/page/gone': 'page_unavailable', '/site/s2/event/gone': 'event_unavailable',
      '/site/s3/page/x': 'site_deactivated', '/site/s1/page/slow': 'timeout', '/site/s1/page/flaky': 'ok',
      '/site/s4/dashboard': 'site_deactivated', '/site/s5/dashboard': 'page_not_found', '/site/s1/page/mentions': 'ok', '/site/s1/album/a1': 'ok', '/site/s6/page/p2': 'ok',
    });
    assert.equal(page('/site/s1/page/flaky').attempts, 2, 'network drop retried');
    assert.equal(page('/site/s1/page/slow').attempts, 2);

    // Content page: admin bar/nav/breadcrumb/related excluded; opacity:0 heading counted; display:none + aria-hidden not.
    const p1 = page('/site/s1/page/p1');
    assert.equal(p1.page_type, 'content');
    assert.equal(p1.admin_bar, 1);
    assert.equal(p1.hidden_heading_count, 2);
    assert.equal(p1.h1_count, 2);
    assert.deepEqual(issues('/site/s1/page/p1').map((i) => i.issue_type), ['SKIPPED_LEVEL', 'EMPTY_HEADING', 'SKIPPED_LEVEL', 'MULTIPLE_H1']);
    assert.match(issues('/site/s1/page/p1')[0].details, /page title \(H1\) → H3/);
    assert.equal(p1.status, 'Advice', 'best-practice issues only');

    assert.equal(page('/site/s1/album/a1').page_type, 'album');

    // Phase 2: one of each content problem; template parts ignored.
    const p2 = db.prepare('SELECT issue_type, conformance, fix_by, check_area, selector, snippet FROM issues WHERE url = ?').all(base + '/site/s6/page/p2');
    const types = new Set(p2.map((i) => i.issue_type));
    for (const t of ['AXE_IMAGE_ALT', 'AXE_LINK_NAME', 'AXE_COLOR_CONTRAST', 'IMAGE_MAYBE_INFORMATIVE', 'ALT_TEXT_QUALITY',
      'TABLE_NO_HEADERS', 'LAYOUT_TABLE', 'TABLE_NO_CAPTION', 'VAGUE_LINK_TEXT', 'URL_AS_LINK_TEXT', 'DOCUMENT_LINK_UNLABELED',
      'NEW_WINDOW_NO_WARNING', 'SAME_TEXT_DIFFERENT_LINKS', 'FAKE_HEADING', 'FAKE_LIST', 'EMOJI_START', 'SENSORY_INSTRUCTION',
      'EMBED_TITLE_MEANINGLESS', 'VIDEO_CHECK_CAPTIONS']) assert.ok(types.has(t), `phase 2 check found ${t}`);
    assert.equal(p2.filter((i) => i.issue_type === 'ALT_TEXT_QUALITY').length, 3, 'file-name alt, "image of" alt, alt ending in "image"');
    assert.ok(!p2.some((i) => /related|Related content/i.test(String(i.selector) + String(i.snippet))), 'related content never reported');
    assert.equal(p2.find((i) => i.issue_type === 'AXE_IMAGE_ALT').conformance, 'wcag_failure');
    assert.equal(p2.filter((i) => i.issue_type === 'URL_AS_LINK_TEXT').length, 1, 'per-link advice merged per page');
    assert.match(db.prepare("SELECT details FROM issues WHERE url = ? AND issue_type = 'URL_AS_LINK_TEXT'").get(base + '/site/s6/page/p2').details, /^3 links use/);
    assert.equal(page('/site/s6/page/p2').status, 'Fail');
    const nw = db.prepare("SELECT element, details FROM issues WHERE url = ? AND issue_type = 'NEW_WINDOW_NO_WARNING'").all(base + '/site/s6/page/p2');
    assert.deepEqual(nw.map((x) => x.element), ['Staff portal'], 'new tab: only the Atlas page link, not external apps or documents');
    assert.equal(p2.find((i) => i.issue_type === 'AXE_IMAGE_ALT').fix_by, 'Site owner');
    // Image-only headings: alt text names the heading (even before the image loads); no alt → specific message.
    const empt = db.prepare("SELECT details, snippet FROM issues WHERE url = ? AND issue_type = 'EMPTY_HEADING' AND heading_level = 2").all(base + '/site/s6/page/p2');
    assert.deepEqual(empt.map((x) => x.details), ['H2 contains only an image with no alt text']);
    assert.match(empt[0].snippet, /banner2/);
    assert.ok(db.prepare("SELECT 1 FROM headings WHERE url = ? AND text = 'reminders image'").get(base + '/site/s6/page/p2'), 'image alt used as heading text');
    assert.ok(db.prepare("SELECT 1 FROM issues WHERE url = ? AND issue_type = 'ALT_TEXT_QUALITY' AND details LIKE '%ends with ' || char(34) || 'image%'").get(base + '/site/s6/page/p2'), 'alt ending in "image" flagged');
    // Accordions: text in collapsed panels (hidden="until-found", closed <details>) is checked.
    const acc = db.prepare("SELECT issue_type, element, heading_level FROM issues WHERE url = ? AND (element IN ('Read more','Learn more') OR (issue_type = 'EMPTY_HEADING' AND heading_level = 4))").all(base + '/site/s6/page/p2');
    assert.ok(acc.some((x) => x.issue_type === 'EMPTY_HEADING'), 'empty heading inside a closed accordion found');
    assert.ok(acc.some((x) => x.element === 'Read more'), 'link inside hidden=until-found panel checked');
    assert.ok(acc.some((x) => x.element === 'Learn more'), 'link inside closed <details> checked');
    assert.equal(p2.find((i) => i.issue_type === 'TABLE_NO_HEADERS').conformance, 'needs_review');
    assert.ok(!types.has('AXE_HEADING_ORDER') && !types.has('AXE_REGION'), 'heading/landmark rules left to custom checks');
    const pf = db.prepare('SELECT finding_type FROM platform_findings WHERE url = ?').all(base + '/site/s6/page/p2').map((r) => r.finding_type);
    assert.deepEqual(pf, ['COVER_IMAGE_NO_ALT_ATTRIBUTE']);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM documents WHERE url = ?').get(base + '/site/s6/page/p2').n, 1);
    // Clean pages stay clean: the event has no Phase 2 issues either.
    assert.equal(db.prepare("SELECT COUNT(*) n FROM issues WHERE url = ? AND check_area != 'headings' AND issue_type != 'NEW_WINDOW_NO_WARNING'").get(base + '/site/s1/event/e1').n, 0);

    // Event: template "Event" H1 and sidebar "Location"/"Author" H3s are excluded → clean.
    const e1 = page('/site/s1/event/e1');
    assert.equal(e1.page_type, 'event');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM issues WHERE url = ? AND check_area = 'headings'").get(base + '/site/s1/event/e1').n, 0);
    assert.equal(page('/site/s1/album/a1').status, 'Pass');

    // Landing: all 4 widgets loaded (stability wait), list widget excluded.
    const d = page('/site/s1/dashboard');
    assert.equal(d.page_type, 'landing');
    assert.equal(d.widget_count, 7, 'waited for all widgets; untitled empty container not counted as a widget');
    assert.deepEqual(issues('/site/s1/dashboard').map((i) => i.issue_type),
      ['HEADING_OUTRANKS_WIDGET', 'SKIPPED_LEVEL', 'EMPTY_HEADING', 'HEADING_OUTRANKS_WIDGET', 'HEADING_OUTRANKS_WIDGET']);
    assert.match(issues('/site/s1/dashboard')[4].details, /outranks its widget title \(H3\)/, 'untitled rich text inherits the container title');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM headings WHERE text = 'Help'").get().n, 1, 'container title recorded once');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM issues WHERE url = ? AND issue_type = 'EMBED_TITLE_MEANINGLESS'").get(base + '/site/s1/dashboard').n, 1, 'widget iframe title="undefined"');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM issues WHERE url = ? AND snippet LIKE '%Jane Doe%'").get(base + '/site/s1/dashboard').n, 0, 'people list widget not audited');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM issues WHERE url = ? AND snippet LIKE '%AppsGrid%'").get(base + '/site/s1/dashboard').n, 0, 'Apps widget (template) not audited');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM headings WHERE text = 'Health Plans'").get().n, 1, 'nested widget heading counted once');

    // Run 2: resume with a higher attempt cap → only the timeout page is retried.
    r = await audit(['--urls', path.join(TMP, 'urls.txt'), '--max-attempts', '3']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /resumed\) — 13 URLs in list.*; 1 to audit/);
    assert.equal(page('/site/s1/page/slow').attempts, 3);

    // Run 3: SSO redirect → stops, records nothing.
    r = await audit(['--urls', path.join(TMP, 'expired.txt'), '--new-run']);
    assert.equal(r.status, 2, r.stdout);
    assert.match(r.stdout, /Sign-in expired/);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM pages WHERE url LIKE '%expired%'").get().n, 0);

    // Export works.
    const ex = spawnSync(process.execPath, ['--no-warnings=ExperimentalWarning', path.join(ROOT, 'src/export-csv.js'),
      '--db', path.join(TMP, 'audit.sqlite'), '--run', '1', '--out', path.join(TMP, 'export')], { encoding: 'utf8' });
    assert.equal(ex.status, 0, ex.stderr);
    const csv = fs.readFileSync(path.join(TMP, 'export', 'issues.csv'), 'utf8');
    assert.match(csv.split('\n')[0], /^\uFEFFissue_id,.*how_to_fix,suggested_fix_by,.*decision,status,notes\r?$/);
    assert.match(csv, /Change ""Team A"" from Heading 3 to Heading 2/); // CSV doubles quotes
    assert.match(csv.split('\n')[0], /^\uFEFFissue_id,fix_group,/);
    const groups = fs.readFileSync(path.join(TMP, 'export', 'fix_groups.csv'), 'utf8').split('\r\n');
    assert.match(groups[0], /^\uFEFFfix_group,priority,site_name,/);
    assert.match(groups[1], /^G-[0-9A-F]{8},1,/, 'WCAG failures first');
    assert.ok(groups.length > 5 && groups.length - 2 < csv.split('\r\n').length - 2, 'fewer groups than issues');

    console.log('smoke test passed');
  } finally {
    server.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
