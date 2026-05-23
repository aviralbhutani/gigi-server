import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import router from "./routes";
import { webhookRouter } from "./routes/index";
import launchRouter from "./routes/launch";
import sessionRouter from "./routes/session";
import botsRouter from "./routes/bots";
import sendBotRouter from "./routes/sendBot";
import toolCallRouter from "./routes/toolCall";
import browserRouter from "./routes/browser";
import gigiRouter from "./routes/gigi";
import { logger } from "./lib/logger";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(express.static(join(__dirname, "../public")));

app.use(webhookRouter);
app.use(launchRouter);
app.use(sessionRouter);
app.use(botsRouter);
app.use(sendBotRouter);
app.use(toolCallRouter);
app.use(browserRouter);
app.use(gigiRouter);

app.use("/api", router);

export default app;
