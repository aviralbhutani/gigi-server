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
import { setOutputMedia, getPublicUrl, getBotParticipants } from "../lib/recall";
import { getActiveBotId, setLatestScreenshot, getLatestScreenshot, getMeetingDomain, getMeetingParticipants, setMeetingDomain, getMeetingClientContext, getMeetingRemarks } from "../lib/state";
import { findKBForDomain } from "../lib/elevenlabs";
import { buildWhiteboardUrl } from "../lib/whiteboard";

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
    case "check_meeting_context":
      return "Let me pull up what I know about this meeting — just a moment.";
    default:
      return "On it.";
  }
}

// ── Background worker — runs after response is already sent ───────────────────

async function runBackground(action: string, target?: string): Promise<void> {
  const botId = getActiveBotId();
  const base = getPublicUrl();

  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log(`[BG] START action="${action}" target="${target ?? ""}" botId="${botId ?? "NONE"}" base="${base || "(empty)"}"`);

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
        if (botId) {
          await setOutputMedia(botId, buildWhiteboardUrl());
          console.log("[BG] show_whiteboard → Recall ✅");
        } else {
          console.log("[BG] show_whiteboard — no active botId, skipping Recall");
        }
        return;
      case "screenshot":
      case "analyze_screen":
      case "analyze_and_click":
        break; // screenshot taken below
    }

    // 2. Take screenshot and store in memory
    console.log("[BG] taking screenshot...");
    const buf = await browserScreenshotRaw();
    setLatestScreenshot(buf);
    console.log(`[BG] screenshot stored in memory (${buf.length} bytes, ~${Math.round(buf.length / 1024)}KB)`);
    console.log(`[BG] /screenshot.jpg will serve this buffer; /screen HTML polls it every 1.5s`);

    // 3. POST to Recall output_media → /screen  (before Gemini — must not be blocked by analysis errors)
    if (botId && base) {
      const screenUrl = `${base}/screen`;
      console.log(`[BG] POSTing Recall output_media → "${screenUrl}"`);
      await setOutputMedia(botId, screenUrl);
      console.log("[BG] Recall output_media updated ✅");
    } else {
      console.log(`[BG] ⚠️  skipping Recall update — botId=${botId ?? "null"} base="${base || "empty"}"`);
      if (!botId) console.log("[BG]   → no activeBotId yet (has webhook fired bot.in_call_recording?)");
      if (!base) console.log("[BG]   → REPLIT_URL and REPLIT_DOMAINS are both unset");
    }

    // 4. Gemini analysis (non-blocking — errors here never affect the screen update above)
    if (["analyze_screen", "analyze_and_click", "login"].includes(action)) {
      try {
        console.log("[BG] running Gemini analysis on screenshot...");
        const b64 = buf.toString("base64");
        const analysis = await analyzeScreen(b64);
        console.log(`[BG] Gemini narration: "${analysis.narration?.slice(0, 100)}"`);
        console.log(`[BG] Gemini recommended_selector: "${analysis.recommended_selector}"`);

        if (action === "analyze_and_click" && analysis.recommended_selector) {
          console.log(`[BG] auto-clicking: "${analysis.recommended_selector}"`);
          try {
            await browserClick(analysis.recommended_selector);
            const buf2 = await browserScreenshotRaw();
            setLatestScreenshot(buf2);
            if (botId && base) {
              await setOutputMedia(botId, `${base}/screen`);
              console.log("[BG] post-click Recall update ✅");
            }
            console.log(`[BG] auto-click + re-screenshot ✅ (${buf2.length} bytes)`);
          } catch (clickErr) {
            console.log(`[BG] auto-click failed (non-fatal): ${clickErr}`);
          }
        }
      } catch (geminiErr) {
        console.log(`[BG] ⚠️  Gemini failed (non-fatal, screen already updated): ${geminiErr instanceof Error ? geminiErr.message.slice(0, 120) : String(geminiErr)}`);
      }
    }

  } catch (err) {
    console.error("[BG] ❌ error:", err instanceof Error ? err.message : String(err));
    if (err instanceof Error && err.stack) {
      console.error("[BG] stack:", err.stack.split("\n").slice(0, 5).join("\n"));
    }
  }

  const snap = getLatestScreenshot();
  console.log(`[BG] END — screenshot in memory: ${snap ? `${snap.length} bytes` : "NONE"}`);
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

// ── check_meeting_context — synchronous KB lookup ────────────────────────────
// This action must run synchronously because the KB result IS GiGi's message.

