import WebSocket from "ws";
import type { IncomingMessage } from "http";
import { logger } from "../lib/logger";

const AGENT_ID   = "agent_0501kq4wvagsec0a60x7v6ztkpcb";
const EL_API_KEY = process.env.ELEVENLABS_API_KEY ?? "";

async function getSignedUrl(): Promise<string> {
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/get_signed_url?agent_id=${AGENT_ID}`,
    { headers: { "xi-api-key": EL_API_KEY } },
  );
  if (!res.ok) throw new Error(`ElevenLabs signed URL error ${res.status}`);
  const json = await res.json() as { signed_url: string };
  return json.signed_url;
}

export function handleAudioBridge(browserWs: WebSocket, _req: IncomingMessage): void {
  let elWs: WebSocket | null = null;

  // ── Connect to ElevenLabs ────────────────────────────────────────────────
  getSignedUrl()
    .then((url) => {
      elWs = new WebSocket(url);

      elWs.on("open", () => {
        logger.info("ElevenLabs ConvAI WebSocket open");
      });

      // Forward every EL message to the browser as-is
      elWs!.on("message", (raw) => {
        const text = raw instanceof Buffer ? raw.toString() : String(raw);

        // ElevenLabs sends ping events — respond immediately
        try {
          const msg = JSON.parse(text) as Record<string, unknown>;
          if (msg["type"] === "ping") {
            const pingEvent = msg["ping_event"] as { event_id?: number } | undefined;
            elWs?.send(JSON.stringify({ type: "pong", event_id: pingEvent?.event_id }));
          }
        } catch { /* non-JSON — ignore */ }

        if (browserWs.readyState === WebSocket.OPEN) {
          browserWs.send(text);
        }
      });

      elWs!.on("error", (err) => {
        logger.error({ err }, "ElevenLabs WebSocket error");
        if (browserWs.readyState === WebSocket.OPEN) browserWs.close(1011, "EL error");
      });

      elWs!.on("close", (code, reason) => {
        logger.info({ code, reason: reason.toString() }, "ElevenLabs WebSocket closed");
        if (browserWs.readyState === WebSocket.OPEN) browserWs.close();
      });
    })
    .catch((err) => {
      logger.error({ err }, "Failed to get ElevenLabs signed URL");
      browserWs.close(1011, "setup failed");
    });

  // ── Browser → ElevenLabs ─────────────────────────────────────────────────
  browserWs.on("message", (raw) => {
    if (!elWs || elWs.readyState !== WebSocket.OPEN) return;
    try {
      const msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      if (msg["type"] === "audio") {
        // Browser sends { type: "audio", audio_base64: "..." }
        elWs.send(
          JSON.stringify({
            type: "audio",
            audio_event: { audio_base64: msg["audio_base64"] },
          }),
        );
      }
    } catch { /* ignore malformed */ }
  });

  browserWs.on("close", () => {
    logger.info("Browser audio-bridge disconnected");
    if (elWs && elWs.readyState === WebSocket.OPEN) elWs.close();
  });

  browserWs.on("error", (err) => {
    logger.error({ err }, "Browser WebSocket error");
  });
}
