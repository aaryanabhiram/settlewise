// Entry point: `npm start`. Reads MONGODB_URI (and optionally PORT) from the
// environment, starts the API, and shuts down cleanly on Ctrl+C or a stop request.

import { createOllamaClient } from "./ai/ollamaClient.js";
import { readConfig } from "./config.js";
import { startServer } from "./startServer.js";

async function main() {
  const config = readConfig(process.env);
  const aiClient =
    config.ollamaUrl === null
      ? null
      : createOllamaClient({ baseUrl: config.ollamaUrl, model: config.ollamaModel, timeoutMs: config.ollamaTimeoutMs });
  const server = await startServer({ ...config, aiClient });
  console.log(`listening on http://${server.host}:${server.port}`);
  console.log(aiClient === null ? "suggestions: plain rules (no OLLAMA_URL)" : `suggestions: model ${config.ollamaModel} at ${config.ollamaUrl}`);

  let stopping = false;
  async function shutDown(signal) {
    if (stopping) return;
    stopping = true;
    console.log(`${signal} received, shutting down`);
    await server.stop();
    process.exit(0);
  }
  process.on("SIGINT", () => shutDown("SIGINT"));
  process.on("SIGTERM", () => shutDown("SIGTERM"));
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
