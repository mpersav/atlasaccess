#!/usr/bin/env node
'use strict';
// Exports a run to reports/<date>-run<N>/{pages,issues,fix_groups,headings,sites,platform,documents}.csv
//   node src/export-csv.js [--db data/audit.sqlite] [--run N] [--out reports/...]
//
// LEGACY_* below must match the header rows of the first run's CSVs so old
// spreadsheets keep working. heading-audit-worker.js isn't in this repo, so
// these are placeholders: paste the old header rows and adjust the mapping.
const fs = require('node:fs');
const path = require('node:path');
const { openDb, latestRunId } = require('./lib/db');
const { howToFix, issueId, ISSUE_LABEL } = require('./lib/fixes');
const { groupIdOf, buildGroups, GROUP_COLUMNS } = require('./lib/groups');

// Site details and people (from src/import-sites.js; site name falls back to
// the content export). People are "Name <email>; ..." so they paste into Outlook.
const people = (site, role) =>
  `(SELECT group_concat(COALESCE(sp.user_name, '') || ' <' || COALESCE(sp.email, '') || '>', '; ') FROM site_people sp WHERE sp.site_id = ${site} AND sp.role = '${role}')`;
const siteCols = (site) => [
  ['site_name', `COALESCE((SELECT s.site_name FROM sites s WHERE s.site_id = ${site}), (SELECT c2.site_name FROM content c2 WHERE c2.site_id = ${site} AND c2.site_name IS NOT NULL LIMIT 1))`],
  ['site_category', `(SELECT s.category FROM sites s WHERE s.site_id = ${site})`],
  ['site_owners', people(site, 'Owner')],
  ['site_managers', people(site, 'Manager')],
  ['site_content_managers', people(site, 'Content Manager')],
];

const PAGES = [
  // [csv column, sql expression]   — legacy columns first, then new ones
  ['url', 'p.url'], ['site_id', 'p.site_id'], ['title', 'p.page_title'], ['status', 'p.status'],
  ['h1_count', 'p.h1_count'], ['heading_count', 'p.heading_count'], ['issue_count', 'p.issue_count'],
  ['error', 'p.error_text'],
  ['state', 'p.state'], ['page_type', 'p.page_type'], ['attempts', 'p.attempts'],
  ['hidden_heading_count', 'p.hidden_heading_count'], ['admin_bar', 'p.admin_bar'], ['seconds', 'p.seconds'], ['audited_at', 'p.audited_at'],
  // From the exports (empty until src/import-content.js / src/import-sites.js have run).
  ...siteCols('p.site_id'), ['author', 'c.author'], ['author_status', 'c.author_status'],
  ['content_status', 'c.content_status'], ['last_validated', 'c.last_validated'],
];
// Ordered for triage: what and where first, then the fix, then details.
const ISSUES = [
  ...siteCols('p.site_id').slice(0, 1),
  ['page_title', 'p.page_title'], ['url', 'i.url'], ['page_type', 'p.page_type'], ['content_status', 'c.content_status'],
  ['issue_type', 'i.issue_type'],
  ['what_is_wrong', 'i.details'], ['suggested_fix_by', "COALESCE(i.fix_by, 'Admin')"],
  ['conformance', `CASE COALESCE(i.conformance, 'best_practice') WHEN 'wcag_failure' THEN 'WCAG failure' WHEN 'needs_review' THEN 'Needs review' ELSE 'Best practice' END`],
  ['wcag', `CASE COALESCE(i.conformance, 'best_practice') WHEN 'wcag_failure' THEN 'WCAG ' || i.wcag WHEN 'best_practice' THEN CASE WHEN COALESCE(i.wcag, '') = '' THEN 'Best practice' ELSE 'Best practice (helps ' || i.wcag || ')' END ELSE 'Review against ' || i.wcag END`],
  ['severity', 'i.severity'], ['check_area', "COALESCE(i.check_area, 'headings')"],
  ['element', "COALESCE(i.element, i.heading_text)"], ['image_src', 'i.image_src'], ['snippet', 'i.snippet'],
  ['heading_level', 'i.heading_level'], ['heading_text', 'i.heading_text'], ['region', 'i.region'], ['selector', 'i.selector'],
  ['author', 'c.author'], ['author_status', 'c.author_status'],
  ...siteCols('p.site_id').slice(1),
  ['site_id', 'p.site_id'], ['rule_id', 'i.rule_id'], ['state', 'p.state'],
];
// Computed per row (see src/lib/fixes.js) and inserted after these columns.
const ISSUE_EXTRAS = {
  after: { issue_type: ['issue'], what_is_wrong: ['how_to_fix'] },
  first: ['issue_id', 'fix_group'],
  last: ['decision', 'status', 'notes'], // filled in by admins
};
function issueExtras(row, seen) {
  const r = { ...row, details: row.what_is_wrong, element: row.selector == null ? null : row.element };
  const k = [r.url, r.issue_type, r.region, r.heading_level, r.heading_text].join('|');
  const occ = (seen.get(k) || 0) + 1;
  seen.set(k, occ);
  const conf = { 'WCAG failure': 'WCAG failure', 'Needs review': 'Needs review' }[row.conformance] || 'Best practice';
  return {
    issue_id: issueId(r, occ), fix_group: groupIdOf({ ...row, conformance: conf }), issue: ISSUE_LABEL[r.issue_type] || r.issue_type,
    how_to_fix: howToFix(r), decision: '', status: '', notes: '',
  };
}
const HEADINGS = [
  ['url', 'h.url'], ['site_id', 'p.site_id'], ['position', 'h.seq'], ['level', 'h.level'], ['text', 'h.text'],
  ['region', 'h.region'], ['state', 'p.state'], ['page_type', 'p.page_type'], ['widget_index', 'h.widget_index'], ['tag', 'h.tag'], ['hidden', 'h.hidden'],
];

