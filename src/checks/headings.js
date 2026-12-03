'use strict';
// Heading check scoped to author regions (plan §1b "Regions" and
// "Heading outline rule"). Template regions (admin bar, nav, breadcrumb,
// event sidebar, related content, list widgets...) are never read.

// Heading-structure checks are best practice, not WCAG failures: WCAG does
// not require sequential levels or a single H1 (axe tags its equivalents
// "best-practice" too). They support these criteria, so `wcag` names them,
// and `conformance` says how firmly the issue fails.
const WCAG = { order: '1.3.1', empty: '2.4.6', h1: '1.3.1' };
const CONFORMANCE_LABEL = {
  wcag_failure: 'WCAG failure',
  best_practice: 'Best practice',
  needs_review: 'Needs review',
};

// Words that make a page/site/widget title uninformative on its own.
const VAGUE_TITLES = /^(page|event|untitled|new page|new event|test|home|title|welcome|copy of .*|draft|tbd|n\/a|\.+|-+)$/i;

/**
 * Runs in the browser. Returns the author-region headings with levels and
 * accessibility-tree visibility, plus a few page facts.
 */
function extractHeadingsInPage(pageType) {
  // Template regions that must never contribute headings, even if they sit
  // inside an author container.
  const EXCLUDE = [
    'header.ContentAdminBar', '.Header', '[data-testid="primary-sidenav"]',
    '.Hero-breadcrumbContainer', '.Meta', '.EventSidebar-item',
    '.TileList', '.ListingItem', '[class*="AppsGrid-module"]', '.Content-topicsAndFeedback',
    '.Content-relatedContentContainer', '.ContentBar-wrapper-revamp',
  ].join(',');

  // Hidden from the accessibility tree: display:none, visibility:hidden,
  // hidden attribute, aria-hidden="true", inert. Size and opacity are ignored
  // on purpose: screen readers still announce those elements.
  function hiddenFromAT(el) {
    const own = getComputedStyle(el);
    if (own.visibility === 'hidden' || own.visibility === 'collapse') return true;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden || n.inert) return true;
      if (n.getAttribute('aria-hidden') === 'true') return true;
      if (getComputedStyle(n).display === 'none') return true;
    }
    return false;
  }

  function headingLevel(el) {
    const role = (el.getAttribute('role') || '').trim().toLowerCase();
    const tag = /^H([1-6])$/.exec(el.tagName);
    if (tag && role && role !== 'heading') return null; // e.g. role="presentation"
    if (!tag && role !== 'heading') return null;
    const aria = parseInt(el.getAttribute('aria-level'), 10);
    if (aria >= 1) return aria;
    return tag ? Number(tag[1]) : 2;
  }

  function accName(el) {
    const label = el.getAttribute('aria-label');
    if (label && label.trim()) return label.replace(/\s+/g, ' ').trim();
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    if (ids.length) {
      const t = ids.map((id) => document.getElementById(id)?.textContent || '').join(' ');
      if (t.trim()) return t.replace(/\s+/g, ' ').trim();
    }
    let out = '';
    const walk = (n) => {
      if (n.nodeType === 3) { out += n.nodeValue; return; }
      if (n.nodeType !== 1) return;
      if (n !== el && hiddenFromAT(n)) return;
      if (n.tagName === 'IMG') { out += ' ' + (n.getAttribute('alt') || '') + ' '; return; }
      for (const c of n.childNodes) walk(c);
    };
    walk(el);
    return out.replace(/\s+/g, ' ').trim();
  }

  // Alt text of images in a heading, even if the image is not shown yet: the
  // audit blocks image downloads, and Atlas may hide an image until it loads.
  // In a normal browser the image loads and its alt text names the heading.
  function imageAlts(el) {
    return [...el.querySelectorAll('img')].filter((i) => !i.closest('[aria-hidden="true"]'))
      .map((i) => (i.getAttribute('alt') || '').trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
  }

  function describe(el, region, widgetIndex) {
    const level = headingLevel(el);
    if (level == null) return null;
    return {
      region, widgetIndex, level,
      text: (accName(el) || imageAlts(el)).slice(0, 500),
      // Heading holding only an image with no alt text (reported with its own fix).
      imageNoAlt: !accName(el) && !imageAlts(el) && !!el.querySelector('img'),
      snippet: accName(el) ? null : el.outerHTML.replace(/\s+/g, ' ').slice(0, 300),
      tag: el.tagName.toLowerCase() + (el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''),
      hidden: hiddenFromAT(el),
    };
  }

  const HEADING_SEL = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
  const notTemplate = (el) => !el.closest(EXCLUDE);
  // Each heading element is read at most once, even if containers are nested.
  const seenHeadings = new Set();
  // Outermost rich-text bodies only (a body nested in another is already covered).
  const bodiesIn = (root) => [...root.querySelectorAll('[data-testid="tiptap-content"] .ProseMirror')]
    .filter(notTemplate)
    .filter((b) => !b.parentElement.closest('[data-testid="tiptap-content"] .ProseMirror'));
  const headingsIn = (body, region, wi) =>
    [...body.querySelectorAll(HEADING_SEL)].filter(notTemplate)
      .filter((h) => !seenHeadings.has(h) && seenHeadings.add(h))
      .map((h) => describe(h, region, wi)).filter(Boolean);

  const result = {
    adminBar: !!document.querySelector('header.ContentAdminBar'),
    title: null,
    headings: [],
    widgets: [],
    detectedType: pageType,
  };

  const heroTitle = [...document.querySelectorAll('h1.Hero-heading')].find(notTemplate);
  const siteTitle = [...document.querySelectorAll('.SiteHeader-title-text h1')].find(notTemplate);

  // Fall back to DOM detection when the URL didn't tell us.
  if (pageType === 'other') result.detectedType = heroTitle ? 'content' : siteTitle ? 'landing' : 'other';
  const type = result.detectedType;

  if (type === 'landing') {
    if (siteTitle) result.title = describe(siteTitle, 'site_title', null);
    // Grid items can be nested; each title/body belongs to its closest grid
    // item. A rich-text item without its own title sits under the title of the
    // nearest enclosing item that has one (e.g. a titled container widget).
    const grid = [...document.querySelectorAll('.grid-stack-item')].filter(notTemplate);
    const indexOf = new Map(grid.map((item, i) => [item, i]));
    const ownTitle = new Map(grid.map((item) => [item,
      [...item.querySelectorAll('[id^="tile-widget-heading-"]')].find((t) => t.closest('.grid-stack-item') === item && notTemplate(t)) || null]));
    const titleObj = new Map(); // title element -> described heading (described once)
    const titleFor = (el, i) => {
      if (!titleObj.has(el)) {
        seenHeadings.add(el);
        titleObj.set(el, describe(el, 'widget_title', i));
      }
      return titleObj.get(el);
    };
    const seenBodies = new Set();
    for (const [item, i] of indexOf) {
      const bodies = bodiesIn(item).filter((b) => b.closest('.grid-stack-item') === item);
      bodies.forEach((b) => seenBodies.add(b));
      const own = ownTitle.get(item);
      if (!own && !bodies.length) continue; // layout container, nothing of its own
      let baseEl = own;
      for (let a = item.parentElement && item.parentElement.closest('.grid-stack-item'); !baseEl && a; a = a.parentElement && a.parentElement.closest('.grid-stack-item')) {
        baseEl = ownTitle.get(a) || null;
      }
      const w = {
        index: i,
        title: own ? titleFor(own, i) : null,                       // checked for empty/vague text
        base: baseEl ? titleFor(baseEl, indexOf.get(baseEl.closest('.grid-stack-item'))) : null, // level the body sits under
        hasRichText: bodies.length > 0,
      };
      result.widgets.push(w);
      if (w.title) result.headings.push(w.title);
      for (const b of bodies) result.headings.push(...headingsIn(b, 'widget_body', i));
    }
    // Rich text outside any widget (unexpected layout): treat as page body.
    for (const b of bodiesIn(document)) if (!seenBodies.has(b)) result.headings.push(...headingsIn(b, 'body', null));
  } else {
    const t = heroTitle || (type === 'other' ? [...document.querySelectorAll('h1')].find(notTemplate) : null);
    if (t) result.title = describe(t, 'title', null);
    for (const b of bodiesIn(document)) result.headings.push(...headingsIn(b, 'body', null));
  }
  return result;
}

