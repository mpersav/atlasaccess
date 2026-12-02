'use strict';
// Opens accordions in author content before the checks run, so text inside
// collapsed sections is checked too. Atlas (Tiptap) accordions hide their
// panels with hidden="until-found"; native <details> may also be closed.
// Screen reader users can open these sections, so their content counts.
// This only changes the copy of the page in the audit browser; nothing is saved.
async function expandCollapsed(page) {
  return page.evaluate(() => {
    let n = 0;
    for (const el of document.querySelectorAll('[hidden="until-found"]')) { el.removeAttribute('hidden'); n++; }
    for (const d of document.querySelectorAll('details:not([open])')) { d.open = true; n++; }
    // Accordion toggles that only hide the panel with aria-expanded/display:none.
    for (const p of document.querySelectorAll('[data-type="detailsContent"]')) {
      if (getComputedStyle(p).display === 'none') { p.style.display = 'block'; n++; }
    }
    return n;
  }).catch(() => 0);
}

module.exports = { expandCollapsed };
