import Anthropic from "@anthropic-ai/sdk";

export interface ScreenAnalysis {
  page_summary: string;
  visible_features: string[];
  clickable_elements: string[];
  recommended_next_click: string;
  recommended_selector: string;
  narration: string;
}

const VISION_PROMPT = `You are helping an AI sales agent navigate a web app during a live demo. 
Look at this screenshot and return ONLY a JSON object with no markdown, no backticks, just raw JSON:
{
  "page_summary": "what page/screen is this",
  "visible_features": ["list of main features visible"],
  "clickable_elements": ["list of buttons, tabs, links visible with their text labels"],
  "recommended_next_click": "the single most impressive thing to click for a sales demo",
  "recommended_selector": "the text label or CSS selector to click",
  "narration": "what the sales agent should say out loud about what is currently on screen"
}`;

function makeClient(): Anthropic {
  // Use Replit AI Integration proxy if available, otherwise fall back to user's own key
  const baseURL = process.env.AI_INTEGRATIONS_ANTHROPIC_BASE_URL;
  const apiKey  = process.env.AI_INTEGRATIONS_ANTHROPIC_API_KEY
    ?? process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    throw new Error(
      "No Anthropic API key found. Set AI_INTEGRATIONS_ANTHROPIC_API_KEY or ANTHROPIC_API_KEY."
    );
  }

  const opts: ConstructorParameters<typeof Anthropic>[0] = { apiKey };
  if (baseURL) {
    opts.baseURL = baseURL;
    console.log("[VISION] Using Replit AI Integration proxy:", baseURL);
  } else {
    console.log("[VISION] Using direct Anthropic API key");
  }

  return new Anthropic(opts);
}

export async function analyzeScreen(screenshotBase64: string): Promise<ScreenAnalysis> {
  const client = makeClient();

  console.log("[VISION] Sending screenshot to claude-sonnet-4-5 for analysis...");

  const response = await client.messages.create({
    model: "claude-sonnet-4-5",
    max_tokens: 1024,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: "image/jpeg",
              data: screenshotBase64,
            },
          },
          {
            type: "text",
            text: VISION_PROMPT,
          },
        ],
      },
    ],
  });

  const rawText = response.content
    .filter((b) => b.type === "text")
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  console.log("[VISION] Claude raw response:", rawText.slice(0, 400));

  // Strip any accidental markdown fences just in case
  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: ScreenAnalysis;
  try {
    parsed = JSON.parse(cleaned) as ScreenAnalysis;
  } catch {
    throw new Error(`Claude returned non-JSON: ${rawText.slice(0, 200)}`);
  }

  console.log("[VISION] Analysis complete ✅");
  return parsed;
}
