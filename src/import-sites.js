#!/usr/bin/env node
'use strict';
// Imports the Atlas site-membership export ("Total sites distribution" CSV:
// Site code, Site name, Site category name, User name, Role, Site type, Email,
// Broadcast only, Is featured) so reports can show each site's owners and
// managers with their email addresses.
//
//   node src/import-sites.js <sites-export.csv> [--db data/audit.sqlite] [--write-urls data/urls-from-export.txt]
//
// The export holds staff names and emails: keep it in data/ (git-ignored).
const fs = require('node:fs');
const path = require('node:path');
const { parseCsv } = require('./lib/csv');
const { openDb, latestRunId } = require('./lib/db');
const { writeUrlList } = require('./lib/urllist');

const COLUMNS = {
  site_id: 'site code', site_name: 'site name', category: 'site category name',
  user_name: 'user name', role: 'role', site_type: 'site type', email: 'email',
  broadcast_only: 'broadcast only', featured: 'is featured',
};
const key = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

function main() {
  const argv = process.argv.slice(2);
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const valueFlags = new Set(['--db', '--write-urls']);
  const file = argv.find((a, i) => !a.startsWith('--') && !valueFlags.has(argv[i - 1]));
  if (!file) { console.log('Usage: node src/import-sites.js <sites-export.csv> [--write-urls data/urls-from-export.txt]'); process.exit(1); }

  const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const h = rows.findIndex((r) => r.some((c) => key(c) === 'site code') && r.some((c) => key(c) === 'role'));
  if (h < 0) throw new Error('Could not find a header row with "Site code" and "Role" columns.');
  const header = rows[h].map(key);
  const idx = Object.fromEntries(Object.entries(COLUMNS).map(([n, col]) => [n, header.indexOf(col)]));
  for (const n of ['site_id', 'role']) if (idx[n] < 0) throw new Error(`Missing column: ${COLUMNS[n]}`);
  const createdOn = (rows.slice(0, h).flat().find((c) => /created on/i.test(c)) || '').replace(/^created on:\s*/i, '') || null;
  const val = (r, n) => (idx[n] >= 0 ? (r[idx[n]] || '').trim() || null : null);

  const store = openDb(get('--db', 'data/audit.sqlite'));
  const now = new Date().toISOString();
  const site = store.prepare('INSERT OR REPLACE INTO sites VALUES (?,?,?,?,?,?,?,?)');
  const person = store.prepare('INSERT OR REPLACE INTO site_people VALUES (?,?,?,?)');
  let people = 0;
  store.exec('BEGIN');
  store.exec('DELETE FROM sites; DELETE FROM site_people;'); // full snapshot
  for (const r of rows.slice(h + 1)) {
    const id = val(r, 'site_id');
    if (!id) continue;
    site.run(id, val(r, 'site_name'), val(r, 'category'), val(r, 'site_type'), val(r, 'broadcast_only'), val(r, 'featured'), now, createdOn);
    if (val(r, 'role')) { person.run(id, val(r, 'role'), val(r, 'user_name'), (val(r, 'email') || '').toLowerCase() || null); people++; }
  }
  store.exec('COMMIT');

  const one = (sql, ...p) => store.prepare(sql).get(...p);
  const all = (sql, ...p) => store.prepare(sql).all(...p);
  console.log(`Imported ${one('SELECT COUNT(*) n FROM sites').n} sites and ${people} role assignment(s) from ${path.basename(file)}${createdOn ? ` (export created ${createdOn})` : ''}.`);
  for (const r of all('SELECT role, COUNT(*) n, COUNT(DISTINCT site_id) sites FROM site_people GROUP BY role ORDER BY n DESC'))
    console.log(`  ${r.role.padEnd(16)} ${String(r.n).padStart(5)} on ${r.sites} site(s)`);
  const noOwner = one(`SELECT COUNT(*) n FROM sites WHERE site_id NOT IN (SELECT site_id FROM site_people WHERE role = 'Owner')`).n;
  if (noOwner) console.log(`  ${noOwner} site(s) have no Owner listed`);
  console.log('\nSites by category');
  for (const r of all('SELECT category, COUNT(*) n FROM sites GROUP BY category ORDER BY n DESC')) console.log(`  ${String(r.category).padEnd(40)} ${r.n}`);

  const runId = latestRunId(store);
  if (runId) {
    const audited = `SELECT DISTINCT site_id FROM pages WHERE run_id = ${runId} AND site_id IS NOT NULL`;
    console.log(`\nCompared with audit run #${runId}`);
    console.log(`  sites in export and audited      ${one(`SELECT COUNT(*) n FROM sites WHERE site_id IN (${audited})`).n}`);
    console.log(`  sites in export, not audited     ${one(`SELECT COUNT(*) n FROM sites WHERE site_id NOT IN (${audited})`).n}`);
    console.log(`  audited sites not in export      ${one(`SELECT COUNT(*) n FROM (${audited}) WHERE site_id NOT IN (SELECT site_id FROM sites)`).n}`);
  }

  const out = get('--write-urls', null);
  if (out) writeUrlList(store, out, { publishedOnly: argv.includes('--published-only') });
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
