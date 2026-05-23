import { Router, type IRouter, type Request, type Response } from "express";
import { trackBot, getAllBotIds } from "../lib/activeBots";

const router: IRouter = Router();

router.post("/webhook", (req: Request, res: Response) => {
  req.log.info({ body: req.body }, "Recall.ai webhook received");

  // Track the bot ID from any Recall event so activeBots is always up-to-date,
  // even if /send-bot was called by another system or the store was lost on restart.
  const data = req.body as {
    event?: string;
    data?: { bot?: { id?: string } };
  };
  const botId = data?.data?.bot?.id;
  if (botId && !getAllBotIds().includes(botId)) {
    trackBot(botId);
    console.log(`[WEBHOOK] auto-tracked botId=${botId} from event=${data.event}`);
  }

  res.json({ received: true });
});

export default router;
