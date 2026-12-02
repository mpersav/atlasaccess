# Atlas Accessibility Audit — Plan

**Scope decided:** WCAG 2.1 AA · Atlas web pages only (PDF/Word linked files are out of scope this stage) · Audience: Atlas Admins, who contact site owners as needed.
**Where it runs:** on an FCPS Windows PC with Edge (Atlas requires SSO + internal network), built and operated with Claude Code in the project folder.

---

## 1. What the current scripts and results tell us

Evidence from the first run (`heading-audit-worker.js`, 3 workers, 3,994 URLs, 214 sites):

| Finding | Evidence | Cause in code | Fix |
|---|---|---|---|
| 147 pages have no data | 141 `PAGE_NOT_READY` (all still titled "Atlas"), 6 network drops | `waitForFunction` waits up to 60 s for the title to change. 58 of the 141 are in one site (`7cb44529…`), 20 in another, so these are likely no-access, archived or deleted pages that never change title. Retrying won't help. | Wait for **either** the content area **or** a known error/no-access state, with a ~20 s cap. Classify the result (`ok` / `no_access` / `not_found` / `timeout` / `network`) instead of lumping it into "critical". |
| Every page waits at least 5 s | `waitForTimeout(5000)` after load | Fixed sleep | Replace with a condition-based wait. Saves about 5.5 h of browser time per 4,000 pages. |
| A crash loses all results | CSVs are written only at the end of the run | — | Write each page's result as soon as it finishes (SQLite or JSONL) and resume where the run stopped. |
| 3,846 `MULTIPLE_H1` look like author errors but aren't | 3,348 pages have a first H1 of "Page" (always position 1); 473 have "Event" | Simpplr page template | Report once as a **platform issue** and exclude it from per-page counts. |
| 1,598 skipped levels are a mix of template and author issues | 445 skip to the event template's "Location" H3 and 23 to "Author". Others, like the staff-directory sample, are author H3s placed straight under the page title. | Whole page was audited, template included | Check heading order only inside the author content area (see §1b). |
| Hidden headings counted wrongly | `isVisible` drops `opacity:0` / 0-size elements, which screen readers still announce | Visual test instead of accessibility-tree test | Use the accessibility tree (Playwright `ariaSnapshot` / axe), which respects `display:none`, `visibility:hidden` and `aria-hidden`. |
| `status` is always "Review" | 2,427 pages have exactly 1 issue, mostly the template H1 | Template noise | Recomputes correctly once template issues are separated out. |

`crawl-style-audit-worker.js` (tables):
- It **never checks whether data tables have header cells at all**, which is the most important table check (WCAG 1.3.1).
- `MERGED_CELL` and `INLINE_FONT_COLOR` are not WCAG failures on their own. Keep them as "authoring warnings", not violations.
- The contrast check covers only `<th>`, always uses 4.5:1 (large text needs only 3:1), and ignores background images and opacity. axe-core's contrast rule replaces it.
- `status` is always "ok", even when issues are found.

## 1b. Atlas page anatomy: what authors control

Confirmed from 5 sample pages (content pages "HR Technology Staff Directory" and "Favorites 101", event "Bodhi Day", site landing pages "Official Forms" and "Food and Nutrition Services") and the error pages.

**Focus: audit only what authors and Atlas Admins can fix.** Simpplr template parts are excluded from issue counts. They are listed once in a short "platform notes" appendix, not per page.

### Page types
The URL tells the runner which layout to expect:

| Type | URL pattern | Title H1 | Author content |
|---|---|---|---|
| Content page | `/site/{id}/page/{id}` | `h1.Hero-heading` | One rich-text body + cover image |
| Event | `/site/{id}/event/{id}` | `h1.Hero-heading` | One rich-text body (often short, no headings) |
| Site landing page | `/site/{id}/dashboard`, `/landing-page/…` | `h1` inside `.SiteHeader-title-text` | Grid of widgets: widget titles + rich-text widgets + site header images |

### Regions

