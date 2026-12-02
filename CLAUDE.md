# Atlas accessibility audit — project rules

Plan: `docs/atlas-a11y-audit-plan.md` (read §1b before touching selectors or checks).

## Scope
- WCAG 2.1 AA, Atlas (Simpplr) web pages only. Linked PDF/Word files are out of scope.
- Audit only what authors and Atlas Admins can fix. Template regions (admin bar, nav,
  breadcrumb, event sidebar, list widgets, related content, content bar) never produce
  per-page issues; they go to platform notes.
- Audience: Atlas Admins. Issue text must be plain language and say what to change.

## Conventions
- Node >= 22.13, CommonJS, built-in `node:sqlite`. Runtime dependencies: `playwright`, `axe-core` (pinned).
- Checks: `src/checks/headings.js` (outline), `src/checks/content.js` (images, tables, links,
  structure, embeds; facts collected in the page, rules in Node), `src/checks/axe.js` (axe-core,
  author regions only, fixed rule list). Each issue sets `fix_by` and `check_area`; fix text lives
  in `src/lib/fixes.js`. Simpplr template problems go to `platform_findings`, never `issues`.
- Runs on an FCPS Windows PC with Edge (`channel: "msedge"`), SSO via `auth-state.json`.
- Selectors: match on `data-testid`, `id^=`, plain BEM classes (`Hero-heading`) or
  `[class*="Module-name"]`. Never on CSS-module build hashes (`___NvAYW`).
- Hidden = hidden from the accessibility tree (display:none, visibility:hidden, hidden,
  aria-hidden, inert). Never use size or opacity.
- Results are written per page to `data/audit.sqlite` as soon as each page finishes.
- Severity uses axe impact levels: critical / serious / moderate / minor.
- Every issue has `conformance`: `wcag_failure` only when it clearly fails a WCAG
  2.1 AA criterion; `best_practice` for structure advice (all heading-order checks,
  axe `best-practice` rules); `needs_review` when a person must decide. Never call
  a best-practice issue a WCAG failure in reports.
- Never commit `auth-state.json`, `data/` contents or `reports/` (internal URLs, content, staff names and emails).

## Commands
- `npm run auth` — sign in with Edge, save `auth-state.json`
- `npm run audit -- --urls data/urls.txt [--limit N] [--new-run]`
- `npm run summary` / `npm run export`
- `node src/import-content.js <export.csv> [--write-urls file] [--published-only]` — load the Atlas content export (site names, authors)
- `node src/import-sites.js <sites-export.csv> [--write-urls file]` — load the site-membership export (owners, managers, emails)
- `npm test` — smoke test against the mock Atlas server (bundled Chromium, no network)
