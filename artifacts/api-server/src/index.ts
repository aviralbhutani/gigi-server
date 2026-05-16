import { createServer } from "http";
import { WebSocketServer } from "ws";
import app from "./app";
import { logger } from "./lib/logger";
import { handleAudioBridge } from "./routes/audiobridge";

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

// WebSocket server — ElevenLabs audio bridge (no LiveKit/WebRTC in the browser)
const wss = new WebSocketServer({ server, path: "/audio-ws" });
wss.on("connection", (ws, req) => {
  logger.info({ ip: req.socket.remoteAddress }, "Audio bridge connection");
  handleAudioBridge(ws, req);
});

server.listen(port, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});
