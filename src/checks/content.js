'use strict';
// Custom checks on author content (plan §3b): images, tables, links, fake
// headings/lists, embeds, wording. Runs only on rich-text bodies/widgets,
// the cover image and the site header images. Template regions are skipped.

/** Runs in the browser: collects facts about author content. */
function collectInPage() {
  const EXCLUDE = [
    'header.ContentAdminBar', '.Header', '[data-testid="primary-sidenav"]', '.Hero-breadcrumbContainer', '.Meta',
    '.EventSidebar-item', '.TileList', '.ListingItem', '[class*="AppsGrid-module"]', '.Content-topicsAndFeedback',
    '.Content-relatedContentContainer', '.ContentBar-wrapper-revamp',
  ].join(',');
  const notTemplate = (el) => !el.closest(EXCLUDE);
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const bodies = [...document.querySelectorAll('[data-testid="tiptap-content"] .ProseMirror')]
    .filter(notTemplate).filter((b) => !b.parentElement.closest('[data-testid="tiptap-content"] .ProseMirror'));

  function hidden(el) {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (n.hidden || n.getAttribute('aria-hidden') === 'true') return true;
      if (getComputedStyle(n).display === 'none') return true;
    }
    return getComputedStyle(el).visibility === 'hidden';
  }
  function cssPath(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 6; n = n.parentElement) {
      if (n.id) { parts.unshift(`#${CSS.escape(n.id)}`); break; }
      const tag = n.tagName.toLowerCase();
      const sib = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
      parts.unshift(sib.length > 1 ? `${tag}:nth-of-type(${sib.indexOf(n) + 1})` : tag);
      if (n.classList.contains('ProseMirror')) break;
    }
    return parts.join(' > ');
  }
  const snippet = (el) => el.outerHTML.replace(/\s+/g, ' ').slice(0, 300);
  // The child of the body root that contains el (a "block").
  const blockOf = (el, root) => { let n = el; while (n && n.parentElement && n.parentElement !== root) n = n.parentElement; return n; };
  const isHeading = (el) => !!el && (/^H[1-6]$/.test(el.tagName) || el.getAttribute('role') === 'heading');
  const accName = (el) => clean(el.getAttribute('aria-label') || [...el.childNodes].map((c) =>
    c.nodeType === 3 ? c.nodeValue : c.nodeType === 1 ? (c.tagName === 'IMG' ? ' ' + (c.getAttribute('alt') || '') + ' ' : accName(c)) : '').join(''));
  const width = (img) => Math.max(img.getBoundingClientRect().width || 0, Number(img.getAttribute('width')) || 0,
    parseFloat(img.style.width) || 0, img.naturalWidth || 0);

  const out = { images: [], fixedImages: [], tables: [], links: [], blocks: [], embeds: [], headings: [], bodyText: '' };
  const title = document.querySelector('h1.Hero-heading, .SiteHeader-title-text h1');
  out.pageTitle = title ? clean(title.textContent) : '';

  // Cover and site header images (rendered by Simpplr, alt set by authors).
  for (const [sel, kind] of [['img.Banner-image', 'cover'], ['.SiteHeader-image img', 'site_header'], ['.SiteHeader-title-image img', 'site_emblem']]) {
    for (const img of document.querySelectorAll(sel)) {
      if (!notTemplate(img)) continue;
      out.fixedImages.push({ kind, alt: img.getAttribute('alt'), src: img.currentSrc || img.getAttribute('src'), snippet: snippet(img), selector: sel });
    }
  }

  bodies.forEach((root, bi) => {
    const region = root.closest('.grid-stack-item') ? 'widget_body' : 'body';
    out.bodyText += ' ' + clean(root.innerText || root.textContent);

    // Images
    const imgs = [...root.querySelectorAll('img')].filter((i) => !i.classList.contains('ProseMirror-separator') && !hidden(i));
    const blocks = [...root.children];
    imgs.forEach((img) => {
      const block = blockOf(img, root);
      const bIdx = blocks.indexOf(block);
      const prev = blocks[bIdx - 1];
      const next = blocks[bIdx + 1];
      // How many image blocks in a row around this one.
      let run = 1;
      for (let i = bIdx - 1; i >= 0 && blocks[i].querySelector('img:not(.ProseMirror-separator)') && !clean(blocks[i].textContent); i--) run++;
      for (let i = bIdx + 1; i < blocks.length && blocks[i].querySelector('img:not(.ProseMirror-separator)') && !clean(blocks[i].textContent); i++) run++;
      const link = img.closest('a');
      out.images.push({
        region, alt: img.getAttribute('alt'), src: img.currentSrc || img.getAttribute('src') || '',
        width: Math.round(width(img)),
        afterHeading: isHeading(prev) || /:\s*$/.test(clean(prev && prev.textContent)),
        nearList: !!(prev && /^(OL|UL)$/.test(prev.tagName)) || !!(next && /^(OL|UL)$/.test(next.tagName)) || /^(step\s*\d|\d+[.)])/i.test(clean(prev && prev.textContent)),
        run,
        nearbyText: clean(((prev && prev.textContent) || '') + ' ' + ((next && next.textContent) || '')).slice(0, 300),
        caption: clean((img.closest('figure') && img.closest('figure').querySelector('figcaption') || {}).textContent),
        inLink: !!link, linkText: link ? clean(link.textContent) : '',
        selector: cssPath(img), snippet: snippet(img),
      });
    });

    // Tables
    for (const t of root.querySelectorAll('table')) {
      if (t.parentElement.closest('table')) continue; // nested: reported on the outer table
      const rows = [...t.rows];
      const counts = rows.map((r) => [...r.cells].reduce((n, c) => n + (c.colSpan || 1), 0));
      const maxCols = Math.max(0, ...counts);
      const ths = [...t.querySelectorAll('th')];
      const headerRoles = t.querySelectorAll('[role="columnheader"],[role="rowheader"]').length;
      const headerRows = rows.filter((r) => r.cells.length && [...r.cells].every((c) => c.tagName === 'TH')).length;
      const cells = [...t.querySelectorAll('td')];
      const numeric = cells.filter((c) => /^[\s$€£%()\-–.,0-9/:]+$/.test(c.textContent) && /\d/.test(c.textContent)).length;
      out.tables.push({
        region, rows: rows.length, cols: maxCols,
        consistent: rows.length ? counts.filter((c) => c === maxCols).length / rows.length : 1,
        th: ths.length, headerRoles, headerRows,
        emptyTh: ths.filter((h) => !clean(h.textContent) && !h.getAttribute('aria-label')).length,
        scope: ths.some((h) => h.hasAttribute('scope')) || t.querySelector('[headers]') !== null,
        spannedHeaders: ths.some((h) => h.colSpan > 1 || h.rowSpan > 1),
        caption: !!(t.caption && clean(t.caption.textContent)) || !!t.getAttribute('aria-label') || !!t.getAttribute('aria-labelledby'),
        nested: !!t.querySelector('table'), headingInCell: !!t.querySelector('h1,h2,h3,h4,h5,h6'),
        imgInCell: !!t.querySelector('img:not(.ProseMirror-separator)'),
        numericRatio: cells.length ? numeric / cells.length : 0,
        firstText: clean(t.textContent).slice(0, 80), selector: cssPath(t), snippet: snippet(t).slice(0, 200),
      });
    }

    // Links
    for (const a of root.querySelectorAll('a[href]')) {
      if (hidden(a)) continue;
      out.links.push({
        region, text: accName(a), href: a.href, rawHref: a.getAttribute('href'),
        target: a.getAttribute('target') || '', title: a.getAttribute('title') || '',
        internal: (() => { try { return new URL(a.href).host === location.host; } catch { return false; } })(),
        selector: cssPath(a), snippet: snippet(a),
      });
    }

    // Blocks (for fake headings/lists, ALL CAPS, underline)
    blocks.forEach((b, i) => {
      const text = clean(b.textContent);
      const textNodes = [];
      const w = document.createTreeWalker(b, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) if (clean(n.nodeValue)) textNodes.push(n);
      const bold = textNodes.length > 0 && textNodes.every((n) => {
        const p = n.parentElement;
        return !!p.closest('strong,b') || Number(getComputedStyle(p).fontWeight) >= 600;
      });
      const rootSize = parseFloat(getComputedStyle(root).fontSize) || 16;
      const big = textNodes.length > 0 && textNodes.every((n) => parseFloat(getComputedStyle(n.parentElement).fontSize) >= rootSize * 1.2);
      const underlined = [...b.querySelectorAll('u, span, em, strong')].some((el) =>
        !el.closest('a') && /underline/.test(getComputedStyle(el).textDecorationLine) && clean(el.textContent).length > 0);
      out.blocks.push({
        region, tag: b.tagName, text: text.slice(0, 200), length: text.length, bold, big, underlined,
        nextTag: blocks[i + 1] ? blocks[i + 1].tagName : '', nextLength: blocks[i + 1] ? clean(blocks[i + 1].textContent).length : 0,
        selector: cssPath(b),
      });
    });

    // Headings (for emoji / very long text)
    for (const h of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) out.headings.push({ region, text: clean(h.textContent), level: Number(h.tagName[1]), selector: cssPath(h) });
  });

  // Embeds: iframes in rich text and in custom HTML/embed widgets.
  const frames = new Set([...document.querySelectorAll('[data-testid="tiptap-content"] iframe, .grid-stack-item iframe')].filter(notTemplate));
  for (const f of frames) {
    out.embeds.push({
      region: f.closest('.grid-stack-item') ? 'widget_body' : 'body',
      src: f.getAttribute('src') || f.getAttribute('data-src') || '', title: f.getAttribute('title'),
      selector: cssPath(f), snippet: snippet(f),
    });
  }
  return out;
}

