import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();
const BASE = "https://welaunch.click";

// ── In-memory asset cache ─────────────────────────────────────────────────────
// Assets have content-hashed filenames so they never change — cache forever.
type CachedAsset = { buf: Buffer; ct: string };
const assetCache = new Map<string, CachedAsset>();

async function fetchAsset(file: string): Promise<CachedAsset> {
  const cached = assetCache.get(file);
  if (cached) return cached;

  const res = await fetch(`${BASE}/assets/${file}`);
  if (!res.ok) throw new Error(`${res.status}`);

  const ct  = res.headers.get("content-type") ?? "application/octet-stream";
  const buf = Buffer.from(await res.arrayBuffer());
  const entry: CachedAsset = { buf, ct };
  assetCache.set(file, entry);
  return entry;
}

// ── Asset proxy (/wa/:file) ───────────────────────────────────────────────────
router.get("/wa/:file", async (req: Request, res: Response) => {
  try {
    const { buf, ct } = await fetchAsset(String(req.params.file));
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "public, max-age=604800, immutable");
    res.send(buf);
  } catch {
    res.status(404).end();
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

// Cached copy of the HTML skeleton (rarely changes)
let cachedHtml: string | null = null;
let htmlCachedAt = 0;
const HTML_TTL_MS = 5 * 60 * 1000; // re-fetch HTML every 5 min

// Injected into <head> — disables expensive CSS effects that eat headless-browser GPU
const PERF_CSS = `<style>
  *{-webkit-font-smoothing:auto!important;text-rendering:optimizeSpeed!important}
  *,*::before,*::after{will-change:auto!important;transform:none!important;filter:none!important;backdrop-filter:none!important}
  video,canvas{image-rendering:pixelated!important}
</style>`;

function rewriteHtml(html: string): string {
  return html
    // rewrite /assets/ to same-origin /wa/
    .replace(/["'](\/assets\/([^"'?#\s]+))["']/g, (_m, _full, file) => `"/wa/${file}"`)
    // rewrite remaining absolute-root refs to welaunch.click (fonts, favicon, etc.)
    .replace(/(src|href)="(\/(?!wa\/)[^"]+)"/g, `$1="${BASE}$2"`)
    .replace(/(src|href)='(\/(?!wa\/)[^']+)'/g, `$1='${BASE}$2'`)
    // strip crossorigin (no longer needed, everything is same-origin via /wa/)
    .replace(/\s+crossorigin(?:=["'][^"']*["'])?/gi, "")
    // strip the analytics tracker — saves network + CPU in the headless browser
    .replace(/<script[^>]*~flock\.js[^>]*><\/script>/gi, "")
    .replace(/<script[^>]*data-proxy-url[^>]*><\/script>/gi, "")
    // inject React Router path fix before the module bundle
    .replace(/(<script\b[^>]*type="module")/i, `${ROUTER_FIX}\n${PERF_CSS}\n$1`)
    // inject auto-click at end of body
    .replace(/<\/body>/i, `${AUTO_CLICK}\n</body>`);
}

// Pre-warm: fetch HTML + both main assets on startup so first bot load is instant
async function warmCache() {
  try {
    const upstream = await fetch(`${BASE}/?agent=gigi-avi`, {
      headers: { "User-Agent": "Mozilla/5.0 Chrome/120.0.0.0 Safari/537.36", "Accept": "text/html" },
    });
    if (!upstream.ok) return;
    const raw = await upstream.text();
    cachedHtml   = rewriteHtml(raw);
    htmlCachedAt = Date.now();

    // Extract asset filenames from the HTML and pre-cache them
    const assetMatches = raw.matchAll(/\/assets\/([^"'?\s]+)/g);
    await Promise.all([...new Set([...assetMatches].map(m => m[1]))].map(fetchAsset));
  } catch { /* non-fatal */ }
}
warmCache();

router.get("/gigi", async (req: Request, res: Response) => {
  try {
    const now = Date.now();
    if (!cachedHtml || now - htmlCachedAt > HTML_TTL_MS) {
      const upstream = await fetch(`${BASE}/?agent=gigi-avi`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml",
        },
      });
      if (!upstream.ok) { res.status(502).send(`Upstream ${upstream.status}`); return; }
      cachedHtml  = rewriteHtml(await upstream.text());
      htmlCachedAt = now;
    }

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(cachedHtml);
  } catch (err) {
    req.log.error({ err }, "gigi proxy failed");
    res.status(502).send("Failed to reach welaunch.click");
  }
});

export default router;
