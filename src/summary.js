#!/usr/bin/env node
'use strict';
// Prints the state breakdown, timing and issue counts for a run.
//   node src/summary.js [--db data/audit.sqlite] [--run N]

function printSummary(store, runId) {
  const q = (sql, ...p) => store.prepare(sql).all(...p);
  const one = (sql, ...p) => store.prepare(sql).get(...p);

  const total = one('SELECT COUNT(*) n FROM pages WHERE run_id = ?', runId).n;
  console.log(`\n=== Run #${runId}: ${total} page(s) recorded ===`);
  if (!total) return;

  console.log('\nState breakdown');
  for (const r of q('SELECT state, COUNT(*) n FROM pages WHERE run_id = ? GROUP BY state ORDER BY n DESC', runId))
    console.log(`  ${r.state.padEnd(18)} ${String(r.n).padStart(6)}  ${((100 * r.n) / total).toFixed(1)}%`);

  console.log('\nPage types (ok pages)');
  for (const r of q("SELECT page_type, COUNT(*) n FROM pages WHERE run_id = ? AND state = 'ok' GROUP BY page_type ORDER BY n DESC", runId))
    console.log(`  ${String(r.page_type).padEnd(18)} ${String(r.n).padStart(6)}`);

  // Split by Published/Unpublished when the content export has been imported.
  const byStatus = q(`SELECT COALESCE(c.content_status, CASE WHEN p.page_type = 'landing' THEN 'Site home page' ELSE 'Not in export' END) s,
                        SUM(p.state = 'ok') ok, SUM(p.state != 'ok') not_ok, SUM(p.status = 'Review') review, COUNT(*) n
                      FROM pages p LEFT JOIN content c ON c.url = p.url WHERE p.run_id = ? GROUP BY s ORDER BY n DESC`, runId);
  if (byStatus.some((r) => r.s === 'Published' || r.s === 'Unpublished')) {
    console.log('\nBy content status (from the content export)');
    console.log(`  ${''.padEnd(18)} ${'pages'.padStart(6)} ${'loaded'.padStart(7)} ${'not loaded'.padStart(11)} ${'with issues'.padStart(12)}`);
    for (const r of byStatus) console.log(`  ${r.s.padEnd(18)} ${String(r.n).padStart(6)} ${String(r.ok).padStart(7)} ${String(r.not_ok).padStart(11)} ${String(r.review).padStart(12)}`);
  }

  const secs = q('SELECT state, seconds FROM pages WHERE run_id = ? AND seconds IS NOT NULL', runId);
  const stat = (arr) => {
    if (!arr.length) return '-';
    const s = arr.slice().sort((a, b) => a - b);
    const avg = s.reduce((x, y) => x + y, 0) / s.length;
    return `avg ${avg.toFixed(2)}s · median ${s[Math.floor(s.length / 2)].toFixed(2)}s · p90 ${s[Math.floor(s.length * 0.9)].toFixed(2)}s`;
  };
  console.log('\nSeconds per page (per tab, final attempt)');
  console.log(`  all                ${stat(secs.map((r) => r.seconds))}`);
  for (const st of [...new Set(secs.map((r) => r.state))])
    console.log(`  ${st.padEnd(18)} ${stat(secs.filter((r) => r.state === st).map((r) => r.seconds))}`);
  const run = one('SELECT wall_seconds, concurrency FROM runs WHERE id = ?', runId);
  if (run && run.wall_seconds) console.log(`  wall-clock         ${(run.wall_seconds / total).toFixed(2)}s per page at ${run.concurrency} tabs (cumulative over invocations)`);

  const status = q('SELECT status, COUNT(*) n FROM pages WHERE run_id = ? GROUP BY status ORDER BY n DESC', runId);
  console.log('\nStatus  ' + status.map((r) => `${r.status}: ${r.n}`).join(' · '));

  const LABEL = { wcag_failure: 'WCAG failures', best_practice: 'Best practice', needs_review: 'Needs review' };
  const issues = q(`SELECT COALESCE(conformance, 'best_practice') conf, issue_type, region, COUNT(*) n, COUNT(DISTINCT url) pages
                    FROM issues WHERE run_id = ? GROUP BY conf, issue_type, region
                    ORDER BY CASE conf WHEN 'wcag_failure' THEN 0 WHEN 'needs_review' THEN 1 ELSE 2 END, n DESC`, runId);
  if (issues.length) {
    console.log('\nIssues (author regions only)');
    let last = null;
    for (const r of issues) {
      if (r.conf !== last) { console.log(`  ${LABEL[r.conf] || r.conf}`); last = r.conf; }
      console.log(`    ${r.issue_type.padEnd(24)} ${String(r.region).padEnd(12)} ${String(r.n).padStart(6)} on ${r.pages} page(s)`);
    }
  }

  const adminBar = one("SELECT SUM(admin_bar) n FROM pages WHERE run_id = ? AND state = 'ok'", runId).n || 0;
  if (adminBar) console.log(`\nPlatform note: admin bar (template H1 "Page"/"Event") present and excluded on ${adminBar} page(s).`);

  // Sites with nothing that loads: at least one URL unavailable and none ok
  // (a deactivated site's home page shows no title or error, so it times out).
  const dead = q(`SELECT site_id, COUNT(*) n,
                    SUM(CASE WHEN state IN ('page_unavailable','event_unavailable','page_not_found','site_deactivated') THEN 1 ELSE 0 END) unavailable,
                    SUM(CASE WHEN state = 'timeout' THEN 1 ELSE 0 END) timeouts,
                    MAX(CASE WHEN page_type = 'landing' THEN state END) home
                  FROM pages WHERE run_id = ? AND site_id IS NOT NULL
                  GROUP BY site_id
                  HAVING SUM(CASE WHEN state = 'ok' THEN 1 ELSE 0 END) = 0
                     AND SUM(CASE WHEN state IN ('page_unavailable','event_unavailable','page_not_found','site_deactivated') THEN 1 ELSE 0 END) > 0
                  ORDER BY n DESC`, runId);
  if (dead.length) {
    console.log('\nSites likely deactivated (no URL loads)');
    for (const r of dead) console.log(`  ${r.site_id}  ${r.unavailable} unavailable, ${r.timeouts} timed out · home page: ${r.home || 'not audited'}`);
  }
  const homeTimeouts = q(`SELECT site_id FROM pages WHERE run_id = ? AND page_type = 'landing' AND state = 'timeout'
                          AND site_id NOT IN (SELECT site_id FROM pages WHERE run_id = ? AND state = 'ok' AND site_id IS NOT NULL)`, runId, runId)
    .filter((r) => !dead.some((d) => d.site_id === r.site_id));
  if (homeTimeouts.length) {
    console.log('\nSite home page timed out and no other page from the site was audited');
    for (const r of homeTimeouts) console.log(`  ${r.site_id}`);
  }

  const failed = q("SELECT state, url, error_text FROM pages WHERE run_id = ? AND state IN ('timeout','network') ORDER BY state, url LIMIT 20", runId);
  if (failed.length) {
    console.log('\nNot loaded (first 20)');
    for (const r of failed) console.log(`  ${r.state.padEnd(8)} ${r.url}  ${r.error_text || ''}`);
  }
}

module.exports = { printSummary };

if (require.main === module) {
  const { openDb, latestRunId } = require('./lib/db');
  const argv = process.argv;
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const store = openDb(get('--db', 'data/audit.sqlite'));
  const runId = Number(get('--run', latestRunId(store)));
  if (!runId) { console.log('No runs yet.'); process.exit(0); }
  printSummary(store, runId);
}
