import { Router, type IRouter, type Request, type Response } from "express";
import { trackBot } from "../lib/activeBots";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE    = "https://us-west-2.recall.ai/api/v1";

function recallHeaders() {
  return {
    Authorization: `Token ${RECALL_API_KEY}`,
    "Content-Type": "application/json",
  };
}

router.post("/send-bot", async (req: Request, res: Response) => {
  const { meeting_url, agent_url, bot_name } = req.body as {
    meeting_url?: string;
    agent_url?: string;
    bot_name?: string;
  };

  if (!meeting_url) {
    res.status(400).json({ error: "meeting_url is required" });
    return;
  }
  if (!agent_url) {
    res.status(400).json({ error: "agent_url is required" });
    return;
  }
  if (!RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY not configured on server" });
    return;
  }

  const payload = {
    meeting_url,
    bot_name: bot_name ?? "Agent",
    output_media: {
      camera: {
        kind: "webpage",
        config: { url: agent_url },
      },
    },
    variant: {
      google_meet: "web_4_core",
      zoom: "web_4_core",
      microsoft_teams: "web_4_core",
    },
  };

  req.log.info({ meeting_url, bot_name: payload.bot_name }, "Sending bot");

  const response = await fetch(`${RECALL_BASE}/bot/`, {
    method: "POST",
    headers: recallHeaders(),
    body: JSON.stringify(payload),
  });

  const data = await response.json() as Record<string, unknown>;

  if (!response.ok) {
    req.log.error({ status: response.status, data }, "Recall.ai error");
    res.status(response.status).json({ error: data });
    return;
  }

  trackBot(data.id as string);
  console.log("BOT STORED:", data.id);
  req.log.info({ botId: data.id }, "Bot sent");
  res.json(data);
});

router.post("/remove-bot", async (req: Request, res: Response) => {
  const { bot_id } = req.body as { bot_id?: string };

  if (!bot_id) {
    res.status(400).json({ error: "bot_id is required" });
    return;
  }
  if (!RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY not configured on server" });
    return;
  }

  req.log.info({ bot_id }, "Removing bot from call");

  const response = await fetch(`${RECALL_BASE}/bot/${bot_id}/leave_call/`, {
    method: "POST",
    headers: recallHeaders(),
  });

  if (response.status === 204 || response.ok) {
    res.json({ ok: true });
    return;
  }

  const data = await response.json() as Record<string, unknown>;
  req.log.error({ status: response.status, data }, "Remove bot error");
  res.status(response.status).json({ error: data });
});

export default router;
