// Talking to an Ollama server (https://ollama.com), which runs a language model on a computer you
// control. Only this file knows Ollama's address format; the rest of the application sees one
// function, `chatJson`, that asks a question and returns a JSON object.
//
// Anything that goes wrong (the server is not running, it is too slow, it answers with an error
// or with something that is not JSON) is one kind of failure, AiUnavailableError, so that callers
// have one thing to catch and then do without the model.
//
// Ollama's chat endpoint: POST {baseUrl}/api/chat with { model, messages, stream: false,
// format: <JSON schema>, options }. With `format` set, the model is held to that schema; the
// answer is still checked by the caller, because a small model can still be wrong inside the schema.

export class AiUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = "AiUnavailableError";
  }
}

export const DEFAULT_TIMEOUT_MS = 20000;
const MAX_ANSWER_TOKENS = 300; // the answers here are a few words; a runaway model is cut off

// `fetchImpl` is for tests; it defaults to Node's fetch.
export function createOllamaClient({ baseUrl, model, timeoutMs = DEFAULT_TIMEOUT_MS, fetchImpl = globalThis.fetch }) {
  const chatUrl = `${baseUrl.replace(/\/+$/, "")}/api/chat`;

  // Asks `user` (with `system` as the instructions) and returns the JSON object the model answered.
  async function chatJson({ system, user, schema }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(chatUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          model,
          stream: false,
          format: schema,
          options: { temperature: 0, num_predict: MAX_ANSWER_TOKENS },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      });
      if (!response.ok) {
        throw new AiUnavailableError(`the model server answered with status ${response.status}`);
      }
      const answer = await response.json();
      const content = answer?.message?.content;
      if (typeof content !== "string") {
        throw new AiUnavailableError("the model server's answer has no message");
      }
      return JSON.parse(content);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        throw error;
      }
      if (error.name === "AbortError") {
        throw new AiUnavailableError(`the model did not answer within ${timeoutMs} ms`);
      }
      // a network failure, an answer that is not JSON, ...
      throw new AiUnavailableError(`the model could not be used: ${error.message}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return { model, chatJson };
}