async function handleMeetingContext(): Promise<string> {
  // 0. Context supplied at dispatch time — always surface this if present
  const clientContext = getMeetingClientContext();
  const meetingRemarks = getMeetingRemarks();
  const hasClientContext = Boolean(clientContext) && clientContext !== "none provided";
  const hasRemarks = Boolean(meetingRemarks && meetingRemarks.trim().length > 0);

  const dispatchNotes: string[] = [];
  if (hasClientContext) dispatchNotes.push(`About the client: ${clientContext}`);
  if (hasRemarks) dispatchNotes.push(`Notes for this meeting: ${meetingRemarks}`);

  function withDispatchNotes(message: string): string {
    return dispatchNotes.length > 0 ? `${dispatchNotes.join(" ")} ${message}` : message;
  }

  console.log(`[MEETING-CTX] client_context="${clientContext || "none"}" meeting_remarks="${meetingRemarks || "none"}"`);

  // 1. Try domain from state
  let domain = getMeetingDomain();
  const participants = getMeetingParticipants();

  console.log(`[MEETING-CTX] domain="${domain ?? "none"}" participants=[${participants.join(", ")}]`);

  // 2. Fallback: fetch live participants from Recall and extract email domain
  if (!domain) {
    const botId = getActiveBotId();
    if (botId) {
      console.log(`[MEETING-CTX] fetching participants from Recall for botId=${botId}`);
      const recallParticipants = await getBotParticipants(botId);
      for (const p of recallParticipants) {
        if (p.name) participants.push(p.name);
        if (p.email) {
          const m = p.email.match(/@([\w.-]+\.[a-z]{2,})/i);
          if (m) {
            domain = m[1].toLowerCase();
            setMeetingDomain(domain);
            console.log(`[MEETING-CTX] extracted domain="${domain}" from email "${p.email}"`);
            break;
          }
        }
      }
    }
  }

  // 3. If still no domain, ask ElevenLabs agent to surface it from context
  if (!domain) {
    const who = participants.length > 0
      ? `I can see ${participants.join(", ")} in the call`
      : "I don't have participant details yet";
    return withDispatchNotes(`${who}. If you can tell me the company name or domain, I'll pull up everything I know about them from our knowledge base.`);
  }

  // 4. KB lookup
  console.log(`[MEETING-CTX] looking up KB for domain="${domain}"`);
  const result = await findKBForDomain(domain);

  if (!result) {
    const who = participants.length > 0 ? participants.join(" and ") : domain;
    return withDispatchNotes(`I don't have a knowledge base entry for ${domain} yet. This meeting is with ${who}. You can add a doc for them in ElevenLabs and I'll pick it up next time.`);
  }

  // 5. Build a spoken briefing from KB content (first ~600 chars, trimmed to sentence boundary)
  const raw = result.content.slice(0, 700);
  const lastPeriod = raw.lastIndexOf(".");
  const snippet = lastPeriod > 200 ? raw.slice(0, lastPeriod + 1) : raw;

  const who = participants.length > 0 ? `with ${participants.join(" and ")}` : `from ${domain}`;
  return withDispatchNotes(`You're meeting ${who}. Here's what I know: ${snippet}`);
}

// ── Routes ────────────────────────────────────────────────────────────────────

router.post("/tool-call", (req: Request, res: Response) => {
  const body = req.body as Record<string, unknown>;
  const action = (body.action as string | undefined) ?? "";
  const target = body.target as string | undefined;

  console.log(`[TOOL-CALL] ← received action="${action}" target="${target ?? ""}"`);

  // check_meeting_context is synchronous — KB result is the message GiGi speaks
  if (action === "check_meeting_context") {
    handleMeetingContext()
      .then(message => {
        res.json({ message });
        console.log(`[TOOL-CALL] → meeting context: "${message.slice(0, 80)}..."`);
      })
      .catch((err: unknown) => {
        const msg = "I had trouble pulling the meeting context right now — please try again.";
        res.json({ message: msg });
        console.error("[TOOL-CALL] handleMeetingContext error:", String(err));
      });
    return;
  }

  // All other actions: respond instantly, run work in background
  const message = immediateMessage(action, target);
  res.json({ message });

  console.log(`[TOOL-CALL] → responded instantly: "${message.slice(0, 60)}"`);

  runBackground(action, target).catch((err: unknown) =>
    console.error("[TOOL-CALL] background uncaught:", String(err))
  );
});

export default router;