// One row per site: every site in the site export plus any other audited site.
const SITES = [
  ['site_id', 'ids.site_id'],
  ...siteCols('ids.site_id').slice(0, 2),
  ['site_type', '(SELECT s.site_type FROM sites s WHERE s.site_id = ids.site_id)'],
  ['home_page', "(SELECT p.url FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.page_type = 'landing' LIMIT 1)"],
  ['home_page_state', "(SELECT p.state FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.page_type = 'landing' LIMIT 1)"],
  ['pages_audited', "(SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.page_type != 'landing')"],
  ['pages_loaded', "(SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.page_type != 'landing' AND p.state = 'ok')"],
  ['pages_not_available', "(SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.page_type != 'landing' AND p.state IN ('page_unavailable','event_unavailable','page_not_found','site_deactivated'))"],
  ['pages_fail', "(SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.status = 'Fail')"],
  ['pages_review', "(SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.status = 'Review')"],
  ['pages_advice', "(SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.status = 'Advice')"],
  ['issues', "(SELECT COUNT(*) FROM issues i JOIN pages p ON p.run_id = i.run_id AND p.url = i.url WHERE i.run_id = __RUN__ AND p.site_id = ids.site_id)"],
  ['wcag_failures', "(SELECT COUNT(*) FROM issues i JOIN pages p ON p.run_id = i.run_id AND p.url = i.url WHERE i.run_id = __RUN__ AND p.site_id = ids.site_id AND i.conformance = 'wcag_failure')"],
  ['needs_review', "(SELECT COUNT(*) FROM issues i JOIN pages p ON p.run_id = i.run_id AND p.url = i.url WHERE i.run_id = __RUN__ AND p.site_id = ids.site_id AND i.conformance = 'needs_review')"],
  ['best_practice', "(SELECT COUNT(*) FROM issues i JOIN pages p ON p.run_id = i.run_id AND p.url = i.url WHERE i.run_id = __RUN__ AND p.site_id = ids.site_id AND COALESCE(i.conformance, 'best_practice') = 'best_practice')"],
  ['likely_deactivated', `CASE WHEN (SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.state = 'ok') = 0
     AND (SELECT COUNT(*) FROM pages p WHERE p.run_id = __RUN__ AND p.site_id = ids.site_id AND p.state IN ('page_unavailable','event_unavailable','page_not_found','site_deactivated')) > 0
     THEN 'yes' ELSE '' END`],
  ...siteCols('ids.site_id').slice(2),
];
const SITES_FROM = `FROM (SELECT site_id FROM sites UNION SELECT DISTINCT site_id FROM pages WHERE run_id = __RUN__ AND site_id IS NOT NULL) ids
  ORDER BY 2`;

