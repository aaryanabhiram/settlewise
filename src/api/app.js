// Builds the Express application. It does not open a port or a database
// connection, so tests can start it wherever they like.

import express from "express";

import { createRouter } from "./routes.js";
import { handleUnknownRoute, handleError } from "./errorHandling.js";
import { isDatabaseConnected } from "../db/connection.js";

export const MAX_BODY_SIZE = "100kb";

// Data changes all the time, so no response may be reused by a cache.
function forbidCaching(req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
}

export function createApp() {
  const app = express();
  app.disable("x-powered-by"); // do not announce the framework in every response
  app.use(forbidCaching);

  app.get("/health", (req, res) => {
    const ready = isDatabaseConnected();
    res.status(ready ? 200 : 503).json({ status: ready ? "ok" : "unavailable" });
  });

  // Reads application/json bodies into req.body. "strict" (the default) only
  // accepts objects and arrays at the top level.
  app.use(express.json({ limit: MAX_BODY_SIZE }));
  app.use(createRouter());

  app.use(handleUnknownRoute);
  app.use(handleError);
  return app;
}
