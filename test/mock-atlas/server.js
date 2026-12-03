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
${body('<p>Short body, <a href="/a" target="_blank">Bodhi Day schedule</a></p>')}
<div class="EventSidebar-item"><h3>Location</h3></div><div class="EventSidebar-item"><h3>Author</h3></div>
${related}`;

const landingShell = `<div class="SiteHeader"><div class="SiteHeader-image"><img src="/h.jpg"></div>
<div class="SiteHeader-title-text SiteHeader-module__t___x1"><h1>Food and Nutrition Services</h1></div></div>
<div class="grid-stack" id="grid"></div>`;
const widgets = [
  `<h3 id="tile-widget-heading-1">Announcements</h3>${body('<h2>Too high</h2><h4>Fine</h4><h6>Skip</h6>')}`,
  `<h3 id="tile-widget-heading-2"></h3>${body('<p>No headings</p>')}`,
  `<h3 id="tile-widget-heading-3">People</h3><div class="TileList"><div class="ListingItem"><h2>Jane Doe</h2></div></div>`,
  `<h3 id="tile-widget-heading-4">Forms</h3>${body('<h4>Section</h4><h5>Sub</h5><div class="AppsGrid-module-grid___Q1w2e"><button type="button" class="AppsGrid-module-favoriteIcon___ZXQcL"></button></div>')}<iframe title="undefined"></iframe>`,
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

// Phase 2 sample: one example of each content problem, plus template parts that must be ignored.
const phase2Page = adminBar('Page') + `
<h1 class="Hero-heading">Phase 2 Sample</h1>
<img class="Banner-image" src="/cover.jpg">
${body(`
  <p>Intro text.</p>
  <img src="/no-alt.png" style="width:200px">
  <p>Step 1: Open the menu:</p>
  <div data-testid="image-node-view-wrapper"><img data-node-image src="/uploads/screenshot-menu.png" alt="" style="width:600px;height:300px;display:block"></div>
  <p><img src="/x/IMG_1234.jpg" alt="IMG_1234.jpg" style="width:100px"></p>
  <p><img src="/x/bus.jpg" alt="image of a school bus" style="width:100px"></p>
  <p><a href="/somewhere"><img src="/x/arrow.png" alt="" style="width:20px"></a></p>
  <table><tr><td>Name</td><td>Room</td><td>Phone</td></tr><tr><td>A</td><td>1</td><td>11</td></tr><tr><td>B</td><td>2</td><td>22</td></tr><tr><td>C</td><td>3</td><td>33</td></tr></table>
  <table><tr><td><h3>Jane Doe</h3>Principal</td></tr><tr><td><h3>John Roe</h3>Teacher</td></tr></table>
  <table><tr><th style="color:#bbbbbb;background:#ffffff">Form</th><th>Number</th></tr><tr><td>a</td><td>1</td></tr><tr><td>b</td><td>2</td></tr><tr><td>c</td><td>3</td></tr><tr><td>d</td><td>4</td></tr></table>
  <p><a href="/a">click here</a> and <a href="https://example.org/page">https://example.org/page</a> <a href="https://example.org/two">https://example.org/two</a> <a href="https://example.org/three">www.example.org/three</a></p>
  <p><a href="/files/benefits.pdf" target="_blank">Benefits form</a> <a href="/b" target="_blank">Staff portal</a> <a href="https://www.doe.virginia.gov/" target="_blank">VDOE</a> <a href="https://fcps.schoology.com/" target="_blank">Schoology</a></p>
  <p><a href="/cal1">Calendar</a> <a href="/cal2">Calendar</a></p>
  <p><strong>Important Dates</strong></p>
  <p>The dates are listed here.</p>
  <p>• First item</p>
  <p>• Second item</p>
  <h2>⭐ Favorites</h2>
  <h2><span data-testid="image-node-view-wrapper"><img data-node-image src="/x/reminders.png" alt="reminders image" style="visibility:hidden" onload="this.style.visibility='visible'"></span></h2>
  <h2><span><img src="/x/banner2.png" alt="" style="width:300px"></span></h2>
  <p>To submit, click the green button below.</p>
  <iframe src="https://www.youtube.com/embed/abc" title="undefined"></iframe>
  <div data-type="details"><button type="button"></button><div><summary class="detail-title"><h3>Homebound forms</h3></summary>
    <div data-type="detailsContent" hidden="until-found"><h4></h4><p><a href="/acc1">Read more</a></p></div></div></div>
  <details><summary>Closed native accordion</summary><p><a href="/acc2">Learn more</a></p></details>
`)}
${related}`;

const errorPage = (word) => `<div class="ContentError"><h1 class="ContentError-module-heading___Zq12">${word} not available</h1></div>`;

function start(port = 0) {
  let dropCount = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    const send = (html, code = 200) => { res.writeHead(code, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); };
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
      case '/site/s6/page/p2': return send(shell(phase2Page));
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
