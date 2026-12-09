// Command line for the smoke test:
//   node scripts/smoke.js https://your-app.onrender.com
//   node scripts/smoke.js https://your-app.onrender.com --require-model
// --require-model makes a suggestion answered by plain rules count as a failure, which is how
// to check that the language model is really being used. Exit status 0 = every step passed.

import { runSmokeTest } from "./smokeTest.js";

const args = process.argv.slice(2);
const address = args.find((arg) => !arg.startsWith("--"));
const requireModel = args.includes("--require-model");

if (address === undefined) {
  console.error("usage: node scripts/smoke.js <address> [--require-model]");
  process.exit(2);
}

// A free host may be asleep: the first request can take a minute while it wakes up.
console.log(`checking ${address}${requireModel ? " (the language model is required)" : ""}`);
const result = await runSmokeTest({ baseUrl: address, requireModel, log: console.log });
console.log(result.passed ? "all steps passed" : "the check failed");
process.exit(result.passed ? 0 : 1);
