'use strict';
// Page type from the URL (plan §1b "Page types").

function parseAtlasUrl(url) {
  const u = new URL(url);
  const path = u.hash.startsWith('#/') ? u.hash.slice(1) : u.pathname;
  const m = path.match(/\/site\/([^/]+)(?:\/([^/]+)(?:\/([^/?]+))?)?/i);
  const siteId = m ? m[1] : null;
  const section = m && m[2] ? m[2].toLowerCase() : null;
  const contentId = m && m[3] ? m[3] : null;

  if (section === 'landing-page') return { siteId, contentId: null, pageType: 'landing' };
  let pageType = 'other';
  if (section === 'page' && contentId) pageType = 'content';
  else if (section === 'event' && contentId) pageType = 'event';
  else if (section === 'album' && contentId) pageType = 'album';
  else if (section === 'dashboard' || (siteId && !section) || /\/landing-page(\/|$)/i.test(path)) pageType = 'landing';

  return { siteId, contentId, pageType };
}

module.exports = { parseAtlasUrl };
