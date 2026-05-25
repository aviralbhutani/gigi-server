not import { Router, type IRouter, type Request, type Response } from "express";
import { setActiveBotId, setLatestScreenshot, setScreenMode } from "../lib/state";
import { closeBrowser, browserLoginRael, browserScreenshotRaw } from "../lib/browser";
import { analyzeScreen } from "../lib/vision";

const router: IRouter = Router();

const CALL_ACTIVE_EVENTS = new Set([
  "bot.joining_call",
  "bot.in_waiting_room",
  "bot.in_call_not_recording",
  "bot.in_call_recording",
]);

const CALL_ENDED_EVENTS = new Set([
  "bot.call_ended",
  "bot.done",
]);

/**
 * Auto-load: runs browser login + screenshot + Gemini as soon as the bot
 * is confirmed in-call and recording. Fires once per call.
 * GiGi's screen is ready before she even calls any tool.
 */
async function autoLoad(): Promise<void> {
  console.log("[AUTO-LOAD] bot.in_call_recording — starting auto-login...");
  try {
    await browserLoginRael();
    console.log("[AUTO-LOAD] login ✅");

    const buf = await browserScreenshotRaw();
    setLatestScreenshot(buf);
    setScreenMode("browser");
    console.log(`[AUTO-LOAD] screenshot stored ${buf.length}B — screenMode=browser ✅`);

    // Gemini narration (non-fatal) — result is available for GiGi's first tool call
    try {
      const analysis = await analyzeScreen(buf.toString("base64"));
      console.log(`[AUTO-LOAD] Gemini ready: "${analysis.narration?.slice(0, 80)}"`);
    } catch (e) {
      console.log(`[AUTO-LOAD] Gemini (non-fatal): ${String(e).slice(0, 80)}`);
    }
  } catch (err) {
    console.error("[AUTO-LOAD] ❌", err instanceof Error ? err.message : String(err));
  }
}

router.post("/webhook", async (req: Request, res: Response) => {
  const body = req.body as {
    event?: string;
    data?: { bot?: { id?: string } };
  };

  const event = body?.event ?? "";
  const botId = body?.data?.bot?.id ?? null;

  console.log(`[WEBHOOK] event=${event} botId=${botId ?? "none"}`);

  if (botId && CALL_ACTIVE_EVENTS.has(event)) {
    setActiveBotId(botId);
  }

  // Auto-load Rael Maps the moment the bot is confirmed in-call and recording
  if (event === "bot.in_call_recording") {
    autoLoad().catch((e: unknown) =>
      console.error("[WEBHOOK] autoLoad uncaught:", String(e))
    );
  }

  if (CALL_ENDED_EVENTS.has(event)) {
    console.log("[WEBHOOK] call ended — clearing activeBotId, resetting state, closing browser");
    setActiveBotId(null);
    setScreenMode("whiteboard");
    closeBrowser().catch((e: unknown) => console.log("[WEBHOOK] closeBrowser error (non-fatal):", String(e)));
  }

  res.json({ received: true });
});

export default router;
