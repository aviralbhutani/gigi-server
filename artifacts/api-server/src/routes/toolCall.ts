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

async function runBackground(action: string, target?: string): Promise<void> {
  const botId = getActiveBotId();

  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`[BG] START action="${action}" target="${target ?? ""}" botId="${botId ?? "NONE"}"`);

  try {
    // 1. Perform the browser action
    switch (action) {
      case "login":
        console.log("[BG] calling browserLoginRael()...");
        await browserLoginRael();
        console.log("[BG] browserLoginRael() complete ✅");
        break;

      case "scroll_down":
        await browserScrollDown();
        break;

      case "scroll_up":
        await browserScrollUp();
        break;

      case "click":
        if (target) await browserClick(target);
        break;

      case "navigate":
        if (target) await browserGoto(target);
        break;

      case "show_whiteboard":
        // Just flip the state — /screen switches via CSS, no Recall URL change needed
        setScreenMode("whiteboard");
        console.log("[BG] show_whiteboard → screenMode=whiteboard ✅ (/screen will hide screenshot, show iframe)");
        return;

      case "screenshot":
      case "analyze_screen":
      case "analyze_and_click":
        break; // screenshot taken below
    }

    // 2. Take screenshot, store in memory, flip to browser mode
    console.log("[BG] taking screenshot...");
    const buf = await browserScreenshotRaw();
    setLatestScreenshot(buf);
    setScreenMode("browser");
    console.log(`[BG] screenshot stored (${buf.length}B ~${Math.round(buf.length / 1024)}KB) → screenMode=browser`);
    console.log(`[BG] /screen will now show screenshot; /screenshot.jpg serves the buffer`);

    // 3. Gemini analysis (non-blocking — never blocks the screen update)
    if (["analyze_screen", "analyze_and_click", "login"].includes(action)) {
      try {
        console.log("[BG] running Gemini analysis...");
        const b64      = buf.toString("base64");
        const analysis = await analyzeScreen(b64);
        console.log(`[BG] Gemini narration: "${analysis.narration?.slice(0, 100)}"`);
        console.log(`[BG] Gemini recommended_selector: "${analysis.recommended_selector}"`);

        if (action === "analyze_and_click" && analysis.recommended_selector) {
          console.log(`[BG] auto-clicking: "${analysis.recommended_selector}"`);
          try {
            await browserClick(analysis.recommended_selector);
            const buf2 = await browserScreenshotRaw();
            setLatestScreenshot(buf2);
            // screenMode stays "browser" — /screen already showing screenshot and will pick up buf2
            console.log(`[BG] auto-click + re-screenshot ✅ (${buf2.length}B)`);
          } catch (clickErr) {
            console.log(`[BG] auto-click failed (non-fatal): ${clickErr}`);
          }
        }
      } catch (geminiErr) {
        console.log(`[BG] ⚠️  Gemini failed (non-fatal): ${geminiErr instanceof Error ? geminiErr.message.slice(0, 120) : String(geminiErr)}`);
      }
    }

  } catch (err) {
    console.error("[BG] ❌ error:", err instanceof Error ? err.message : String(err));
    if (err instanceof Error && err.stack) {
      console.error("[BG] stack:", err.stack.split("\n").slice(0, 4).join("\n"));
    }
  }

  const snap = getLatestScreenshot();
  console.log(`[BG] END — screenshot in memory: ${snap ? `${snap.length}B` : "NONE"} screenMode=${getLatestScreenshot() ? "browser" : "?"}`);
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

// ── Route ─────────────────────────────────────────────────────────────────────

router.post("/tool-call", (req: Request, res: Response) => {
  const body   = req.body as Record<string, unknown>;
  const action = (body.action as string | undefined) ?? "";
  const target = body.target as string | undefined;

  console.log(`[TOOL-CALL] ← received action="${action}" target="${target ?? ""}"`);

  const message = immediateMessage(action, target);
  res.json({ message });

  console.log(`[TOOL-CALL] → responded instantly: "${message.slice(0, 60)}"`);

  runBackground(action, target).catch((err: unknown) =>
    console.error("[TOOL-CALL] background uncaught:", String(err))
  );
});

export default router;
