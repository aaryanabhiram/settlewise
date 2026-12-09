// Entry point: `npm start`. Reads the settings from the environment (see config.js), starts
// the API, and shuts down cleanly on Ctrl+C or a stop request.

import { createHostedClient } from "./ai/hostedClient.js";
import { createOllamaClient } from "./ai/ollamaClient.js";
import { readConfig } from "./config.js";
import { startServer } from "./startServer.js";

// The same client, but each failure is reported in the log (its message names the problem and
// never contains the key), so an outage at the model service can be seen. The caller still
// falls back to plain rules, so the person using the application notices nothing.
function reportingFailures(client) {
  return {
    model: client.model,
    async chatJson(question) {
      try {
        return await client.chatJson(question);
      } catch (error) {
        console.warn(`model unavailable, using plain rules: ${error.message}`);
        throw error;
      }
    },
  };
}

// The language model behind the suggestions, and a line that says which one (never the key).
function chooseModel(config) {
  if (config.aiBaseUrl !== null) {
    const client = createHostedClient({
      baseUrl: config.aiBaseUrl,
      apiKey: config.aiApiKey,
      model: config.aiModel,
      jsonMode: config.aiJsonMode,
      timeoutMs: config.aiTimeoutMs,
      maxTokens: config.aiMaxTokens,
      reasoningEffort: config.aiReasoningEffort,
    });
    return { client: reportingFailures(client), description: `suggestions: hosted model ${config.aiModel} at ${new URL(config.aiBaseUrl).host}` };
  }
  if (config.ollamaUrl !== null) {
    const client = createOllamaClient({ baseUrl: config.ollamaUrl, model: config.ollamaModel, timeoutMs: config.ollamaTimeoutMs });
    return { client: reportingFailures(client), description: `suggestions: model ${config.ollamaModel} at ${config.ollamaUrl}` };
  }
  return { client: null, description: "suggestions: plain rules (no model configured)" };
}

async function main() {
  const config = readConfig(process.env);
  const model = chooseModel(config);
  const server = await startServer({
    databaseUri: config.databaseUri,
    port: config.port,
    host: config.host,
    secureCookies: config.secureCookies,
    aiClient: model.client,
    trustProxy: config.trustProxy,
    clientDist: config.clientDist,
    logRequests: true,
    logAddresses: config.logAddresses,
  });
  console.log(`listening on http://${server.host}:${server.port}`);
  console.log(model.description);
  console.log(config.clientDist === null ? "web client: not served (API only)" : `web client: served from ${config.clientDist}`);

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
