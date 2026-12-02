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
      if (/only an image/.test(d)) return `Edit the image in this Heading ${level || ''} and add alt text with the heading's words (e.g. "Reminders"), or replace the image with typed heading text.`.replace('Heading  ', 'Heading ');
      return r.region === 'widget_title'
        ? 'Give this widget a title, or turn its title off in the widget settings.'
        : `Delete the empty Heading ${level || ''}, or change it to Normal text. It is usually a blank line formatted as a heading; screen readers announce it as an empty heading.`.replace('Heading  ', 'Heading ');
    case 'VAGUE_TITLE':
      return r.region === 'widget_title'
        ? `Rename the widget title ${text} to say what the widget contains.`
        : `Rename the title ${text} to describe what the page is about.`;
    case 'MISSING_H1':
      return 'Add a title to the page.';
    // ---- Phase 2: images
    case 'AXE_IMAGE_ALT': case 'AXE_ROLE_IMG_ALT': case 'AXE_SVG_IMG_ALT': case 'AXE_INPUT_IMAGE_ALT': case 'AXE_OBJECT_ALT':
      return 'Edit the image and add alt text that says what it shows or what it is for. If it is only decoration, mark it as decorative.';
    case 'AXE_IMAGE_REDUNDANT_ALT':
      return 'The alt text repeats the text next to the image. Shorten the alt text, or mark the image as decorative if the text already says it all.';
    case 'IMAGE_MAYBE_INFORMATIVE':
      return 'Look at the image (see image_src). If it shows something the text does not say (a screenshot of a step, a chart, a flyer), add alt text describing it. If it is purely decorative, no change is needed.';
    case 'ALT_TEXT_QUALITY':
      return 'Rewrite the alt text to say what the image shows or is for, in a short phrase, without "image of". If the image is purely decorative, leave the alt text empty.';
    case 'ALT_TEXT_DUPLICATE':
      return 'Give each image its own alt text describing what that image shows.';
    case 'IMAGE_OF_TEXT':
      return 'If the image contains text (dates, instructions, a flyer), also put that text on the page, or include it in the alt text if it is short.';
    // ---- tables
    case 'TABLE_NO_HEADERS':
      return 'If this table holds data: select the first row and set it as a header row (and the first column, if it labels the rows). If it only arranges content on the page, replace it with headings and paragraphs or a list.';
    case 'LAYOUT_TABLE':
      return 'Replace the table with headings, paragraphs or a list. Tables should only hold data with column headers.';
    case 'COMPLEX_TABLE_NO_SCOPE':
      return 'Simplify the table so it has a single header row (and/or a single header column), or split it into several simpler tables.';
    case 'TABLE_NO_CAPTION':
      return 'Add a short caption (or a heading right above the table) saying what the table lists.';
    case 'AXE_TH_HAS_DATA_CELLS': case 'AXE_TD_HEADERS_ATTR': case 'AXE_TD_HAS_HEADER': case 'AXE_SCOPE_ATTR_VALID':
      return 'Check the table headers: each header cell should label a row or column of data. Remove header formatting from cells that are not headers.';
    case 'AXE_EMPTY_TABLE_HEADER':
      return 'Type a label into the empty header cell, or change it to a normal cell.';
    case 'AXE_TABLE_DUPLICATE_NAME':
      return 'Make the table caption and summary different, or remove one.';
    // ---- links
    case 'AXE_LINK_NAME':
      return 'The link has no text a screen reader can read (often a linked image or icon with no alt text). Add alt text to the image saying where the link goes, or add link text.';
    case 'VAGUE_LINK_TEXT':
      return `Replace "${r.element || 'the link text'}" with the name of the destination, e.g. "Download the leave request form".`;
    case 'URL_AS_LINK_TEXT':
      return 'Replace the web address with a short description of the destination.';
    case 'SAME_TEXT_DIFFERENT_LINKS':
      return 'Change the link texts so each one says where it goes.';
    case 'DOCUMENT_LINK_UNLABELED':
      return 'Add the file type to the link text, e.g. "Benefits guide (PDF)".';
    case 'NEW_WINDOW_NO_WARNING':
      return 'Make links to other Atlas pages open in the same tab (untick "open in new tab"), or add "(opens in new tab)" to the link text.';
    case 'AXE_LINK_IN_TEXT_BLOCK':
      return 'Make links inside paragraphs stand out by more than color, e.g. keep them underlined.';
    // ---- color
    case 'AXE_COLOR_CONTRAST':
      return /review/i.test(r.conformance || '')
        ? 'Check by eye that the text is easy to read against its background (it sits on an image, gradient or overlapping element).'
        : 'Use a darker text color (or a lighter background) so the contrast meets the ratio in what_is_wrong. Removing the custom color usually fixes it.';
    // ---- structure
    case 'FAKE_HEADING':
      return `Select "${r.element || 'the line'}" and choose a heading style (usually Heading 2, or Heading 3 under a Heading 2) instead of bold/large text.`;
    case 'FAKE_LIST':
      return 'Select the lines, remove the typed bullets or numbers, and click the bulleted or numbered list button.';
    case 'ALL_CAPS_TEXT':
      return 'Retype the passage in normal sentence case. Use bold for emphasis if needed.';
    case 'UNDERLINE_NOT_LINK':
      return 'Remove the underline; use bold or italics for emphasis.';
    case 'EMOJI_START':
      return 'Move the emoji to the end of the text, or remove it.';
    case 'LONG_HEADING':
      return 'Shorten the heading to a few words, or change it to Normal text if it is a paragraph.';
    case 'SENSORY_INSTRUCTION':
      return 'Name the item in the instruction too (e.g. "select Submit" instead of "click the green button").';
    case 'AXE_LIST': case 'AXE_LISTITEM': case 'AXE_DEFINITION_LIST': case 'AXE_DLITEM':
      return 'The list markup is broken (often from pasted content). Clear the formatting and recreate the list with the list button.';
    // ---- embeds and media
    case 'EMBED_TITLE_MEANINGLESS': case 'AXE_FRAME_TITLE': case 'AXE_FRAME_TITLE_UNIQUE':
      return 'Edit the embed and give it a short, unique title describing its content, e.g. "Benefits overview video".';
    case 'VIDEO_CHECK_CAPTIONS': case 'AXE_VIDEO_CAPTION': case 'AXE_AUDIO_CAPTION':
      return 'Play the video and check it has accurate captions (auto-captions need correcting). Add or fix captions where the video is hosted.';
    case 'FORM_CHECK':
      return 'Open the form and check every question has a clear label and that it can be completed with the keyboard alone.';
    default:
      if (/^AXE_/.test(r.issue_type || '')) return 'Custom HTML: fix the element shown in snippet so it has a correct accessible name and valid ARIA. Ask the person who built the widget.';
      return '';
  }
}

