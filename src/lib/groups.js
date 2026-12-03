'use strict';
// "Fix groups": issues that are the same mistake on the same site, collapsed
// into one task. E.g. 110 "Back to top" buttons on one site = one group.
const crypto = require('node:crypto');

// Simplifies an HTML snippet to its shape: first two tags, link targets reduced
// to their host (or "#anchor"), ids, text and build hashes removed.
function shapeOf(snippet) {
  if (!snippet || !snippet.startsWith('<')) return '';
  let s = snippet.replace(/\s+/g, ' ');
  s = s.replace(/\b(href|src|url)="([^"]*)"/g, (m, a, v) => {
    if (v.startsWith('#')) return `${a}="#…"`;
    const host = /^https?:\/\/([^/]+)/.exec(v);
    if (host) return `${a}="${host[1]}/…"`;
    return `${a}="${v.split(/[/?#]/).filter(Boolean)[0] || ''}/…"`;
  });
  s = s.replace(/\s(id|data-[\w-]+|aria-[\w-]+|rel|target|frameborder|allowfullscreen|width|height|scrolling)(?=[=\s>/])(="[^"]*")?/g, '');
  s = s.replace(/(_{1,3}[A-Za-z0-9]{5}\b|_[a-z0-9]{5}_\d+)/g, ''); // CSS-module build hashes
  const tags = s.match(/<[a-zA-Z][^>]*>/g) || [];
  return tags.slice(0, 2).join('').slice(0, 160);
}

// What makes two issues "the same fix". Empty = every issue of this type on the site.
function patternOf(r) {
  const t = r.issue_type || '';
  if (t === 'AXE_COLOR_CONTRAST') {
    const m = /text (#[0-9a-f]+) on (#[0-9a-f]+)/i.exec(r.what_is_wrong || '');
    return m ? `text ${m[1]} on ${m[2]}` : 'contrast could not be measured';
  }
  if (t === 'EMBED_TITLE_MEANINGLESS') {
    const m = /title "([^"]*)"/.exec(r.what_is_wrong || '');
    return `title "${m ? m[1] : ''}" ${shapeOf(r.snippet)}`.trim();
  }
  if (/^AXE_/.test(t)) return shapeOf(r.snippet);
  return '';
}

function groupIdOf(r) {
  const basis = [r.site_id, r.issue_type, r.conformance, patternOf(r)].join('|');
  return 'G-' + crypto.createHash('sha1').update(basis).digest('hex').slice(0, 8).toUpperCase();
}

const PRIORITY = { 'WCAG failure': 1, 'Needs review': 2, 'Best practice': 3 };

/** Collapses exported issue rows (as written to issues.csv) into fix groups. */
function buildGroups(rows) {
  const groups = new Map();
  for (const r of rows) {
    const id = r.fix_group || groupIdOf(r);
    let g = groups.get(id);
    if (!g) {
      g = {
        fix_group: id, priority: PRIORITY[r.conformance] || 3, site_name: r.site_name, issue: r.issue, issue_type: r.issue_type,
        conformance: r.conformance, wcag: r.wcag, pattern: patternOf(r) || 'all on this site',
        issues: 0, pages: new Set(), published: new Set(), unpublished: new Set(), fixBy: new Map(),
        how_to_fix: r.how_to_fix, examples: [], example_element: r.element || '', example_snippet: r.snippet || '',
        site_owners: r.site_owners, site_managers: r.site_managers, site_content_managers: r.site_content_managers, site_id: r.site_id,
      };
      groups.set(id, g);
    }
    if (g.how_to_fix !== r.how_to_fix) g.mixedFix = true;
    g.issues++;
    g.pages.add(r.url);
    if (r.content_status === 'Published') g.published.add(r.url);
    if (r.content_status === 'Unpublished') g.unpublished.add(r.url);
    g.fixBy.set(r.suggested_fix_by, (g.fixBy.get(r.suggested_fix_by) || 0) + 1);
    if (g.examples.length < 3 && !g.examples.includes(r.url)) g.examples.push(r.url);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    how_to_fix: g.mixedFix ? `Differs per issue; see issues.csv (filter fix_group = ${g.fix_group}). Example: ${g.how_to_fix}` : g.how_to_fix,
    pages: g.pages.size, published_pages: g.published.size, unpublished_pages: g.unpublished.size,
    suggested_fix_by: [...g.fixBy.entries()].sort((a, b) => b[1] - a[1])[0][0],
    example_pages: g.examples.join(' '),
    decision: '', status: '', notes: '',
  })).sort((a, b) => a.priority - b.priority || b.issues - a.issues || String(a.site_name).localeCompare(String(b.site_name)));
}

const GROUP_COLUMNS = ['fix_group', 'priority', 'site_name', 'issue', 'issue_type', 'conformance', 'wcag', 'pattern',
  'issues', 'pages', 'published_pages', 'unpublished_pages', 'how_to_fix', 'suggested_fix_by', 'example_pages',
  'example_element', 'example_snippet', 'site_owners', 'site_managers', 'site_content_managers', 'site_id',
  'decision', 'status', 'notes'];

module.exports = { shapeOf, patternOf, groupIdOf, buildGroups, GROUP_COLUMNS };
