import { Router, type IRouter, type Request, type Response } from "express";
import { registerConversation } from "../lib/sessions";

const router: IRouter = Router();

router.post("/session", (req: Request, res: Response) => {
  const { conversationId, botId } = req.body as {
    conversationId?: string;
    botId?: string;
  };

  if (!conversationId) {
    res.status(400).json({ error: "conversationId is required" });
    return;
  }

  const key = botId ?? "default";
  registerConversation(key, conversationId);
  req.log.info({ conversationId, botId: key }, "Conversation registered");
  res.json({ ok: true });
});

export default router;
