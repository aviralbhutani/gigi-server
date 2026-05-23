import { analyzeScreen, type ScreenAnalysis } from "./vision";
import { browserScreenshot, browserClick } from "./browser";
import { narrateText } from "./narrate";
import { autoStream } from "./recall";
import { getLatestBotId } from "./activeBots";

export interface SchedulerOptions {
  intervalMs?: number;
  autoClick?: boolean;
  narrate?: boolean;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;
let currentOpts: SchedulerOptions = {};
let lastAnalysis: ScreenAnalysis | null = null;
let lastTickAt: Date | null = null;
let tickCount = 0;

export function getSchedulerStatus() {
  return {
    running,
    intervalMs: currentOpts.intervalMs ?? 30000,
    autoClick: currentOpts.autoClick ?? false,
    narrate: currentOpts.narrate ?? true,
    tickCount,
    lastTickAt: lastTickAt?.toISOString() ?? null,
    lastAnalysis,
  };
}

export function getLastAnalysis(): ScreenAnalysis | null {
  return lastAnalysis;
}

async function tick(): Promise<void> {
  tickCount++;
  lastTickAt = new Date();
  console.log(`[SCHEDULER] tick #${tickCount} — analyzing screen...`);

  try {
    const screenshot = await browserScreenshot();
    const analysis = await analyzeScreen(screenshot);
    lastAnalysis = analysis;

    console.log(`[SCHEDULER] page: ${analysis.page_summary}`);

    await autoStream("scheduler-tick");

    if (currentOpts.autoClick && analysis.recommended_selector) {
      console.log(`[SCHEDULER] auto-clicking: "${analysis.recommended_selector}"`);
      try {
        await browserClick(analysis.recommended_selector);
        await autoStream("scheduler-auto-click");
      } catch (err) {
        console.log(`[SCHEDULER] ⚠️  click failed (non-fatal): ${err}`);
      }
    }

    if (currentOpts.narrate !== false && analysis.narration && getLatestBotId()) {
      console.log("[SCHEDULER] narrating...");
      try {
        await narrateText(analysis.narration);
      } catch (err) {
        console.log(`[SCHEDULER] ⚠️  narration failed (non-fatal): ${err}`);
      }
    }

    console.log(`[SCHEDULER] tick #${tickCount} complete ✅`);
  } catch (err) {
    console.log(`[SCHEDULER] ⚠️  tick error: ${err}`);
  }
}

export function startScheduler(opts: SchedulerOptions = {}): void {
  if (running) {
    console.log("[SCHEDULER] already running — ignoring start");
    return;
  }

  currentOpts = {
    intervalMs: opts.intervalMs ?? 30000,
    autoClick: opts.autoClick ?? false,
    narrate: opts.narrate ?? true,
  };

  running = true;
  tickCount = 0;
  console.log(
    `[SCHEDULER] starting — interval=${currentOpts.intervalMs}ms ` +
    `autoClick=${currentOpts.autoClick} narrate=${currentOpts.narrate}`
  );

  void tick();
  timer = setInterval(() => void tick(), currentOpts.intervalMs);
}

export function stopScheduler(): void {
  if (!running) {
    console.log("[SCHEDULER] not running — nothing to stop");
    return;
  }
  if (timer) { clearInterval(timer); timer = null; }
  running = false;
  console.log(`[SCHEDULER] stopped after ${tickCount} ticks`);
}
