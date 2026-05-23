import { Router, type IRouter, type Request, type Response } from "express";
import {
  ensureBrowser,
  browserGoto,
  browserScrollDown,
  browserScrollUp,
  browserClick,
  browserScreenshot,
  browserLoginRael,
} from "../lib/browser";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE = "https://us-west-2.recall.ai/api/v1";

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
        if (!target) { res.status(400).json({ success: false, error: "target is required for click" }); return; }
        await browserClick(target);
        break;
      case "navigate":
        if (!target) { res.status(400).json({ success: false, error: "target is required for navigate" }); return; }
        await browserGoto(target);
        break;
      case "screenshot":
        break;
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

router.post("/browser/stream-to-recall", async (req: Request, res: Response) => {
  const { botId } = req.body as { botId?: string };
  if (!botId) {
    res.status(400).json({ success: false, error: "botId is required" });
    return;
  }
  if (!RECALL_API_KEY) {
    res.status(500).json({ success: false, error: "RECALL_API_KEY not configured" });
    return;
  }
  try {
    const screenshot = await browserScreenshot();

    const patchBody = {
      camera: {
        kind: "webpage",
        config: {
          url: `data:text/html,<html style="margin:0;padding:0;background:#000"><img src="data:image/jpeg;base64,${screenshot}" style="width:100%;height:100%;object-fit:contain"></html>`,
        },
      },
    };

    const response = await fetch(`${RECALL_BASE}/bot/${botId}/output_media/`, {
      method: "POST",
      headers: {
        Authorization: `Token ${RECALL_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(patchBody),
    });

    const text = await response.text();
    let data: unknown;
    try { data = JSON.parse(text); } catch { data = text; }

    if (!response.ok) {
      res.status(response.status).json({ success: false, error: data });
      return;
    }

    req.log.info({ botId }, "Screenshot streamed to Recall bot");
    res.json({ success: true, screenshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "stream-to-recall failed");
    res.status(500).json({ success: false, error: msg });
  }
});

export default router;
