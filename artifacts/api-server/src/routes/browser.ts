import { Router, type IRouter, type Request, type Response } from "express";
import {
  ensureBrowser,
  browserGoto,
  browserScrollDown,
  browserScrollUp,
  browserClick,
  browserScreenshot,
  browserScreenshotRaw,
  browserLoginRael,
  ensureRaelLogin,
} from "../lib/browser";
import { analyzeScreen } from "../lib/vision";

const router: IRouter = Router();

/** GET /browser/screenshot.jpg
 *  Returns the current Playwright page as a fresh JPEG.
 *  Recall.ai's output_media webpage can embed this as an <img> src.
 */
router.get("/browser/screenshot.jpg", async (_req: Request, res: Response) => {
  try {
    const buf = await browserScreenshotRaw();
    res.set("Content-Type", "image/jpeg");
    res.set("Cache-Control", "no-store, no-cache, must-revalidate");
    res.send(buf);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).send(msg);
  }
});

/** GET /browser/live
 *  Returns an HTML page that auto-refreshes the screenshot every 2 seconds.
 *  Point Recall's output_media at this URL so the bot shows our logged-in browser.
 */
router.get("/browser/live", (_req: Request, res: Response) => {
  const host = (process.env.REPLIT_DOMAINS ?? "").split(",")[0].trim();
  const screenshotUrl = host
    ? `https://${host}/browser/screenshot.jpg`
    : "/browser/screenshot.jpg";

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>GiGi Live View</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: #000; width: 100vw; height: 100vh; overflow: hidden; }
    img { width: 100%; height: 100%; object-fit: contain; display: block; }
  </style>
</head>
<body>
  <img id="frame" src="${screenshotUrl}?t=0" alt="live view">
  <script>
    const img = document.getElementById('frame');
    const base = '${screenshotUrl}';
    let t = 1;
    setInterval(() => {
      const next = new Image();
      next.onload = () => { img.src = next.src; };
      next.src = base + '?t=' + (t++);
    }, 2000);
  </script>
</body>
</html>`;

  res.set("Content-Type", "text/html");
  res.set("Cache-Control", "no-store");
  res.send(html);
});

router.post("/browser/start", async (req: Request, res: Response) => {
  const { url } = req.body as { url?: string };
  if (!url) {
    res.status(400).json({ success: false, error: "url is required" });
    return;
  }
  try {
    await ensureBrowser();
    await browserGoto(url);
    const screenshot = await browserScreenshot();
    req.log.info({ url }, "Browser started");
    res.json({ success: true, screenshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "Browser start failed");
    res.status(500).json({ success: false, error: msg });
  }
});

router.post("/browser/login", async (req: Request, res: Response) => {
  try {
    const screenshot = await browserLoginRael();
    req.log.info("Browser login to Rael completed");
    res.json({ success: true, screenshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "Browser login failed");
    res.status(500).json({ success: false, error: msg });
  }
});

router.post("/browser/action", async (req: Request, res: Response) => {
  const { action, target } = req.body as { action?: string; target?: string };
  if (!action) {
    res.status(400).json({ success: false, error: "action is required" });
    return;
  }
  try {
    switch (action) {
      case "scroll_down":
        await browserScrollDown();
        break;
      case "scroll_up":
        await browserScrollUp();
        break;
      case "click":
        if (!target) {
          res.status(400).json({ success: false, error: "target is required for click" });
          return;
        }
        await browserClick(target);
        break;
      case "navigate":
        if (!target) {
          res.status(400).json({ success: false, error: "target is required for navigate" });
          return;
        }
        await browserGoto(target);
        break;
      case "screenshot":
        break;
      case "analyze_screen": {
        const screenshotB64 = await browserScreenshot();
        const analysis = await analyzeScreen(screenshotB64);
        req.log.info({ action }, "analyze_screen complete");
        res.json({ success: true, analysis, screenshot: screenshotB64 });
        return;
      }
      default:
        res.status(400).json({ success: false, error: `Unknown action: ${action}` });
        return;
    }
    const screenshot = await browserScreenshot();
    req.log.info({ action, target }, "Browser action executed");
    res.json({ success: true, screenshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "Browser action failed");
    res.status(500).json({ success: false, error: msg });
  }
});

router.post("/browser/ensure-login", async (req: Request, res: Response) => {
  try {
    await ensureRaelLogin();
    const screenshot = await browserScreenshot();
    req.log.info("ensureRaelLogin completed");
    res.json({ success: true, screenshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "ensureRaelLogin failed");
    res.status(500).json({ success: false, error: msg });
  }
});

export default router;
