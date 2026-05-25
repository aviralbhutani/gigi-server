import { Router, type IRouter, type Request, type Response } from "express";
import {
  browserLoginRael,
  browserScrollDown,
  browserScrollUp,
  browserClick,
  browserGoto,
  browserScreenshotRaw,
} from "../lib/browser";
import { analyzeScreen } from "../lib/vision";
import { getActiveBotId, setLatestScreenshot, getLatestScreenshot, setScreenMode } from "../lib/state";

const router: IRouter = Router();

// ── Immediate messages GiGi speaks while background work runs ─────────────────

function immediateMessage(action: string, target?: string): string {
  switch (action) {
    case "login":
      return "Logging into Rael Maps now — I'll have your live dispatch console up in just a moment.";
    case "analyze_screen":
      return "Let me take a look at what's on screen and walk you through it.";
    case "analyze_and_click":
      return "Analyzing the screen and navigating to the next item now.";
    case "scroll_down":
      return "Scrolling down.";
    case "scroll_up":
      return "Scrolling back up.";
    case "click":
      return target ? `Clicking on ${target}.` : "Clicking that now.";
    case "navigate":
      return target ? `Navigating to ${target}.` : "Navigating there now.";
    case "screenshot":
      return "Capturing the current view.";
    case "show_whiteboard":
      return "Switching back to the whiteboard now.";
    default:
      return "On it.";
  }
}

// ── Background worker — runs after response is already sent ───────────────────
//
// KEY RULE: No setOutputMedia calls here. Ever.
// The /screen URL is set ONCE at bot creation. /screen polls /screen-state
// to decide what to show. We just flip screenMode and update the screenshot.

async function runBackground(action: string, target?: string): Promise<void> {
  const botId = getActiveBotId();

  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`[BG] START action="${action}" target="${target ?? ""}" botId="${botId ?? "NONE"}"`);

  try {
    switch (action) {

      case "login": {
        console.log("[BG] calling browserLoginRael()...");
        await browserLoginRael();
        console.log("[BG] browserLoginRael() complete ✅");
        // Take screenshot + flip to browser mode
        const buf = await browserScreenshotRaw();
        setLatestScreenshot(buf);
        console.log(`[BG] screenshot stored: ${buf.length}B`);
        setScreenMode("browser");
        console.log("[BG] screenMode → browser — /screen will switch automatically");
        // Gemini analysis (non-fatal)
        runGeminiAnalysis(buf, action).catch(() => {});
        break;
      }

      case "show_whiteboard": {
        setScreenMode("whiteboard");
        console.log("[BG] screenMode → whiteboard — /screen will switch automatically");
        break;
      }

      case "scroll_down":
        await browserScrollDown();
        await takeAndStoreScreenshot();
        break;

      case "scroll_up":
        await browserScrollUp();
        await takeAndStoreScreenshot();
        break;

      case "click":
        if (target) await browserClick(target);
        await takeAndStoreScreenshot();
        break;

      case "navigate":
        if (target) await browserGoto(target);
        await takeAndStoreScreenshot();
        break;

      case "screenshot":
        await takeAndStoreScreenshot();
        break;

      case "analyze_screen": {
        const buf = await takeAndStoreScreenshot();
        runGeminiAnalysis(buf, action).catch(() => {});
        break;
      }

      case "analyze_and_click": {
        const buf = await takeAndStoreScreenshot();
        // Gemini → auto-click → re-screenshot (all in background, non-fatal)
        runGeminiAndClick(buf).catch(() => {});
        break;
      }

      default:
        console.log(`[BG] unknown action="${action}" — no-op`);
    }

  } catch (err) {
    console.error("[BG] ❌ error:", err instanceof Error ? err.message : String(err));
    if (err instanceof Error && err.stack) {
      console.error("[BG] stack:", err.stack.split("\n").slice(0, 4).join("\n"));
    }
  }

  const snap = getLatestScreenshot();
  console.log(`[BG] END — screenshot: ${snap ? `${snap.length}B` : "NONE"} mode=${snap ? "stored" : "empty"}`);
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

async function takeAndStoreScreenshot(): Promise<Buffer> {
  console.log("[BG] taking screenshot...");
  const buf = await browserScreenshotRaw();
  setLatestScreenshot(buf);
  console.log(`[BG] screenshot stored: ${buf.length}B (~${Math.round(buf.length / 1024)}KB)`);
  return buf;
}

async function runGeminiAnalysis(buf: Buffer, action: string): Promise<void> {
  try {
    console.log("[BG] running Gemini analysis...");
    const analysis = await analyzeScreen(buf.toString("base64"));
    console.log(`[BG] Gemini narration: "${analysis.narration?.slice(0, 100)}"`);
    console.log(`[BG] Gemini recommended_selector: "${analysis.recommended_selector}"`);
    void action; // retained for future per-action handling
  } catch (err) {
    console.log(`[BG] ⚠️  Gemini failed (non-fatal): ${err instanceof Error ? err.message.slice(0, 100) : String(err)}`);
  }
}

async function runGeminiAndClick(buf: Buffer): Promise<void> {
  try {
    console.log("[BG] analyze_and_click: running Gemini...");
    const analysis = await analyzeScreen(buf.toString("base64"));
    console.log(`[BG] Gemini recommended_selector: "${analysis.recommended_selector}"`);
    if (analysis.recommended_selector) {
      console.log(`[BG] auto-clicking: "${analysis.recommended_selector}"`);
      await browserClick(analysis.recommended_selector);
      const buf2 = await takeAndStoreScreenshot();
      console.log(`[BG] post-click screenshot: ${buf2.length}B ✅`);
    }
  } catch (err) {
    console.log(`[BG] ⚠️  analyze_and_click failed (non-fatal): ${err instanceof Error ? err.message.slice(0, 100) : String(err)}`);
  }
}

// ── Route ─────────────────────────────────────────────────────────────────────

router.post("/tool-call", (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const action = (body.action as string | undefined) ?? "";
  const target = body.target as string | undefined;

  console.log(`[TOOL-CALL] ← action="${action}" target="${target ?? ""}"`);

  const message = immediateMessage(action, target);
  res.json({ message });

  console.log(`[TOOL-CALL] → instant: "${message.slice(0, 60)}"`);

  runBackground(action, target).catch((err: unknown) =>
    console.error("[TOOL-CALL] background uncaught:", String(err))
  );
});

export default router;
