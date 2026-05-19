import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE    = "https://us-west-2.recall.ai/api/v1";

router.post("/send-bot", async (req: Request, res: Response) => {
  const { meeting_url } = req.body as { meeting_url?: string };

  if (!meeting_url) {
    res.status(400).json({ error: "meeting_url is required" });
    return;
  }

  if (!RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY not configured on server" });
    return;
  }

  const payload = {
    meeting_url,
    bot_name: "GiGi",
    output_media: {
      camera: {
        kind: "webpage",
        config: {
          url: "https://welaunch.click/?agent=gigi-avi",
        },
      },
    },
    variant: {
      google_meet: "web_4_core",
    },
  };

  req.log.info({ meeting_url }, "Sending bot via /send-bot");

  const response = await fetch(`${RECALL_BASE}/bot/`, {
    method: "POST",
    headers: {
      Authorization: `Token ${RECALL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json() as Record<string, unknown>;

  if (!response.ok) {
    req.log.error({ status: response.status, data }, "Recall.ai error");
    res.status(response.status).json({ error: data });
    return;
  }

  req.log.info({ botId: data.id }, "Bot sent");
  res.json(data);
});

export default router;
