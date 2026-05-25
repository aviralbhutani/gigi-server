import { Router, type IRouter, type Request, type Response } from "express";
import { getLatestScreenshot, getScreenMode } from "../lib/state";
import { getPublicUrl } from "../lib/recall";

const router: IRouter = Router();

/**
 * GET /screen
 * Served to Recall as output_media ONCE on bot creation — never changes.
 * Shows a full-screen iframe (welaunch whiteboard) by default.
 * Polls /screen-state every 1s; CSS show/hide switches between
 * the whiteboard iframe and the live screenshot image — no reload, no WebSocket drop.
 */
router.get("/screen", (_req: Request, res: Response) => {
  const base = getPublicUrl();
  const screenshotUrl = base ? `${base}/screenshot.jpg` : "/screenshot.jpg";
  const stateUrl = base ? `${base}/screen-state` : "/screen-state";
  const snap = getLatestScreenshot();
  const mode = getScreenMode();

  console.log(`[SCREEN] GET /screen — mode=${mode} snap=${snap ? `${snap.length}B` : "NONE"}`);

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>GiGi Live View</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: #000; width: 100vw; height: 100vh; overflow: hidden; }
    #wb, #br { position: absolute; inset: 0; width: 100%; height: 100%; transition: opacity 0.3s; }
    #wb iframe { width: 100%; height: 100%; border: none; }
    #br img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .hidden { opacity: 0; pointer-events: none; }
  </style>
</head>
<body>
  <div id="wb">
    <iframe src="https://welaunch.click/?agent=gigi-avi"
            allow="autoplay; microphone; camera; display-capture"
            allowfullscreen></iframe>
  </div>
  <div id="br" class="hidden">
    <img id="frame" src="${screenshotUrl}?t=0" alt="Rael Maps live view">
  </div>

  <script>
    const wb    = document.getElementById('wb');
    const br    = document.getElementById('br');
    const frame = document.getElementById('frame');
    const SCREENSHOT_URL = '${screenshotUrl}';
    const STATE_URL      = '${stateUrl}';

    let currentMode = 'whiteboard';
    let imgTick     = 1;

    // Poll /screen-state every 1s — CSS toggle only, no reload
    async function pollState() {
      try {
        const r = await fetch(STATE_URL, { cache: 'no-store' });
        const { mode } = await r.json();
        if (mode !== currentMode) {
          currentMode = mode;
          if (mode === 'browser') {
            wb.classList.add('hidden');
            br.classList.remove('hidden');
          } else {
            br.classList.add('hidden');
            wb.classList.remove('hidden');
          }
        }
      } catch (_) {}
    }

    // Refresh screenshot image every 1.5s (only fetches when visible)
    function refreshImage() {
      if (currentMode !== 'browser') return;
      const next = new Image();
      next.onload = () => { frame.src = next.src; };
      next.src = SCREENSHOT_URL + '?t=' + (imgTick++);
    }

    setInterval(pollState,     1000);
    setInterval(refreshImage,  1500);
  </script>
</body>
</html>`;

  res.set("Content-Type", "text/html");
  res.set("Cache-Control", "no-store");
  res.send(html);
});

/**
 * GET /screen-state
 * Returns { "mode": "whiteboard" | "browser" }
 * Polled by the /screen page every 1s to switch views without reloading.
 */
router.get("/screen-state", (_req: Request, res: Response) => {
  const mode = getScreenMode();
  console.log(`[SCREEN] GET /screen-state → mode=${mode}`);
  res.set("Cache-Control", "no-store");
  res.json({ mode });
});

/**
 * GET /screenshot.jpg
 * Raw JPEG from memory — set by background runner after every browser action.
 */
router.get("/screenshot.jpg", (req: Request, res: Response) => {
  const buf = getLatestScreenshot();
  const ua  = req.headers["user-agent"]?.slice(0, 60) ?? "";
  console.log(`[SCREEN] GET /screenshot.jpg — buffer=${buf ? `${buf.length}B` : "NONE"} ua="${ua}"`);

  if (!buf) {
    res.status(404).send("No screenshot yet — fire a browser_action first");
    return;
  }

  res.set("Content-Type", "image/jpeg");
  res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.set("Pragma", "no-cache");
  res.send(buf);
});

/**
 * GET /debug/screenshot
 * Debug: returns metadata + base64 of the current in-memory screenshot.
 */
router.get("/debug/screenshot", (_req: Request, res: Response) => {
  const buf  = getLatestScreenshot();
  const base = getPublicUrl();
  const mode = getScreenMode();

  console.log(`[DEBUG] GET /debug/screenshot — buffer=${buf ? `${buf.length}B` : "NONE"} mode=${mode}`);

  if (!buf) {
    res.json({
      hasScreenshot: false,
      screenMode: mode,
      message: "No screenshot yet. Fire /tool-call with action=login or screenshot.",
      publicUrl: base || null,
    });
    return;
  }

  res.json({
    hasScreenshot:  true,
    screenMode:     mode,
    bytes:          buf.length,
    kb:             Math.round(buf.length / 1024),
    publicUrl:      base || null,
    screenshotUrl:  base ? `${base}/screenshot.jpg` : null,
    base64Preview:  buf.toString("base64").slice(0, 100) + "...",
    base64Full:     buf.toString("base64"),
  });
});

export default router;