// Simpplr template problems: one row per type, with how many pages and examples.
const PLATFORM = [
  ['finding', 'f.finding_type'], ['pages', 'COUNT(DISTINCT f.url)'], ['details', 'MIN(f.details)'],
  ['example_pages', "(SELECT group_concat(u, ' ') FROM (SELECT DISTINCT f2.url u FROM platform_findings f2 WHERE f2.run_id = f.run_id AND f2.finding_type = f.finding_type LIMIT 5))"],
  ['example_snippet', 'MIN(f.snippet)'],
];
// Links to documents found in author content (for a later document audit).
const DOCUMENTS = [
  ...siteCols('p.site_id').slice(0, 1), ['page_title', 'p.page_title'], ['page_url', 'd.url'], ['content_status', 'c.content_status'],
  ['file_type', 'd.file_type'], ['link_text', 'd.link_text'], ['document_url', 'd.href'],
  ['author', 'c.author'], ...siteCols('p.site_id').slice(2, 3),
];

const esc = (v) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function writeCsv(store, file, cols, from, runId, extras = null) {
  // __RUN__ is replaced by the (numeric) run id where a bound parameter can't reach.
  const sql = `SELECT ${cols.map(([n, e]) => `${e} AS "${n}"`).join(', ')} ${from}`.replaceAll('__RUN__', String(Number(runId)));
  const params = (from.match(/\?/g) || []).map(() => runId);
  const rows = store.prepare(sql).all(...params);
  let names = cols.map((c) => c[0]);
  if (extras) {
    names = [...extras.spec.first, ...names.flatMap((n) => [n, ...(extras.spec.after[n] || [])]), ...extras.spec.last];
    const seen = new Map();
    for (const r of rows) Object.assign(r, extras.fn(r, seen));
  }
  const out = ['\uFEFF' + names.join(',')]; // BOM so Excel reads UTF-8
  for (const r of rows) out.push(names.map((n) => esc(r[n])).join(','));
  fs.writeFileSync(file, out.join('\r\n') + '\r\n');
  if (extras && extras.collect) extras.collect.push(...rows);
  return rows.length;
}

function writeRows(file, names, rows) {
  const out = ['\uFEFF' + names.join(',')];
  for (const r of rows) out.push(names.map((n) => esc(r[n])).join(','));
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
  const issueRows = [];
  const n2 = writeCsv(store, path.join(outDir, 'issues.csv'), ISSUES, 'FROM issues i JOIN pages p ON p.run_id = i.run_id AND p.url = i.url LEFT JOIN content c ON c.url = p.url WHERE i.run_id = ? ORDER BY 1, i.url, i.seq', runId,
    { spec: ISSUE_EXTRAS, fn: issueExtras, collect: issueRows });
  const groups = buildGroups(issueRows);
  const n7 = writeRows(path.join(outDir, 'fix_groups.csv'), GROUP_COLUMNS, groups);
  const n3 = writeCsv(store, path.join(outDir, 'headings.csv'), HEADINGS, 'FROM headings h JOIN pages p ON p.run_id = h.run_id AND p.url = h.url WHERE h.run_id = ? ORDER BY p.site_id, h.url, h.seq', runId);
  const n4 = writeCsv(store, path.join(outDir, 'sites.csv'), SITES, SITES_FROM, runId);
  const n5 = writeCsv(store, path.join(outDir, 'platform.csv'), PLATFORM,
    'FROM platform_findings f JOIN pages p ON p.run_id = f.run_id AND p.url = f.url WHERE f.run_id = ? GROUP BY f.finding_type ORDER BY 2 DESC', runId);
  const n6 = writeCsv(store, path.join(outDir, 'documents.csv'), DOCUMENTS,
    'FROM documents d JOIN pages p ON p.run_id = d.run_id AND p.url = d.url LEFT JOIN content c ON c.url = p.url WHERE d.run_id = ? ORDER BY 1, d.url, d.seq', runId);
  console.log(`Wrote ${outDir}: pages.csv (${n1}), issues.csv (${n2}), headings.csv (${n3}), sites.csv (${n4}), platform.csv (${n5}), documents.csv (${n6}), fix_groups.csv (${n7} groups)`);
}

module.exports = { writeCsv };
