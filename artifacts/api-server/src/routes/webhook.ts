import { Router, type IRouter, type Request, type Response } from "express";
import { trackBot, getAllBotIds } from "../lib/activeBots";
import { startScheduler, stopScheduler } from "../lib/scheduler";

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

  if (event === "bot.call_started" || event === "bot.in_waiting_room") {
    console.log(`[WEBHOOK] ${event} — starting GiGi scheduler`);
    startScheduler({ intervalMs: 30000, autoClick: false, narrate: false });
  }

  if (event === "bot.call_ended" || event === "bot.done") {
    console.log(`[WEBHOOK] ${event} — stopping GiGi scheduler`);
    stopScheduler();
  }

  res.json({ received: true });
});

export default router;
