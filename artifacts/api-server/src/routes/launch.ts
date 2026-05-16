import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_REGION  = process.env.RECALL_REGION  ?? "us-west-2";
const RECALL_BASE    = `https://${RECALL_REGION}.recall.ai/api/v1`;
const PUBLIC_DOMAIN  = (process.env.REPLIT_DOMAINS ?? "").split(",")[0].trim();

// Camera feed: gigi.html (visual only — no audio playback in browser)
// Microphone:  websocket — Recall.ai connects to /audio-out and we push ElevenLabs TTS PCM
// Mic input:   gigi.html captures getUserMedia → /audio-ws → ElevenLabs

router.post("/launch", async (req: Request, res: Response) => {
  const { meeting_url, bot_name } = req.body as {
    meeting_url?: string;
    bot_name?: string;
  };

  if (!meeting_url) {
    res.status(400).json({ error: "meeting_url is required" });
    return;
  }

  if (!RECALL_API_KEY) {
    res.status(500).json({ error: "RECALL_API_KEY is not configured on the server" });
    return;
  }

  const cameraUrl = `https://${PUBLIC_DOMAIN}/gigi.html`;
  const audioOutWs = `wss://${PUBLIC_DOMAIN}/audio-out`;

  const payload = {
    meeting_url,
    bot_name: bot_name || "GiGi",
    output_media: {
      camera: {
        kind: "webpage",
        config: {
          url: cameraUrl,
          width: 1280,
          height: 720,
        },
      },
      microphone: {
        kind: "websocket",
        config: {
          url: audioOutWs,
        },
      },
    },
  };

  req.log.info({ meeting_url, bot_name: payload.bot_name, cameraUrl, audioOutWs }, "Launching bot");

  const response = await fetch(`${RECALL_BASE}/bot/`, {
    method: "POST",
    headers: {
      Authorization: `Token ${RECALL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json() as Record<string, unknown>;

  if (!response.ok) {
    req.log.error({ status: response.status, data }, "Recall.ai error");
    res.status(response.status).json({ error: data });
    return;
  }

  req.log.info({ botId: data.id }, "Bot launched");
  res.json({ ok: true, botId: data.id, joinAt: data.join_at });
});

export default router;
