// Builds the Express application. It does not open a port or a database
// connection, so tests can start it wherever they like.

import express from "express";

import { createAccountService } from "../accounts.js";
import { createLoginLimiter } from "../auth/loginLimiter.js";
import { createRequestLimiter } from "../ai/requestLimiter.js";
import { createSuggestionService } from "../ai/suggestions.js";
import { createRouter } from "./routes.js";
import { attachUser, createAuthRouter, requireLogin } from "./authRoutes.js";
import { requireSameOrigin } from "./sameOrigin.js";
import { handleUnknownRoute, handleError } from "./errorHandling.js";
import { isDatabaseConnected } from "../db/connection.js";

export const MAX_BODY_SIZE = "100kb";

// Data changes all the time, so no response may be reused by a cache.
function forbidCaching(req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
}

// `passwordCost`: how slow password hashing is (tests lower it; the default is for real use).
// `secureCookies`: mark the login cookie Secure, which makes browsers send it over HTTPS only
// (switch it on whenever the application is served over HTTPS).
// `limiter`: counts failed logins (tests pass one with their own clock).
// `aiClient`: the language model behind the suggestions (an Ollama client), or null for none.
// `suggestionLimiter`: limits how often one user may ask for suggestions.
export function createApp({
  passwordCost,
  secureCookies = false,
  limiter = createLoginLimiter(),
  aiClient = null,
  suggestionLimiter = createRequestLimiter(),
} = {}) {
  const accounts = createAccountService({ cost: passwordCost });
  const suggestions = createSuggestionService({ client: aiClient });

  const app = express();
  app.disable("x-powered-by"); // do not announce the framework in every response
  app.use(forbidCaching);

  app.get("/health", (req, res) => {
    const ready = isDatabaseConnected();
    res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "unavailable" });
  });

  app.use(requireSameOrigin);

  // Reads application/json bodies into req.body. "strict" (the default) only
  // accepts objects and arrays at the top level.
  app.use(express.json({ limit: MAX_BODY_SIZE }));

  app.use(attachUser); // who is asking (req.user), or null
  app.use(createAuthRouter({ accounts, limiter, secureCookies })); // open to everybody

  app.use(requireLogin); // everything below needs a login
  app.use(createRouter({ suggestions, suggestionLimiter }));

  app.use(handleUnknownRoute);
  app.use(handleError);
  return app;
}