| Region | Selector (stable part only) | Who controls it | Audit? |
|---|---|---|---|
| Page/event title | `h1.Hero-heading` | Author | Yes: empty or vague. **Level-1 start** of the outline. |
| Site title | `.SiteHeader-title-text h1` | Site manager | Yes: same check. |
| Cover/banner image | `img.Banner-image` | Author sets alt text; Simpplr renders it | Alt wording checked as author content. A **missing `alt` attribute** is a **Simpplr issue**: a blank field should render `alt=""`. |
| Site header + emblem images | `.SiteHeader-image img`, `.SiteHeader-title-image img` | Site manager sets alt text; Simpplr renders it | Same as cover. The emblem correctly renders `alt=""`; the header image omits the attribute. |
| **Rich-text body / rich-text widget** | `[data-testid="tiptap-content"] .ProseMirror` | **Author** | **Main target:** headings, images, tables, links, embeds, color |
| Widget title | `[id^="tile-widget-heading-"]` (always H3) | Author sets the text; Simpplr sets the level | Text only (empty/vague). Level is platform. |
| Custom HTML/embed widget | `iframe` inside a widget | Author | Yes: iframe title (sample has `title="undefined"`) |
| Admin bar (`<h1>Page</h1>` / `<h1>Event</h1>`, analytics) | `header.ContentAdminBar` | Simpplr; **shown only to managers/admins** | **Exclude.** This is where the 3,348 + 473 extra H1s come from, because the audit account has manager rights. |
| Global header, nav, user menu | `.Header`, `[data-testid="primary-sidenav"]` | Simpplr | Exclude |
| Breadcrumb, language picker, author meta | `.Hero-breadcrumbContainer`, `.Meta` | Simpplr | Exclude |
| Event sidebar ("Location"), "Author", "Files & attachments" | `.EventSidebar-item`, sibling blocks | Simpplr | Exclude |
| Category/people/site list widgets | `.TileList`, `.ListingItem` | Simpplr (H2 items under H3 widget titles; thumbnail links with no name) | Exclude → platform notes |
| Topics, Send feedback | `.Content-topicsAndFeedback` | Simpplr | Exclude |
| **Related content** | `.Content-relatedContentContainer` | Simpplr | **Exclude.** Each card has an image link with `alt=""` and no accessible name, so axe `link-name` fails on **every page that shows related content**. That's why this section "makes every page fail". |
| Content bar (like/share) | `.ContentBar-wrapper-revamp` | Simpplr | Exclude |

**Alt text rule (agreed):** `alt=""` means decorative, which is a pass. A missing `alt` attribute on a cover or header image is a Simpplr rendering issue, reported once in the platform notes with the affected pages listed. Alt text that is present is checked for quality ("decorative", "image", "banner", file names, and so on) as an author issue.

### Images in the body (from "Favorites 101")
- Body images are `img[data-node-image]` inside `[data-testid="image-node-view-wrapper"]`. **Ignore `img.ProseMirror-separator`**: these are editor artifacts, not content.
- Unlike cover images, a blank alt field in the body editor **does** render `alt=""`. So a missing alt attribute in the body is unlikely, and the real risk is the opposite: **informative images left blank**. On this page all 6 images are step-by-step screenshots under "⭐ Favorite a Site:" and similar headings, and all have `alt=""`. A screen-reader user hears the steps but misses what the screenshots show.
- No tool can decide automatically whether an image is decorative. The check will flag `alt=""` body images as **"Needs review: possibly informative"** when any of these is true:
  - it sits directly under a heading or next to a numbered list (instructional context);
  - it is large (rendered width ≥ 300 px);
  - it's one of several images in a row;
  - its file name or surrounding text contains words like screenshot, step, click, menu, button, chart, map, diagram, flyer.

  Each flag carries a thumbnail so an admin can decide in seconds. Flags are never counted as WCAG failures.
- Alt text that *is* present is checked for: "image of / picture of / photo of" prefixes, words like "decorative / banner / header / image / spacer", file names, text over 150 characters, and alt identical to nearby text or the page title. Related content cards on this page surface other pages' cover alt such as "image of badge, check accessibility" and "Meeting Minutes Image". Those are caught when the tool audits the covers on their own pages.
- Authoring advisories from this sample: emoji at the start of headings (read as "star"), and two headings merged into one ("⭐ Favorite a Page: ⭐ Favorite an App:").

