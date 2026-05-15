import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

const TARGET = "https://welaunch.click/?agent=gigi-avi";
const BASE   = "https://welaunch.click";

const AUTO_CLICK_SCRIPT = `
<script>
(function () {
  var MAX_WAIT = 30000;
  var start = Date.now();
  function tryClick() {
    var btn = document.querySelector('button');
    if (btn) {
      btn.click();
      return;
    }
    if (Date.now() - start < MAX_WAIT) {
      setTimeout(tryClick, 150);
    }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryClick);
  } else {
    tryClick();
  }
})();
</script>
`;

function rewriteHtml(html: string): string {
  return html
    .replace(/(src|href|action)="(\/[^"]+)"/g, `$1="${BASE}$2"`)
    .replace(/(src|href|action)='(\/[^']+)'/g, `$1='${BASE}$2'`)
    .replace(/\s+crossorigin\s*(?:=\s*["'][^"']*["'])?/gi, "")
    .replace(/<\/body>/i, `${AUTO_CLICK_SCRIPT}</body>`);
}

router.get("/gigi", async (req: Request, res: Response) => {
  try {
    const upstream = await fetch(TARGET, {
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; RecallBot/1.0)",
        Accept: "text/html",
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
    res.send(modified);
  } catch (err) {
    req.log.error({ err }, "Failed to proxy welaunch.click");
    res.status(502).send("Failed to reach welaunch.click");
  }
});

export default router;
