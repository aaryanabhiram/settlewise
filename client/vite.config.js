// Configuration for the development server, the build and the tests.

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// The client reuses the server's money and split rules (src/money.js, src/splits.js)
// so that there is one definition of them. They live one folder above this one.
const projectRoot = fileURLToPath(new URL("..", import.meta.url));

// Where the API runs during development. Set API_URL to use another address.
const apiUrl = process.env.API_URL ?? "http://127.0.0.1:3000";

// In development the browser talks to this server only; these paths are passed on to the
// API. That keeps everything on one origin, so the API needs no CORS settings.
const proxiedToApi = { target: apiUrl, changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  server: {
    // The address the docs give; without it the server may listen on the IPv6 address only.
    host: "127.0.0.1",
    port: 5173,
    fs: { allow: [projectRoot] },
    proxy: {
      "/groups": proxiedToApi,
      "/expenses": proxiedToApi,
      "/settlements": proxiedToApi,
      "/auth": proxiedToApi,
      "/health": proxiedToApi,
    },
  },
  test: {
    environment: "jsdom",
    include: ["test/**/*.test.{js,jsx}"],
    setupFiles: ["test/setup.js"],
  },
});
