'use strict';
// Reads the URL list and applies normalize/skip rules.
// NOTE: heading-audit-worker.js is not in this repo, so these rules are a best
// reconstruction. Align SKIP_EXTENSIONS / SKIP_PATH_PATTERNS with the old worker
// before comparing totals against the first run.
const fs = require('node:fs');

// Linked documents are out of scope for this stage (plan: web pages only).
const SKIP_EXTENSIONS = /\.(pdf|docx?|xlsx?|pptx?|csv|txt|zip|jpe?g|png|gif|svg|webp|mp4|mov|mp3|wav)$/i;
const SKIP_PATH_PATTERNS = [
  /\/file\//i,           // Simpplr file detail pages (documents)
  /\/files\//i,
  /^\/(login|logout|sso)\b/i,
];

function normalizeUrl(raw) {
  let s = String(raw).replace(/^﻿/, '').trim();
  if (!s || s.startsWith('#')) return { skip: 'blank_or_comment' };
  let u;
  try { u = new URL(s); } catch { return { skip: 'invalid' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { skip: 'not_http' };
  // Keep hash-routes (#/...), drop plain in-page anchors.
  if (u.hash && !u.hash.startsWith('#/')) u.hash = '';
  u.hostname = u.hostname.toLowerCase();
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, '');
  // Site landing page has three equivalent addresses (confirmed on Atlas):
  // /site/{id}, /site/{id}/dashboard and /site/{id}/landing-page/dashboard.
  // Use one form so each landing page is audited once.
  const landing = u.pathname.match(/^\/site\/([^/]+)(?:\/dashboard|\/landing-page\/dashboard)?$/i);
  if (landing) u.pathname = `/site/${landing[1]}/dashboard`;
  if (SKIP_EXTENSIONS.test(u.pathname)) return { skip: 'document_link' };
  if (SKIP_PATH_PATTERNS.some((re) => re.test(u.pathname))) return { skip: 'non_page_path' };
  return { url: u.toString() };
}

function readUrlList(file) {
  const text = fs.readFileSync(file, 'utf8');
  const seen = new Set();
  const urls = [];
  const skipped = {};
  for (const line of text.split(/\r?\n/)) {
    const r = normalizeUrl(line);
    if (r.skip) {
      if (r.skip !== 'blank_or_comment') skipped[r.skip] = (skipped[r.skip] || 0) + 1;
      continue;
    }
    if (seen.has(r.url)) { skipped.duplicate = (skipped.duplicate || 0) + 1; continue; }
    seen.add(r.url);
    urls.push(r.url);
  }
  return { urls, skipped };
}

module.exports = { normalizeUrl, readUrlList };
