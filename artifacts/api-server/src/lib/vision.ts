import { GoogleGenerativeAI } from "@google/generative-ai";

export interface ScreenAnalysis {
  page_summary: string;
  visible_features: string[];
  clickable_elements: string[];
  recommended_next_click: string;
  recommended_selector: string;
  narration: string;
}

const VISION_PROMPT = `You are helping an AI sales agent navigate a web app during a live demo. 
Look at this screenshot and return ONLY raw JSON no markdown no backticks:
{
  "page_summary": "what page/screen is this",
  "visible_features": ["main features visible"],
  "clickable_elements": ["buttons, tabs, links visible"],
  "recommended_next_click": "most impressive thing to click for a sales demo",
  "recommended_selector": "exact text label to click",
  "narration": "what the sales agent should say out loud about what is on screen"
}`;

export async function analyzeScreen(screenshotBase64: string): Promise<ScreenAnalysis> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY environment variable is not set");
  }

  console.log("[VISION] Sending screenshot to Gemini gemini-flash-latest for analysis...");

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({ model: "gemini-flash-latest" });

  const result = await model.generateContent([
    {
      inlineData: {
        mimeType: "image/jpeg",
        data: screenshotBase64,
      },
    },
    VISION_PROMPT,
  ]);

  const rawText = result.response.text();
  console.log("[VISION] Gemini raw response:", rawText.slice(0, 400));

  const cleaned = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: ScreenAnalysis;
  try {
    parsed = JSON.parse(cleaned) as ScreenAnalysis;
  } catch {
    throw new Error(`Gemini returned non-JSON: ${rawText.slice(0, 200)}`);
  }

  console.log("[VISION] Analysis complete ✅");
  return parsed;
}
