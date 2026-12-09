# Deployment

How to run Settlewise on the internet as **one web service plus one database**:

```
browser ──HTTPS──▶ hosting platform's proxy ──▶ Node service (Express) ──TLS──▶ MongoDB Atlas
                                               │  serves the built web client and the API
                                               └──HTTPS──▶ hosted language model (optional)
```

The Node service serves both the built web client and the API from one address, so the browser never makes a cross-site request, the login cookie stays first-party and the API needs no CORS settings. The steps below use [Render](https://render.com) (web service), [MongoDB Atlas](https://www.mongodb.com/atlas) (database) and [Groq](https://groq.com) (hosted language model), all on their free plans. Other hosts work the same way: what matters is the settings in the next section. Free plans change; every figure below that depends on a provider says so and should be checked on the provider's own pages before relying on it.

## Settings

All settings are environment variables. Secrets (`MONGODB_URI`, `AI_API_KEY`) belong in the host's secret settings: never in a file in the repository, in the client's code or in a log.

| Variable | Value for a deployment |
|---|---|
| `MONGODB_URI` | Required. The Atlas connection string (`mongodb+srv://...`), with the database name and a strong password. |
| `HOST` | `0.0.0.0`, so the platform's proxy can reach the service. |
| `PORT` | Set by most platforms; the server listens on it. |
| `COOKIE_SECURE` | `true`. The login cookie is then `Secure` and the `Strict-Transport-Security` header is sent. Only for an address that is served over HTTPS. |
| `TRUST_PROXY` | The number of proxies between the internet and the service; `3` was measured on Render (see [the proxy](#the-proxy-and-the-callers-address)). Wrong in either direction is a mistake: the smoke test checks it. |
| `LOG_ADDRESSES` | `false` (the default). Set to `true` only for a short while, to find the right `TRUST_PROXY` (see below). |
| `CLIENT_DIST` | `client/dist`: the folder of the built client. The server refuses to start if it has no `index.html`. |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Optional, together: a hosted language model that speaks the OpenAI-style chat protocol (for example `https://api.groq.com/openai/v1` and `openai/gpt-oss-20b`; a hosting company's model names change, so look them up in its console). Without them plain rules answer. See [suggestions.md](suggestions.md). |
| `AI_JSON_MODE` | `json_object` (default) or `json_schema`. Use `json_schema` only for a model that supports it. |
| `AI_MAX_TOKENS`, `AI_REASONING_EFFORT` | For a reasoning model such as `openai/gpt-oss-20b`: `2000` and `low`. Without enough room the model's thinking uses up the answer and the service answers with an error (status 400 in JSON mode); the log then says `model unavailable`. |
| `AI_TIMEOUT_MS` | Optional, 1000 to 120000. Default 20000. |

`render.yaml` in the project root describes the web service for Render and lists these settings; the secrets are marked there as values to be entered in the dashboard.

Build and start commands (also what `render.yaml` uses):

```bash
npm ci --omit=dev && npm run install:client && npm run build     # build
npm start                                                         # start
```

`npm run install:client` installs the client's packages (including the build tool, which a production install would otherwise skip) and `npm run build` writes `client/dist`. The platform's health check should call `GET /health`: it answers `200` while the database is connected and `503` otherwise.

## Steps

### 1. The database (Atlas)

1. Create a free (M0) cluster in the region closest to the service. For a service in Singapore, Mumbai (`ap-south-1`) is a good choice where the free plan offers it.
2. Create a database user with a long random password (letters and digits only avoids having to escape the connection string) and read/write access to one database.
3. **Network access.** Atlas refuses connections from addresses it has not been told about. Render's free services share a set of outbound addresses for their region; they are listed in the Render dashboard under the service's *Connect* menu (*Outbound* tab). Add those addresses (each as a `/32`) to Atlas's *Network Access* list. If Atlas rejects them or they change, the fallback is `0.0.0.0/0` (anywhere): the connection is still TLS and still needs the user and password, but the password becomes the only barrier, so it must be long and random. Prefer the short list whenever the host offers one.
4. Copy the connection string (*Drivers*) and put the database name in it: `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/settlewise?retryWrites=true&w=majority`. This is `MONGODB_URI`.

The free plan stores 512 MB, allows 100 operations a second and 500 connections (the service opens at most 10), and **pauses a cluster that has had no connections for 30 days** (it can be resumed by hand). Leaving and deleting a group are written as separate atomic updates, not transactions (see [group-lifecycle.md](group-lifecycle.md)), so they need nothing a free cluster lacks.

### 2. The service (Render)

1. Create a *Web Service* from the repository (or from `render.yaml` with *Blueprints*), runtime Node, instance type *Free*, with the region nearest the database.
2. Enter the settings from the table. `MONGODB_URI` and `AI_API_KEY` are secret values.
3. Deploy. The log shows `listening on ...`, which model line (`suggestions: hosted model ... at api.groq.com`, never the key) and `web client: served from client/dist`. A misspelt or missing setting stops the server with a message that names the setting and never its value.

### 3. The hosted model (Groq)

Create an API key in the provider's console and enter it as `AI_API_KEY`. The free plan needs no card at the time of writing; check the provider's current limits and terms (including whether prompts may be used to train models) before using real group data. What is sent: for a category, the description; for a draft, the sentence, the names of the members who are still in the group and the name of the person writing (see [suggestions.md](suggestions.md)).

### 4. Check it from outside

```bash
npm run smoke -- https://YOUR-SERVICE.onrender.com --require-model
```

The first request may take a minute if the free service was asleep. The check makes a throwaway account (random address on example.com, random password, never printed), saves a group and an expense, reads the balances back, asks for both suggestions and deletes its group. Its steps:

1. `/health` answers ok (the database is connected);
2. the page is served with the security headers (and `Strict-Transport-Security` over HTTPS);
3. an account, a group and an expense are saved and read back;
4. a category and a draft are suggested, and with `--require-model` both must come from the model (`source: "model"`), not from the plain rules;
5. a request that names the service's own address as its origin is accepted and one that names another website is refused (this fails if the platform changes the `Host` header);
6. ten wrong logins, each claiming a different forwarded address, are still stopped by the login limit.

Exit status 0 means every step passed. A failed step names itself and the reason. The throwaway account stays in the database (there is no way to delete accounts).

### 5. Check that data persists

Register in the browser, create a group and an expense, then restart the service from the dashboard (or wait for the free service to sleep and wake) and log in again: the group is still there, because it lives in Atlas, not in the service.

## The proxy and the caller's address

Behind a proxy every connection comes from the proxy, so the server cannot see the real caller. Platforms pass it on in the `X-Forwarded-For` header, one address added by each proxy at the **end** of the header. The login limit and the suggestion limit are counted per caller address, so which address counts matters:

- `TRUST_PROXY=0` (the default): the connection's own address is used. Right for a server reached directly. Behind a proxy it makes every caller look the same, which counts them all together (safe, but one person's failed logins can lock others out).
- `TRUST_PROXY=1`: the entry that the one proxy added (the last one) is used; whatever a caller wrote before it is ignored. Right for exactly one proxy.
- On Render the measured answer was `3`: the last entry is Render's own internal proxy (a private `10.x` address), the one before it is one of Cloudflare's many edge addresses (which change from request to request), and the one before that is the caller. At `1` and `2` the logged address was never the caller's, and the login limit was sometimes dodged because the counts were split across many addresses.
- A number larger than the real number of proxies believes entries that a caller can forge, which lets them dodge the limits. The tests show this (`TRUST_PROXY=1` with no proxy believes a forged header), and the smoke test's last step catches it on a live address.

The same-origin check (see [accounts.md](accounts.md)) uses the `Host` header only and ignores `X-Forwarded-Host`, so it does not depend on this setting. The platform must pass the original `Host` header on; if it does not, browsers' logins are refused with `403`, and the smoke test's same-origin step reports it.

**Finding the right number.** The platform's documentation may not say how many proxies stand in front of the service, so check it on the live address:

1. Set `LOG_ADDRESSES=true` and `TRUST_PROXY=1` and redeploy. Each request-log line now ends with `from <address>`: the address the server works out for the caller (the one the limits use).
2. Open the application from a device whose public address you know (search for "what is my IP"; mobile data is easiest to tell apart from the platform's own addresses) and read the log line for that request.
3. If the logged address is yours, the count is right. If it is an address that belongs to the platform (the same for every visitor), the count is too low: try `2`, redeploy and look again. If you had to go higher than the real number of proxies the logged address would be one a caller can forge; the smoke test's last step catches that case, because it sends forged addresses and expects to be stopped anyway.
4. Set `LOG_ADDRESSES` back to `false` and redeploy: addresses are personal data and are not needed after this check.

Run the smoke test after changing the number.

## Security headers

Every response (pages, files, API answers, errors) carries:

- `Content-Security-Policy`: scripts, styles, images and connections only from the service's own address; no framing by other sites; no `<base>` changes; forms only back to the service. The client uses no outside fonts, scripts or styles and no inline code, so this costs nothing.
- `Strict-Transport-Security` (one year, only when `COOKIE_SECURE=true`): the browser keeps using HTTPS for the address.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, and a `Permissions-Policy` that switches off the camera, microphone and location.

HTTPS itself is provided by the platform's proxy; the service listens on plain HTTP inside the platform.

## Logs

One line per request: method, path, status and time (for example `POST /groups/ab12.../expenses 201 31ms`). Not written: query strings, bodies, headers, cookies, and successful `/health` checks. Addresses are not written either, except while `LOG_ADDRESSES=true` (see above). When the model cannot be used the log says `model unavailable, using plain rules:` and the reason (a status code or timeout, never the key or the text), and the person using the application notices nothing except that suggestions come from plain rules.

## Behaviour on a free plan

- **Cold starts.** A free service sleeps after about 15 minutes without requests and takes about a minute to wake. The first page load after a pause is slow; the application itself holds nothing that a restart loses except the in-memory limits below.
- **Restarts.** The platform may restart the service at any time. All data is in Atlas. Sessions are in Atlas too, so people stay logged in.
- **Memory.** Free instances have limited memory (check the current figure). The service idles at about 100 MB; password hashing is deliberately memory-hungry (64 MiB per hash, at most four at once), so a burst of simultaneous logins peaks at about 360 MB in local measurements. If the host is smaller, lowering the hashing cost reduces that; it is a constant in `src/auth/passwords.js`.
- **Model outages and limits.** A free model plan has request limits. When the model answers with an error, is slow or is unreachable, the plain rules answer instead (a timeout is 20 seconds unless `AI_TIMEOUT_MS` says otherwise). The model is held to the same checks as every answer, so a wrong answer is a wrong draft that a person reads, never a saved expense.

## Known limitations

- **In-memory limits.** The login limit and the suggestion limit live in the service's memory: a restart forgets them and several instances would not share them. One instance is assumed.
- **Not measured under load.** The service has been run locally against a real MongoDB server and a real model, and the deployed checks are the smoke test above; no load test has been done, and Atlas's free plan allows 100 operations a second.
- **Provider facts change.** Free-plan limits, regions, outbound addresses and model names are the providers' to change; this page records how they were used, not a promise.
- **No backups** are configured by this project; the free Atlas plan does not include them.
- **No account deletion, email verification or password reset** (see [accounts.md](accounts.md)); the smoke test's throwaway accounts therefore stay in the database.
- **One region, one instance, no staging copy.**
