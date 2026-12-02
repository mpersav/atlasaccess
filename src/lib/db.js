'use strict';
// SQLite store (Node's built-in node:sqlite, Node >= 22.13). Each page is
// written in its own transaction as soon as it finishes, so a crash loses at
// most the pages that were in flight.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  urls_file TEXT,
  url_count INTEGER,
  concurrency INTEGER,
  browser TEXT,
  wall_seconds REAL
);
CREATE TABLE IF NOT EXISTS pages (
  run_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  site_id TEXT,
  content_id TEXT,
  page_type TEXT,
  state TEXT,            -- ok | page_unavailable | event_unavailable | page_not_found | site_deactivated | timeout | network
  status TEXT,           -- Pass | Review | Not audited
  attempts INTEGER DEFAULT 0,
  http_status INTEGER,
  final_url TEXT,
  doc_title TEXT,
  page_title TEXT,       -- author/site H1 text
  h1_count INTEGER,      -- H1s in author regions (title + body)
  heading_count INTEGER, -- headings in author regions, excluding hidden
  hidden_heading_count INTEGER,
  issue_count INTEGER,
  admin_bar INTEGER,     -- 1 if header.ContentAdminBar was present (excluded)
  widget_count INTEGER,
  error_text TEXT,
  seconds REAL,          -- time for the final attempt
  audited_at TEXT,
  PRIMARY KEY (run_id, url)
);
CREATE TABLE IF NOT EXISTS headings (
  run_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  seq INTEGER NOT NULL,
  region TEXT,           -- title | site_title | body | widget_title | widget_body
  widget_index INTEGER,
  level INTEGER,
  text TEXT,
  tag TEXT,
  hidden INTEGER,        -- hidden from the accessibility tree
  PRIMARY KEY (run_id, url, seq)
);
CREATE TABLE IF NOT EXISTS issues (
  run_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  seq INTEGER NOT NULL,
  issue_type TEXT,
  rule_id TEXT,
  severity TEXT,
  wcag TEXT,             -- related WCAG criterion
  conformance TEXT,      -- wcag_failure | best_practice | needs_review
  region TEXT,
  heading_level INTEGER,
  heading_text TEXT,
  details TEXT,
  PRIMARY KEY (run_id, url, seq)
);
CREATE INDEX IF NOT EXISTS idx_pages_state ON pages(run_id, state);
-- Problems in Simpplr's template (not fixable by authors), e.g. a cover image
-- rendered with no alt attribute. Reported once per type, never per page.
CREATE TABLE IF NOT EXISTS platform_findings (
  run_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  seq INTEGER NOT NULL,
  finding_type TEXT,
  details TEXT,
  snippet TEXT,
  PRIMARY KEY (run_id, url, seq)
);
-- Links from author content to documents (PDF, Word, ...), for a later document audit.
CREATE TABLE IF NOT EXISTS documents (
  run_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  seq INTEGER NOT NULL,
  href TEXT,
  link_text TEXT,
  file_type TEXT,
  PRIMARY KEY (run_id, url, seq)
);
-- Snapshot of the Atlas content export (src/import-content.js). Holds staff
-- names: the database stays in data/, never committed.
CREATE TABLE IF NOT EXISTS content (
  url TEXT PRIMARY KEY,
  site_id TEXT,
  site_name TEXT,
  author TEXT,
  author_status TEXT,
  creator TEXT,
  content_type TEXT,
  content_subtype TEXT,
  content_status TEXT,
  content_title TEXT,
  first_published TEXT,
  publish_start TEXT,
  publish_end TEXT,
  event_start TEXT,
  event_end TEXT,
  last_validated TEXT,
  validation_expired TEXT,
  must_read TEXT,
  imported_at TEXT,
  source_file TEXT,
  export_created TEXT
);
CREATE INDEX IF NOT EXISTS idx_content_site ON content(site_id);
-- Snapshot of the Atlas site-membership export (src/import-sites.js).
-- Holds staff names and emails: never committed.
CREATE TABLE IF NOT EXISTS sites (
  site_id TEXT PRIMARY KEY,
  site_name TEXT,
  category TEXT,
  site_type TEXT,
  broadcast_only TEXT,
  featured TEXT,
  imported_at TEXT,
  export_created TEXT
);
CREATE TABLE IF NOT EXISTS site_people (
  site_id TEXT NOT NULL,
  role TEXT NOT NULL,      -- Owner | Manager | Content Manager
  user_name TEXT,
  email TEXT,
  PRIMARY KEY (site_id, role, email)
);
`;

function openDb(file) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
  db.exec(SCHEMA);
  // Databases created before the conformance column existed.
  const cols = db.prepare('PRAGMA table_info(issues)').all().map((c) => c.name);
  // Columns added after the first release: add them to older databases.
  const ADDED = { conformance: 'TEXT', element: 'TEXT', selector: 'TEXT', snippet: 'TEXT', image_src: 'TEXT', fix_by: 'TEXT', check_area: 'TEXT' };
  for (const [c, t] of Object.entries(ADDED)) if (!cols.includes(c)) db.exec(`ALTER TABLE issues ADD COLUMN ${c} ${t}`);
  return db;
}

function createRun(db, info) {
  const r = db.prepare(
    'INSERT INTO runs (started_at, urls_file, url_count, concurrency, browser) VALUES (?,?,?,?,?)'
  ).run(new Date().toISOString(), info.urlsFile, info.urlCount, info.concurrency, info.browser);
  return Number(r.lastInsertRowid);
}

function latestRunId(db) {
  const row = db.prepare('SELECT id FROM runs ORDER BY id DESC LIMIT 1').get();
  return row ? row.id : null;
}

function finishRun(db, runId, wallSeconds) {
  db.prepare('UPDATE runs SET finished_at = ?, wall_seconds = COALESCE(wall_seconds,0) + ? WHERE id = ?')
    .run(new Date().toISOString(), wallSeconds, runId);
}

function getPageRows(db, runId) {
  const map = new Map();
  for (const r of db.prepare('SELECT url, state, attempts FROM pages WHERE run_id = ?').all(runId)) map.set(r.url, r);
  return map;
}

function savePage(db, runId, p) {
  const cols = ['run_id', 'url', 'site_id', 'content_id', 'page_type', 'state', 'status', 'attempts',
    'http_status', 'final_url', 'doc_title', 'page_title', 'h1_count', 'heading_count',
    'hidden_heading_count', 'issue_count', 'admin_bar', 'widget_count', 'error_text', 'seconds', 'audited_at'];
  const row = { ...p, run_id: runId, audited_at: new Date().toISOString() };
  const values = cols.map((c) => (row[c] === undefined ? null : row[c]));
  db.exec('BEGIN');
  try {
    db.prepare(`INSERT OR REPLACE INTO pages (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...values);
    db.prepare('DELETE FROM headings WHERE run_id = ? AND url = ?').run(runId, p.url);
    db.prepare('DELETE FROM issues WHERE run_id = ? AND url = ?').run(runId, p.url);
    const hs = db.prepare('INSERT INTO headings VALUES (?,?,?,?,?,?,?,?,?)');
    (p.headings || []).forEach((h, i) =>
      hs.run(runId, p.url, i + 1, h.region, h.widgetIndex ?? null, h.level, h.text, h.tag, h.hidden ? 1 : 0));
    const is = db.prepare(`INSERT INTO issues (run_id, url, seq, issue_type, rule_id, severity, wcag, conformance,
      region, heading_level, heading_text, details, element, selector, snippet, image_src, fix_by, check_area)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const clip = (v, n) => (v == null ? null : String(v).slice(0, n));
    (p.issues || []).forEach((x, i) =>
      is.run(runId, p.url, i + 1, x.issueType, x.ruleId, x.severity, x.wcag, x.conformance ?? null, x.region,
        x.headingLevel ?? null, x.headingText ?? null, x.details ?? null, clip(x.element, 300), clip(x.selector, 500),
        clip(x.snippet, 500), clip(x.imageSrc, 1000), x.fixBy ?? null, x.area ?? 'headings'));
    db.prepare('DELETE FROM platform_findings WHERE run_id = ? AND url = ?').run(runId, p.url);
    const pf = db.prepare('INSERT INTO platform_findings VALUES (?,?,?,?,?,?)');
    (p.platform || []).forEach((x, i) => pf.run(runId, p.url, i + 1, x.type, x.details ?? null, clip(x.snippet, 500)));
    db.prepare('DELETE FROM documents WHERE run_id = ? AND url = ?').run(runId, p.url);
    const ds = db.prepare('INSERT INTO documents VALUES (?,?,?,?,?,?)');
    (p.documents || []).forEach((x, i) => ds.run(runId, p.url, i + 1, clip(x.href, 1000), clip(x.text, 300), x.fileType));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

module.exports = { openDb, createRun, latestRunId, finishRun, getPageRows, savePage };
