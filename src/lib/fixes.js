'use strict';
// Plain-language triage text for each issue: what to change, and who should
// probably do it. "Admin" = a quick edit that doesn't need content knowledge;
// "Site owner" = needs someone who knows what the content means. Admins decide.
const crypto = require('node:crypto');

const q = (t) => (t ? `"${t.length > 80 ? t.slice(0, 77) + '…' : t}"` : 'the heading');

function howToFix(r) {
  const level = Number(r.heading_level) || null;
  const text = q(r.heading_text);
  const d = r.details || '';
  switch (r.issue_type) {
    case 'SKIPPED_LEVEL': {
      const m = d.match(/skips H(\d)/);
      const to = m ? Number(m[1]) : null;
      return to
        ? `Change ${text} from Heading ${level} to Heading ${to}. Then check the headings below it follow on in order.`
        : `Change ${text} to the next heading level down from the heading above it.`;
    }
    case 'HEADING_OUTRANKS_WIDGET': {
      const m = d.match(/use H(\d)/);
      return `Change ${text} from Heading ${level} to Heading ${m ? m[1] : 4} (or a lower level) so it sits under the widget's title.`;
    }
    case 'MULTIPLE_H1':
      return r.region === 'widget_body'
        ? `Change ${text} from Heading 1 to Heading 4: the site title is the page's only Heading 1, and widget titles are Heading 3.`
        : `Change ${text} from Heading 1 to Heading 2: the page title is already the Heading 1.`;
    case 'EMPTY_HEADING':
      return r.region === 'widget_title'
        ? 'Give this widget a title, or turn its title off in the widget settings.'
        : `Delete the empty Heading ${level || ''}, or change it to Normal text. It is usually a blank line formatted as a heading; screen readers announce it as an empty heading.`.replace('Heading  ', 'Heading ');
    case 'VAGUE_TITLE':
      return r.region === 'widget_title'
        ? `Rename the widget title ${text} to say what the widget contains.`
        : `Rename the title ${text} to describe what the page is about.`;
    case 'MISSING_H1':
      return 'Add a title to the page.';
    default:
      return '';
  }
}

const OWNER_TYPES = new Set([]); // Phase 2 adds e.g. alt text, link text, captions
function fixBy(r) {
  return OWNER_TYPES.has(r.issue_type) ? 'Site owner' : 'Admin';
}

// Stable across runs: same page + same issue on the same heading → same ID.
// `occurrence` separates identical issues on one page.
function issueId(r, occurrence) {
  const basis = [r.url, r.issue_type, r.region, r.heading_level, r.heading_text, occurrence].join('|');
  return 'A11Y-' + crypto.createHash('sha1').update(basis).digest('hex').slice(0, 10).toUpperCase();
}

const ISSUE_LABEL = {
  SKIPPED_LEVEL: 'Skipped heading level',
  HEADING_OUTRANKS_WIDGET: 'Heading outranks its widget title',
  MULTIPLE_H1: 'Extra Heading 1',
  EMPTY_HEADING: 'Empty heading',
  VAGUE_TITLE: 'Vague title',
  MISSING_H1: 'Missing page title',
};

module.exports = { howToFix, fixBy, issueId, ISSUE_LABEL };
