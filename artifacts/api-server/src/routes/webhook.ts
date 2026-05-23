import { Router, type IRouter, type Request, type Response } from "express";
import { trackBot, getAllBotIds } from "../lib/activeBots";

const router: IRouter = Router();

router.post("/webhook", (req: Request, res: Response) => {
  req.log.info({ body: req.body }, "Recall.ai webhook received");

  const data = req.body as {
    event?: string;
    data?: { bot?: { id?: string } };
  };
  const event = data?.event ?? "";
  const botId = data?.data?.bot?.id;

  if (botId && !getAllBotIds().includes(botId)) {
    trackBot(botId);
    console.log(`[WEBHOOK] auto-tracked botId=${botId} from event=${event}`);
  }

  console.log(`[WEBHOOK] event=${event} botId=${botId ?? "none"} — GiGi drives all actions via /tool-call`);

  res.json({ received: true });
});

export default router;
