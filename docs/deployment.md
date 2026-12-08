# Deployment

How to host the Second Brain Capture API and build the extensions that talk
to it. Every command here is a script in the root `package.json`.

> **Status:** not deployed yet. No hosting account, service or domain has
> been created for this project. Choosing a paid plan is your decision.

Contents:

1. [What you are deploying](#1-what-you-are-deploying)
2. [Choosing a host](#2-choosing-a-host)
3. [Deploy to Render](#3-deploy-to-render)
4. [Environment variables](#4-environment-variables)
5. [Check the deployment](#5-check-the-deployment)
6. [Build and package the extensions](#6-build-and-package-the-extensions)
7. [Updating the backend](#7-updating-the-backend)
8. [Updating the extension](#8-updating-the-extension)
9. [Rolling back](#9-rolling-back)
10. [Troubleshooting](#10-troubleshooting)
11. [Common Notion errors](#11-common-notion-errors)
12. [Deploying elsewhere](#12-deploying-elsewhere)

---

## 1. What you are deploying

**One backend serves one Notion database.** `NOTION_TOKEN` and
`NOTION_DATABASE_ID` are environment variables of the backend, and every
request that presents the correct `API_TOKEN` writes to that one database.
There are no user accounts. Everyone who should save to *their own* Notion
needs *their own* backend; see the README, "Who can use Second Brain
Capture".

The API is a single stateless Node.js process:

- **No storage:** no database, Redis or disk. Saved pages live only in
  Notion; the API keeps nothing between requests.
- **Endpoints:** `GET /health` (public) and `/api/*` (needs the
  `x-api-token` header). See the README, "Backend API".
- **Resources:** idles at roughly 60–80 MB of memory; any 256–512 MB
  instance is plenty. Each save makes two or three Notion requests.
- **Outbound requests:** only `https://api.notion.com` and
  `https://www.youtube.com/oembed`. Nothing else, and never a URL taken from
  a request.
- **Logs:** a start-up line, shutdown lines, and the stack trace of
  unexpected errors. Request bodies, tokens and Notion content are never
  logged. Your host may keep its own access logs (method, path, status,
  client IP); `/api/youtube/oembed` requests include a YouTube video URL in
  the query string.

**Run exactly one instance.** The rate limiter (120 `/api` requests per
minute per client IP) keeps its counters in memory, so with N instances a
client could make N × 120 requests. One instance is all a personal API
needs. Add a shared store such as Redis only if you ever genuinely need
several instances.

## 2. Choosing a host

Requirements: Node.js 20 or later (tested on 24), HTTPS, environment
variables for secrets, a health-check path, automatic restarts, a single
instance, and no disk or database.

**Recommendation: [Render](https://render.com) web service, native Node
runtime.**

- **Fits as-is:** builds from the Git repository with `npm`; no Docker or
  extra configuration.
- **HTTPS:** automatic on `https://<name>.onrender.com`, and on a custom
  domain if you add one.
- **Operations:** secrets as environment variables, a health check on
  `/health` (used for zero-downtime deploys), restarts on crashes, deploy
  history with rollback, and one instance by default.
- **Proxy topology:** one load balancer in front of the app, so
  `TRUST_PROXY=1`. Verify it after deploying (section 5).

**Free or paid:**

| Plan (Blueprint ID) | Cost | Behaviour |
| --- | --- | --- |
| Free (`free`) | $0 | Sleeps after 15 minutes without requests and takes about a minute to wake. The first popup after a pause shows **Backend ● Unreachable**; press **Retry** after a minute. Fine for trying it out; tedious for daily use |
| Starter (`0.5c-512mb`) | About $7/month: check [render.com/pricing](https://render.com/pricing) | Always on. Recommended for daily use |

The extension's status check times out after 5 seconds, so it does not wait
for a sleeping free instance. This project does not add a keep-alive ping:
it would only hide the free tier's limits.

**Alternatives considered:**

| Host | Why not the first choice |
| --- | --- |
| Fly.io | Good and cheap (about $2/month for the smallest always-on machine), but no free plan, and deploying means a Dockerfile, which this project does not otherwise need |
| Railway | Works the same way; $5/month minimum, usage-based on top |
| Google Cloud Run | Generous free tier and fast cold starts, but needs a Google Cloud project with billing, and `TRUST_PROXY` must be worked out for Google's front end |
| A VPS | Works, but you maintain TLS, restarts, updates and a reverse proxy yourself |

Prices change: check each provider's pricing page before you decide.

## 3. Deploy to Render

You need a Render account connected to the GitHub repository, and the three
secrets from section 4.

### Option A: Blueprint (`render.yaml`)

The repository's `render.yaml` describes the service. Read it first: it uses
the **free** plan, the **Oregon** region (close to Notion's API) and **manual
deploys**.

1. In the Render Dashboard: **New → Blueprint**, then choose this repository.
2. Render shows the `second-brain-capture-api` service. If you want the
   always-on plan, edit `plan` in `render.yaml` to `0.5c-512mb` first, or
   change the instance type after creation.
3. Enter `API_TOKEN`, `NOTION_TOKEN` and `NOTION_DATABASE_ID` when asked.
4. Apply. The first deploy starts. When it shows **Live**, continue with
   section 5.

### Option B: by hand in the Dashboard

**New → Web Service** → this repository, then:

| Setting | Value |
| --- | --- |
| Language / Runtime | Node |
| Branch | `main` |
| Region | A US region (Oregon or Virginia), closest to Notion's API. Cannot be changed after creation |
| Root Directory | *(empty: the repository root)* |
| Build Command | `npm ci --include=dev && npm run build:backend` |
| Start Command | `npm run start:backend` |
| Instance Type | Free, or Starter for always-on |
| Instances | 1 (the default). The rate limiter counts in memory, per instance |
| Health Check Path | `/health` (under **Advanced**). The grey `/healthz` shown there is only placeholder text: type `/health` |
| Auto-Deploy | "On Commit" redeploys on every push to `main`; Off if you want to decide when the live API changes |

Under **Environment**, add the variables from section 4, including
`NODE_VERSION=24` and `TRUST_PROXY=1`. Then **Create Web Service**.

Why these commands:
- **`npm ci --include=dev`:** the build uses esbuild, a development
  dependency. The flag installs it even if `NODE_ENV=production` is set.
- **`npm run build:backend`:** bundles `backend/dist/server.js`, including
  the shared workspace.
- **`npm run start:backend`:** runs `node backend/dist/server.js`. Render
  provides `PORT`; the server reads it.

### Custom domain (optional)

The `onrender.com` address already has HTTPS. To use your own domain, add it
under the service's **Settings → Custom Domains** and create the DNS record
Render shows. Render issues the certificate. Then rebuild the extension with
the new URL (section 6).

If you put a CDN or another proxy (for example Cloudflare's orange-cloud
proxy) in front, increase `TRUST_PROXY` by one for each proxy and check again
(section 5).

## 4. Environment variables

Set these in the host's environment settings, never in Git, the README, an
issue or a screenshot. On Render: the service's **Environment** page.
Changing one redeploys the service.

| Variable | Required | Value |
| --- | --- | --- |
| `API_TOKEN` | Yes | A new random value for this deployment: `openssl rand -hex 32`. Not your development token. The backend refuses to start with the example value from `.env.example` |
| `NOTION_TOKEN` | Yes | API token of your Notion internal connection (README, step 2) |
| `NOTION_DATABASE_ID` | Yes | ID or full URL of **your copy** of the Content Library database (README, step 4) |
| `NOTION_DATA_SOURCE_ID` | Rarely | Only if the database has several data sources; `/api/notion/schema` lists them |
| `TRUST_PROXY` | Yes, on a host | Number of reverse proxies in front of the API: `1` on Render. See below |
| `NODE_VERSION` | Render only | `24` |
| `PORT` | No | Provided by the host |
| `CORS_ORIGINS` | No | Leave unset. Only for a web page (not the extension) that must call the API |

No secret is ever needed at build time, and the extension never contains
one. Users enter `API_TOKEN` in the extension's Settings.

### `TRUST_PROXY`

Rate limiting counts requests per client IP address. Behind a host's load
balancer every request arrives from the balancer, which passes the real
address in the `X-Forwarded-For` header. `TRUST_PROXY` says how many entries
of that header to trust: **exactly the number of proxies in front of the
API.** Never `true`.

| Setting | Effect |
| --- | --- |
| Correct (`1` on Render) | Each client is limited separately; forged headers are ignored |
| Too high | A client can send its own `X-Forwarded-For` and pick a new address for every request, **bypassing the limit** |
| Too low (unset behind a proxy) | All clients share one allowance as "the proxy"; the log shows `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` once. Safe, but limits everyone together |

This behaviour was reproduced locally with a stand-in load balancer: with
the correct value, 125 requests carrying forged addresses were limited after
120; with one too many, none were.

## 5. Check the deployment

Replace `API` with your backend's URL. Keep the token in an environment
variable, not in your shell history:

```bash
API=https://second-brain-capture-api.onrender.com   # your URL
read -rs API_TOKEN && export API_TOKEN               # paste the token, press Enter
```

**Health (no token needed), expect `200` and `{"ok":true,…}`:**

```bash
curl -s -w ' %{http_code}\n' "$API/health"
```

**Authentication, expect `401`, then `200`:**

```bash
curl -s -o /dev/null -w '%{http_code}\n' "$API/api/ping"
curl -s -w ' %{http_code}\n' -H "x-api-token: $API_TOKEN" "$API/api/ping"
```

**Notion (read-only), expect `true` (all eight properties present with
usable types):**

```bash
curl -s -H "x-api-token: $API_TOKEN" "$API/api/notion/schema" \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const r=JSON.parse(s);console.log(r.ok?r.schema.contract.valid:r.error)})'
```

`false` or an error object: see section 11. The full response lists every
property with its options and status.

<a id="check-trust_proxy"></a>**Check `TRUST_PROXY`.** Send 125 requests,
each with a different forged address. Expect some `429`s near the end; `401`s
are expected, because the limit applies before the token check:

```bash
for i in $(seq 1 125); do
  curl -s -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: 198.51.100.$i" "$API/api/ping"
done | sort | uniq -c
```

If no `429` appears, `TRUST_PROXY` is too high: lower it and repeat. This
uses up your own allowance for a minute.

**HTTPS only:** `curl -sI "http://${API#https://}/health" | head -n 1` should
show a redirect to `https://` or fail; it must not answer `200` over plain
HTTP. The extension never sends the token
over plain `http://` to anything but this computer.

Saving a real page is the only check that writes to Notion. Do it once from
the extension (README, step 7), on a page you actually want in your library.

## 6. Build and package the extensions

The extension's default backend URL is fixed at build time from
`SBC_API_URL`. A production build:

- **Requires** a public `https://` URL: no `http://`, no localhost, no
  private-network address, and no documentation placeholder such as
  `api.example.com`;
- **Grants host access** to that origin only (plus optional access, asked for
  at runtime, if a user enters a different backend in Settings);
- **Fails** if any built file contains a local backend URL,
  `api.notion.com`, a Notion-token-shaped string or `unsafe-eval`;
- **Is not minified**, so reviewers can read it.

```bash
npm ci
npm test && npm run typecheck
SBC_API_URL=https://<your-api> npm run package           # both browsers
SBC_API_URL=https://<your-api> npm run package:chrome    # or one
SBC_API_URL=https://<your-api> npm run package:firefox
```

Output: `dist/packages/second-brain-capture-{chrome,firefox}-<version>.zip`,
with `manifest.json` at the root of each ZIP.

- **Firefox:** the package is linted with
  `web-ext lint --warnings-as-errors` first. Packaging also refuses to run
  while the add-on ID is still the `@example.com` placeholder: set the
  permanent ID first (docs/store/firefox-add-ons.md).
- **Inspect before uploading:**
  `unzip -l dist/packages/second-brain-capture-chrome-<version>.zip`, and
  `unzip -p … manifest.json` to check `version` and `host_permissions`.
- **To try a package locally:** unzip it and load the folder as an unpacked
  extension (Chrome) or a temporary add-on (Firefox), as in the README.

To build without zipping: `SBC_API_URL=https://<your-api> npm run build:prod`
(output in `dist/chrome` and `dist/firefox`).

## 7. Updating the backend

1. Run `npm test` and `npm run typecheck` locally.
2. Commit and push to `main`.
3. On Render, **Manual Deploy → Deploy latest commit** (or let auto-deploy do
   it if you turned it on).
4. Render builds, waits for `/health` to answer, then switches traffic and
   stops the old instance with `SIGTERM`; in-flight requests get up to
   10 seconds to finish.
5. Repeat the checks in section 5.

To change a secret, edit it on the **Environment** page and save; Render
redeploys with the new value. After rotating `API_TOKEN`, paste the new value
into every browser's Settings.

The API changes compatibly whenever possible. If a backend change needs a
newer extension, deploy the backend first only when it still accepts the old
extension's requests.

## 8. Updating the extension

1. Bump the version in all seven places, together: the root
   `package.json`, `shared/`, `backend/` and `extension/package.json`, both
   manifests in `extension/manifests/`, and `SERVICE_VERSION` in
   `shared/src/constants.ts`. A test fails if they differ (see
   docs/store/release-notes.md for the numbering).
2. `SBC_API_URL=https://<your-api> npm run package`.
3. Upload the new ZIPs (docs/store/). Each store only accepts a version
   higher than the last one uploaded.

## 9. Rolling back

- **Backend:** on Render, open the service's **Events**, find the last good
  deploy and choose **Rollback**. Alternatively, **Manual Deploy → Deploy a
  specific commit**. Environment variables are not rolled back; restore them
  by hand if you changed them.
- **Extension:** neither store lets you re-publish an old version number.
  Rebuild the previous release's commit with a higher version and upload it.
  An unpacked or temporary install can simply be reloaded from an older
  build.

## 10. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Render build fails at `npm ci` | `package-lock.json` out of date: run `npm install` locally, commit the lock file |
| Build fails, esbuild not found | The build command lacks `--include=dev` |
| Deploy fails, "Invalid environment configuration (API_TOKEN…)" | `API_TOKEN` missing, or still the `.env.example` value. Set a new random one |
| Deploy never becomes Live | Health Check Path must be `/health`; check the deploy log for the start-up line |
| Popup: **Backend ● Unreachable** | Free plan asleep (wait a minute, **Retry**), the URL in Settings is wrong, or the service is suspended |
| Popup: **Token ● Invalid** | The token in Settings differs from the service's `API_TOKEN` (a rotated token, or the development one) |
| Popup: **No host access** | The backend URL in Settings differs from the one the package was built for: choose **Grant host access** |
| Many `429 RATE_LIMITED` with normal use | `TRUST_PROXY` too low (everyone shares one allowance), or more than one instance is running |
| `ERR_ERL_UNEXPECTED_X_FORWARDED_FOR` in the log | `TRUST_PROXY` unset behind a proxy: set it to `1` on Render |
| Production build: "documentation placeholder" | `SBC_API_URL` is `api.example.com` or similar: use the real URL |
| `package:firefox`: "Not packaged: … placeholder" | Set the permanent Firefox add-on ID first |

## 11. Common Notion errors

Shown in the popup and returned by `/api/notion/schema`:

| Message | Fix |
| --- | --- |
| "Notion is not configured. Set NOTION_TOKEN and NOTION_DATABASE_ID…" | Add the missing variable(s) on the host and redeploy |
| "Notion rejected the integration token" | `NOTION_TOKEN` is wrong, was refreshed in Notion, or belongs to a deleted connection. Copy the current API token from the connection's **Configuration** tab |
| "Notion could not find the database, or it is not shared with the integration" | `NOTION_DATABASE_ID` points at the wrong database (often the *template's* ID), or the connection was never added: database **••• → Connections → + Add connection** |
| "The integration is not allowed to read this database" | Enable **Read content** for the connection |
| "The integration is not allowed to add pages…" | Enable **Insert content** for the connection |
| "…returned an unexpected database object. Check that NOTION_DATABASE_ID is a database ID, not a page or data source ID" | You copied the ID of the page that *contains* the database. Open the database itself as a full page and copy that ID (README, step 4) |
| Schema check lists a property as missing or of the wrong type | The database was renamed or changed. Property names must match exactly, including `Why Saved?` with its question mark |
| `422 UNKNOWN_OPTION` | An option was renamed or removed in Notion while the popup was open: **Reload options** |
| "Notion's rate limit was reached" | Wait a few seconds and save again; nothing was created |

## 12. Deploying elsewhere

Any Node.js host works the same way:

```bash
npm ci --include=dev
npm run build:backend
npm run start:backend          # node backend/dist/server.js; reads PORT
```

Set the variables from section 4 as real environment variables. Terminate
HTTPS in front of the API, set `TRUST_PROXY` to the number of proxies,
health-check `/health`, run one instance, and send `SIGTERM` to stop it. A
`backend/.env` file is only for local development: on a host, environment
variables take precedence over it.
