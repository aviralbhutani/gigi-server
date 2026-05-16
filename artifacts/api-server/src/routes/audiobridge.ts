/**
 * Audio bridge — Option B (server-side ElevenLabs)
 *
 * Two WebSocket endpoints cooperate to handle one bot session:
 *
 *   /audio-ws   ← gigi.html connects here, streams mic PCM from the meeting
 *                 (Recall.ai routes meeting participants' audio into the
 *                  headless browser's virtual microphone → getUserMedia)
 *
 *   /audio-out  ← Recall.ai connects here to receive the bot's voice.
 *                 We push raw PCM from ElevenLabs TTS so GiGi is heard
 *                 in the meeting without any browser audio playback.
 *
 * Flow:
 *   getUserMedia → gigi.html → /audio-ws → ElevenLabs ConvAI WebSocket
 *   ElevenLabs ConvAI WebSocket → /audio-out → Recall.ai → Google Meet
 */

import WebSocket from "ws";
import type { IncomingMessage } from "http";
import { logger } from "../lib/logger";

const AGENT_ID   = "agent_0501kq4wvagsec0a60x7v6ztkpcb";
const EL_API_KEY = process.env.ELEVENLABS_API_KEY ?? "";

// ── Session registry ─────────────────────────────────────────────────────────
// For now we support one concurrent bot session (the active one).
// pendingAudio: PCM buffers that arrive before Recall.ai's /audio-out connects.
interface Session {
  elWs:        WebSocket;
  recallWs:    WebSocket | null;
  pendingAudio: Buffer[];
}

let session: Session | null = null;

// ── ElevenLabs helpers ───────────────────────────────────────────────────────
async function getSignedUrl(): Promise<string> {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${AGENT_ID}`,
    { headers: { "xi-api-key": EL_API_KEY } },
  );
  if (!res.ok) throw new Error(`EL signed URL ${res.status}`);
  const { signed_url } = await res.json() as { signed_url: string };
  return signed_url;
}

function sendToRecall(buf: Buffer): void {
  if (!session) return;
  if (session.recallWs && session.recallWs.readyState === WebSocket.OPEN) {
    session.recallWs.send(buf);
  } else {
    // Buffer until Recall.ai's /audio-out connects
    session.pendingAudio.push(buf);
    if (session.pendingAudio.length > 500) session.pendingAudio.shift(); // cap ~5 s
  }
}

// ── /audio-ws handler  (gigi.html → ElevenLabs) ─────────────────────────────
export function handleBrowserMic(browserWs: WebSocket, _req: IncomingMessage): void {
  logger.info("Browser mic WebSocket connected — starting ElevenLabs session");

  getSignedUrl().then((url) => {
    const elWs = new WebSocket(url);
    session = { elWs, recallWs: null, pendingAudio: [] };

    elWs.on("open", () => {
      logger.info("ElevenLabs ConvAI WebSocket open");
      // Instruct GiGi to speak a first_message so she doesn't silently wait
      elWs.send(JSON.stringify({
        type: "conversation_initiation_client_data",
        conversation_config_override: {
          agent: {
            first_message: "Hi! I'm GiGi. How can I help you today?",
          },
        },
      }));
    });

    elWs.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw instanceof Buffer ? raw.toString() : String(raw)) as Record<string, unknown>;

        switch (msg["type"]) {
          case "ping": {
            const ev = msg["ping_event"] as { event_id?: number } | undefined;
            elWs.send(JSON.stringify({ type: "pong", event_id: ev?.event_id }));
            break;
          }
          case "audio": {
            const ev = msg["audio_event"] as { audio_base64?: string } | undefined;
            if (ev?.audio_base64) {
              const pcm = Buffer.from(ev.audio_base64, "base64");
              sendToRecall(pcm);
            }
            break;
          }
          case "conversation_initiation_metadata":
            logger.info({ meta: msg }, "ElevenLabs conversation started");
            break;
          case "agent_response": {
            const ev = msg["agent_response_event"] as { agent_response?: string } | undefined;
            if (ev?.agent_response) logger.info({ text: ev.agent_response }, "GiGi says");
            break;
          }
          case "user_transcript": {
            const ev = msg["user_transcription_event"] as { user_transcript?: string } | undefined;
            if (ev?.user_transcript) logger.info({ text: ev.user_transcript }, "User says");
            break;
          }
        }
      } catch { /* non-JSON — ignore */ }
    });

    elWs.on("error", (err) => {
      logger.error({ err }, "ElevenLabs WebSocket error");
      browserWs.close();
    });

    elWs.on("close", () => {
      logger.info("ElevenLabs WebSocket closed");
      session = null;
      browserWs.close();
    });
  }).catch((err) => {
    logger.error({ err }, "Failed to get ElevenLabs signed URL");
    browserWs.close();
  });

  // Browser sends mic audio: { type: "audio", audio_base64: "..." }
  browserWs.on("message", (raw) => {
    if (!session?.elWs || session.elWs.readyState !== WebSocket.OPEN) return;
    try {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (msg["type"] === "audio" && msg["audio_base64"]) {
        session.elWs.send(JSON.stringify({
          type: "audio",
          audio_event: { audio_base64: msg["audio_base64"] },
        }));
      }
    } catch { /* ignore */ }
  });

  browserWs.on("close", () => {
    logger.info("Browser mic WebSocket closed");
    if (session?.elWs.readyState === WebSocket.OPEN) session.elWs.close();
    session = null;
  });

  browserWs.on("error", (err) => logger.error({ err }, "Browser mic WebSocket error"));
}

// ── /audio-out handler  (ElevenLabs audio → Recall.ai) ──────────────────────
export function handleRecallAudioOut(recallWs: WebSocket, _req: IncomingMessage): void {
  logger.info("Recall.ai audio-out WebSocket connected");

  if (session) {
    session.recallWs = recallWs;
    // Flush any PCM that arrived before this connection
    for (const buf of session.pendingAudio) {
      recallWs.send(buf);
    }
    session.pendingAudio = [];
  }

  recallWs.on("close", () => {
    logger.info("Recall.ai audio-out WebSocket closed");
    if (session) session.recallWs = null;
  });

  recallWs.on("error", (err) => logger.error({ err }, "Recall.ai audio-out error"));
}
