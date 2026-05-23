import { getLatestBotId } from "./activeBots";

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_BASE    = "https://us-west-2.recall.ai/api/v1";

export function getPublicBase(): string {
  const domains = process.env.REPLIT_DOMAINS ?? "";
  const host = domains.split(",")[0].trim();
  return host ? `https://${host}` : "";
}

export async function setRecallOutputMedia(
  botId: string,
  url: string
): Promise<{ status: number; ok: boolean }> {
  const body = { camera: { kind: "webpage", config: { url } } };
  console.log(`[RECALL] POST output_media → botId=${botId} url=${url}`);
  const r = await fetch(`${RECALL_BASE}/bot/${botId}/output_media/`, {
    method: "POST",
    headers: {
      Authorization: `Token ${RECALL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  console.log(`[RECALL] output_media status=${r.status} body=${text.slice(0, 200)}`);
  if (!r.ok) throw new Error(`Recall output_media failed ${r.status}: ${text}`);
  return { status: r.status, ok: true };
}

export async function sendRecallAudio(
  botId: string,
  pcmBase64: string
): Promise<void> {
  console.log(`[RECALL] POST output_audio → botId=${botId}`);
  const r = await fetch(`${RECALL_BASE}/bot/${botId}/output_audio/`, {
    method: "POST",
    headers: {
      Authorization: `Token ${RECALL_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      b64_data: pcmBase64,
      sample_rate: 16000,
      audio_channels: 1,
    }),
  });
  const text = await r.text();
  console.log(`[RECALL] output_audio status=${r.status} body=${text.slice(0, 200)}`);
  if (!r.ok) throw new Error(`Recall output_audio failed ${r.status}: ${text}`);
}

/** After every browser action: push live page URL to Recall (non-fatal). */
export async function autoStream(label: string): Promise<void> {
  const botId = getLatestBotId();
  console.log(`[AUTO-STREAM] after "${label}" botId="${botId ?? "NONE"}"`);
  if (!botId) return;
  const base = getPublicBase();
  if (!base) {
    console.log("[AUTO-STREAM] ⚠️  REPLIT_DOMAINS not set, skipping");
    return;
  }
  try {
    const result = await setRecallOutputMedia(botId, `${base}/browser/live`);
    console.log(`[AUTO-STREAM] ✅ Recall updated status=${result.status}`);
  } catch (err) {
    console.log(`[AUTO-STREAM] ⚠️  non-fatal: ${err}`);
  }
}
