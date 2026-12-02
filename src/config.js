// Settings that come from the environment when the server starts.
//
//   MONGODB_URI  required. The MongoDB connection string.
//   PORT         optional, 1 to 65535. Defaults to 3000.
//   HOST         optional. The network address to listen on. Defaults to 127.0.0.1,
//                which only accepts connections from this computer. Listening on every
//                interface (HOST=0.0.0.0) has to be a deliberate choice: logins work, but
//                the traffic is only protected if it travels over HTTPS (see COOKIE_SECURE).
//   COOKIE_SECURE  optional, "true" or "false". Defaults to false. Set it to true when the
//                application is served over HTTPS: the login cookie is then marked Secure,
//                so browsers never send it over plain HTTP.
//   OLLAMA_URL   optional. The address of an Ollama server (for example http://127.0.0.1:11434)
//                that runs the language model behind the suggestions. Without it the application
//                works the same, and suggestions come from plain rules instead of a model.
//   OLLAMA_MODEL optional. The model to ask. Defaults to qwen2.5:3b.
//   OLLAMA_TIMEOUT_MS  optional, 1000 to 120000. How long to wait for the model. Defaults to 20000.

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_OLLAMA_MODEL = "qwen2.5:3b";
const DEFAULT_OLLAMA_TIMEOUT_MS = 20000;

export function readConfig(env) {
  const databaseUri = typeof env.MONGODB_URI === "string" ? env.MONGODB_URI.trim() : "";
  if (databaseUri === "") {
    throw new Error("MONGODB_URI must be set to a MongoDB connection string");
  }

  let port = DEFAULT_PORT;
  if (env.PORT !== undefined && env.PORT !== "") {
    const valid = /^[0-9]{1,5}$/.test(env.PORT) && Number(env.PORT) >= 1 && Number(env.PORT) <= 65535;
    if (!valid) {
      throw new Error("PORT must be a whole number from 1 to 65535");
    }
    port = Number(env.PORT);
  }

  const host = typeof env.HOST === "string" && env.HOST.trim() !== "" ? env.HOST.trim() : DEFAULT_HOST;

  let secureCookies = false;
  if (env.COOKIE_SECURE !== undefined && env.COOKIE_SECURE !== "") {
    if (env.COOKIE_SECURE !== "true" && env.COOKIE_SECURE !== "false") {
      throw new Error("COOKIE_SECURE must be true or false");
    }
    secureCookies = env.COOKIE_SECURE === "true";
  }

  let ollamaUrl = null;
  if (typeof env.OLLAMA_URL === "string" && env.OLLAMA_URL.trim() !== "") {
    try {
      const parsed = new URL(env.OLLAMA_URL.trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("not http");
      }
      ollamaUrl = parsed.origin;
    } catch {
      throw new Error("OLLAMA_URL must be an http or https address, for example http://127.0.0.1:11434");
    }
  }

  const ollamaModel =
    typeof env.OLLAMA_MODEL === "string" && env.OLLAMA_MODEL.trim() !== "" ? env.OLLAMA_MODEL.trim() : DEFAULT_OLLAMA_MODEL;

  let ollamaTimeoutMs = DEFAULT_OLLAMA_TIMEOUT_MS;
  if (env.OLLAMA_TIMEOUT_MS !== undefined && env.OLLAMA_TIMEOUT_MS !== "") {
    const valid = /^[0-9]{4,6}$/.test(env.OLLAMA_TIMEOUT_MS) && Number(env.OLLAMA_TIMEOUT_MS) >= 1000 && Number(env.OLLAMA_TIMEOUT_MS) <= 120000;
    if (!valid) {
      throw new Error("OLLAMA_TIMEOUT_MS must be a whole number of milliseconds from 1000 to 120000");
    }
    ollamaTimeoutMs = Number(env.OLLAMA_TIMEOUT_MS);
  }

  return { databaseUri, port, host, secureCookies, ollamaUrl, ollamaModel, ollamaTimeoutMs };
}
