import { Router, type IRouter, type Request, type Response } from "express";
import { createBot, removeBot, getPublicUrl } from "../lib/recall";
import { buildWhiteboardUrl } from "../lib/whiteboard";

const router: IRouter = Router();

router.post("/send-bot", async (req: Request, res: Response) => {
  const { meeting_url, bot_name, invite_domain, organizer_email, client_context, meeting_remarks } = req.body as {
    meeting_url?: string;
    bot_name?: string;
    invite_domain?: string;      // e.g. "frannexus.com"
    organizer_email?: string;    // e.g. "seth@frannexus.com" — domain is extracted
    client_context?: string;     // e.g. "https://clientcompany.com" — optional freeform context
    meeting_remarks?: string;    // optional freeform notes for GiGi before joining
  };

  if (!meeting_url) {
    res.status(400).json({ error: "meeting_url is required" });
    return;
  }
  if (!process.env.RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY not configured" });
    return;
  }

  // Capture meeting domain from whichever hint is provided
  let domain: string | null = null;
  if (invite_domain) {
    domain = invite_domain.toLowerCase().replace(/^https?:\/\//, "").split("/")[0];
  } else if (organizer_email) {
    const m = organizer_email.match(/@([\w.-]+\.[a-z]{2,})/i);
    if (m) domain = m[1].toLowerCase();
  }

  // Store optional client context / remarks for GiGi (defaults to empty string if missing)
  {
    const { setMeetingClientContext, setMeetingRemarks } = await import("../lib/state");
    const { enrichClientContext } = await import("../lib/enrich");
    const enrichedContext = await enrichClientContext(client_context);
    setMeetingClientContext(enrichedContext);
    setMeetingRemarks(meeting_remarks ?? "");
  }

  if (domain) {
    const { setMeetingDomain } = await import("../lib/state");
    setMeetingDomain(domain);
    // Kick off KB prefetch in background — GiGi is ready before the call starts
    import("../lib/elevenlabs").then(({ findKBForDomain }) => {
      findKBForDomain(domain!).then(result => {
        if (result) console.log(`[SEND-BOT] KB prefetch hit: "${result.docName}"`);
        else console.log(`[SEND-BOT] KB prefetch miss for "${domain}"`);
      }).catch(e => console.log(`[SEND-BOT] KB prefetch error: ${String(e)}`));
    }).catch(() => undefined);
  }

  const name = bot_name ?? "GiGi-Avi";
  req.log.info({ meeting_url, bot_name: name, domain }, "Sending bot");

  try {
    const whiteboardUrl = buildWhiteboardUrl();
    console.log(`[SEND-BOT] whiteboard URL → ${whiteboardUrl}`);
    const data = await createBot(meeting_url, name, whiteboardUrl);
    console.log(`[SEND-BOT] created botId=${data.id as string}`);
    req.log.info({ botId: data.id }, "Bot sent");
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

export { getPublicUrl };
export default router;
