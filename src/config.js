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

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = "127.0.0.1";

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

  return { databaseUri, port, host, secureCookies };
}
