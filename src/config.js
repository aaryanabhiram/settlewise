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
//   AI_BASE_URL  optional. The address of a hosted language-model service that speaks the
//                OpenAI-style chat protocol, up to and including its version part (for example
//                https://api.groq.com/openai/v1). Must be https (http only for this computer).
//                Cannot be combined with OLLAMA_URL.
//   AI_API_KEY   required with AI_BASE_URL. The service's secret key. It is only ever sent to
//                AI_BASE_URL as a bearer token; it is never logged, answered or put in an error.
//   AI_MODEL     required with AI_BASE_URL. The model's name at that service.
//   AI_JSON_MODE optional, "json_object" (default) or "json_schema". How the service is asked for
//                JSON: any JSON, or JSON that follows a schema (only some models support that).
//   AI_TIMEOUT_MS  optional, 1000 to 120000. How long to wait for the hosted model. Defaults to 20000.
//   AI_MAX_TOKENS  optional, 100 to 8000. The most the hosted model may write in one answer. Defaults
//                to 300. A "reasoning" model spends part of it on thinking, so it needs more
//                (for example 2000); too little cuts its answer off.
//   AI_REASONING_EFFORT  optional, "low", "medium" or "high". How much a reasoning model thinks.
//                Only sent when set: a model that does not know the setting may refuse it.
//   TRUST_PROXY  optional, a whole number from 0 to 5. How many proxies stand between the internet
//                and this server (0 = none, the default). The caller's address, which the
//                login and suggestion limits use, is then taken from the forwarding header that
//                many steps from the end, so a header the caller forges itself is ignored.
//   LOG_ADDRESSES optional, "true" or "false". Defaults to false. When true, each request-log line
//                also names the caller's address, so that TRUST_PROXY can be checked (see
//                docs/deployment.md). Switch it off again afterwards: addresses are personal data.
//   CLIENT_DIST  optional. The folder with the built web client (client/dist). When set, the server
//                serves it, so the whole application is one address; it must contain index.html.

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_OLLAMA_MODEL = "qwen2.5:3b";
const DEFAULT_TIMEOUT_MS = 20000;
const MAX_TRUSTED_PROXIES = 5;
const JSON_MODES = ["json_object", "json_schema"];
const REASONING_EFFORTS = ["low", "medium", "high"];
const DEFAULT_MAX_TOKENS = 300;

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
  if (!/^[A-Za-z0-9.:\-[\]]+$/.test(host)) {
    throw new Error("HOST must be an IP address or a host name (letters, digits, dots, dashes and colons only)");
  }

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

  const ollamaTimeoutMs = readTimeout(env, "OLLAMA_TIMEOUT_MS");
  const hosted = readHostedModel(env);
  if (hosted.aiBaseUrl !== null && ollamaUrl !== null) {
    throw new Error("OLLAMA_URL and AI_BASE_URL cannot both be set: choose one language model");
  }

  let trustProxy = 0;
  if (env.TRUST_PROXY !== undefined && env.TRUST_PROXY !== "") {
    const valid = /^[0-9]$/.test(env.TRUST_PROXY) && Number(env.TRUST_PROXY) <= MAX_TRUSTED_PROXIES;
    if (!valid) {
      throw new Error(`TRUST_PROXY must be a whole number from 0 to ${MAX_TRUSTED_PROXIES}`);
    }
    trustProxy = Number(env.TRUST_PROXY);
  }

  let logAddresses = false;
  if (env.LOG_ADDRESSES !== undefined && env.LOG_ADDRESSES !== "") {
    if (env.LOG_ADDRESSES !== "true" && env.LOG_ADDRESSES !== "false") {
      throw new Error("LOG_ADDRESSES must be true or false");
    }
    logAddresses = env.LOG_ADDRESSES === "true";
  }

  const clientDist = typeof env.CLIENT_DIST === "string" && env.CLIENT_DIST.trim() !== "" ? env.CLIENT_DIST.trim() : null;

  return { databaseUri, port, host, secureCookies, ollamaUrl, ollamaModel, ollamaTimeoutMs, ...hosted, trustProxy, logAddresses, clientDist };
}

// A timeout setting in milliseconds from 1000 to 120000 (20000 when not given).
function readTimeout(env, name) {
  const text = env[name];
  if (text === undefined || text === "") {
    return DEFAULT_TIMEOUT_MS;
  }
  const valid = /^[0-9]{4,6}$/.test(text) && Number(text) >= 1000 && Number(text) <= 120000;
  if (!valid) {
    throw new Error(`${name} must be a whole number of milliseconds from 1000 to 120000`);
  }
  return Number(text);
}

function isThisComputer(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

// The settings of a hosted model. All of them are absent (null) when AI_BASE_URL is not set.
// Messages name the setting, never its value: the key must not end up in a log.
function readHostedModel(env) {
  const none = {
    aiBaseUrl: null,
    aiApiKey: null,
    aiModel: null,
    aiJsonMode: "json_object",
    aiTimeoutMs: DEFAULT_TIMEOUT_MS,
    aiMaxTokens: DEFAULT_MAX_TOKENS,
    aiReasoningEffort: null,
  };
  const text = (name) => (typeof env[name] === "string" ? env[name].trim() : "");
  if (text("AI_BASE_URL") === "") {
    return none;
  }

  let parsed;
  try {
    parsed = new URL(text("AI_BASE_URL"));
  } catch {
    throw new Error("AI_BASE_URL must be an address such as https://api.groq.com/openai/v1");
  }
  const safe = parsed.protocol === "https:" || (parsed.protocol === "http:" && isThisComputer(parsed.hostname));
  if (!safe || parsed.username !== "" || parsed.password !== "" || parsed.search !== "" || parsed.hash !== "") {
    throw new Error("AI_BASE_URL must be an https address (http only for this computer) without credentials, query or fragment");
  }
  if (text("AI_API_KEY") === "") {
    throw new Error("AI_API_KEY must be set when AI_BASE_URL is set");
  }
  if (text("AI_MODEL") === "") {
    throw new Error("AI_MODEL must be set when AI_BASE_URL is set");
  }
  const jsonMode = text("AI_JSON_MODE") === "" ? "json_object" : text("AI_JSON_MODE");
  if (!JSON_MODES.includes(jsonMode)) {
    throw new Error("AI_JSON_MODE must be json_object or json_schema");
  }

  let maxTokens = DEFAULT_MAX_TOKENS;
  if (text("AI_MAX_TOKENS") !== "") {
    const valid = /^[0-9]{3,4}$/.test(text("AI_MAX_TOKENS")) && Number(text("AI_MAX_TOKENS")) >= 100 && Number(text("AI_MAX_TOKENS")) <= 8000;
    if (!valid) {
      throw new Error("AI_MAX_TOKENS must be a whole number from 100 to 8000");
    }
    maxTokens = Number(text("AI_MAX_TOKENS"));
  }
  let reasoningEffort = null;
  if (text("AI_REASONING_EFFORT") !== "") {
    if (!REASONING_EFFORTS.includes(text("AI_REASONING_EFFORT"))) {
      throw new Error("AI_REASONING_EFFORT must be low, medium or high");
    }
    reasoningEffort = text("AI_REASONING_EFFORT");
  }

  return {
    aiBaseUrl: parsed.href.replace(/\/+$/, ""),
    aiApiKey: text("AI_API_KEY"),
    aiModel: text("AI_MODEL"),
    aiJsonMode: jsonMode,
    aiTimeoutMs: readTimeout(env, "AI_TIMEOUT_MS"),
    aiMaxTokens: maxTokens,
    aiReasoningEffort: reasoningEffort,
  };
}
