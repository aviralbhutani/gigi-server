import { Router, type IRouter, type Request, type Response } from "express";
import { setActiveBotId, clearMeetingContext, setMeetingDomain, addMeetingParticipant, getMeetingDomain } from "../lib/state";
import { closeBrowser } from "../lib/browser";
import { findKBForDomain } from "../lib/elevenlabs";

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

// ── Extract domain from an email address ──────────────────────────────────────
function domainFromEmail(email: string): string | null {
  const m = email.match(/@([\w.-]+\.[a-z]{2,})/i);
  return m ? m[1].toLowerCase() : null;
}

// ── Background: pre-fetch KB for the meeting domain ───────────────────────────
async function prefetchKB(domain: string): Promise<void> {
  try {
    console.log(`[WEBHOOK] prefetching KB for domain="${domain}"...`);
    const result = await findKBForDomain(domain);
    if (result) {
      console.log(`[WEBHOOK] KB prefetch hit: "${result.docName}" (${result.content.length} chars)`);
    } else {
      console.log(`[WEBHOOK] KB prefetch miss — no doc matched "${domain}"`);
    }
  } catch (e) {
    console.log(`[WEBHOOK] KB prefetch error (non-fatal): ${String(e)}`);
  }
}

router.post("/webhook", async (req: Request, res: Response) => {
  const body = req.body as {
    event?: string;
    data?: {
      bot?: { id?: string };
      participant?: { name?: string; email?: string; is_host?: boolean };
    };
  };

  const event = body?.event ?? "";
  const botId = body?.data?.bot?.id ?? null;
  const participant = body?.data?.participant ?? null;

  console.log(`[WEBHOOK] event=${event} botId=${botId ?? "none"}`);

  if (botId && CALL_ACTIVE_EVENTS.has(event)) {
    setActiveBotId(botId);
  }

  // ── Capture participant info and extract domain ────────────────────────────
  if (event === "participant.joined" && participant) {
    const name = participant.name ?? "";
    const email = participant.email ?? "";

    console.log(`[WEBHOOK] participant.joined name="${name}" email="${email}"`);

    if (name) addMeetingParticipant(name);

    // Prefer email domain; fall back to name-based heuristic is not reliable enough
    if (email) {
      const domain = domainFromEmail(email);
      if (domain && !getMeetingDomain()) {
        setMeetingDomain(domain);
        prefetchKB(domain).catch(() => undefined);
      }
    }
  }

  if (CALL_ENDED_EVENTS.has(event)) {
    console.log("[WEBHOOK] call ended — clearing state and closing browser");
    setActiveBotId(null);
    clearMeetingContext();
    closeBrowser().catch((e: unknown) => console.log("[WEBHOOK] closeBrowser error (non-fatal):", String(e)));
  }

  res.json({ received: true });
});

export default router;