### Heading outline rule
- **Content page / event:** the title H1 is level 1. The first heading in the body should be H2, and no level may be skipped after that.
- **Landing page:** the site H1 is level 1, and widget titles are H3 (fixed by Simpplr; platform note: there's no H2). Headings inside a rich-text widget should be **H4 or lower** so they sit under the widget title. Anything higher is reported, framed for admins as "this heading outranks its widget title".

### Error states

| State | How to detect it |
|---|---|
| Page removed/unpublished | `h1[class*="ContentError-module-heading"]`, text "Page not available" |
| Event removed/unpublished | same element, text "Event not available" |
| Site deactivated | Shows the same "Page not available" H1, then a pop-up (toast, inside `.Toastify`) saying the site is deactivated. The pop-up may only appear for site admins. **Rule:** classify as `page_unavailable`; upgrade to `site_deactivated` if a toast containing "deactivated" appears within 3 s; and in post-processing, flag any site where **every** audited URL is unavailable as "site likely deactivated" (e.g. `7cb44529…`, 58 of 58). |

**Wait condition:** wait for the first of the title H1 (`.Hero-heading` or `.SiteHeader-title-text h1`), `[class*="ContentError-module-heading"]`, or the deactivated-site text, with a 20 s cap. For landing pages, then wait until the widget grid stops changing (no new `.grid-stack-item` for 1 s, 5 s cap), because widgets load one by one.

**Selector rule:** Simpplr's CSS-module class names end in a build hash (`___NvAYW`, `__bvKBb`) that changes with each release. Always match on `data-testid`, `id^=`, plain BEM classes (`Hero-heading`) or `[class*="Module-name"]`, never on the hash.

### What the samples show authors need to fix
| Sample | Issue | Check |
|---|---|---|
| Staff Directory (page) | Body goes H1 → H3 ×13 → H2 | Heading order |
| Staff Directory | One-column table used to lay out a staff list, with a banner `th` and headings inside cells | Layout-table detector (advisory) |
| Staff Directory | Cover image has **no alt attribute** → Simpplr issue (blank alt should render `alt=""`) | Platform notes |
| Official Forms (landing) | Header image alt is the words "Decorative Page Header" (should be empty alt, or describe the image) | Alt quality: "decorative/image/banner/header" wording |
| Official Forms | Embed widget iframe has `title="undefined"` | iframe title quality |
| Official Forms | 557-row forms table has a proper `th` header row but no caption | Data table OK; caption advisory |
| Food & Nutrition (landing) | Site header image has **no alt attribute** → Simpplr issue; emblem correctly has `alt=""` | Platform notes |
| Food & Nutrition | 15 of 35 body links open a new window without warning | Advisory |
| Bodhi Day (event) | Body is clean (2 links, both new-window) | — |

Inline text/background colors from the editor appear in 3 of 4 samples. axe checks their contrast; the colors themselves are not reported.

## 2. Architecture

```
urls.txt ──▶ runner (1 Edge browser, N tabs, p-limit queue)
              │  per page: goto → smart wait → classify state
              │            → axe-core (wcag2a, wcag2aa, wcag21a, wcag21aa)
              │            → custom checks (headings, alt quality, tables, links, media)
              ▼
         audit.sqlite  (pages, issues, headings, runs)   ← resumable, append-only per run
              ▼
         post-process: fingerprint issues → platform vs content
              ▼
         reports/  (admin dashboard HTML, per-site HTML, CSV/XLSX exports)
```

Key choices:
- **One browser, many tabs** instead of separate worker processes. Concurrency is a single setting (start at 6, tune it). One auth context.
- **Block** fonts, analytics, video and image downloads (`page.route`). Alt text is in the page code, so no audit data is lost.
- **Auth guard:** if a page redirects to the SSO login, pause the run and prompt to refresh `auth-state.json`. Never record a login page as a result.
- **Retry** only `timeout` and `network` results, up to 2 more attempts with backoff. `no_access` and `not_found` are recorded as-is.
- **Audit scope:** run axe with `include` set to the author regions in §1b (body content, title, cover image). Custom checks run on the body content only, and the heading outline starts from the page-title H1. As a safety net, a fingerprint (rule + normalized selector + HTML snippet) that shows up on ≥ 80% of pages is flagged for review, since it is probably template.
- **Keep existing CSV columns** so current spreadsheets still work.

## 3. Check catalog (WCAG 2.1 AA)

| Area | axe-core rules (automatic) | Custom checks | WCAG |
|---|---|---|---|
| Headings | `heading-order`, `empty-heading`, `page-has-heading-one` | Full outline export, skipped levels, multiple/missing H1 (content region), headings used for styling (very long text) | 1.3.1, 2.4.6 |
| Images | `image-alt`, `role-img-alt`, `input-image-alt`, `image-redundant-alt` | Alt quality: filename (`IMG_1234.jpg`), "image of / picture of", alt > 150 chars, alt identical to caption or adjacent text, linked image with empty alt | 1.1.1 |
| Tables | `td-has-header`, `th-has-data-cells`, `td-headers-attr`, `table-duplicate-name` | Data table with no `<th>`; empty `<th>`; missing `scope` on complex tables; layout table with `<th>`; merged cells (warning only) | 1.3.1 |
| Links | `link-name` | Vague text ("click here", "read more", "here"), raw URLs as text, same text pointing to different targets, new-window links without a warning (advisory) | 2.4.4 |
| Color | `color-contrast` | Inline color styles in content (warning, to help fix) | 1.4.3 |
| Media | `video-caption`, `frame-title` | Embedded video inventory (YouTube/Vimeo/Stream) for manual caption checks | 1.2.2, 4.1.2 |
| Forms/ARIA | `label`, `aria-*`, `button-name`, `duplicate-id-aria` | — | 4.1.2, 1.3.1 |
| Page | `document-title`, `html-has-lang` | — | 2.4.2, 3.1.1 |

axe "incomplete" (needs-review) results are stored separately and **never** counted as failures.

Severity labels: axe's own impact levels (critical/serious/moderate/minor). Custom checks are mapped to the same four levels.

**Conformance labels (decided after the pilot):** each issue is a `WCAG failure`, `Best practice` or `Needs review`. Heading-order checks (skipped levels, multiple/missing H1, heading outranks widget title, empty heading) are **Best practice (helps 1.3.1 / 2.4.6)**: WCAG doesn't require sequential levels or one H1, and axe tags `heading-order`, `page-has-heading-one` and `empty-heading` as best practice too. Reports must not call them WCAG failures.

## 3b. Phase 2 check catalog (detailed)

Added after the full Phase 1 run. Every check runs only on author regions (§1b): rich-text body, rich-text widgets, title, cover/header image alt, embeds. Each has a conformance label (WCAG failure / Needs review / Best practice) and a default **suggested fix by** (Admin = quick edit without knowing the content; Owner = needs someone who knows what the content means).

### A. Automatic, reported as WCAG failures
| Check | How | WCAG | Fix by |
|---|---|---|---|
| Body image with no `alt` attribute | axe `image-alt` | 1.1.1 | Owner |
| Linked image / icon link with no accessible name | axe `link-name` | 2.4.4, 4.1.2 | Owner |
| Empty link (no text at all) | axe `link-name` | 2.4.4 | Admin (remove) |
| Text contrast below 4.5:1 (3:1 for large/bold text), **including table headers and cells with editor background colors** | axe `color-contrast` on body only | 1.4.3 | Admin (pick a darker color) |
| Table header cells that label nothing / broken `headers` references | axe `th-has-data-cells`, `td-headers-attr` | 1.3.1 | Admin |
| Embed (iframe) with no title, or a meaningless one (`"undefined"`, `"iframe"`, `"embed"`) | axe `frame-title` + custom | 4.1.2 | Admin |
| Native `<video>` without captions track | axe `video-caption` | 1.2.2 | Owner |
| Broken list markup, ARIA errors, unnamed buttons in custom HTML widgets | axe `list`, `listitem`, `aria-*`, `button-name` | 1.3.1, 4.1.2 | Admin |

### B. Automatic flags that need a person (Needs review, never counted as failures)
| Check | Signal | WCAG | Fix by |
|---|---|---|---|
| **Data table with no header cells** | table ≥ 3 rows × ≥ 2 columns, no `th`/header roles, consistent column count | 1.3.1 | Admin (set header row) |
| Layout table | 1 column, or headings/images inside cells, or nested tables | 1.3.1 | Admin |
| Complex table without `scope` | > 1 header row, merged header cells | 1.3.1 | Admin |
| Data table without caption | advisory | — | Admin |
| **Blank alt on a probably informative image** | under a heading or by a numbered list, ≥ 300 px wide, several in a row, words like screenshot/step/click/flyer/chart/map | 1.1.1 | Owner |
| Poor alt text | file name, "image of / picture of", "decorative / banner / header / image", > 150 chars, same as nearby text or title, same alt on different images | 1.1.1 | Owner |
| Image probably contains text (flyer, infographic, screenshot of text) | file name/alt words, large poster aspect ratio; optional OCR later | 1.4.5 | Owner |
| Text over a background image (contrast can't be computed) | axe `color-contrast` incomplete | 1.4.3 | Owner |
| **Fake heading** | whole paragraph bold/large, short (< 80 chars), followed by more text | 1.3.1 | Admin (make it a real heading) |
| **Fake list** | consecutive paragraphs starting with •, -, *, 1. 2. | 1.3.1 | Admin |
| Vague link text | "click here", "here", "read more", "link", "more", "this" | 2.4.4 | Admin |
| Raw URL as link text | text is a URL | 2.4.4 | Admin |
| Same link text, different destinations | within a page | 2.4.4 | Admin |
| Link to a document without saying so | href to .pdf/.docx/.xlsx/.pptx/Drive/SharePoint file and no file type in text; also builds a **document inventory** for a later document audit | 2.4.4 | Admin |
| Sensory/color-only instructions | "in red", "highlighted in", "the green button", "see right/below" | 1.3.3, 1.4.1 | Owner |
| Video embeds (YouTube, Vimeo, Stream) | inventory for manual caption check | 1.2.2 | Owner |
| Embedded forms (Microsoft Forms, Google Forms) | inventory for manual check | 4.1.2 | Owner |

### C. Best practice (advisory)
New-window links without a warning (3.2.5 is AAA) · emoji at the start of headings or link text · two headings merged into one · very long headings (> 120 chars, probably a styled paragraph) · long passages in ALL CAPS · underlined text that is not a link · empty paragraphs used for spacing.

### D. Not automatable (manual spot-check)
Whether alt text is accurate · whether captions are accurate · whether reading order makes sense · what a color means · keyboard use inside third-party embeds. The report lists candidates (B) so the manual work is targeted.

### Technical notes
- Fonts can stay blocked: contrast uses computed font size/weight, not the font file. Images stay blocked too: alt is in the markup, axe treats background images as needs-review either way, and report thumbnails link to the image on Atlas (admins are signed in). Rendered width for the "≥ 300 px" signal uses layout size/`width` attributes; if that proves unreliable, allow image requests from the Atlas file host only.
- axe adds roughly 0.5–1.5 s per page, so a full run is estimated at 90–100 minutes.
- Landing-page site header images: a missing `alt` attribute is a platform issue (Simpplr); present alt text is checked for quality as site-manager content.

## 4. Reports for Atlas Admins

1. **Dashboard** (one HTML file): pages audited / failed to load, issues by rule and severity, platform issues listed separately, worst 20 sites, trend vs the previous run.
2. **Platform issues report:** one row per template issue, with example pages and the WCAG criterion. This is what goes to the Simpplr vendor.
3. **Per-site report:** issues grouped by page, with the element snippet and a plain-language fix. Admins can forward it to that site's owners.
4. **Exports:** `pages.csv`, `issues.csv`, `headings.csv` (same columns as today, plus `rule_id`, `wcag`, `region`, `fingerprint`), and one combined XLSX.
5. **Load-status list:** pages that couldn't be audited and why, so they can be checked by hand or removed from the URL list.

**Triage workflow (agreed after the pilot):** Atlas Admins review the results. Small, simple fixes they make themselves; major fixes go to the site owners. So the export needs:
- an Excel workbook with an **Issues** tab (site name + owner(s), page title + link, issue, label, what's wrong, how to fix, **suggested fix by: Admin / Site owner**, stable issue ID) plus admin-filled columns **Decision**, **Status**, **Notes**;
- a **Sites** tab (owner(s), pages, issues split Admin vs Site owner) to drive owner notifications;
- optional one file per site with only site-owner issues;
- on re-runs, each issue marked **Fixed / Still open / New** by issue ID.

The tool only *suggests* who fixes; admins decide. Default: heading levels and empty headings → Admin; informative-image alt text, link text, table structure, captions, header-image contrast → Site owner.

**Site people** come from the Atlas "Total sites distribution" export (Site code, Site name, Site category name, User name, Role = Owner / Manager / Content Manager, Site type, Email), joined on site ID by `src/import-sites.js`. **Page authors** come from the "Currently published" content export (`src/import-content.js`), which also supplies the URL list (all content incl. unpublished, plus every site home page) and Published/Unpublished status. Decided: notify authors and include site owners, managers and content managers; audit published and unpublished content in one run and split in reporting; audit photo albums.

Reports stay on the FCPS network because they contain internal URLs and content.

## 5. Build phases (Claude Code)

| Phase | Deliverable | Done when |
|---|---|---|
| 0. Prep ✅ | Error states, page types and author regions captured from 4 samples (§1b) | Done |
| 1. Runner | New `audit.js`: queue, smart wait, state classification, auth guard, SQLite, resume, retries | 50-page pilot (including 20 former timeouts) finishes with every page classified; seconds per page measured |
| 2. Checks | axe-core integration + custom checks above | Pilot results spot-checked by hand on 10 pages; no false positives on the template |
| 3. Platform split | Fingerprinting + region tagging | Template H1 "Page" and the H1→H3 pattern appear once, as platform issues |
| 4. Full run | All ~4,000 URLs | ≥ 99% of pages classified; run time recorded |
| 5. Reports | Dashboard, platform report, per-site reports, exports | Admins review and sign off on the format |
| 6. Ongoing | Re-run only changed or failed pages; schedule monthly; compare runs | Trend shows on the dashboard |

## 6. First prompt for Claude Code (Phase 1)

> Read `atlas-a11y-audit-plan.md`. Build Phase 1 only: `src/audit.js`, a Playwright runner using Edge (`channel: "msedge"`) and `auth-state.json`. One browser, a configurable number of concurrent tabs (default 6), and URLs read from `data/urls.txt` with the same normalize/skip rules as `heading-audit-worker.js`. Block fonts, media, images and analytics requests. Replace the fixed 5 s wait and the title wait with the wait condition in §1b. Classify each page as ok / page_unavailable / event_unavailable / site_deactivated / timeout / network / auth_expired. Detect the page type (content page / event / landing page) from the URL and store it as `page_type`. Scope heading checks to the author regions in §1b and apply the §1b heading outline rule for each page type. Ignore `header.ContentAdminBar` and the other template regions. Use the accessibility tree for hidden-heading checks, not size or opacity. If auth expires, pause and prompt me. Store results in `data/audit.sqlite` as each page finishes; on restart, skip pages already marked ok and retry timeout/network up to 2 more times. Keep the old CSV columns, and add `region` and `state`, so results can be compared with the first run. Add `--limit` and `--urls` options for pilots. Then run a pilot on 50 URLs, including 20 from the old PAGE_NOT_READY list, and report seconds per page and the state breakdown.

## 7. Open items
- Confirm a regular (non-manager) account doesn't see `header.ContentAdminBar`. If so, report the "Page" H1 as editor-only.
- Whether the deactivated-site pop-up shows for all staff or only site admins (doesn't block the build; see the error-state rule).
- How `visited-urls.txt` was generated, and whether Simpplr can export a page list with last-modified dates (needed for incremental runs).
- Whether Atlas admins can raise template issues with Simpplr directly.
