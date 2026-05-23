import { Router, type IRouter, type Request, type Response } from "express";
import { getLatestBotId } from "../lib/activeBots";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE    = "https://us-west-2.recall.ai/api/v1";

router.post("/tool-call", async (req: Request, res: Response) => {
  const { url, description } = req.body as { url?: string; description?: string };

  console.log("TOOL CALL RECEIVED", JSON.stringify(req.body, null, 2));
  req.log.info({ url, description }, "tool-call received");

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
