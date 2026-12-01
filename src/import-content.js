#!/usr/bin/env node
'use strict';
// Imports the Atlas content export ("Currently published" CSV from Atlas
// analytics) into the audit database, so reports can show site name, author
// and content status. Optionally writes a URL list for the next run.
//
//   node src/import-content.js <export.csv> [--db data/audit.sqlite]
//        [--write-urls data/urls-from-export.txt] [--published-only]
//
// The export holds staff names: keep it in data/ (git-ignored), never commit it.
const fs = require('node:fs');
const path = require('node:path');
const { parseCsv } = require('./lib/csv');
const { normalizeUrl } = require('./lib/urls');
const { parseAtlasUrl } = require('./lib/pageType');
const { openDb, latestRunId } = require('./lib/db');

// Export column -> content table column. Matching ignores case and spacing.
const COLUMNS = {
  'URL': 'url',
  'Site name': 'site_name',
  'Author': 'author',
  'Author status': 'author_status',
  'Creator': 'creator',
  'Content type': 'content_type',
  'Content subtype': 'content_subtype',
  'Content status': 'content_status',
  'Content title': 'content_title',
  'Content first published date': 'first_published',
  'Content publish start datetime': 'publish_start',
  'Content publish end datetime': 'publish_end',
  'Event start date': 'event_start',
  'Event end date': 'event_end',
  'Last validated datetime': 'last_validated',
  'Is validation expired': 'validation_expired',
  'Is must read': 'must_read',
};
const key = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

function main() {
  const argv = process.argv.slice(2);
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const file = argv.find((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--db' && argv[argv.indexOf(a) - 1] !== '--write-urls');
  if (!file) { console.log('Usage: node src/import-content.js <export.csv> [--write-urls data/urls-from-export.txt] [--published-only]'); process.exit(1); }

  const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  // The export starts with a title line and a "Created On" line; find the header row.
  const h = rows.findIndex((r) => r.some((c) => key(c) === 'url') && r.some((c) => key(c) === 'site name'));
  if (h < 0) throw new Error('Could not find a header row with "URL" and "Site name" columns.');
  const header = rows[h].map(key);
  const idx = {};
  for (const [col, name] of Object.entries(COLUMNS)) idx[name] = header.indexOf(key(col));
  const missing = Object.entries(idx).filter(([, i]) => i < 0).map(([n]) => n);
  if (missing.includes('url')) throw new Error('No URL column.');
  if (missing.length) console.log(`Note: columns not found (left empty): ${missing.join(', ')}`);
  const createdOn = (rows.slice(0, h).flat().find((c) => /created on/i.test(c)) || '').replace(/^created on:\s*/i, '');

  const store = openDb(get('--db', 'data/audit.sqlite'));
  const names = Object.keys(COLUMNS).map((c) => COLUMNS[c]);
  const insert = store.prepare(`INSERT OR REPLACE INTO content (${['site_id', ...names, 'imported_at', 'source_file', 'export_created'].join(',')})
    VALUES (${Array(names.length + 4).fill('?').join(',')})`);
  const now = new Date().toISOString();
  let n = 0, bad = 0;
  store.exec('BEGIN');
  store.exec('DELETE FROM content'); // each import is a full snapshot
  for (const r of rows.slice(h + 1)) {
    if (r.length < 2) continue;
    const norm = normalizeUrl(r[idx.url] || '');
    if (!norm.url) { bad++; continue; }
    const vals = names.map((name) => (name === 'url' ? norm.url : idx[name] >= 0 ? (r[idx[name]] || '').trim() || null : null));
    insert.run(parseAtlasUrl(norm.url).siteId, ...vals, now, path.basename(file), createdOn || null);
    n++;
  }
  store.exec('COMMIT');
  console.log(`Imported ${n} content item(s) from ${path.basename(file)}${createdOn ? ` (export created ${createdOn})` : ''}${bad ? `; ${bad} row(s) without a usable URL skipped` : ''}.`);

  const one = (sql, ...p) => store.prepare(sql).get(...p);
  const all = (sql, ...p) => store.prepare(sql).all(...p);
  console.log('\nContent in the export');
  for (const r of all('SELECT content_type t, content_status s, COUNT(*) n FROM content GROUP BY t, s ORDER BY n DESC')) console.log(`  ${String(r.t).padEnd(8)} ${String(r.s).padEnd(12)} ${r.n}`);
  console.log(`  sites: ${one('SELECT COUNT(DISTINCT site_id) n FROM content').n} · authors: ${one('SELECT COUNT(DISTINCT author) n FROM content').n} (${one("SELECT COUNT(DISTINCT author) n FROM content WHERE author_status = 'InActive'").n} inactive)`);

  // Coverage against the latest audit run.
  const runId = latestRunId(store);
  if (runId) {
    console.log(`\nCompared with audit run #${runId}`);
    const auditedPages = `SELECT url FROM pages WHERE run_id = ${runId} AND page_type != 'landing'`;
    console.log(`  in export and audited          ${one(`SELECT COUNT(*) n FROM content WHERE url IN (${auditedPages})`).n}`);
    console.log(`  in export, not audited         ${one(`SELECT COUNT(*) n FROM content WHERE url NOT IN (${auditedPages})`).n}`);
    console.log(`  audited, not in export         ${one(`SELECT COUNT(*) n FROM pages WHERE run_id = ? AND page_type != 'landing' AND url NOT IN (SELECT url FROM content)`, runId).n}`);
    console.log('  audit state vs export status (audited pages in the export):');
    for (const r of all(`SELECT p.state, c.content_status s, COUNT(*) n FROM pages p JOIN content c ON c.url = p.url WHERE p.run_id = ? GROUP BY p.state, s ORDER BY n DESC`, runId))
      console.log(`    ${r.state.padEnd(18)} ${String(r.s).padEnd(12)} ${r.n}`);
  }

  const out = get('--write-urls', null);
  if (out) {
    const publishedOnly = argv.includes('--published-only');
    const urls = all(`SELECT url FROM content ${publishedOnly ? "WHERE content_status = 'Published'" : ''} ORDER BY site_id, url`).map((r) => r.url);
    const sites = all(`SELECT DISTINCT site_id FROM content WHERE site_id IS NOT NULL ${publishedOnly ? "AND content_status = 'Published'" : ''} ORDER BY site_id`);
    const origin = urls.length ? new URL(urls[0]).origin : 'https://atlas.fcps.edu';
    const landing = sites.map((r) => `${origin}/site/${r.site_id}/dashboard`);
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, [...landing, ...urls].join('\n') + '\n');
    console.log(`\nWrote ${out}: ${landing.length} site home pages + ${urls.length} content URLs${publishedOnly ? ' (published only)' : ''}.`);
  }
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
