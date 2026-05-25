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
import { setOutputMedia, getPublicUrl } from "../lib/recall";
import { getActiveBotId, setLatestScreenshot } from "../lib/state";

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
  const base = getPublicUrl();

  console.log(`[BG] action="${action}" botId="${botId ?? "NONE"}" base="${base}"`);

  try {
    // 1. Perform the browser action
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
        if (target) await browserClick(target);
        break;
      case "navigate":
        if (target) await browserGoto(target);
        break;
      case "show_whiteboard":
        if (botId) {
          await setOutputMedia(botId, "https://welaunch.click/?agent=gigi-avi");
          console.log("[BG] show_whiteboard ✅");
        }
        return;
      case "screenshot":
      case "analyze_screen":
      case "analyze_and_click":
        // handled below
        break;
    }

    // 2. Take screenshot and cache it
    const buf = await browserScreenshotRaw();
    setLatestScreenshot(buf);
    console.log(`[BG] screenshot cached (${buf.length} bytes)`);

    // 3. Gemini analysis for analyze actions and login
    if (["analyze_screen", "analyze_and_click", "login"].includes(action)) {
      const b64 = buf.toString("base64");
      const analysis = await analyzeScreen(b64);
      console.log(`[BG] narration: "${analysis.narration?.slice(0, 80)}..."`);

      // For analyze_and_click: auto-click the recommended element
      if (action === "analyze_and_click" && analysis.recommended_selector) {
        try {
          await browserClick(analysis.recommended_selector);
          const buf2 = await browserScreenshotRaw();
          setLatestScreenshot(buf2);
          console.log("[BG] auto-click + re-screenshot ✅");
        } catch (clickErr) {
          console.log(`[BG] auto-click failed (non-fatal): ${clickErr}`);
        }
      }
    }

    // 4. Update Recall output_media to point to /screen
    if (botId && base) {
      await setOutputMedia(botId, `${base}/screen`);
      console.log("[BG] Recall → /screen ✅");
    } else {
      console.log(`[BG] skipping Recall update (botId=${botId ?? "null"} base="${base}")`);
    }

  } catch (err) {
    console.error("[BG] error:", err instanceof Error ? err.message : String(err));
  }
}

// ── Route ─────────────────────────────────────────────────────────────────────

router.post("/tool-call", (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const action = (body.action as string | undefined) ?? "";
  const target = body.target as string | undefined;

  console.log(`[TOOL-CALL] action="${action}" target="${target ?? ""}"`);

  // RESPOND IMMEDIATELY — ElevenLabs cannot wait
  const message = immediateMessage(action, target);
  res.json({ message });

  // Everything else runs in background after response is sent
  runBackground(action, target).catch((err: unknown) =>
    console.error("[TOOL-CALL] background uncaught:", String(err))
  );
});

export default router;
