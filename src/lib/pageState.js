'use strict';
// Navigation, smart wait and state classification (plan §1b "Error states" and
// "Wait condition"). Selectors use only stable parts of Simpplr class names.

const SEL = {
  title: 'h1.Hero-heading, .SiteHeader-title-text h1',
  error: '[class*="ContentError-module-heading"], [class*="ContentError-module__heading"]',
  toast: '.Toastify',
  gridItem: '.grid-stack-item',
  body: '[data-testid="tiptap-content"]',
};

// Hosts/paths that mean we were bounced to SSO instead of getting the page.
const LOGIN_URL = /login\.microsoftonline\.com|login\.live\.com|\/adfs\/|\/saml2?\b|\/oauth2?\/|\/sso\b|\/login\b|okta\.com|duosecurity\.com/i;

class AuthExpiredError extends Error {
  constructor(url) { super(`Redirected to sign-in: ${url}`); this.name = 'AuthExpiredError'; this.finalUrl = url; }
}

// A redirect to another host is only treated as sign-in when it also looks like
// one, so a canonical-host redirect (e.g. vanity domain -> tenant domain) is fine.
function isLoginUrl(finalUrl) {
  try {
    const u = new URL(finalUrl);
    return LOGIN_URL.test(u.hostname + u.pathname);
  } catch { return false; }
}

const NETWORK_ERR = /net::ERR_|NS_ERROR_|ECONNRESET|ECONNREFUSED|ENOTFOUND|socket hang up|Connection closed|Target page, context or browser has been closed/i;

/**
 * Loads a page and classifies it. Returns
 *   { state, httpStatus, finalUrl, errorText }
 * state: ok | page_unavailable | event_unavailable | site_deactivated | timeout | network
 * Throws AuthExpiredError on SSO redirect (the caller must not record it).
 */
async function loadAndClassify(page, url, opts) {
  const { readyTimeout = 20000, navTimeout = 30000, pageType } = opts;
  let response;
  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: navTimeout });
  } catch (e) {
    if (isLoginUrl(page.url())) throw new AuthExpiredError(page.url());
    if (/Timeout/i.test(e.message)) return { state: 'timeout', errorText: firstLine(e.message), finalUrl: page.url() };
    return { state: 'network', errorText: firstLine(e.message), finalUrl: page.url() };
  }
  const httpStatus = response ? response.status() : null;
  if (isLoginUrl(page.url())) throw new AuthExpiredError(page.url());
  if (httpStatus && httpStatus >= 500) {
    return { state: 'network', httpStatus, finalUrl: page.url(), errorText: `HTTP ${httpStatus}` };
  }

  // Wait for the first of: title H1, "not available" H1, deactivated-site
  // message, "Page not found" card, or an SSO bounce.
  let found;
  try {
    const handle = await page.waitForFunction(
      ({ sel, loginRe }) => {
        if (new RegExp(loginRe, 'i').test(location.hostname + location.pathname)) return 'login';
        if (document.querySelector(sel.error)) return 'error';
        if (document.querySelector(sel.title)) return 'title';
        // Only reached when there's no page title (a real page could mention
        // these words). Reads text nodes only, never script/style contents.
        // Deactivated sites' home pages show a plain "Page not found" card (no
        // stable class seen yet), so it's matched on its exact text.
        const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/;
        const walker = document.createTreeWalker(document.body || document, NodeFilter.SHOW_TEXT);
        let notFound = false;
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if (n.parentElement && SKIP.test(n.parentElement.tagName)) continue;
          if (/site (is|has been) deactivated|deactivated site/i.test(n.nodeValue)) return 'deactivated';
          if (/^\s*page not found\s*$/i.test(n.nodeValue)) notFound = true;
        }
        return notFound ? 'not_found' : false;
      },
      { sel: SEL, loginRe: LOGIN_URL.source },
      { timeout: readyTimeout, polling: 250 }
    );
    found = await handle.jsonValue();
  } catch (e) {
    if (isLoginUrl(page.url())) throw new AuthExpiredError(page.url());
    if (/Timeout/i.test(e.message)) {
      const docTitle = await page.title().catch(() => '');
      return { state: 'timeout', httpStatus, finalUrl: page.url(), errorText: `No title/error state after ${readyTimeout / 1000}s (document title "${docTitle}")` };
    }
    if (NETWORK_ERR.test(e.message)) return { state: 'network', httpStatus, finalUrl: page.url(), errorText: firstLine(e.message) };
    throw e;
  }
  if (found === 'login') throw new AuthExpiredError(page.url());

  if (found === 'deactivated') {
    return { state: 'site_deactivated', httpStatus, finalUrl: page.url(), errorText: await deactivatedText(page) };
  }

  if (found === 'error' || found === 'not_found') {
    let base = 'page_not_found';
    let errText = 'Page not found';
    if (found === 'error') {
      errText = ((await page.locator(SEL.error).first().textContent().catch(() => '')) || '').trim();
      base = /event not available/i.test(errText) ? 'event_unavailable' : 'page_unavailable';
    }
    // Upgrade to site_deactivated if the deactivated-site pop-up shows up within 3 s.
    const deactivated = await page.waitForFunction(() => {
      const walker = document.createTreeWalker(document.body || document, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (n.parentElement && /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.parentElement.tagName)) continue;
        if (/site (is|has been) deactivated|deactivated site/i.test(n.nodeValue)) return true;
      }
      return false;
    }, null, { timeout: 3000, polling: 250 }).then(() => true, () => false);
    if (deactivated) return { state: 'site_deactivated', httpStatus, finalUrl: page.url(), errorText: await deactivatedText(page) };
    return { state: base, httpStatus, finalUrl: page.url(), errorText: errText };
  }

  // Title found: let lazily rendered content settle.
  if (pageType === 'landing') {
    await waitForStable(page, SEL.gridItem, { quietMs: 1000, capMs: 5000 });
  } else {
    await waitForStable(page, SEL.body, { quietMs: 500, capMs: 3000 });
  }
  return { state: 'ok', httpStatus, finalUrl: page.url() };
}

// Resolves once the signature (element count + text length) of `selector`
// hasn't changed for quietMs, or after capMs.
async function waitForStable(page, selector, { quietMs, capMs }) {
  await page.waitForFunction(
    ({ selector, quietMs }) => {
      const els = document.querySelectorAll(selector);
      let len = 0;
      for (const el of els) len += (el.textContent || '').length;
      const sig = els.length + ':' + len;
      const w = window;
      const now = performance.now();
      if (w.__a11ySig !== sig) { w.__a11ySig = sig; w.__a11ySince = now; return false; }
      return now - w.__a11ySince >= quietMs;
    },
    { selector, quietMs },
    { timeout: capMs, polling: 200 }
  ).catch(() => {});
}

// The sentence that mentions deactivation (pop-up text), for the record.
async function deactivatedText(page) {
  return page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement && /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.parentElement.tagName)) continue;
      if (/deactivated/i.test(n.nodeValue)) return n.nodeValue.replace(/\s+/g, ' ').trim().slice(0, 300);
    }
    return 'Site deactivated';
  }).catch(() => 'Site deactivated');
}

function firstLine(s) { return String(s).split('\n')[0].slice(0, 300); }

module.exports = { loadAndClassify, AuthExpiredError, isLoginUrl, SEL };
