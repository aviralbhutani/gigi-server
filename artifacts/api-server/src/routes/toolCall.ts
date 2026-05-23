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

function getPublicBase(): string {
  const domains = process.env.REPLIT_DOMAINS ?? "";
  const host = domains.split(",")[0].trim();
  return host ? `https://${host}` : "";
}

async function setRecallOutputMedia(botId: string, url: string): Promise<{ status: number; ok: boolean }> {
  const body = { camera: { kind: "webpage", config: { url } } };
  console.log(`[RECALL] POST output_media → botId=${botId} url=${url}`);
  const r = await fetch(`${RECALL_BASE}/bot/${botId}/output_media/`, {
    method: "POST",
    headers: { Authorization: `Token ${RECALL_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  console.log(`[RECALL] response status=${r.status} body=${text.slice(0, 200)}`);
  if (!r.ok) {
    throw new Error(`Recall output_media failed ${r.status}: ${text}`);
  }
  return { status: r.status, ok: true };
}

router.post("/tool-call", async (req: Request, res: Response) => {
  // ── 1. Log EVERYTHING that arrives ──────────────────────────────────────────
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("[TOOL-CALL] INCOMING BODY:", JSON.stringify(req.body, null, 2));
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  const body = req.body as Record<string, unknown>;
  const bodyType   = body.type;
  const bodyUrl    = body.url;
  const bodyAction = body.action;

  console.log(`[TOOL-CALL] type="${bodyType}"  url="${bodyUrl}"  action="${bodyAction}"`);

  // ── 2. ROUTING DECISION ─────────────────────────────────────────────────────
  if (bodyType === "browser_action") {
    console.log("[TOOL-CALL] ✅ PATH → browser_action");
    return handleBrowserAction(req, res, body);
  }

  if (bodyUrl) {
    console.log("[TOOL-CALL] ✅ PATH → show_screen (url)");
    return handleShowScreen(req, res, body);
  }

  console.log("[TOOL-CALL] ❌ PATH → unknown — no type or url field");
  res.status(400).json({ success: false, error: "Request must include either type='browser_action' or a url field" });
});

// ── BROWSER ACTION HANDLER ────────────────────────────────────────────────────
async function handleBrowserAction(
  req: Request,
  res: Response,
  body: Record<string, unknown>
): Promise<void> {
  const action = body.action as string | undefined;
  const target = body.target as string | undefined;
  // NOTE: look up botId AFTER action completes (login takes ~6s; bot may not
  // be stored yet when the handler starts). We resolve it again at push time.
  const botIdAtStart = getLatestBotId();

  console.log(`[BROWSER-ACTION] action="${action}" target="${target}" botId-at-start="${botIdAtStart ?? "NONE"}"`);

  if (!action) {
    res.status(400).json({ success: false, error: "action field is required for browser_action" });
    return;
  }

  try {
    // ── Execute the browser command ────────────────────────────────────────
    switch (action) {
      case "login":
        console.log("[BROWSER-ACTION] logging into Rael Maps...");
        await browserLoginRael();
        console.log("[BROWSER-ACTION] login complete ✅");
        break;

      case "scroll_down":
        console.log("[BROWSER-ACTION] scrolling down...");
        await browserScrollDown();
        break;

      case "scroll_up":
        console.log("[BROWSER-ACTION] scrolling up...");
        await browserScrollUp();
        break;

      case "click":
        if (!target) {
          res.status(400).json({ success: false, error: "target required for click" });
          return;
        }
        console.log(`[BROWSER-ACTION] clicking selector="${target}"`);
        await browserClick(target);
        break;

      case "navigate":
        if (!target) {
          res.status(400).json({ success: false, error: "target required for navigate" });
          return;
        }
        console.log(`[BROWSER-ACTION] navigating to "${target}"`);
        await browserGoto(target);
        break;

      case "screenshot":
        console.log("[BROWSER-ACTION] screenshot only, no navigation");
        break;

      default:
        console.log(`[BROWSER-ACTION] ❌ unknown action="${action}"`);
        res.status(400).json({ success: false, error: `Unknown browser action: ${action}` });
        return;
    }

    // ── Take a screenshot of the current state ─────────────────────────────
    const screenshot = await browserScreenshot();
    console.log(`[BROWSER-ACTION] screenshot taken (${screenshot.length} base64 chars)`);

    // ── Push to Recall.ai output_media ─────────────────────────────────────
    // Re-resolve botId NOW (after the action) — the action may have taken several
    // seconds (e.g. login ~6s) during which /send-bot or a webhook may have stored it.
    const botId = getLatestBotId();
    console.log(`[BROWSER-ACTION] botId-at-push="${botId ?? "NONE"}"`);

    if (botId) {
      const base = getPublicBase();
      if (base) {
        const liveUrl = `${base}/browser/live`;
        console.log(`[BROWSER-ACTION] pushing live page to Recall botId=${botId} url=${liveUrl}`);
        try {
          const result = await setRecallOutputMedia(botId, liveUrl);
          console.log(`[BROWSER-ACTION] Recall output_media updated ✅ status=${result.status}`);
        } catch (recallErr) {
          console.log(`[BROWSER-ACTION] ⚠️  Recall output_media error (non-fatal): ${recallErr}`);
        }
      } else {
        console.log("[BROWSER-ACTION] ⚠️  REPLIT_DOMAINS not set — cannot build live URL, skipping Recall push");
      }
    } else {
      console.log("[BROWSER-ACTION] ⚠️  no active botId even after action completed — Recall push skipped");
    }

    req.log.info({ action, target, botId }, "Browser action completed");
    res.json({ success: true, action, botId: botId ?? null, screenshot });

  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`[BROWSER-ACTION] ❌ error: ${msg}`);
    req.log.error({ err: msg }, "Browser action failed");
    res.status(500).json({ success: false, error: msg });
  }
}

// ── SHOW SCREEN (URL) HANDLER ─────────────────────────────────────────────────
async function handleShowScreen(
  req: Request,
  res: Response,
  body: Record<string, unknown>
): Promise<void> {
  const url         = body.url as string;
  const description = body.description as string | undefined;
  const botId       = getLatestBotId();

  console.log(`[SHOW-SCREEN] url="${url}" description="${description}" botId="${botId ?? "NONE"}"`);

  if (!botId) {
    console.log("[SHOW-SCREEN] ❌ no active bot found");
    req.log.warn("tool-call: no active bot found");
    res.status(404).json({ success: false, error: "No active bot found" });
    return;
  }

  // ── Special case: Rael URL → login then show live page ────────────────────
  let targetUrl = url;
  const isRaelUrl = url.toLowerCase().includes("rael");
  console.log(`[SHOW-SCREEN] isRaelUrl=${isRaelUrl}`);

  if (isRaelUrl) {
    const base = getPublicBase();
    if (base) {
      console.log("[SHOW-SCREEN] Rael detected — triggering ensureRaelLogin...");
      try {
        await Promise.race([
          ensureRaelLogin(),
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error("login timeout after 40s")), 40000)
          ),
        ]);
        targetUrl = `${base}/browser/live`;
        console.log(`[SHOW-SCREEN] Rael login done ✅ switching targetUrl to ${targetUrl}`);
      } catch (loginErr) {
        const msg = loginErr instanceof Error ? loginErr.message : String(loginErr);
        console.log(`[SHOW-SCREEN] ⚠️  Rael login failed (${msg}), falling back to raw URL`);
      }
    } else {
      console.log("[SHOW-SCREEN] ⚠️  REPLIT_DOMAINS not set — cannot substitute live URL");
    }
  }

  // ── Send to Recall ────────────────────────────────────────────────────────
  console.log(`[SHOW-SCREEN] calling setRecallOutputMedia botId=${botId} targetUrl=${targetUrl}`);
  try {
    const result = await setRecallOutputMedia(botId, targetUrl);
    console.log(`[SHOW-SCREEN] Recall updated ✅ status=${result.status}`);
    req.log.info({ botId, targetUrl }, "Recall output_media updated");
    res.json({ success: true, url: targetUrl });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`[SHOW-SCREEN] ❌ Recall error: ${msg}`);
    req.log.error({ err: msg }, "Recall output_media patch failed");
    res.status(500).json({ success: false, error: msg });
  }
}

export default router;
