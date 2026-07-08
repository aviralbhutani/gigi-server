import express, { type Express } from "express";
import cors from "cors";
import path from "path";
import pinoHttp from "pino-http";
import { logger } from "./lib/logger";
import webhookRouter from "./routes/webhook";
import sendBotRouter from "./routes/sendBot";
import toolCallRouter from "./routes/toolCall";
import screenRouter from "./routes/screen";
import healthRouter from "./routes/health";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  })
);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(webhookRouter);   // POST /webhook
app.use(sendBotRouter);   // POST /send-bot, POST /remove-bot
app.use(toolCallRouter);  // POST /tool-call
app.use(screenRouter);    // GET /screen, GET /screenshot.jpg
app.use(healthRouter);    // GET /healthz
app.use("/api", healthRouter); // GET /api/healthz — matches artifact.toml health check path

// ── Aliases used by the dashboard UI ─────────────────────────────────────────
// POST /launch → same as /send-bot
app.post("/launch", (req, res, next) => { req.url = "/send-bot"; next(); }, sendBotRouter);

// GET /bots → proxy to Recall.ai bot list
app.get("/bots", async (_req, res) => {
  try {
    const r = await fetch(
      `${process.env.RECALL_BASE ?? "https://us-west-2.recall.ai/api/v1"}/bot/?limit=20`,
      { headers: { Authorization: `Token ${process.env.RECALL_API_KEY ?? ""}` } }
    );
    const data = await r.json();
    res.json(data);
  } catch (e) {
    res.status(502).json({ error: String(e) });
  }
});

// DELETE /bots/:id → leave call
app.delete("/bots/:id", async (req, res) => {
  try {
    const base = process.env.RECALL_BASE ?? "https://us-west-2.recall.ai/api/v1";
    await fetch(`${base}/bot/${req.params.id}/leave_call/`, {
      method: "POST",
      headers: { Authorization: `Token ${process.env.RECALL_API_KEY ?? ""}` },
    });
    res.json({ ok: true });
  } catch (e) {
    res.status(502).json({ error: String(e) });
  }
});

// ── Serve dashboard UI from public/ ──────────────────────────────────────────
// Note: index is disabled so bare "/" is free for the web frontend artifact;
// the dashboard now lives at /dashboard.
const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir, { index: false }));
app.get("/dashboard", (_req, res) => res.sendFile(path.join(publicDir, "index.html")));

export default app;
