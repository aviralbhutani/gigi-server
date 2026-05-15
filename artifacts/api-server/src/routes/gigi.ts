import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();
const BASE = "https://welaunch.click";

// ── Asset proxy (/wa/* → welaunch.click assets) ──────────────────────────────
// Serves JS/CSS/fonts from our own domain so the browser treats them as
// same-origin. This is required because <script type="module"> always uses
// CORS, and welaunch.click sends no Access-Control-Allow-Origin headers.
router.get("/wa/:file", async (req: Request, res: Response) => {
  const url = `${BASE}/assets/${req.params.file}`;
  try {
    const upstream = await fetch(url);
    if (!upstream.ok) { res.status(404).end(); return; }
    const ct = upstream.headers.get("content-type") ?? "application/octet-stream";
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "public, max-age=86400");
    const buf = await upstream.arrayBuffer();
    res.send(Buffer.from(buf));
  } catch {
    res.status(502).end();
  }
});

// ── HTML proxy (/gigi) ────────────────────────────────────────────────────────
const ROUTER_FIX = `<script>history.replaceState({}, '', '/?agent=gigi-avi');</script>`;

const AUTO_CLICK = `<script>
(function () {
  var start = Date.now();
  var clicked = false;
  function tryClick() {
    if (clicked) return;
    var buttons = Array.from(document.querySelectorAll('button'));
    var btn = buttons.find(function(b) {
      var txt = (b.textContent || '').toLowerCase().trim();
      return txt.includes('talk') || txt.includes('start') || txt.includes('connect') || txt.includes('gigi') || txt.includes('begin');
    }) || (buttons.length === 1 ? buttons[0] : null);
    if (btn) { clicked = true; btn.click(); return; }
    if (Date.now() - start < 20000) setTimeout(tryClick, 250);
  }
  setTimeout(tryClick, 800);
})();
</script>`;

function rewriteHtml(html: string): string {
  // Rewrite /assets/FILENAME to /wa/FILENAME (same-origin asset proxy)
  return html
    .replace(/["'](\/assets\/([^"'?]+))["']/g, (_m, _full, file) => `"/wa/${file}"`)
    // Rewrite other absolute-root paths (favicon, fonts, etc.) to welaunch.click
    .replace(/(src|href)="(\/(?!wa\/)[^"]+)"/g, `$1="${BASE}$2"`)
    .replace(/(src|href)='(\/(?!wa\/)[^']+)'/g, `$1='${BASE}$2'`)
    // Remove crossorigin (irrelevant now that assets are same-origin)
    .replace(/\s+crossorigin(?:=["'][^"']*["'])?/gi, "")
    // Inject router fix before the module script
    .replace(/(<script\b[^>]*type="module")/i, `${ROUTER_FIX}\n$1`)
    // Inject auto-click at end of body
    .replace(/<\/body>/i, `${AUTO_CLICK}\n</body>`);
}

router.get("/gigi", async (req: Request, res: Response) => {
  try {
    const upstream = await fetch(`${BASE}/?agent=gigi-avi`, {
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    if (!upstream.ok) { res.status(502).send(`Upstream ${upstream.status}`); return; }
    const html = rewriteHtml(await upstream.text());
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(html);
  } catch (err) {
    req.log.error({ err }, "gigi proxy failed");
    res.status(502).send("Failed to reach welaunch.click");
  }
});

export default router;
