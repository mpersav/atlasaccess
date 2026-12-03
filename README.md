# Atlas accessibility audit

WCAG 2.1 AA audit runner for Atlas pages. Phase 1 (runner) of `docs/atlas-a11y-audit-plan.md`.

## Setup (FCPS Windows PC)

Requires Node.js 22.13 or newer and Microsoft Edge.

```bash
npm install
```

```bash
npm run auth
```

`npm run auth` opens Edge on `https://atlas.fcps.edu` (change with `--url`). Sign in, wait for
the Atlas home page, press Enter. This writes `auth-state.json` (git-ignored).

## Run

Put one URL per line in `data/urls.txt` (see `data/urls.example.txt`).

```bash
npm run audit -- --urls data/pilot-urls.txt --new-run
```

| Option | Default | |
|---|---|---|
| `--urls` | `data/urls.txt` | URL list |
| `--limit N` | all | audit only the first N pending URLs |
| `--concurrency N` | 6 | tabs in the one Edge browser |
| `--new-run` | off | start a new run instead of resuming the latest one |
| `--ready-timeout ms` | 20000 | cap for the title/error wait |
| `--max-attempts N` | 3 | total attempts for timeout/network pages, across restarts |
| `--channel` | `msedge` | `chromium` uses Playwright's bundled browser |
| `--headed` | off | show the browser |
| `--on-auth-expired` | `prompt` | `exit` for unattended runs |

Results go to `data/audit.sqlite` as each page finishes. Ctrl+C stops after pages in
flight; re-running the same command resumes: pages already in a final state are skipped,
`timeout`/`network` pages are retried until `--max-attempts`.

If the session expires (redirect to sign-in) the run pauses. Run `npm run auth` in another
window, then press Enter. The login page is never recorded as a result.

```bash
npm run summary
```

```bash
npm run export
```

To see how a landing page's widgets are nested and which headings each holds:

```bash
node src/inspect-landing.js https://atlas.fcps.edu/site/SITE_ID/dashboard
```

`summary` prints the state breakdown, seconds per page, issue counts and sites that look
deactivated. `export` writes `reports/<date>-run<N>/{pages,issues,headings}.csv`.

## Working through the issues

`issues.csv` is ordered for triage. Each row has a stable `issue_id` (the same issue on the
same page keeps its ID in later runs), the site and page, `what_is_wrong`, a plain-language
`how_to_fix`, a `suggested_fix_by` (Admin or Site owner; admins decide), the site's owners
and managers, and empty `decision`, `status` and `notes` columns for admins to fill in.

`fix_groups.csv` collapses issues that are the same fix on the same site into one task
(e.g. 110 identical "Back to top" buttons on one site = one row). Rows are sorted WCAG
failures first, then by size. Each row has a `fix_group` ID; filter `issues.csv` by that ID
to see every page in the group. Same-pattern grouping applies to axe findings (same HTML
shape) and contrast (same color pair); other checks group by type per site.

## Content export (site names, authors)

Save the Atlas content export ("Currently published" CSV) in `data\` and import it:

```bash
node src/import-content.js data/content-export.csv --write-urls data/urls-from-export.txt
```

This adds `site_name`, `author`, `author_status`, `content_status` and `last_validated` to
`pages.csv` / `issues.csv`, prints how the export compares with the last audit, and (with
`--write-urls`) writes a URL list of every site home page plus every content item for the
next run. Add `--published-only` to leave out unpublished content. The export contains
staff names: keep it in `data\` (git-ignored).

## Site export (owners, managers)

Save the Atlas site-membership export ("Total sites distribution" CSV) in `data\` and import it:

```bash
node src/import-sites.js data/sites-export.csv
```

This adds `site_name`, `site_category`, `site_owners`, `site_managers` and
`site_content_managers` (as `Name <email>; ...`, ready to paste into Outlook) to
`pages.csv` and `issues.csv`, and `npm run export` also writes `sites.csv`: one row per
site with its home-page state, pages audited/loaded/not available, issue counts by
label, a likely-deactivated flag and its people. Import both exports before
`--write-urls` so the URL list includes home pages of sites that have no content yet.

## Page states

| state | meaning | retried |
|---|---|---|
| `ok` | page loaded and was audited | — |
| `page_unavailable` | "Page not available" | no |
| `event_unavailable` | "Event not available" | no |
| `page_not_found` | "Page not found" card | no |
| `site_deactivated` | "site is deactivated" pop-up within 3 s | no |
| `timeout` | no title or error state within the ready timeout | yes |
| `network` | navigation error or HTTP 5xx | yes |

`auth_expired` is never stored; the run pauses instead.

## What is checked (author content only)

Accordions are opened before the checks run, so headings, links, images and tables inside collapsed sections are checked too. This happens only in the audit browser; nothing on Atlas changes.

- **Headings:** outline order, extra/missing H1, empty and vague titles, headings that outrank a widget title.
- **Images:** missing alt text (WCAG failure); blank alt on images that look informative, poor
  alt text (file names, "image of…", generic words, very long), the same alt on different images,
  images that may contain text (needs review).
- **Tables:** data tables without a header row, layout tables, complex headers (needs review);
  broken header markup (WCAG failure); missing caption (best practice).
- **Links:** links with no text (WCAG failure); unclear text, web addresses as text, same text to
  different places (needs review); document links without file type, new tab without warning
  (best practice). New-tab links are reported only when they point to another Atlas page:
  external sites, apps and documents are expected to open in a new tab. Every document link is
  listed in `documents.csv`.
- **Color:** text contrast, including table headers and editor colors (WCAG failure); text on
  images (needs review).
- **Structure:** bold lines used as headings, typed bullets instead of lists, instructions that
  rely on color/position (needs review); ALL CAPS, underlined non-links, emoji at the start,
  very long headings (best practice).
- **Embeds and media:** meaningless embed titles such as `"undefined"` (WCAG failure); video and
  form inventory for manual caption/label checks (needs review).
- **Platform (Simpplr template):** e.g. cover/header images rendered with no alt attribute, listed
  once in `platform.csv`, never per page.

Use `--checks headings` for a faster headings-only run.

Page `status`: **Fail** (at least one WCAG failure) · **Review** (a person must decide) ·
**Advice** (best-practice suggestions only) · **Pass** (nothing found) · **Not audited**.
Per-link advice (web addresses as link text, new-tab links, unlabeled document links) is
merged into one issue per page.

## Heading issues (author regions only)

All heading issues are **best practice**, not WCAG failures: WCAG doesn't require
headings in sequence or a single H1. They help meet 1.3.1 / 2.4.6, and exports label
them "Best practice (helps 1.3.1)". Every issue has a `conformance` value:
`WCAG failure`, `Best practice` or `Needs review`.

| issue_type | when |
|---|---|
| `MISSING_H1` | no page/event/site title H1, or it's hidden from screen readers |
| `MULTIPLE_H1` | an H1 inside the rich-text body or widget |
| `SKIPPED_LEVEL` | e.g. page title (H1) → H3, or H2 → H4 |
| `HEADING_OUTRANKS_WIDGET` | landing page: H1–H3 inside a rich-text widget under its H3 title |
| `EMPTY_HEADING` | heading or widget title with no text |
| `VAGUE_TITLE` | title such as "Page", "Untitled", "New page" |

The admin bar `<h1>Page</h1>` / `<h1>Event</h1>` is excluded and counted in `admin_bar`.
