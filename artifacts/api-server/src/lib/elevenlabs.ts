const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY ?? "";
const EL_BASE = "https://api.elevenlabs.io/v1";

interface KBDoc {
  id: string;
  name: string;
  metadata: { size_bytes: number };
  type: string;
}

interface KBDocDetail extends KBDoc {
  extracted_inner_html?: string;
}

// ── List all knowledge-base documents ────────────────────────────────────────

export async function listKBDocuments(): Promise<KBDoc[]> {
  const r = await fetch(`${EL_BASE}/convai/knowledge-base`, {
    headers: { "xi-api-key": ELEVENLABS_API_KEY },
  });
  if (!r.ok) throw new Error(`ElevenLabs KB list ${r.status}`);
  const data = await r.json() as { documents?: KBDoc[] };
  return data.documents ?? [];
}

// ── Fetch a single document with full content ─────────────────────────────────

export async function getKBDocument(docId: string): Promise<KBDocDetail> {
  const r = await fetch(`${EL_BASE}/convai/knowledge-base/${docId}`, {
    headers: { "xi-api-key": ELEVENLABS_API_KEY },
  });
  if (!r.ok) throw new Error(`ElevenLabs KB get ${docId} ${r.status}`);
  return r.json() as Promise<KBDocDetail>;
}

// ── Strip HTML tags → plain text ──────────────────────────────────────────────

function htmlToText(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Normalize a string for fuzzy matching ────────────────────────────────────

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ── Score how well a KB doc name matches a domain or company name ─────────────

function matchScore(docName: string, query: string): number {
  const normalDoc = normalize(docName);
  const normalQuery = normalize(query);

  // Remove common suffixes that are noise
  const noiseWords = ["knowledge base", "kb", "ai", "email", "response", "txt", "pdf", "doc"];
  const docTokens = normalDoc.split(" ").filter(t => t.length > 2 && !noiseWords.includes(t));
  const queryTokens = normalQuery.split(" ").filter(t => t.length > 2 && !noiseWords.includes(t));

  let score = 0;
  for (const qt of queryTokens) {
    for (const dt of docTokens) {
      if (dt === qt) score += 10;
      else if (dt.includes(qt) || qt.includes(dt)) score += 5;
    }
  }
  return score;
}

// ── Find the best KB document for a given domain or company name ──────────────
// domain: e.g. "frannexus.com" or "frannexus" or "Frannexus"

export async function findKBForDomain(domain: string): Promise<{
  docId: string;
  docName: string;
  content: string;
} | null> {
  const company = domain.replace(/\.(com|io|co|net|org|ai)$/i, "");
  console.log(`[EL-KB] searching for domain="${domain}" company="${company}"`);

  const docs = await listKBDocuments();
  console.log(`[EL-KB] ${docs.length} docs available`);

  let best: { doc: KBDoc; score: number } | null = null;
  for (const doc of docs) {
    const score = matchScore(doc.name, company);
    console.log(`[EL-KB]   "${doc.name}" score=${score}`);
    if (score > 0 && (!best || score > best.score)) {
      best = { doc, score };
    }
  }

  if (!best) {
    console.log(`[EL-KB] no matching doc found for "${domain}"`);
    return null;
  }

  console.log(`[EL-KB] best match: "${best.doc.name}" (score=${best.score}) — fetching content`);
  const detail = await getKBDocument(best.doc.id);
  const raw = detail.extracted_inner_html ?? "";
  const content = htmlToText(raw).slice(0, 4000); // cap at 4k chars for GiGi's response
  console.log(`[EL-KB] content length=${content.length} chars`);

  return { docId: best.doc.id, docName: best.doc.name, content };
}
