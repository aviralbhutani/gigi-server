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
import { analyzeScreen, type ScreenAnalysis } from "../lib/vision";
import {
  setRecallOutputMedia,
  getPublicBase,
  autoStream,
} from "../lib/recall";
import { narrateText } from "../lib/narrate";

const router: IRouter = Router();

// ─────────────────────────────────────────────────────────────────────────────

router.post("/tool-call", async (req: Request, res: Response) => {
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("[TOOL-CALL] INCOMING BODY:", JSON.stringify(req.body, null, 2));
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");

  const body       = req.body as Record<string, unknown>;
  const bodyType   = body.type;
  const bodyUrl    = body.url;
  const bodyAction = body.action;

  console.log(`[TOOL-CALL] type="${bodyType}"  url="${bodyUrl}"  action="${bodyAction}"`);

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
  const action       = body.action as string | undefined;
  const target       = body.target as string | undefined;
  const botIdAtStart = getLatestBotId();

  console.log(`[BROWSER-ACTION] action="${action}" target="${target}" botId-at-start="${botIdAtStart ?? "NONE"}"`);

  if (!action) {
    res.status(400).json({ success: false, error: "action field is required for browser_action" });
    return;
  }

  try {
    let analysis: ScreenAnalysis | undefined;

    switch (action) {

      case "login": {
        // Respond to ElevenLabs IMMEDIATELY — login takes 15-18s and will timeout otherwise.
        // All heavy work (login → screenshot → Recall → analyze → narrate) runs in background.
        console.log("[BROWSER-ACTION] login — sending immediate ACK to ElevenLabs, background starting...");
        res.json({
          success: true,
          action,
          message: "Logging into Rael Maps now — I'll have your live dispatch console up in just a moment.",
        });
        // Background: login → screenshot → push to Recall → Gemini analyze → TTS narrate
        (async () => {
          try {
            console.log("[LOGIN-BG] starting login...");
            await browserLoginRael();
            console.log("[LOGIN-BG] login complete ✅ — streaming to Recall...");
            const screenshotB64 = await browserScreenshot();
            await autoStream("login");
            console.log("[LOGIN-BG] Recall updated — running Gemini analysis...");
            const bgAnalysis = await analyzeScreen(screenshotB64);
            console.log("[LOGIN-BG] analysis complete — narrating...");
            if (bgAnalysis.narration) {
              await narrateText(bgAnalysis.narration).catch((e: unknown) =>
                console.log("[LOGIN-BG] ⚠️  narration failed (non-fatal):", String(e))
              );
            }
            console.log("[LOGIN-BG] ✅ all done");
          } catch (err) {
            console.log("[LOGIN-BG] ❌ background error:", String(err));
          }
        })();
        return; // Already responded — skip post-switch res.json
      }

      case "scroll_down":
        console.log("[BROWSER-ACTION] scrolling down...");
        await browserScrollDown();
        break;

      case "scroll_up":
        console.log("[BROWSER-ACTION] scrolling up...");
        await browserScrollUp();
        break;

      case "click":
        if (!target) { res.status(400).json({ success: false, error: "target required for click" }); return; }
        console.log(`[BROWSER-ACTION] clicking "${target}" (text-first, CSS fallback)...`);
        await browserClick(target);
        console.log("[BROWSER-ACTION] click + 2s wait complete ✅");
        break;

      case "navigate":
        if (!target) { res.status(400).json({ success: false, error: "target required for navigate" }); return; }
        console.log(`[BROWSER-ACTION] navigating to "${target}"...`);
        await browserGoto(target);
        break;

      case "screenshot":
        console.log("[BROWSER-ACTION] screenshot only");
        break;

      case "show_whiteboard": {
        const botId = getLatestBotId();
        if (botId) {
          await setRecallOutputMedia(botId, "https://welaunch.click/?agent=gigi-avi");
          console.log("[BROWSER-ACTION] whiteboard restored ✅");
        } else {
          console.log("[BROWSER-ACTION] show_whiteboard — no active bot, skipping Recall update");
        }
        res.json({ success: true, action });
        return;
      }

      case "analyze_screen": {
        console.log("[BROWSER-ACTION] analyze_screen — taking screenshot for Gemini...");
        const screenshotB64 = await browserScreenshot();
        analysis = await analyzeScreen(screenshotB64);
        console.log("[BROWSER-ACTION] Gemini analysis complete ✅");
        if (analysis.narration) {
          console.log("[BROWSER-ACTION] injecting narration into Recall via ElevenLabs TTS...");
          narrateText(analysis.narration).catch((e: unknown) =>
            console.log("[BROWSER-ACTION] ⚠️  narration injection failed (non-fatal):", String(e))
          );
        }
        break;
      }

      case "analyze_and_click": {
        console.log("[BROWSER-ACTION] analyze_and_click — screenshot → Gemini → auto-click...");
        const screenshotB64 = await browserScreenshot();
        analysis = await analyzeScreen(screenshotB64);
        console.log(`[BROWSER-ACTION] Gemini says click: "${analysis.recommended_selector}"`);
        if (analysis.recommended_selector) {
          try {
            await browserClick(analysis.recommended_selector);
            console.log("[BROWSER-ACTION] auto-click done ✅");
          } catch (clickErr) {
            console.log(`[BROWSER-ACTION] ⚠️  auto-click failed (non-fatal): ${clickErr}`);
          }
        } else {
          console.log("[BROWSER-ACTION] no recommended_selector — skipping click");
        }
        if (analysis.narration) {
          console.log("[BROWSER-ACTION] injecting narration into Recall via ElevenLabs TTS...");
          narrateText(analysis.narration).catch((e: unknown) =>
            console.log("[BROWSER-ACTION] ⚠️  narration injection failed (non-fatal):", String(e))
          );
        }
        break;
      }

      default:
        console.log(`[BROWSER-ACTION] ❌ unknown action="${action}"`);
        res.status(400).json({ success: false, error: `Unknown browser action: ${action}` });
        return;
    }

    // ── Auto-stream: screenshot + push live page to Recall after EVERY action ──
    const screenshot = await browserScreenshot();
    console.log(`[BROWSER-ACTION] screenshot taken (${screenshot.length} base64 chars)`);
    await autoStream(action);

    const botId = getLatestBotId();
    req.log.info({ action, target, botId }, "Browser action completed");

    if (analysis) {
      res.json({
        success: true,
        action,
        botId: botId ?? null,
        // top-level message = what GiGi should say out loud
        message: analysis.narration,
        analysis,
        screenshot,
      });
    } else {
      res.json({ success: true, action, botId: botId ?? null, screenshot });
    }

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
