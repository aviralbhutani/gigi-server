import { Router, type IRouter, type Request, type Response } from "express";
import { getLatestScreenshot } from "../lib/state";
import { getPublicUrl } from "../lib/recall";

const router: IRouter = Router();

router.get("/screen", (_req: Request, res: Response) => {
  const base = getPublicUrl();
  const imgUrl = base ? `${base}/screenshot.jpg` : "/screenshot.jpg";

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
  <img id="frame" src="${imgUrl}?t=0" alt="live view">
  <script>
    const img = document.getElementById('frame');
    const base = '${imgUrl}';
    let t = 1;
    setInterval(() => {
      const next = new Image();
      next.onload = () => { img.src = next.src; };
      next.src = base + '?t=' + (t++);
    }, 1500);
  </script>
</body>
</html>`;

  res.set("Content-Type", "text/html");
  res.set("Cache-Control", "no-store");
  res.send(html);
});

router.get("/screenshot.jpg", (_req: Request, res: Response) => {
  const buf = getLatestScreenshot();
  if (!buf) {
    res.status(404).send("No screenshot available yet");
    return;
  }
  res.set("Content-Type", "image/jpeg");
  res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.send(buf);
});

export default router;
