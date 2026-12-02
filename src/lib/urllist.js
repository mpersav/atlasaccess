'use strict';
// Writes the URL list for a run: every site home page (from the content and
// site exports) followed by every content item from the content export.
const fs = require('node:fs');
const path = require('node:path');

function writeUrlList(store, out, { publishedOnly = false } = {}) {
  const all = (sql) => store.prepare(sql).all();
  const urls = all(`SELECT url FROM content ${publishedOnly ? "WHERE content_status = 'Published'" : ''} ORDER BY site_id, url`).map((r) => r.url);
  const siteIds = new Set(all(`SELECT DISTINCT site_id FROM content WHERE site_id IS NOT NULL ${publishedOnly ? "AND content_status = 'Published'" : ''}`).map((r) => r.site_id));
  for (const r of all('SELECT site_id FROM sites')) siteIds.add(r.site_id);
  const origin = urls.length ? new URL(urls[0]).origin : 'https://atlas.fcps.edu';
  const landing = [...siteIds].sort().map((id) => `${origin}/site/${id}/dashboard`);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out, [...landing, ...urls].join('\n') + '\n');
  console.log(`\nWrote ${out}: ${landing.length} site home pages + ${urls.length} content URLs${publishedOnly ? ' (published only)' : ''}.`);
}

module.exports = { writeUrlList };
