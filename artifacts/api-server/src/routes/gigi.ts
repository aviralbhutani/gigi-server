import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

const TARGET = "https://welaunch.click/?agent=gigi-avi";
const BASE   = "https://welaunch.click";

// Injected before React loads — rewrites /gigi → / so React Router
// matches the root route instead of rendering a 404.
const ROUTER_FIX = `<script>
  history.replaceState({}, '', '/?agent=gigi-avi');
</script>`;

// Injected at end of body — polls until React renders a button, then clicks it.
const AUTO_CLICK = `<script>
(function () {
  var MAX_WAIT = 20000;
  var start = Date.now();
  var clicked = false;
  function tryClick() {
    if (clicked) return;
    // prefer a button that doesn't look like a nav/tab button
    var buttons = Array.from(document.querySelectorAll('button'));
    var btn = buttons.find(function(b) {
      var txt = (b.textContent || '').toLowerCase();
      return txt.includes('talk') || txt.includes('start') || txt.includes('connect') || txt.includes('gigi') || txt.includes('begin');
    }) || buttons[0];
    if (btn) {
      clicked = true;
      btn.click();
      return;
    }
    if (Date.now() - start < MAX_WAIT) setTimeout(tryClick, 200);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function() { setTimeout(tryClick, 500); });
  } else {
    setTimeout(tryClick, 500);
  }
})();
</script>`;

function rewriteHtml(html: string): string {
  return html
    // rewrite root-relative paths to absolute welaunch.click URLs
    .replace(/(src|href)="(\/[^"]+)"/g,  `$1="${BASE}$2"`)
    .replace(/(src|href)='(\/[^']+)'/g,  `$1='${BASE}$2'`)
    // strip crossorigin — welaunch.click assets don't send CORS headers,
    // so loading them with crossorigin from our domain silently blocks the JS/CSS
    .replace(/\s+crossorigin(?:=["'][^"']*["'])?/gi, "")
    // inject the router path fix right before the React bundle script
    .replace(/(<script\s[^>]*src="https:\/\/welaunch\.click\/assets\/)/i,
      `${ROUTER_FIX}\n$1`)
    // inject auto-click at end of body
    .replace(/<\/body>/i, `${AUTO_CLICK}\n</body>`);
}

router.get("/gigi", async (req: Request, res: Response) => {
  try {
    const upstream = await fetch(TARGET, {
      headers: {
        "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (!upstream.ok) {
      res.status(502).send(`Upstream error: ${upstream.status}`);
      return;
    }

    const html = await upstream.text();
    const modified = rewriteHtml(html);

    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.send(modified);
  } catch (err) {
    req.log.error({ err }, "Failed to proxy welaunch.click");
    res.status(502).send("Failed to reach welaunch.click");
  }
});

export default router;
