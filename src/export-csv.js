#!/usr/bin/env node
'use strict';
// Exports a run to reports/<date>-run<N>/{pages,issues,headings}.csv
//   node src/export-csv.js [--db data/audit.sqlite] [--run N] [--out reports/...]
//
// LEGACY_* below must match the header rows of the first run's CSVs so old
// spreadsheets keep working. heading-audit-worker.js isn't in this repo, so
// these are placeholders: paste the old header rows and adjust the mapping.
const fs = require('node:fs');
const path = require('node:path');
const { openDb, latestRunId } = require('./lib/db');

const PAGES = [
  // [csv column, sql expression]   — legacy columns first, then new ones
  ['url', 'p.url'], ['site_id', 'p.site_id'], ['title', 'p.page_title'], ['status', 'p.status'],
  ['h1_count', 'p.h1_count'], ['heading_count', 'p.heading_count'], ['issue_count', 'p.issue_count'],
  ['error', 'p.error_text'],
  ['state', 'p.state'], ['page_type', 'p.page_type'], ['attempts', 'p.attempts'],
  ['hidden_heading_count', 'p.hidden_heading_count'], ['admin_bar', 'p.admin_bar'], ['seconds', 'p.seconds'], ['audited_at', 'p.audited_at'],
  // From the content export (empty until src/import-content.js has run).
  ['site_name', `(SELECT site_name FROM content c2 WHERE c2.site_id = p.site_id AND c2.site_name IS NOT NULL LIMIT 1)`], ['author', 'c.author'], ['author_status', 'c.author_status'],
  ['content_status', 'c.content_status'], ['last_validated', 'c.last_validated'],
];
const ISSUES = [
  ['url', 'i.url'], ['site_id', 'p.site_id'], ['title', 'p.page_title'], ['issue_type', 'i.issue_type'],
  ['severity', 'i.severity'], ['heading_level', 'i.heading_level'], ['heading_text', 'i.heading_text'], ['details', 'i.details'],
  ['region', 'i.region'], ['state', 'p.state'], ['page_type', 'p.page_type'], ['rule_id', 'i.rule_id'],
  ['conformance', `CASE COALESCE(i.conformance, 'best_practice') WHEN 'wcag_failure' THEN 'WCAG failure' WHEN 'needs_review' THEN 'Needs review' ELSE 'Best practice' END`],
  ['wcag', `CASE COALESCE(i.conformance, 'best_practice') WHEN 'wcag_failure' THEN 'WCAG ' || i.wcag WHEN 'best_practice' THEN 'Best practice (helps ' || i.wcag || ')' ELSE 'Review against ' || i.wcag END`],
  ['site_name', `(SELECT site_name FROM content c2 WHERE c2.site_id = p.site_id AND c2.site_name IS NOT NULL LIMIT 1)`], ['author', 'c.author'], ['author_status', 'c.author_status'],
];
const HEADINGS = [
  ['url', 'h.url'], ['site_id', 'p.site_id'], ['position', 'h.seq'], ['level', 'h.level'], ['text', 'h.text'],
  ['region', 'h.region'], ['state', 'p.state'], ['page_type', 'p.page_type'], ['widget_index', 'h.widget_index'], ['tag', 'h.tag'], ['hidden', 'h.hidden'],
];

const esc = (v) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function writeCsv(store, file, cols, from, runId) {
  const sql = `SELECT ${cols.map(([n, e]) => `${e} AS "${n}"`).join(', ')} ${from}`;
  const rows = store.prepare(sql).all(runId);
  const out = ['﻿' + cols.map((c) => c[0]).join(',')]; // BOM so Excel reads UTF-8
  for (const r of rows) out.push(cols.map((c) => esc(r[c[0]])).join(','));
  fs.writeFileSync(file, out.join('\r\n') + '\r\n');
  return rows.length;
}

if (require.main === module) {
  const argv = process.argv;
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const store = openDb(get('--db', 'data/audit.sqlite'));
  const runId = Number(get('--run', latestRunId(store)));
  if (!runId) { console.log('No runs yet.'); process.exit(0); }
  const outDir = get('--out', path.join('reports', `${new Date().toISOString().slice(0, 10)}-run${runId}`));
  fs.mkdirSync(outDir, { recursive: true });
  const n1 = writeCsv(store, path.join(outDir, 'pages.csv'), PAGES, 'FROM pages p LEFT JOIN content c ON c.url = p.url WHERE p.run_id = ? ORDER BY p.site_id, p.url', runId);
  const n2 = writeCsv(store, path.join(outDir, 'issues.csv'), ISSUES, 'FROM issues i JOIN pages p ON p.run_id = i.run_id AND p.url = i.url LEFT JOIN content c ON c.url = p.url WHERE i.run_id = ? ORDER BY p.site_id, i.url, i.seq', runId);
  const n3 = writeCsv(store, path.join(outDir, 'headings.csv'), HEADINGS, 'FROM headings h JOIN pages p ON p.run_id = h.run_id AND p.url = h.url WHERE h.run_id = ? ORDER BY p.site_id, h.url, h.seq', runId);
  console.log(`Wrote ${outDir}: pages.csv (${n1}), issues.csv (${n2}), headings.csv (${n3})`);
}

module.exports = { writeCsv };
