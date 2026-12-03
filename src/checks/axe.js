'use strict';
// axe-core, run only on author regions (plan §1b, §3b). Heading rules are left
// to src/checks/headings.js, and page-level/landmark rules belong to the
// template, so only the rules below run.
const fs = require('node:fs');

let AXE_SOURCE = null;
function axeSource() {
  if (!AXE_SOURCE) AXE_SOURCE = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
  return AXE_SOURCE;
}

const RULES = [
  // images
  'image-alt', 'role-img-alt', 'input-image-alt', 'image-redundant-alt', 'svg-img-alt',
  // links, buttons, forms
  'link-name', 'button-name', 'label', 'select-name', 'nested-interactive',
  // color
  'color-contrast', 'link-in-text-block',
  // tables
  // td-has-header is left out: tables without headers are reported as TABLE_NO_HEADERS
  // (needs review), because only a person can tell a data table from a layout table.
  'th-has-data-cells', 'td-headers-attr', 'table-duplicate-name', 'empty-table-header', 'scope-attr-valid',
  // embeds and media
  'frame-title', 'frame-title-unique', 'video-caption', 'audio-caption', 'object-alt',
  // structure and ARIA in custom HTML
  'list', 'listitem', 'definition-list', 'dlitem', 'duplicate-id-aria',
  'aria-allowed-attr', 'aria-required-attr', 'aria-required-children', 'aria-required-parent', 'aria-roles',
  'aria-valid-attr', 'aria-valid-attr-value', 'aria-hidden-focus', 'aria-command-name', 'aria-input-field-name',
  'aria-toggle-field-name', 'aria-tooltip-name', 'aria-progressbar-name', 'aria-meter-name',
];

// "Needs review" results axe can't decide, kept only where they help admins.
const INCOMPLETE_KEPT = new Set(['color-contrast']);

// Author regions, as CSS selectors (stable parts only).
const INCLUDE = [
  '[data-testid="tiptap-content"] .ProseMirror',
  'h1.Hero-heading', '.SiteHeader-title-text',
  '.grid-stack-item iframe', '[data-testid="tiptap-content"] iframe',
];
const EXCLUDE = [
  'header.ContentAdminBar', '.Header', '[data-testid="primary-sidenav"]', '.Hero-breadcrumbContainer', '.Meta',
  '.EventSidebar-item', '.TileList', '.ListingItem', '[class*="AppsGrid-module"]', '.Content-topicsAndFeedback',
  '.Content-relatedContentContainer', '.ContentBar-wrapper-revamp',
  'img.ProseMirror-separator',
];

// Areas, for grouping in reports.
const AREA = {
  'image-alt': 'images', 'role-img-alt': 'images', 'input-image-alt': 'images', 'image-redundant-alt': 'images', 'svg-img-alt': 'images', 'object-alt': 'images',
  'link-name': 'links', 'link-in-text-block': 'links', 'color-contrast': 'color',
  'th-has-data-cells': 'tables', 'td-headers-attr': 'tables', 'td-has-header': 'tables', 'table-duplicate-name': 'tables', 'empty-table-header': 'tables', 'scope-attr-valid': 'tables',
  'frame-title': 'embeds', 'frame-title-unique': 'embeds', 'video-caption': 'media', 'audio-caption': 'media',
};

// Who probably fixes it (admins decide). Owner = needs content knowledge.
const OWNER_RULES = new Set(['image-alt', 'role-img-alt', 'input-image-alt', 'svg-img-alt', 'object-alt', 'image-redundant-alt', 'video-caption', 'audio-caption']);

function wcagFromTags(tags) {
  const c = tags.map((t) => /^wcag(\d)(\d)(\d+)$/.exec(t)).filter(Boolean).map((m) => `${m[1]}.${m[2]}.${m[3]}`);
  return c.length ? [...new Set(c)].join(', ') : null;
}
const isWcag = (tags) => tags.some((t) => /^wcag2(1)?a{1,2}$/.test(t));

function regionOf(target) {
  const t = String(target);
  if (/SiteHeader-title-text/.test(t)) return 'site_title';
  if (/Hero-heading/.test(t)) return 'title';
  if (/grid-stack-item/.test(t)) return 'widget_body';
  return 'body';
}

async function runAxe(page) {
  await page.evaluate(axeSource());
  const raw = await page.evaluate(async ({ include, exclude, rules }) => {
    const ctx = {
      include: include.filter((s) => document.querySelector(s)).map((s) => [s]),
      exclude: exclude.filter((s) => document.querySelector(s)).map((s) => [s]),
    };
    if (!ctx.include.length) return { violations: [], incomplete: [] };
    // eslint-disable-next-line no-undef
    const r = await axe.run(ctx, { runOnly: { type: 'rule', values: rules }, resultTypes: ['violations', 'incomplete'], elementRef: false });
    const slim = (list) => list.map((v) => ({
      id: v.id, impact: v.impact, tags: v.tags, help: v.help,
      nodes: v.nodes.map((n) => ({
        target: n.target.join(' '), html: n.html, impact: n.impact,
        summary: n.failureSummary,
        data: (n.any || []).concat(n.all || [], n.none || []).map((c) => c.data).find((d) => d && typeof d === 'object') || null,
        text: (() => { try { const el = document.querySelector(n.target[n.target.length - 1]); return el ? (el.getAttribute('alt') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) : ''; } catch { return ''; } })(),
        src: (() => { try { const el = document.querySelector(n.target[n.target.length - 1]); return el && el.tagName === 'IMG' ? el.currentSrc || el.getAttribute('src') : null; } catch { return null; } })(),
      })),
    }));
    return { violations: slim(r.violations), incomplete: slim(r.incomplete) };
  }, { include: INCLUDE, exclude: EXCLUDE, rules: RULES });

  const issues = [];
  const add = (v, n, conformance) => {
    let details = v.help;
    if (v.id === 'color-contrast' && n.data && n.data.contrastRatio) {
      details = `Contrast is ${n.data.contrastRatio}:1, needs ${n.data.expectedContrastRatio} (text ${n.data.fgColor} on ${n.data.bgColor})`;
    } else if (v.id === 'color-contrast' && conformance === 'needs_review') {
      details = 'Contrast could not be measured (text over an image, gradient or overlapping element); check by eye';
    }
    issues.push({
      issueType: `AXE_${v.id.toUpperCase().replace(/-/g, '_')}`, ruleId: v.id,
      severity: n.impact || v.impact || 'moderate',
      wcag: wcagFromTags(v.tags) || '', conformance,
      region: regionOf(n.target), details,
      element: n.text, selector: n.target, snippet: n.html, imageSrc: n.src,
      fixBy: OWNER_RULES.has(v.id) ? 'Site owner' : 'Admin', area: AREA[v.id] || 'structure',
    });
  };
  for (const v of raw.violations) for (const n of v.nodes) add(v, n, isWcag(v.tags) ? 'wcag_failure' : 'best_practice');
  for (const v of raw.incomplete) if (INCOMPLETE_KEPT.has(v.id)) for (const n of v.nodes) add(v, n, 'needs_review');
  return issues;
}

module.exports = { runAxe, RULES, INCLUDE, EXCLUDE };