// Checks store their own suggestion (fix_by); heading issues default to Admin.
function fixBy(r) {
  return r.fix_by || 'Admin';
}

// Stable across runs: same page + same issue on the same heading → same ID.
// `occurrence` separates identical issues on one page.
function issueId(r, occurrence) {
  // Heading issues keep their original basis so their IDs don't change.
  const basis = r.element == null && r.selector == null
    ? [r.url, r.issue_type, r.region, r.heading_level, r.heading_text, occurrence].join('|')
    : [r.url, r.issue_type, r.region, r.element ?? '', r.image_src ?? '', occurrence].join('|');
  return 'A11Y-' + crypto.createHash('sha1').update(basis).digest('hex').slice(0, 10).toUpperCase();
}

const ISSUE_LABEL = {
  SKIPPED_LEVEL: 'Skipped heading level',
  HEADING_OUTRANKS_WIDGET: 'Heading outranks its widget title',
  MULTIPLE_H1: 'Extra Heading 1',
  EMPTY_HEADING: 'Empty heading',
  VAGUE_TITLE: 'Vague title',
  MISSING_H1: 'Missing page title',
  AXE_IMAGE_ALT: 'Image has no alt text', AXE_ROLE_IMG_ALT: 'Image has no alt text', AXE_SVG_IMG_ALT: 'Image has no alt text',
  AXE_INPUT_IMAGE_ALT: 'Image button has no alt text', AXE_OBJECT_ALT: 'Embedded object has no text alternative',
  AXE_IMAGE_REDUNDANT_ALT: 'Alt text repeats nearby text',
  IMAGE_MAYBE_INFORMATIVE: 'Image marked decorative may need alt text', ALT_TEXT_QUALITY: 'Alt text needs improving',
  ALT_TEXT_DUPLICATE: 'Same alt text on different images', IMAGE_OF_TEXT: 'Image may contain text',
  TABLE_NO_HEADERS: 'Data table has no header row', LAYOUT_TABLE: 'Table used for layout',
  COMPLEX_TABLE_NO_SCOPE: 'Complex table headers', TABLE_NO_CAPTION: 'Table has no caption',
  AXE_TH_HAS_DATA_CELLS: 'Header cell labels nothing', AXE_TD_HEADERS_ATTR: 'Broken table header references',
  AXE_TD_HAS_HEADER: 'Large table cells without headers', AXE_EMPTY_TABLE_HEADER: 'Empty table header cell',
  AXE_TABLE_DUPLICATE_NAME: 'Table caption repeats summary', AXE_SCOPE_ATTR_VALID: 'Invalid table scope',
  AXE_LINK_NAME: 'Link has no text', VAGUE_LINK_TEXT: 'Unclear link text', URL_AS_LINK_TEXT: 'Web address as link text',
  SAME_TEXT_DIFFERENT_LINKS: 'Same link text, different destinations', DOCUMENT_LINK_UNLABELED: 'Document link without file type',
  NEW_WINDOW_NO_WARNING: 'Atlas link opens new tab without warning', AXE_LINK_IN_TEXT_BLOCK: 'Link only distinguished by color',
  AXE_COLOR_CONTRAST: 'Low text contrast',
  FAKE_HEADING: 'Bold text used as a heading', FAKE_LIST: 'Typed bullets instead of a list', ALL_CAPS_TEXT: 'Long text in ALL CAPS',
  UNDERLINE_NOT_LINK: 'Underlined text that is not a link', EMOJI_START: 'Starts with an emoji', LONG_HEADING: 'Very long heading',
  SENSORY_INSTRUCTION: 'Instruction relies on color or position',
  EMBED_TITLE_MEANINGLESS: 'Embed has a meaningless title', AXE_FRAME_TITLE: 'Embed has no title', AXE_FRAME_TITLE_UNIQUE: 'Embeds share a title',
  VIDEO_CHECK_CAPTIONS: 'Video: check captions', AXE_VIDEO_CAPTION: 'Video has no captions', AXE_AUDIO_CAPTION: 'Audio has no transcript',
  FORM_CHECK: 'Embedded form: check labels',
  AXE_LIST: 'Broken list', AXE_LISTITEM: 'Broken list', AXE_DEFINITION_LIST: 'Broken list', AXE_DLITEM: 'Broken list',
};

module.exports = { howToFix, fixBy, issueId, ISSUE_LABEL };