// ---------------------------------------------------------------- rules

const FILE_NAME = /(^|\/)?[\w\-. ]+\.(jpe?g|png|gif|webp|svg|bmp|tiff?|heic)$|^(img|image|dsc|pxl|screenshot|screen shot)[\s_-]?\d+/i;
const ALT_PREFIX = /^(an? )?(image|picture|photo|graphic|screenshot|pic|icon) (of|showing)\b/i;
const ALT_GENERIC = /^(decorative|decoration|image|picture|photo|graphic|banner|header|page header|decorative page header|spacer|logo|icon|img|placeholder|untitled|null|undefined|alt|\.|-|_|\s)+$/i;
const INSTRUCTIONAL = /screenshot|screen ?shot|step|click|select|menu|button|tab\b|chart|graph|map|diagram|flyer|infographic|poster|table|form|instructions?/i;
const TEXT_IMAGE = /flyer|infographic|poster|announcement|newsletter|schedule|calendar|menu|agenda|chart|table/i;
const VAGUE_LINK = /^(click here|here|click|read more|more|learn more|link|this|this link|go|details|more info|more information|info|download|view|see more|continue)\.?$/i;
const DOC_EXT = /\.(pdf|docx?|xlsx?|pptx?|csv|rtf|odt)(\?|#|$)/i;
const DOC_HOSTS = /docs\.google\.com|drive\.google\.com|sharepoint\.com|onedrive\.live\.com|1drv\.ms/i;
const VIDEO = /youtube\.com|youtu\.be|vimeo\.com|microsoftstream\.com|\/stream\b|sharepoint\.com\/.*\/stream|vidyard|panopto|kaltura|screencast|loom\.com/i;
const FORM = /forms\.office\.com|forms\.microsoft\.com|docs\.google\.com\/forms|forms\.gle|surveymonkey|qualtrics|jotform/i;
const SENSORY = /\b(in|shown in|highlighted in|marked in|text in) (red|green|blue|yellow|orange|purple|bold red)\b|\b(red|green|blue|yellow|orange) (button|text|box|link|icon|arrow|circle|items?)\b|\b(see|shown|listed|located|found|click the \w+) (on the )?(right|left|above|below)\b|\b(round|square|circular) (button|icon)\b/i;
const EMOJI = /^\p{Extended_Pictographic}/u;
// Atlas file/download links count as documents.
const ATLAS_FILE = /\/(file|files|download|attachment)s?\/|\/api\/.*\/(file|download)/i;
const NEW_WINDOW_HINT = /new (window|tab)|opens? in|external/i;

function issue(o) {
  return {
    issueType: o.type, ruleId: `atlas-${o.type.toLowerCase().replace(/_/g, '-')}`,
    severity: o.severity || 'moderate', wcag: o.wcag || '', conformance: o.conformance,
    region: o.region || 'body', details: o.details, element: o.element ?? null, selector: o.selector ?? null,
    snippet: o.snippet ?? null, imageSrc: o.imageSrc ?? null, fixBy: o.fixBy || 'Admin', area: o.area,
  };
}

function altProblems(alt, ctx) {
  const a = alt.trim();
  const out = [];
  const base = (ctx.src || '').split(/[?#]/)[0].split('/').pop() || '';
  if (FILE_NAME.test(a) || (base && a.toLowerCase() === decodeURIComponent(base).toLowerCase())) out.push('alt text is a file name');
  if (ALT_GENERIC.test(a)) out.push(`alt text "${a}" doesn't describe the image`);
  else if (ALT_PREFIX.test(a)) out.push('alt text starts with "image of / picture of" (screen readers already say "image")');
  else if (/\s(image|picture|graphic|photo|icon)$/i.test(a)) out.push(`alt text ends with "${a.split(/\s+/).pop()}" (screen readers already say "image")`);
  if (a.length > 150) out.push(`alt text is long (${a.length} characters); put details in the page text instead`);
  if (ctx.pageTitle && a.toLowerCase() === ctx.pageTitle.toLowerCase()) out.push('alt text repeats the page title');
  else if (ctx.caption && a.toLowerCase() === ctx.caption.toLowerCase()) out.push('alt text repeats the caption');
  return out;
}

function evaluateContent(f, pageType) {
  const issues = [];
  const platform = [];
  const documents = [];

  // Cover / site header images: missing attribute = Simpplr; wording = author.
  for (const im of f.fixedImages) {
    if (im.alt === null) {
      platform.push({ type: `${im.kind.toUpperCase()}_IMAGE_NO_ALT_ATTRIBUTE`, details: `${im.kind.replace('_', ' ')} image rendered with no alt attribute (a blank alt field should render alt="")`, snippet: im.snippet });
    } else if (im.alt.trim()) {
      for (const p of altProblems(im.alt, { src: im.src, pageTitle: f.pageTitle })) {
        issues.push(issue({ type: 'ALT_TEXT_QUALITY', conformance: 'needs_review', wcag: '1.1.1', area: 'images', fixBy: 'Site owner', severity: 'minor',
          region: im.kind === 'cover' ? 'cover_image' : 'site_header', details: `${im.kind === 'cover' ? 'Cover' : 'Site header'} image: ${p}`,
          element: im.alt, selector: im.selector, snippet: im.snippet, imageSrc: im.src }));
      }
    }
  }

  // Body images
  const altCount = new Map();
  for (const im of f.images) if (im.alt && im.alt.trim()) altCount.set(im.alt.trim().toLowerCase(), (altCount.get(im.alt.trim().toLowerCase()) || []).concat(im.src));
  for (const im of f.images) {
    const common = { wcag: '1.1.1', area: 'images', fixBy: 'Site owner', region: im.region, selector: im.selector, snippet: im.snippet, imageSrc: im.src };
    if (im.alt === null) continue; // missing alt attribute: axe image-alt reports it
    const alt = im.alt.trim();
    if (!alt) {
      if (im.inLink && !im.linkText) continue; // linked image with no name: axe link-name reports it
      const why = [];
      if (im.afterHeading) why.push('it comes right after a heading or a line ending in ":"');
      if (im.nearList) why.push('it is next to a numbered list or step');
      if (im.width >= 300) why.push(`it is large (${im.width}px wide)`);
      if (im.run >= 2) why.push(`it is one of ${im.run} images in a row`);
      if (INSTRUCTIONAL.test(decodeURIComponent(im.src.split('/').pop() || '')) || INSTRUCTIONAL.test(im.nearbyText)) why.push('the file name or nearby text suggests instructions (screenshot, step, click, chart, flyer…)');
      if (why.length) {
        issues.push(issue({ ...common, type: 'IMAGE_MAYBE_INFORMATIVE', conformance: 'needs_review', severity: 'moderate',
          details: `Image is marked decorative (empty alt) but may carry information: ${why.join('; ')}`, element: '' }));
      }
      continue;
    }
    for (const p of altProblems(alt, { src: im.src, pageTitle: f.pageTitle, caption: im.caption })) {
      issues.push(issue({ ...common, type: 'ALT_TEXT_QUALITY', conformance: 'needs_review', severity: 'minor', details: p, element: alt }));
    }
    const same = altCount.get(alt.toLowerCase());
    if (same && new Set(same).size > 1 && !ALT_GENERIC.test(alt)) {
      issues.push(issue({ ...common, type: 'ALT_TEXT_DUPLICATE', conformance: 'needs_review', severity: 'minor',
        details: `${new Set(same).size} different images on this page have the same alt text`, element: alt }));
    }
    if (TEXT_IMAGE.test(alt) || TEXT_IMAGE.test(decodeURIComponent(im.src.split('/').pop() || ''))) {
      issues.push(issue({ ...common, type: 'IMAGE_OF_TEXT', conformance: 'needs_review', wcag: '1.4.5', severity: 'minor',
        details: 'Image may contain text (flyer, infographic, schedule…). Put the text on the page too, or make sure the alt text includes it', element: alt }));
    }
  }

  // Tables
  for (const t of f.tables) {
    const common = { wcag: '1.3.1', area: 'tables', region: t.region, selector: t.selector, snippet: t.snippet, element: t.firstText };
    const hasHeaders = t.th > 0 || t.headerRoles > 0;
    const layoutSignals = [];
    if (t.cols <= 1) layoutSignals.push('it has only one column');
    if (t.headingInCell) layoutSignals.push('it has headings inside cells');
    if (t.nested) layoutSignals.push('it contains another table');
    if (t.imgInCell && t.rows <= 3) layoutSignals.push('it holds images side by side');
    if (layoutSignals.length) {
      issues.push(issue({ ...common, type: 'LAYOUT_TABLE', conformance: 'needs_review', severity: 'moderate',
        details: `Table looks like it is used for layout: ${layoutSignals.join('; ')}. Use headings, lists or columns instead${hasHeaders ? ' (it also has header cells, so screen readers treat it as a data table)' : ''}` }));
      continue;
    }
    if (!hasHeaders && t.rows >= 3 && t.cols >= 2) {
      issues.push(issue({ ...common, type: 'TABLE_NO_HEADERS', conformance: 'needs_review', severity: 'serious',
        details: `Data table (${t.rows} rows × ${t.cols} columns) has no header cells. If it holds data, set its first row (and/or column) as a header row` }));
      continue;
    }
    if (hasHeaders && (t.headerRows > 1 || t.spannedHeaders) && !t.scope) {
      issues.push(issue({ ...common, type: 'COMPLEX_TABLE_NO_SCOPE', conformance: 'needs_review', severity: 'moderate',
        details: 'Table has several header rows or merged header cells but no scope/headers attributes, so screen readers may read the wrong headers. Simplify it into one header row if possible' }));
    }
    if (hasHeaders && t.rows >= 5 && !t.caption) {
      issues.push(issue({ ...common, type: 'TABLE_NO_CAPTION', conformance: 'best_practice', severity: 'minor',
        details: 'Data table has no caption. A short caption helps screen-reader users know what the table is before reading it' }));
    }
  }

  // Links
  const byText = new Map();
  for (const l of f.links) {
    const common = { wcag: '2.4.4', area: 'links', region: l.region, selector: l.selector, snippet: l.snippet, element: l.text };
    const href = l.href || '';
    const isDoc = DOC_EXT.test(href) || DOC_HOSTS.test(href);
    if (isDoc) {
      const ext = (href.match(DOC_EXT) || [])[1];
      const fileType = ext ? ext.toLowerCase().replace(/x$/, '') : (href.match(DOC_HOSTS) || ['link'])[0].split('.')[0];
      documents.push({ href, text: l.text, fileType });
      if (ext && !new RegExp(`\\b(${ext}|${ext.replace(/x$/, '')})\\b`, 'i').test(l.text + ' ' + l.title)) {
        issues.push(issue({ ...common, type: 'DOCUMENT_LINK_UNLABELED', conformance: 'best_practice', severity: 'minor',
          details: `Link opens a ${ext.toUpperCase()} file but the link text doesn't say so. Add the file type, e.g. "${l.text || 'Form'} (PDF)"` }));
      }
    }
    if (!l.text) continue; // empty link: axe link-name reports it
    if (VAGUE_LINK.test(l.text)) {
      issues.push(issue({ ...common, type: 'VAGUE_LINK_TEXT', conformance: 'needs_review', severity: 'moderate',
        details: `Link text "${l.text}" doesn't say where it goes. Use the destination's name, e.g. "Benefits enrollment form"` }));
    } else if (/^(https?:\/\/|www\.)\S+$/i.test(l.text)) {
      issues.push(issue({ ...common, type: 'URL_AS_LINK_TEXT', conformance: 'needs_review', severity: 'minor',
        details: 'Link text is a web address, which screen readers read out character by character. Use a short description instead' }));
    }
    // New tabs are expected for external sites/apps and documents (Atlas practice);
    // only a link to another Atlas page opening in a new tab is reported.
    if (l.target === '_blank' && l.internal && !isDoc && !ATLAS_FILE.test(href) && !NEW_WINDOW_HINT.test(l.text + ' ' + l.title)) {
      issues.push(issue({ ...common, type: 'NEW_WINDOW_NO_WARNING', conformance: 'best_practice', wcag: '3.2.5', severity: 'minor',
        details: 'Link to another Atlas page opens in a new tab without saying so' }));
    }
    if (EMOJI.test(l.text)) {
      issues.push(issue({ ...common, type: 'EMOJI_START', conformance: 'best_practice', severity: 'minor', details: 'Link text starts with an emoji, which screen readers read aloud first' }));
    }
    const key = l.text.toLowerCase();
    const dest = href.replace(/#.*$/, '').replace(/\/$/, '');
    if (!byText.has(key)) byText.set(key, { dests: new Set(), first: l });
    byText.get(key).dests.add(dest);
  }
  for (const [text, v] of byText) {
    if (v.dests.size > 1 && !VAGUE_LINK.test(text)) {
      issues.push(issue({ type: 'SAME_TEXT_DIFFERENT_LINKS', conformance: 'needs_review', wcag: '2.4.4', area: 'links', severity: 'minor',
        region: v.first.region, selector: v.first.selector, snippet: v.first.snippet, element: v.first.text,
        details: `${v.dests.size} links with the same text "${v.first.text}" go to different places. Make each link text unique` }));
    }
  }

  // Per-link advice is merged into one issue per page and type: a page with
  // 100 raw web addresses needs one fix instruction, not 100 rows.
  const MERGE = {
    URL_AS_LINK_TEXT: (n) => `${n} link${n > 1 ? 's use' : ' uses'} a web address as link text, which screen readers read out character by character. Use short descriptions instead`,
    NEW_WINDOW_NO_WARNING: (n) => `${n} link${n > 1 ? 's' : ''} to other Atlas pages open${n > 1 ? '' : 's'} in a new tab without saying so`,
    DOCUMENT_LINK_UNLABELED: (n) => `${n} link${n > 1 ? 's open' : ' opens'} a document (PDF, Word…) but the link text doesn't say so. Add the file type, e.g. "Benefits guide (PDF)"`,
  };
  for (const [type, text] of Object.entries(MERGE)) {
    const group = issues.filter((x) => x.issueType === type);
    if (group.length < 2) continue;
    const first = group[0];
    const merged = { ...first, details: text(group.length),
      element: group.slice(0, 3).map((x) => x.element).filter(Boolean).join(' | ') + (group.length > 3 ? ` | … (${group.length - 3} more)` : '') };
    for (let i = issues.length - 1; i >= 0; i--) if (issues[i].issueType === type) issues.splice(i, 1);
    issues.push(merged);
  }

  // Fake headings, fake lists, ALL CAPS, underline
  const BULLET = /^\s*(•|·|▪|●|○|◦|-|–|\*|>|\d{1,2}[.)]|[a-z][.)])\s+\S/;
  let listRun = [];
  const flushList = () => {
    if (listRun.length >= 2) {
      const b = listRun[0];
      issues.push(issue({ type: 'FAKE_LIST', conformance: 'needs_review', wcag: '1.3.1', area: 'structure', severity: 'moderate',
        region: b.region, selector: b.selector, element: b.text.slice(0, 80),
        details: `${listRun.length} lines start with typed bullets or numbers. Use the bulleted or numbered list button so screen readers announce a list` }));
    }
    listRun = [];
  };
  for (const b of f.blocks) {
    if (b.tag === 'P' && BULLET.test(b.text)) listRun.push(b); else flushList();
    if (b.tag === 'P' && (b.bold || b.big) && b.length > 0 && b.length <= 80 && !/[.!?,;]$/.test(b.text) && /^(P|UL|OL|TABLE|DIV)$/.test(b.nextTag) && b.nextLength > 0) {
      issues.push(issue({ type: 'FAKE_HEADING', conformance: 'needs_review', wcag: '1.3.1', area: 'structure', severity: 'moderate',
        region: b.region, selector: b.selector, element: b.text,
        details: `"${b.text}" looks like a heading (${b.bold ? 'bold' : 'large'} short line) but is normal text. Make it a real heading so screen-reader users can navigate to it` }));
    }
    const letters = b.text.replace(/[^A-Za-z]/g, '');
    if (letters.length >= 30 && letters === letters.toUpperCase()) {
      issues.push(issue({ type: 'ALL_CAPS_TEXT', conformance: 'best_practice', area: 'structure', severity: 'minor', region: b.region, selector: b.selector,
        element: b.text.slice(0, 80), details: 'Long passage in ALL CAPS is harder to read, and some screen readers spell it out' }));
    }
    if (b.underlined) {
      issues.push(issue({ type: 'UNDERLINE_NOT_LINK', conformance: 'best_practice', area: 'structure', severity: 'minor', region: b.region, selector: b.selector,
        element: b.text.slice(0, 80), details: 'Underlined text that is not a link looks like a link. Use bold or italics for emphasis instead' }));
    }
  }
  flushList();

  // Headings: emoji at the start, very long
  for (const h of f.headings) {
    if (EMOJI.test(h.text)) issues.push(issue({ type: 'EMOJI_START', conformance: 'best_practice', area: 'structure', severity: 'minor', region: h.region, selector: h.selector,
      element: h.text, details: `Heading starts with an emoji, which screen readers read aloud first ("${h.text.slice(0, 40)}")` }));
    if (h.text.length > 120) issues.push(issue({ type: 'LONG_HEADING', conformance: 'best_practice', area: 'structure', severity: 'minor', region: h.region, selector: h.selector,
      element: h.text.slice(0, 80), details: `Heading ${h.level} is ${h.text.length} characters long; it is probably a paragraph formatted as a heading` }));
  }

  // Embeds
  for (const e of f.embeds) {
    const common = { region: e.region, selector: e.selector, snippet: e.snippet, element: e.title || '' };
    const t = (e.title || '').trim();
    if (e.title !== null && t && /^(undefined|null|iframe|frame|embed|embedded content|video|untitled|title)$/i.test(t)) {
      issues.push(issue({ ...common, type: 'EMBED_TITLE_MEANINGLESS', conformance: 'wcag_failure', wcag: '4.1.2', area: 'embeds', severity: 'serious',
        details: `Embedded content has the title "${t}", which doesn't say what it is. Give it a short description, e.g. "Benefits overview video"` }));
    }
    if (VIDEO.test(e.src)) issues.push(issue({ ...common, type: 'VIDEO_CHECK_CAPTIONS', conformance: 'needs_review', wcag: '1.2.2', area: 'media', severity: 'moderate', fixBy: 'Site owner',
      details: `Embedded video (${(e.src.match(VIDEO) || [''])[0]}): check that it has accurate captions`, element: e.src.slice(0, 200) }));
    else if (FORM.test(e.src)) issues.push(issue({ ...common, type: 'FORM_CHECK', conformance: 'needs_review', wcag: '4.1.2', area: 'embeds', severity: 'minor', fixBy: 'Site owner',
      details: 'Embedded form: check that every question has a label and it can be completed with the keyboard', element: e.src.slice(0, 200) }));
  }

  // Sensory / color-only instructions
  const m = f.bodyText.match(SENSORY);
  if (m) {
    const i = f.bodyText.indexOf(m[0]);
    issues.push(issue({ type: 'SENSORY_INSTRUCTION', conformance: 'needs_review', wcag: '1.3.3, 1.4.1', area: 'structure', severity: 'minor', fixBy: 'Site owner',
      element: f.bodyText.slice(Math.max(0, i - 60), i + m[0].length + 60).trim(),
      details: `Instructions may rely on color or position ("${m[0]}"). Make sure they also name the item, e.g. its label` }));
  }

  return { issues, platform, documents };
}

async function runContentChecks(page, pageType) {
  const facts = await page.evaluate(collectInPage);
  return evaluateContent(facts, pageType);
}

module.exports = { runContentChecks, evaluateContent, collectInPage };
