// Entry point: `npm start`. Reads MONGODB_URI (and optionally PORT) from the
// environment, starts the API, and shuts down cleanly on Ctrl+C or a stop request.

import { readConfig } from "./config.js";
import { startServer } from "./startServer.js";

async function main() {
  const config = readConfig(process.env);
  const server = await startServer(config);
  console.log(`listening on http://${server.host}:${server.port}`);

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
