import { Router, type IRouter, type Request, type Response } from "express";
import { getLatestScreenshot, getScreenMode } from "../lib/state";
import { getPublicUrl } from "../lib/recall";

const router: IRouter = Router();

const WHITEBOARD_URL = "https://welaunch.click/?agent=gigi-avi";

/**
 * GET /screen
 *
 * The ONE URL Recall's camera ever points at — set on bot creation, never changed.
 * The page itself handles whiteboard ↔ browser switching by polling /screen-state.
 * Never reloads. No WebSocket drop. No audio cut.
 */
router.get("/screen", (_req: Request, res: Response) => {
  const base = getPublicUrl();
  const screenshotUrl = base ? `${base}/screenshot.jpg` : "/screenshot.jpg";
  const stateUrl = base ? `${base}/screen-state` : "/screen-state";

  console.log(`[SCREEN] GET /screen — mode=${getScreenMode()} screenshotUrl="${screenshotUrl}"`);

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>GiGi</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { background: #000; width: 100vw; height: 100vh; overflow: hidden; }
    #whiteboard,
    #browser-view { position: absolute; top: 0; left: 0; width: 100%; height: 100%; }
    #whiteboard iframe { width: 100%; height: 100%; border: none; display: block; }
    #browser-view img { width: 100%; height: 100%; object-fit: contain; display: block; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <!-- Whiteboard layer — visible by default -->
  <div id="whiteboard">
    <iframe src="${WHITEBOARD_URL}"
            allow="microphone; camera; autoplay; clipboard-write"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups">
    </iframe>
  </div>

  <!-- Browser screenshot layer — hidden until mode === "browser" -->
  <div id="browser-view" class="hidden">
    <img id="screenshot" src="" alt="live view">
  </div>

  <script>
    const whiteboard   = document.getElementById('whiteboard');
    const browserView  = document.getElementById('browser-view');
    const screenshotEl = document.getElementById('screenshot');
    const SHOT_URL     = '${screenshotUrl}';
    const STATE_URL    = '${stateUrl}';

    let currentMode = 'whiteboard';
    let ticker = 0;

    function applyMode(mode) {
      if (mode === currentMode) return;
      currentMode = mode;
      console.log('[screen] mode →', mode);
      if (mode === 'browser') {
        whiteboard.classList.add('hidden');
        browserView.classList.remove('hidden');
      } else {
        browserView.classList.add('hidden');
        whiteboard.classList.remove('hidden');
      }
    }

    async function pollState() {
      try {
        const r = await fetch(STATE_URL, { cache: 'no-store' });
        if (!r.ok) return;
        const { mode } = await r.json();
        applyMode(mode);
      } catch (_) { /* network blip — ignore */ }
    }

    function refreshScreenshot() {
      if (currentMode !== 'browser') return;
      const next = new Image();
      next.onload = () => { screenshotEl.src = next.src; };
      next.onerror = () => { /* stale frame — keep old */ };
      next.src = SHOT_URL + '?t=' + (++ticker);
    }

    // Poll state every 1 s; refresh screenshot every 1.5 s when in browser mode
    setInterval(pollState, 1000);
    setInterval(refreshScreenshot, 1500);

    // Kick off immediately
    pollState();
  </script>
</body>
</html>`;

  res.set("Content-Type", "text/html");
  res.set("Cache-Control", "no-store");
  res.send(html);
});

/**
 * GET /screen-state
 * Polled by /screen every 1 s to know which layer to show.
 */
router.get("/screen-state", (_req: Request, res: Response) => {
  const mode = getScreenMode();
  res.set("Cache-Control", "no-store");
  res.json({ mode });
});

/**
 * GET /screenshot.jpg
 * Raw JPEG from memory — updated after every browser action.
 */
router.get("/screenshot.jpg", (req: Request, res: Response) => {
  const buf = getLatestScreenshot();
  console.log(`[SCREEN] GET /screenshot.jpg — ${buf ? `${buf.length}B` : "NONE"} ua="${req.headers["user-agent"]?.slice(0, 50) ?? ""}"`);

  if (!buf) {
    res.status(404).send("No screenshot yet — trigger a browser action first");
    return;
  }

  res.set("Content-Type", "image/jpeg");
  res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.set("Pragma", "no-cache");
  res.send(buf);
});

/**
 * GET /debug/screenshot
 * Debugging helper — returns buffer metadata + full base64.
 */
router.get("/debug/screenshot", (_req: Request, res: Response) => {
  const buf = getLatestScreenshot();
  const base = getPublicUrl();
  const mode = getScreenMode();

  console.log(`[DEBUG] GET /debug/screenshot — buffer=${buf ? `${buf.length}B` : "NONE"} mode=${mode}`);

  if (!buf) {
    res.json({
      hasScreenshot: false,
      bytes: 0,
      screenMode: mode,
      message: "No screenshot in memory. Fire a /tool-call with action=login or screenshot first.",
      publicUrl: base || null,
    });
    return;
  }

  res.json({
    hasScreenshot: true,
    bytes: buf.length,
    kb: Math.round(buf.length / 1024),
    screenMode: mode,
    publicUrl: base || null,
    screenshotUrl: base ? `${base}/screenshot.jpg` : null,
    screenUrl: base ? `${base}/screen` : null,
    base64Preview: buf.toString("base64").slice(0, 100) + "...",
    base64Full: buf.toString("base64"),
  });
});

export default router;
