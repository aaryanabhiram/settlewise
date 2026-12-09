// Connects to the database and starts listening. Returns where it is listening
// and a function that shuts everything down again. Tests use this directly;
// server.js adds the reading of the environment and the shutdown signals.

import { createApp } from "./api/app.js";
import { createRequestLog } from "./api/requestLog.js";
import { connectToDatabase, disconnectFromDatabase } from "./db/connection.js";
import { ensureIndexes } from "./db/indexes.js";

// `port` 0 asks the operating system for any free port. `host` is the address to
// listen on; the default accepts connections from this computer only. `secureCookies`,
// `passwordCost`, `aiClient`, `trustProxy` and `clientDist` are passed on to the application (see
// api/app.js). `logRequests` writes one line per request to the console (see api/requestLog.js),
// `logAddresses` adds the caller's address to each line.
export async function startServer({
  databaseUri,
  port,
  host = "127.0.0.1",
  secureCookies = false,
  passwordCost,
  aiClient = null,
  trustProxy = 0,
  clientDist = null,
  logRequests = false,
  logAddresses = false,
}) {
  await connectToDatabase(databaseUri);

  let httpServer;
  try {
    await ensureIndexes(); // the unique email index is a rule: it must exist before any request
    httpServer = await new Promise((resolve, reject) => {
      // Express 5 calls this function either when it is listening (no argument)
      // or, if it could not listen (for example the port is taken), with the error.
      const listening = createApp({
        secureCookies,
        passwordCost,
        aiClient,
        trustProxy,
        clientDist,
        requestLog: logRequests ? createRequestLog(console.log, { includeAddress: logAddresses }) : null,
      }).listen(port, host, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve(listening);
        }
      });
    });
  } catch (error) {
    await disconnectFromDatabase(); // do not leave the connection open if the port is taken (or the indexes failed)
    throw error;
  }

  // close() stops accepting connections and, in Node 19 and later, also closes
  // idle keep-alive connections, so it does not wait for clients that are doing nothing.
  async function stop() {
    await new Promise((resolve, reject) => {
      httpServer.close((error) => (error ? reject(error) : resolve()));
    });
    await disconnectFromDatabase();
  }

  return { host, port: httpServer.address().port, stop };
}
