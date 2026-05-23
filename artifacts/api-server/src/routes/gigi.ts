import { Router, type IRouter, type Request, type Response } from "express";
import {
  startScheduler,
  stopScheduler,
  getSchedulerStatus,
  type SchedulerOptions,
} from "../lib/scheduler";
import { narrateText } from "../lib/narrate";
import { analyzeScreen } from "../lib/vision";
import { browserScreenshot, browserClick } from "../lib/browser";
import { autoStream } from "../lib/recall";

const router: IRouter = Router();

/**
 * POST /gigi/start
 * Body (all optional): { intervalMs, autoClick, narrate }
 * Starts the periodic screen-analysis loop.
 */
router.post("/gigi/start", (req: Request, res: Response) => {
  const body = req.body as SchedulerOptions;
  startScheduler({
    intervalMs: body.intervalMs,
    autoClick: body.autoClick,
    narrate: body.narrate,
  });
  const status = getSchedulerStatus();
  req.log.info(status, "GiGi scheduler started");
  res.json({ success: true, ...status });
});

/**
 * POST /gigi/stop
 * Stops the periodic loop.
 */
router.post("/gigi/stop", (_req: Request, res: Response) => {
  stopScheduler();
  _req.log.info("GiGi scheduler stopped");
  res.json({ success: true, running: false });
});

/**
 * GET /gigi/status
 * Returns scheduler state + last Gemini analysis.
 */
router.get("/gigi/status", (_req: Request, res: Response) => {
  res.json(getSchedulerStatus());
});

/**
 * POST /gigi/analyze
 * One-shot: analyze current screen, optionally click + narrate, return result.
 * Body (all optional): { autoClick, narrate }
 */
router.post("/gigi/analyze", async (req: Request, res: Response) => {
  const { autoClick = false, narrate = false } =
    req.body as { autoClick?: boolean; narrate?: boolean };

  try {
    const screenshot = await browserScreenshot();
    const analysis = await analyzeScreen(screenshot);
    await autoStream("gigi-analyze");

    if (autoClick && analysis.recommended_selector) {
      req.log.info({ selector: analysis.recommended_selector }, "GiGi auto-clicking");
      try {
        await browserClick(analysis.recommended_selector);
        await autoStream("gigi-analyze-click");
      } catch (err) {
        req.log.warn({ err: String(err) }, "GiGi auto-click failed (non-fatal)");
      }
    }

    if (narrate && analysis.narration) {
      req.log.info("GiGi narrating");
      try {
        await narrateText(analysis.narration);
      } catch (err) {
        req.log.warn({ err: String(err) }, "GiGi narration failed (non-fatal)");
      }
    }

    req.log.info({ analysis }, "GiGi analyze complete");
    res.json({ success: true, analysis, screenshot });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "GiGi analyze failed");
    res.status(500).json({ success: false, error: msg });
  }
});

/**
 * POST /gigi/narrate
 * Body: { text, botId? }
 * Speaks a specific line via ElevenLabs → Recall output_audio.
 */
router.post("/gigi/narrate", async (req: Request, res: Response) => {
  const { text, botId } = req.body as { text?: string; botId?: string };
  if (!text) {
    res.status(400).json({ success: false, error: "text is required" });
    return;
  }
  try {
    await narrateText(text, botId);
    req.log.info({ text: text.slice(0, 80) }, "GiGi narration sent");
    res.json({ success: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    req.log.error({ err: msg }, "GiGi narration failed");
    res.status(500).json({ success: false, error: msg });
  }
});

export default router;
