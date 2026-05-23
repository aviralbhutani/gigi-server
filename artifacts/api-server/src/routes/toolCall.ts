import { Router, type IRouter, type Request, type Response } from "express";
import { getLatestBotId } from "../lib/activeBots";
import {
  browserLoginRael,
  browserScrollDown,
  browserScrollUp,
  browserClick,
  browserGoto,
  browserScreenshot,
} from "../lib/browser";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE    = "https://us-west-2.recall.ai/api/v1";

async function streamScreenshotToBot(botId: string): Promise<void> {
  const screenshot = await browserScreenshot();
  const patchBody = {
    camera: {
      kind: "webpage",
      config: {
        url: `data:text/html,<html style="margin:0;padding:0;background:%23000"><img src="data:image/jpeg;base64,${screenshot}" style="width:100%;height:100%;object-fit:contain"></html>`,
      },
    },
  };
  const r = await fetch(`${RECALL_BASE}/bot/${botId}/output_media/`, {
    method: "POST",
    headers: { Authorization: `Token ${RECALL_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(patchBody),
  });
  console.log("STREAM TO RECALL status:", r.status);
}

router.post("/tool-call", async (req: Request, res: Response) => {
  console.log("TOOL CALL RECEIVED", JSON.stringify(req.body, null, 2));
  req.log.info({ body: req.body }, "tool-call received");

  const body = req.body as Record<string, unknown>;

  if (body.type === "browser_action") {
    const action = body.action as string | undefined;
    const target = body.target as string | undefined;

    const botId = getLatestBotId();

    try {
      let screenshot: string | undefined;

      switch (action) {
        case "login":
          screenshot = await browserLoginRael();
          break;
        case "scroll_down":
          await browserScrollDown();
          screenshot = await browserScreenshot();
          break;
        case "scroll_up":
          await browserScrollUp();
          screenshot = await browserScreenshot();
          break;
        case "click":
          if (!target) { res.status(400).json({ success: false, error: "target required for click" }); return; }
          await browserClick(target);
          screenshot = await browserScreenshot();
          break;
        case "navigate":
          if (!target) { res.status(400).json({ success: false, error: "target required for navigate" }); return; }
          await browserGoto(target);
          screenshot = await browserScreenshot();
          break;
        case "screenshot":
          screenshot = await browserScreenshot();
          break;
        default:
          res.status(400).json({ success: false, error: `Unknown browser action: ${action}` });
          return;
      }

      if (botId && screenshot) {
        await streamScreenshotToBot(botId).catch(err =>
          console.log("stream-to-recall error (non-fatal):", err)
        );
      }

      req.log.info({ action, target, botId }, "Browser action completed");
      res.json({ success: true, screenshot });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      req.log.error({ err: msg }, "Browser action failed");
      res.status(500).json({ success: false, error: msg });
    }
    return;
  }

  const { url, description } = body as { url?: string; description?: string };
  req.log.info({ url, description }, "url tool-call received");

  if (!url) {
    res.status(400).json({ success: false, error: "url is required" });
    return;
  }

  const botId = getLatestBotId();
  if (!botId) {
    req.log.warn("tool-call: no active bot found");
    res.status(404).json({ success: false, error: "No active bot found" });
    return;
  }

  req.log.info({ botId, url }, "Patching bot output_media");

  const patchBody = {
    camera: {
      kind: "webpage",
      config: { url },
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

  let data: unknown;
  const text = await response.text();
  try { data = JSON.parse(text); } catch { data = text; }

  req.log.info({ status: response.status, data }, "Recall.ai PATCH response");

  if (!response.ok) {
    res.status(response.status).json({ success: false, error: data });
    return;
  }

  res.json({ success: true });
});

export default router;