function issue(issueType, severity, wcag, region, h, details, conformance = 'best_practice') {
  return {
    issueType, ruleId: `atlas-${issueType.toLowerCase().replace(/_/g, '-')}`, severity, wcag, region, conformance,
    headingLevel: h ? h.level : null, headingText: h ? h.text : null, details,
    snippet: h && h.snippet ? h.snippet : null,
  };
}

/**
 * Applies the §1b outline rule. Pure function so it can be unit-tested.
 * Returns { issues, headings (flat list incl. title), h1Count, headingCount, hiddenCount }.
 */
function evaluateHeadings(ex) {
  const issues = [];
  const type = ex.detectedType;
  const all = (ex.title ? [ex.title] : []).concat(ex.headings);
  const visible = all.filter((h) => !h.hidden);

  // --- Title (page/event H1 or site H1)
  const titleRegion = type === 'landing' ? 'site_title' : 'title';
  if (!ex.title || ex.title.hidden) {
    issues.push(issue('MISSING_H1', 'moderate', WCAG.h1, titleRegion, ex.title,
      ex.title ? 'Title H1 is hidden from assistive technology' : 'No page/site title H1 found'));
  } else if (!ex.title.text) {
    issues.push(issue('EMPTY_HEADING', 'minor', WCAG.empty, titleRegion, ex.title, 'Title H1 has no text'));
  } else if (VAGUE_TITLES.test(ex.title.text)) {
    issues.push(issue('VAGUE_TITLE', 'minor', WCAG.empty, titleRegion, ex.title, `Title "${ex.title.text}" does not describe the page`));
  }

  const checkEmpty = (h) => {
    if (!h.text) issues.push(issue('EMPTY_HEADING', 'minor', WCAG.empty, h.region, h,
      h.imageNoAlt ? `H${h.level} contains only an image with no alt text` : `Empty H${h.level}`));
  };

  // Walks a sequence of author headings that sits under a parent of level `base`.
  const walk = (seq, base, ctx) => {
    let prev = base;
    let prevLabel = ctx.baseLabel;
    for (const h of seq) {
      checkEmpty(h);
      if (h.level === 1) {
        issues.push(issue('MULTIPLE_H1', 'moderate', WCAG.h1, h.region, h,
          `H1 inside author content; the ${ctx.titleName} is already the page's H1`));
      } else if (ctx.widgetTitle && h.level <= base) {
        issues.push(issue('HEADING_OUTRANKS_WIDGET', 'moderate', WCAG.order, h.region, h,
          `H${h.level} outranks its widget title (H${base}); use H${base + 1} or lower`));
        prev = base; // judge what follows against the widget title, not the misplaced heading
        prevLabel = `widget title (H${base})`;
        continue;
      } else if (h.level > prev + 1) {
        issues.push(issue('SKIPPED_LEVEL', 'moderate', WCAG.order, h.region, h,
          `${prevLabel} → H${h.level} (skips H${prev + 1})`));
      }
      prev = h.level;
      prevLabel = `H${h.level}`;
    }
  };

  const vis = ex.headings.filter((h) => !h.hidden);
  if (type === 'landing') {
    const byWidget = new Map();
    for (const h of vis.filter((x) => x.region === 'widget_body')) {
      if (!byWidget.has(h.widgetIndex)) byWidget.set(h.widgetIndex, []);
      byWidget.get(h.widgetIndex).push(h);
    }
    for (const w of ex.widgets) {
      const wt = w.title && !w.title.hidden ? w.title : null;
      if (wt) {
        if (!wt.text) issues.push(issue('EMPTY_HEADING', 'minor', WCAG.empty, 'widget_title', wt, 'Widget title is empty'));
        else if (VAGUE_TITLES.test(wt.text)) issues.push(issue('VAGUE_TITLE', 'minor', WCAG.empty, 'widget_title', wt, `Widget title "${wt.text}" is vague`));
      }
      const seq = byWidget.get(w.index) || [];
      const bt = w.base && !w.base.hidden ? w.base : null;
      if (bt) walk(seq, bt.level, { widgetTitle: true, baseLabel: `widget title (H${bt.level})`, titleName: 'site title' });
      else walk(seq, 1, { widgetTitle: false, baseLabel: 'site title (H1)', titleName: 'site title' });
    }
    walk(vis.filter((h) => h.region === 'body'), 1, { widgetTitle: false, baseLabel: 'site title (H1)', titleName: 'site title' });
  } else {
    const name = type === 'event' ? 'event title' : type === 'album' ? 'album title' : 'page title';
    walk(vis.filter((h) => h.region === 'body'), 1, { widgetTitle: false, baseLabel: `${name} (H1)`, titleName: name });
  }

  return {
    issues,
    headings: all,
    h1Count: visible.filter((h) => h.level === 1).length,
    headingCount: visible.length,
    hiddenCount: all.length - visible.length,
  };
}

async function runHeadingCheck(page, pageType) {
  const ex = await page.evaluate(extractHeadingsInPage, pageType);
  return { ...evaluateHeadings(ex), adminBar: ex.adminBar, widgetCount: ex.widgets.length, detectedType: ex.detectedType };
}

module.exports = { runHeadingCheck, evaluateHeadings, extractHeadingsInPage, CONFORMANCE_LABEL };
