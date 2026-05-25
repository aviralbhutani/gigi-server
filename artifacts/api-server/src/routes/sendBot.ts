import { Router, type IRouter, type Request, type Response } from "express";
import { createBot, removeBot, getPublicUrl } from "../lib/recall";

const router: IRouter = Router();

router.post("/send-bot", async (req: Request, res: Response) => {
  const { meeting_url, bot_name } = req.body as {
    meeting_url?: string;
    bot_name?: string;
  };

  if (!meeting_url) {
    res.status(400).json({ error: "meeting_url is required" });
    return;
  }
  if (!process.env.RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY not configured" });
    return;
  }

  // /screen is set ONCE on creation and never changed again.
  // The page itself handles switching between whiteboard iframe and screenshot
  // via CSS show/hide polling /screen-state — no output_media URL changes ever.
  const base = getPublicUrl();
  if (!base) {
    res.status(500).json({ error: "REPLIT_URL / REPLIT_DOMAINS not set — cannot compute /screen URL" });
    return;
  }
  const screenUrl = `${base}/screen`;

  const name = bot_name ?? "GiGi-Avi";
  req.log.info({ meeting_url, bot_name: name, screenUrl }, "Sending bot");

  try {
    const data = await createBot(meeting_url, name, screenUrl);
    console.log(`[SEND-BOT] created botId=${data.id as string} camera="${screenUrl}"`);
    req.log.info({ botId: data.id, screenUrl }, "Bot sent");
    res.json(data);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "Failed to send bot");
    res.status(500).json({ error: msg });
  }
});

router.post("/remove-bot", async (req: Request, res: Response) => {
  const { bot_id } = req.body as { bot_id?: string };

  if (!bot_id) {
    res.status(400).json({ error: "bot_id is required" });
    return;
  }
  if (!process.env.RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY not configured" });
    return;
  }

  req.log.info({ bot_id }, "Removing bot");

  try {
    await removeBot(bot_id);
    res.json({ ok: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "Failed to remove bot");
    res.status(500).json({ error: msg });
  }
});

export default router;
