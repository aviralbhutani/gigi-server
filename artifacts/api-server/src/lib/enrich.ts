interface CacheEntry {
  value: string;
  expiresAt: number;
}

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const cache = new Map<string, CacheEntry>();

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_MODEL = "openai/gpt-4o-mini";

function normalizeUrl(raw: string): { url: string; isValid: boolean; domain: string } {
  const trimmed = raw.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  try {
    const parsed = new URL(withProtocol);
    return { url: parsed.toString(), isValid: true, domain: parsed.hostname.toLowerCase() };
  } catch {
    return { url: trimmed, isValid: false, domain: trimmed.toLowerCase() };
  }
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&rsquo;/gi, "'")
    .replace(/&lsquo;/gi, "'")
    .replace(/&rdquo;/gi, '"')
    .replace(/&ldquo;/gi, '"')
    .replace(/&mdash;/gi, "—")
    .replace(/&ndash;/gi, "–");
}

function extractReadableText(html: string): { title: string; description: string; body: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : "";

  const descMatch = html.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i
  );
  const description = descMatch ? decodeEntities(descMatch[1]).trim() : "";

  let stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");

  stripped = decodeEntities(stripped).replace(/\s+/g, " ").trim();

  return { title, description, body: stripped };
}

async function fetchPageText(normalizedUrl: string): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(normalizedUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });

    const contentType = res.headers.get("content-type") ?? "";
    if (!res.ok || !contentType.toLowerCase().includes("html")) {
      console.log(`[ENRICH] skipping — status=${res.status} content-type="${contentType}"`);
      return null;
    }

    const html = await res.text();
    const { title, description, body } = extractReadableText(html);

    const combined = [title, description, body].filter(Boolean).join(". ");
    return combined.slice(0, 5000);
  } finally {
    clearTimeout(timeout);
  }
}

async function callOpenRouter(body: Record<string, unknown>): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY not set");

  const res = await fetch(OPENROUTER_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenRouter ${res.status}: ${text}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content;
  if (!content || !content.trim()) {
    throw new Error("OpenRouter returned no content");
  }

  return content.trim();
}

async function summarizeScrapedText(pageText: string): Promise<string> {
  return callOpenRouter({
    model: OPENROUTER_MODEL,
    messages: [
      {
        role: "system",
        content:
          "You summarize company websites for a voice agent that will speak with them. Be factual and concise.",
      },
      {
        role: "user",
        content: `Summarize what this company does in 3-4 sentences — company name, industry/vertical, main products or services, notable scale or focus. Content:\n\n${pageText}`,
      },
    ],
  });
}

async function summarizeViaWebSearch(domain: string): Promise<string> {
  return callOpenRouter({
    model: OPENROUTER_MODEL,
    tools: [
      {
        type: "openrouter:web_search",
        parameters: { max_results: 5, max_total_results: 10 },
      },
    ],
    messages: [
      {
        role: "user",
        content: `Search the web and summarize what the company at the domain '${domain}' does in 3-4 sentences — company name, industry/vertical, main products/services, notable scale or focus. If you can't find reliable info, respond exactly: 'Limited public information available for ${domain}'.`,
      },
    ],
  });
}

export async function enrichClientContext(clientUrl?: string | null): Promise<string> {
  if (!clientUrl || !clientUrl.trim()) {
    return "none provided";
  }

  const { url, isValid, domain } = normalizeUrl(clientUrl);
  if (!isValid) {
    console.log(`[ENRICH] "${clientUrl}" did not parse as a valid URL — returning raw string`);
    return clientUrl.trim();
  }

  const cached = cache.get(domain);
  if (cached && cached.expiresAt > Date.now()) {
    console.log(`[ENRICH] cache hit for "${domain}"`);
    return cached.value;
  }

  try {
    let pageText: string | null = null;
    try {
      console.log(`[ENRICH] fetching "${url}"...`);
      pageText = await fetchPageText(url);
    } catch (fetchErr) {
      const msg = fetchErr instanceof Error ? fetchErr.message : String(fetchErr);
      console.log(`[ENRICH] ⚠️ scrape failed for "${url}" (non-fatal): ${msg}`);
      pageText = null;
    }

    let summary: string;
    if (pageText && pageText.length >= 300) {
      console.log(`[ENRICH] scraped content is solid (${pageText.length} chars) — summarizing directly`);
      summary = await summarizeScrapedText(pageText);
    } else {
      console.log(`[ENRICH] scraped content thin/missing — falling back to web-search summary for "${domain}"`);
      summary = await summarizeViaWebSearch(domain);
    }

    console.log(`[ENRICH] ✅ summarized "${domain}": ${summary.slice(0, 120)}...`);
    cache.set(domain, { value: summary, expiresAt: Date.now() + CACHE_TTL_MS });
    return summary;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.log(`[ENRICH] ⚠️ error enriching "${url}" (non-fatal): ${msg}`);
    return url;
  }
}
