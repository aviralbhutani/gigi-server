import { sendRecallAudio } from "./recall";
import { getLatestBotId } from "./activeBots";

const ELEVENLABS_VOICE_ID =
  process.env.ELEVENLABS_VOICE_ID ?? "EXAVITQu4vr4xnSDxMaL";

/**
 * Converts text to speech via ElevenLabs (PCM 16kHz) then injects it
 * into the active Recall bot so participants hear GiGi speak.
 */
export async function narrateText(text: string, botId?: string): Promise<void> {
  const apiKey = process.env.ELEVENLABS_API_KEY;
  if (!apiKey) throw new Error("ELEVENLABS_API_KEY not set");

  const targetBotId = botId ?? getLatestBotId();
  if (!targetBotId) {
    console.log("[NARRATE] no active bot — skipping narration");
    return;
  }

  console.log(`[NARRATE] generating TTS for botId=${targetBotId} text="${text.slice(0, 80)}..."`);

  const ttsRes = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${ELEVENLABS_VOICE_ID}?output_format=pcm_16000`,
    {
      method: "POST",
      headers: {
        "xi-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_turbo_v2",
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    }
  );

  if (!ttsRes.ok) {
    const err = await ttsRes.text();
    throw new Error(`ElevenLabs TTS failed ${ttsRes.status}: ${err.slice(0, 300)}`);
  }

  const audioBuffer = Buffer.from(await ttsRes.arrayBuffer());
  const pcmBase64 = audioBuffer.toString("base64");
  console.log(`[NARRATE] PCM audio ready — ${audioBuffer.byteLength} bytes, injecting into Recall...`);

  await sendRecallAudio(targetBotId, pcmBase64);
  console.log("[NARRATE] ✅ narration injected");
}
