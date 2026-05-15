import { Router, type IRouter, type Request, type Response } from "express";

const router: IRouter = Router();

router.post("/webhook", (req: Request, res: Response) => {
  req.log.info({ body: req.body }, "Recall.ai webhook received");
  res.json({ received: true });
});

export default router;
