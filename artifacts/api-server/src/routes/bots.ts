import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

const RECALL_API_KEY = process.env.RECALL_API_KEY ?? "";
const RECALL_REGION  = process.env.RECALL_REGION  ?? "us-west-2";
const RECALL_BASE    = `https://${RECALL_REGION}.recall.ai/api/v1`;

function recallHeaders() {
  return {
    Authorization: `Token ${RECALL_API_KEY}`,
    "Content-Type": "application/json",
  };
}

router.get("/bots", async (req: Request, res: Response) => {
  const response = await fetch(`${RECALL_BASE}/bot/?limit=20`, {
    headers: recallHeaders(),
  });
  const data = await response.json() as Record<string, unknown>;
  res.status(response.status).json(data);
});

router.get("/bots/:id", async (req: Request, res: Response) => {
  const response = await fetch(`${RECALL_BASE}/bot/${req.params.id}/`, {
    headers: recallHeaders(),
  });
  const data = await response.json() as Record<string, unknown>;
  res.status(response.status).json(data);
});

router.delete("/bots/:id", async (req: Request, res: Response) => {
  const response = await fetch(`${RECALL_BASE}/bot/${req.params.id}/leave_call/`, {
    method: "POST",
    headers: recallHeaders(),
  });
  if (response.status === 204) {
    res.json({ ok: true });
    return;
  }
  const data = await response.json() as Record<string, unknown>;
  res.status(response.status).json(data);
});

export default router;
