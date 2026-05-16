import { createServer } from "http";
import { WebSocketServer } from "ws";
import app from "./app";
import { logger } from "./lib/logger";
import { handleBrowserMic, handleRecallAudioOut } from "./routes/audiobridge";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const server = createServer(app);

// /audio-ws — gigi.html mic audio → ElevenLabs
const wssMic = new WebSocketServer({ server, path: "/audio-ws" });
wssMic.on("connection", (ws, req) => {
  logger.info({ ip: req.socket.remoteAddress }, "Browser mic WebSocket connected");
  handleBrowserMic(ws, req);
});

// /audio-out — Recall.ai connects here to receive ElevenLabs TTS audio
const wssOut = new WebSocketServer({ server, path: "/audio-out" });
wssOut.on("connection", (ws, req) => {
  logger.info({ ip: req.socket.remoteAddress }, "Recall.ai audio-out WebSocket connected");
  handleRecallAudioOut(ws, req);
});

server.listen(port, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});
