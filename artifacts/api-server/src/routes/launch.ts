import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

const RECALL_API_KEY    = process.env.RECALL_API_KEY ?? "";
const RECALL_REGION     = process.env.RECALL_REGION  ?? "us-west-2";
const RECALL_BASE       = `https://${RECALL_REGION}.recall.ai/api/v1`;
const PUBLIC_DOMAIN     = (process.env.REPLIT_DOMAINS ?? "").split(",")[0].trim();
const DEFAULT_AGENT_URL = `https://${PUBLIC_DOMAIN}/gigi.html`;

router.post("/launch", async (req: Request, res: Response) => {
  const { meeting_url, bot_name, agent_url } = req.body as {
    meeting_url?: string;
    bot_name?: string;
    agent_url?: string;
  };

  if (!meeting_url) {
    res.status(400).json({ error: "meeting_url is required" });
    return;
  }

  if (!RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY is not configured on the server" });
    return;
  }

  const url = agent_url || DEFAULT_AGENT_URL;
  const payload = {
    meeting_url,
    bot_name: bot_name || "GiGi",
    output_media: {
      camera: {
        kind: "webpage",
        config: {
          url,
          width: 1280,
          height: 720,
        },
      },
      microphone: {
        kind: "webpage",
        config: { url },
      },
    },
  };

  req.log.info({ meeting_url, bot_name: payload.bot_name }, "Launching bot");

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

  req.log.info({ botId: data.id }, "Bot launched");
  res.json({ ok: true, botId: data.id, joinAt: data.join_at });
});

export default router;
