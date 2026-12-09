// Talking to a hosted language-model service that speaks the OpenAI-style chat protocol (Groq,
// OpenAI, OpenRouter and many others do). Like ollamaClient.js it offers one function,
// `chatJson`, and every failure is an AiUnavailableError, so the suggestion service can fall
// back to plain rules whichever kind of model is behind it.
//
// The request: POST {baseUrl}/chat/completions with the secret key as a bearer token and
// { model, messages, temperature, max_tokens, response_format }. The answer's text is in
// choices[0].message.content.
//
// `jsonMode` says how the model is held to JSON:
//   "json_object"  the service guarantees (as far as it can) that the answer is a JSON object;
//                  the fields come from the instructions in the prompt.
//   "json_schema"  the service holds the answer to our schema (only some models support it).
// Either way the caller checks every field, because a model can be wrong inside valid JSON.
//
// `maxTokens` caps the length of the answer. A "reasoning" model thinks before it answers and the
// thinking counts against the cap: too small a cap cuts the answer off before the JSON is complete
// (a service in JSON mode then answers with an error status). `reasoningEffort` ("low", "medium"
// or "high"), when given, asks such a model to think less or more; models that do not know the
// setting may refuse it, so it is sent only when it is set.
//
// The key is secret: it goes into the Authorization header and nowhere else. Error messages
// carry the status code only, never the response body (a service may echo parts of a request).

import { AiUnavailableError, DEFAULT_TIMEOUT_MS } from "./ollamaClient.js";

const MAX_ANSWER_TOKENS = 300;

function responseFormat(jsonMode, schema) {
  if (jsonMode === "json_schema") {
    return { type: "json_schema", json_schema: { name: "answer", schema } };
  }
  return { type: "json_object" };
}

// `fetchImpl` is for tests; it defaults to Node's fetch.
export function createHostedClient({
  baseUrl,
  apiKey,
  model,
  jsonMode = "json_object",
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxTokens = MAX_ANSWER_TOKENS,
  reasoningEffort = null,
  fetchImpl = globalThis.fetch,
}) {
  const chatUrl = `${baseUrl.replace(/\/+$/, "")}/chat/completions`;

  async function chatJson({ system, user, schema }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(chatUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        signal: controller.signal,
        redirect: "error", // a redirect would send the key on to another address
        body: JSON.stringify({
          model,
          temperature: 0,
          max_tokens: maxTokens,
          ...(reasoningEffort === null ? {} : { reasoning_effort: reasoningEffort }),
          response_format: responseFormat(jsonMode, schema),
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      });
      if (!response.ok) {
        throw new AiUnavailableError(`the model service answered with status ${response.status}`);
      }
      const answer = await response.json();
      const content = answer?.choices?.[0]?.message?.content;
      if (typeof content !== "string") {
        throw new AiUnavailableError("the model service's answer has no message");
      }
      return JSON.parse(content);
    } catch (error) {
      if (error instanceof AiUnavailableError) {
        throw error;
      }
      if (error.name === "AbortError") {
        throw new AiUnavailableError(`the model did not answer within ${timeoutMs} ms`);
      }
      throw new AiUnavailableError(`the model could not be used: ${error.name}`);
    } finally {
      clearTimeout(timer);
    }
  }

  return { model, chatJson };
}
