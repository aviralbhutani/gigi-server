import { Router, type IRouter, type Request, type Response } from "express";
import { getLatestBotId } from "../lib/activeBots";
import {
  browserLoginRael,
  browserScrollDown,
  browserScrollUp,
  browserClick,
  browserGoto,
  browserScreenshot,
  ensureRaelLogin,
} from "../lib/browser";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE    = "https://us-west-2.recall.ai/api/v1";

/** Returns the public base URL for this server, e.g. https://my-domain.replit.dev */
function getPublicBase(): string {
  const domains = process.env.REPLIT_DOMAINS ?? "";
  const host = domains.split(",")[0].trim();
  return host ? `https://${host}` : "";
}

async function setRecallOutputMedia(botId: string, url: string): Promise<void> {
  const body = { camera: { kind: "webpage", config: { url } } };
  const r = await fetch(`${RECALL_BASE}/bot/${botId}/output_media/`, {
    method: "POST",
    headers: { Authorization: `Token ${RECALL_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  console.log("SET RECALL OUTPUT MEDIA status:", r.status, "url:", url);
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`Recall output_media failed ${r.status}: ${text}`);
  }
}

router.post("/tool-call", async (req: Request, res: Response) => {
  console.log("TOOL CALL RECEIVED", JSON.stringify(req.body, null, 2));
  req.log.info({ body: req.body }, "tool-call received");

  const body = req.body as Record<string, unknown>;

  // ── Browser action path (type: "browser_action") ──────────────────────────
  if (body.type === "browser_action") {
    const action = body.action as string | undefined;
    const target = body.target as string | undefined;
    const botId = getLatestBotId();

    try {
      switch (action) {
        case "login":
          await browserLoginRael();
          break;
        case "scroll_down":
          await browserScrollDown();
          break;
        case "scroll_up":
          await browserScrollUp();
          break;
        case "click":
          if (!target) { res.status(400).json({ success: false, error: "target required for click" }); return; }
          await browserClick(target);
          break;
        case "navigate":
          if (!target) { res.status(400).json({ success: false, error: "target required for navigate" }); return; }
          await browserGoto(target);
          break;
        case "screenshot":
          break;
        default:
          res.status(400).json({ success: false, error: `Unknown browser action: ${action}` });
          return;
      }

      // Point the bot's camera at our hosted live page
      if (botId) {
        const base = getPublicBase();
        if (base) {
          await setRecallOutputMedia(botId, `${base}/browser/live`).catch(err =>
            console.log("set output_media error (non-fatal):", err)
          );
        }
      }

      const screenshot = await browserScreenshot();
      req.log.info({ action, target, botId }, "Browser action completed");
      res.json({ success: true, screenshot });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      req.log.error({ err: msg }, "Browser action failed");
      res.status(500).json({ success: false, error: msg });
    }
    return;
  }

  // ── URL path (ElevenLabs sends { url, description }) ─────────────────────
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

  // ── Special case: Rael Maps — log in first, then show our live page ────────
  let targetUrl = url;
  if (url.includes("rael.facility19.com") || url.includes("rael") || url.toLowerCase().includes("rael")) {
    const base = getPublicBase();
    if (base) {
      req.log.info({ botId }, "Rael URL detected — logging in with Playwright and switching to live page");
      console.log("TOOL CALL: Rael URL detected, triggering login + live page");

      // Kick off login in the background so we can respond quickly,
      // but wait up to 40 s for it before falling back
      try {
        await Promise.race([
          ensureRaelLogin(),
          new Promise<void>((_, reject) => setTimeout(() => reject(new Error("login timeout")), 40000)),
        ]);
        targetUrl = `${base}/browser/live`;
        req.log.info({ targetUrl }, "Rael login done, using live page URL");
      } catch (loginErr) {
        const msg = loginErr instanceof Error ? loginErr.message : String(loginErr);
        req.log.warn({ err: msg }, "Rael login failed, falling back to raw URL");
        // targetUrl stays as the original — better than nothing
      }
    }
  }

  req.log.info({ botId, url: targetUrl }, "Patching bot output_media");

  try {
    await setRecallOutputMedia(botId, targetUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "Recall output_media patch failed");
    res.status(500).json({ success: false, error: msg });
    return;
  }

  res.json({ success: true, url: targetUrl });
});

export default router;
