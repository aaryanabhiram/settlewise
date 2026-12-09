// Serving the built web client (the files in client/dist) from the same address as the API.
// One address means the browser never makes a cross-site request, so the API needs no CORS
// settings and the login cookie stays first-party.
//
// The client uses addresses after "#" for its screens, so the server needs no catch-all route:
// "/" gives index.html and "/assets/..." gives the built files.
//
// Caching: the files in /assets have a fingerprint in their name, so a changed file has a new
// name and the old one may be kept for a year. index.html must always be fetched again, because
// it names the current fingerprinted files.

import { existsSync } from "node:fs";
import path from "node:path";

import express from "express";

const ONE_YEAR_IN_SECONDS = 31536000;

function setCacheHeader(res, filePath) {
  const inAssetsFolder = filePath.split(path.sep).includes("assets");
  res.set("Cache-Control", inAssetsFolder ? `public, max-age=${ONE_YEAR_IN_SECONDS}, immutable` : "no-cache");
}

// Throws at start-up if the folder has no index.html (a missing build is a mistake to hear
// about at once, not when the first visitor arrives).
export function createStaticFiles(distFolder) {
  const folder = path.resolve(distFolder);
  if (!existsSync(path.join(folder, "index.html"))) {
    throw new Error(`CLIENT_DIST ${distFolder} has no index.html: build the client first`);
  }
  return express.static(folder, { index: "index.html", setHeaders: setCacheHeader });
}
