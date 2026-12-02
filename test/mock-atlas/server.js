'use strict';
// Minimal stand-in for Atlas/Simpplr pages, built from the §1b anatomy.
// Pages start with document title "Atlas" and render client-side after a
// delay, like the real SPA. Class names carry fake build hashes on purpose.
const http = require('node:http');

const shell = (inner, { delay = 300, toast = null, toastDelay = 800 } = {}) => `<!doctype html>
<html lang="en"><head><title>Atlas</title><link rel="stylesheet" href="/app.css"></head>
<body><div id="root"></div>
<img src="/never.png" alt="">
<script>
setTimeout(() => {
  document.getElementById('root').innerHTML = ${JSON.stringify(inner)};
  document.title = 'Loaded | Atlas';
}, ${delay});
${toast ? `setTimeout(() => { const t = document.createElement('div'); t.className = 'Toastify'; t.textContent = ${JSON.stringify(toast)}; document.body.appendChild(t); }, ${toastDelay});` : ''}
</script></body></html>`;

const adminBar = (word) => `<header class="ContentAdminBar ContentAdminBar-module__bar___NvAYW"><h1>${word}</h1></header>`;
const nav = `<div class="Header"><h2>Global nav</h2></div><nav data-testid="primary-sidenav"><h2>Menu</h2></nav>`;
const related = `<div class="Content-relatedContentContainer"><h2>Related content</h2><a href="/x"><img alt=""></a></div>`;
const body = (html) => `<div data-testid="tiptap-content"><div class="ProseMirror">${html}</div></div>`;

const contentPage = adminBar('Page') + nav + `
<div class="Hero-breadcrumbContainer"><h3>Breadcrumb</h3></div>
<h1 class="Hero-heading Hero-module__heading__bvKBb">HR Technology Staff Directory</h1>
<img class="Banner-image" src="/cover.jpg">
${body(`
  <h3>Team A</h3><p>…</p>
  <h3 style="opacity:0">Announced but invisible</h3>
  <h3 style="display:none">Display none</h3>
  <h4 aria-hidden="true">Aria hidden</h4>
  <h2>Contacts</h2>
  <h2></h2>
  <h4>Deep</h4>
  <h1>Another H1</h1>
`)}
${related}`;

const eventPage = adminBar('Event') + `
<h1 class="Hero-heading">Bodhi Day</h1>
${body('<p>Short body, <a href="/a" target="_blank">link</a></p>')}
<div class="EventSidebar-item"><h3>Location</h3></div><div class="EventSidebar-item"><h3>Author</h3></div>
${related}`;

const landingShell = `<div class="SiteHeader"><div class="SiteHeader-image"><img src="/h.jpg"></div>
<div class="SiteHeader-title-text SiteHeader-module__t___x1"><h1>Food and Nutrition Services</h1></div></div>
<div class="grid-stack" id="grid"></div>`;
const widgets = [
  `<h3 id="tile-widget-heading-1">Announcements</h3>${body('<h2>Too high</h2><h4>Fine</h4><h6>Skip</h6>')}`,
  `<h3 id="tile-widget-heading-2"></h3>${body('<p>No headings</p>')}`,
  `<h3 id="tile-widget-heading-3">People</h3><div class="TileList"><div class="ListingItem"><h2>Jane Doe</h2></div></div>`,
  `<h3 id="tile-widget-heading-4">Forms</h3>${body('<h4>Section</h4><h5>Sub</h5>')}<iframe title="undefined"></iframe>`,
  // Container widget holding a nested grid item: its heading must be counted once.
  `<div class="grid-stack grid-stack-nested"><div class="grid-stack-item"><h3 id="tile-widget-heading-5">Benefits</h3>${body('<h3>Health Plans</h3>')}</div></div>`,
  // Titled container whose nested rich-text item has no title of its own (like "Atlas Essentials").
  `<h3 id="tile-widget-heading-6">Help</h3><div class="grid-stack grid-stack-nested"><div class="grid-stack-item">${body('<h2>Need Atlas Support?</h2>')}</div></div>`,
];
const landingScript = `<script>
setTimeout(() => {
  document.getElementById('root').innerHTML = ${JSON.stringify(landingShell)};
  const w = ${JSON.stringify(widgets)}; let i = 0;
  const add = () => { if (i >= w.length) return; const d = document.createElement('div'); d.className = 'grid-stack-item'; d.innerHTML = w[i++]; document.getElementById('grid').appendChild(d); setTimeout(add, 400); };
  add();
}, 300);
</script>`;

const errorPage = (word) => `<div class="ContentError"><h1 class="ContentError-module-heading___Zq12">${word} not available</h1></div>`;

function start(port = 0) {
  let dropCount = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (html, code = 200) => { res.writeHead(code, { 'content-type': 'text/html' }); res.end(html); };
    switch (url.pathname) {
      case '/app.css': res.writeHead(200, { 'content-type': 'text/css' }); return res.end('body{font-family:sans-serif}');
      case '/site/s1/page/p1': return send(shell(contentPage));
      case '/site/s1/event/e1': return send(shell(eventPage));
      case '/site/s1/dashboard': return send(`<!doctype html><html lang="en"><head><title>Atlas</title></head><body><div id="root"></div>${landingScript}</body></html>`);
      case '/site/s2/page/gone': return send(shell(errorPage('Page')));
      case '/site/s2/event/gone': return send(shell(errorPage('Event')));
      case '/site/s3/page/x': return send(shell(errorPage('Page'), { toast: 'This site has been deactivated' }));
      // Deactivated site home page: "Page not found" card, then a pop-up outside .Toastify.
      case '/site/s4/dashboard': return send(shell('<div class="NotFound-module-card___Ab12"><div><strong>Page not found</strong></div><p>We\'ve not been able to find the page you\'re looking for</p></div>', { toast: null }) + '<script>setTimeout(() => { const t = document.createElement("div"); t.setAttribute("role", "alert"); t.textContent = "The site is deactivated"; document.body.appendChild(t); }, 1200);</script>');
      case '/site/s5/dashboard': return send(shell('<div class="NotFound-module-card___Ab12"><strong>Page not found</strong></div>'));
      // A real page that merely mentions the words must stay ok.
      case '/site/s1/page/mentions': return send(shell('<h1 class="Hero-heading">Troubleshooting</h1>' + body('<h2>Page not found</h2><p>If a site is deactivated, ask the owner.</p>')));
      case '/site/s1/album/a1': return send(shell(adminBar('Album') + '<h1 class="Hero-heading">Spring Gala Photos</h1><div class="Album-grid"><img src="/p1.jpg" alt="Students on stage"><img src="/p2.jpg"></div>'));
      case '/site/s1/page/slow': return send('<!doctype html><title>Atlas</title><div id="root"></div>'); // never renders
      case '/site/s1/page/flaky': // 503 on the first request, works after
        if (dropCount++ === 0) { res.writeHead(503); return res.end('busy'); }
        return send(shell(adminBar('Page') + '<h1 class="Hero-heading">Flaky but fine</h1>' + body('<h2>OK</h2>')));
      case '/site/s1/page/expired': res.writeHead(302, { location: '/sso/login?return=x' }); return res.end();
      case '/sso/login': return send('<!doctype html><title>Sign in</title><form><input type="password"></form>');
      default: return send('not found', 404);
    }
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}

module.exports = { start };
if (require.main === module) start(Number(process.argv[2]) || 4321).then((s) => console.log(`mock Atlas on http://127.0.0.1:${s.address().port}`));
