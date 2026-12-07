# Deployment preparation

Nothing in this repository has been deployed or published. This page lists
what the separate deployment task needs to do. It deliberately names no
hosting provider.

## 1. Host the API

The API is a single stateless Node.js process. It needs no database, Redis or
disk: everything lives in Notion.

**Build and run:**

```bash
npm ci
npm run build:backend          # bundles backend/dist/server.js (esbuild, from the root dev dependencies)
npm run start:backend          # node backend/dist/server.js
```

- **Install on the host:** `npm ci` from the repository root installs the
  workspaces. Building needs the dev dependencies; running needs only
  `backend`'s runtime dependencies (`express`, `cors`, `express-rate-limit`,
  `dotenv`, `zod`).
- **Health check path:** `GET /health` (public, returns 200).
- **HTTPS is required.** Terminate TLS at the host or a proxy in front of the
  API. The extension refuses to send its token to a non-local `http://` URL.
- **Graceful shutdown:** the process exits cleanly on `SIGTERM`.

**Environment variables:** set these on the host, never in Git.

| Variable | Value |
| --- | --- |
| `API_TOKEN` | New random value: `openssl rand -hex 32`. Use a different one from development |
| `NOTION_TOKEN` | The Notion internal integration secret |
| `NOTION_DATABASE_ID` | Content Library database ID |
| `NOTION_DATA_SOURCE_ID` | Only if the database has several data sources |
| `PORT` | Usually provided by the host |
| `TRUST_PROXY` | `1` if exactly one reverse proxy or load balancer sits in front (typical), so rate limiting is per client |
| `CORS_ORIGINS` | Leave unset unless a web page (not the extension) must call the API |

**Check after deploying:**

```bash
curl -s https://api.example.com/health
curl -s -H "x-api-token: $API_TOKEN" https://api.example.com/api/ping
curl -s -H "x-api-token: $API_TOKEN" https://api.example.com/api/notion/schema | head -c 400
```

## 2. Build the extensions for that API

```bash
SBC_API_URL=https://api.example.com npm run package
```

This produces `dist/packages/second-brain-capture-chrome-<version>.zip` and
`…-firefox-<version>.zip`.
- **Default backend:** the hosted URL.
- **Host permission:** only that origin.
- **Safety checks:** the build fails if a local backend URL, `api.notion.com`,
  a token-shaped string or `unsafe-eval` is found.
- **Firefox:** the package is linted with warnings treated as errors.

## 3. Before submitting to the stores

- **Firefox add-on ID:**
  - `extension/manifests/manifest.firefox.json` uses
    `second-brain-capture@example.com`, a placeholder.
  - Choose a permanent ID you control before the first submission. It cannot
    change later without losing users' stored settings.
- **Version:** bump `version` in both manifests (and `package.json`) for each
  release.
- **Store listings:** you will need screenshots, a description and a privacy
  statement. The extension sends the current page's title, URL and a short
  description to your own API, and on to Notion. The Firefox manifest declares
  `websiteActivity` and `websiteContent` data collection for this reason.
- **Source code (Firefox):** the bundles are not minified. AMO may still ask
  for the source and build steps (`npm ci && SBC_API_URL=… npm run
  package:firefox`).
- **Chrome Web Store:** the `activeTab`, `scripting` and host permission need
  a justification in the listing: "reads the current tab only when the user
  opens the popup" and "calls the user's own API".
- **Icons:** the toolbar/store icons in `extension/assets/icons/` are the
  original indigo bookmark. The redesigned popup uses the same bookmark mark
  in its own colours. Replace the PNGs if you want the store icon to match.

## 4. After installing the packaged extension

Each user opens Settings once and pastes the API token. The backend URL is
already the hosted one.

## Not done here, on purpose

The following were not done:
- No hosting was purchased.
- No cloud infrastructure was created.
- No DNS or TLS was configured.
- No production credentials were made.
- Nothing was uploaded to the Chrome Web Store or addons.mozilla.org.
