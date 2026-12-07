# Second Brain Capture

A Chrome and Firefox extension, with a small Express API, for saving the page
you are reading into your existing Notion database **Content Library**.

Open the popup on a YouTube video, a playlist, a Medium or Substack article,
or any blog or web page. The extension reads the title and a clean URL and
suggests a type. You choose Type, Status, Category and Next Action, which come
from your Notion database, add an optional note, and save. Each save creates
a new page in Content Library. Existing pages are never changed, and the
database structure is never modified.

```
Chrome extension  ──┐
                    ├──►  Second Brain Capture API (Express)  ──►  Notion API
Firefox extension ──┘     holds the Notion token
```

The extensions only ever talk to the API, authenticated with an API token.
The Notion integration token lives only in the API's environment.

**Status:** feature-complete and prepared for deployment, but **not deployed**.
The hosted API, store listings and a production API URL do not exist yet;
see [docs/deployment.md](docs/deployment.md).

---

## Contents

1. [Features](#features)
2. [Architecture](#architecture)
3. [Development setup](#development-setup)
4. [Configuration](#configuration)
5. [Build and package](#build-and-package)
6. [Install in Chrome](#install-in-chrome)
7. [Install in Firefox](#install-in-firefox)
8. [Using the popup](#using-the-popup)
9. [Backend API](#backend-api)
10. [Security](#security)
11. [Troubleshooting](#troubleshooting)
12. [Project layout](#project-layout)
13. [Verification status](#verification-status)

---

## Features

- **Metadata extraction:** YouTube videos and playlists, Medium, Substack,
  personal and engineering blogs, and any other web page. The title has site
  suffixes removed. The URL is cleaned: `utm_*`, `si`, `fbclid` and `gclid`
  are removed and the rest of the query is kept exactly as written. YouTube
  videos and playlists are saved in one form, `https://www.youtube.com/watch?v=ID`
  (plus `&list=ID` for a real playlist) or `/playlist?list=ID`: `youtu.be`
  links become watch links, and `t`, `index`, `pp`, `feature` and similar
  parameters are dropped. A type is suggested where reliable: watch → Video,
  playlist → Course, articles → Blog. In-page navigation is handled: on
  YouTube, stale page data is detected and replaced through the API's oEmbed
  lookup; on other sites, if the address changed without a reload and the
  page's `og:url`/canonical link doesn't name the new page, the title comes
  from `document.title` instead of the stale `og:title`. YouTube Shorts are
  out of scope.
- **Live Notion options:** Type, Status, Category and Next Action come from
  the database's current schema; nothing is hard-coded. Status starts at
  **Later** when that option exists. Why Saved? always starts empty. Rating is
  never shown or sent.
- **Safe saving:**
  - Every save creates a new page.
  - The API validates each choice against the live options before writing, so
    Notion never silently adds a new option.
  - A save whose outcome is uncertain (timeout, lost connection) is reported
    as unconfirmed and never retried automatically.
- **Duplicate detection:**
  - Before saving, the API looks for the same link in Content Library, after
    the same normalisation.
  - If it finds one, the popup offers **Open Existing** (only `https` links on
    `notion.so`/`notion.site`) or **Save Anyway**.
  - The API refuses duplicates on its own as well (409 `DUPLICATE`) unless
    `allowDuplicate: true` is sent.
  - A failed check never counts as "no duplicate".
- **Remembered choices:** the last Type, Category and Next Action, per
  browser. **Reset preferences** forgets them; it does not affect the theme or
  the connection settings.
- **Light and dark themes:**
  - The popup follows the system setting until you use the sun/moon toggle.
  - The choice is remembered per browser and also applies to the settings page.
  - It is applied before the first paint, so there is no flash of the wrong
    theme.

## Architecture

npm workspaces monorepo:

| Package | Responsibility |
| --- | --- |
| `shared/` | The HTTP contract: Zod schemas, types, error codes, and the URL normaliser used by both sides |
| `backend/` | Express API. The only code that talks to Notion or holds its token |
| `extension/` | One TypeScript source tree, bundled by esbuild into `dist/chrome` and `dist/firefox` |

Inside the extension:

| Layer | Location |
| --- | --- |
| Browser differences | **Only** `extension/manifests/manifest.{chrome,firefox}.json` and `extension/src/compat/` (namespace, messaging, script injection). There is no `if (isFirefox)` anywhere else |
| Background (API calls, extraction, message routing) | `extension/src/background/`, `extension/src/extractors/`, `extension/src/page/` |
| Storage | `extension/src/storage/`: `settings`, `preferences` and `theme`, each under its own `storage.local` key |
| Presentation | `extension/src/popup/`, `extension/src/options/`, `extension/src/ui/` (design tokens, theme) |
| Build-time configuration | `extension/src/config.ts`, filled in by `scripts/build.mjs` |

Message flow: the popup sends the background a message, the background calls
the API, and the API calls Notion.

| Popup message | API call |
| --- | --- |
| `GET_STATUS` | `GET /health`, `GET /api/ping` |
| `GET_ACTIVE_PAGE`, `GET_PAGE_METADATA` | None, or `GET /api/youtube/oembed` for stale YouTube data |
| `GET_NOTION_SCHEMA` | `GET /api/notion/schema` |
| `CHECK_DUPLICATE` | `POST /api/check-duplicate` |
| `SAVE_PAGE` | `POST /api/pages` |

Notion is reached with native `fetch`, with API version `2026-12-01` pinned in
`backend/src/services/notion/notion-client.ts`. Pages are created under the
database's data source (`parent.data_source_id`).

Browser specifics:

| Area | Chrome | Firefox |
| --- | --- | --- |
| Background | Service worker | Event page (`background.scripts`) |
| Namespace | `chrome.*` | `browser.*`, via `compat/browser.ts` |
| Extension origin | `chrome-extension://<id>` | `moz-extension://<random uuid>` per install, so the API authenticates by token, not origin |
| Minimum version | 114 | 140 (`data_collection_permissions` requires it; `optional_host_permissions` 128) |

Firefox MV3 forbids `eval`, so the shared Zod schemas run with
`z.config({ jitless: true })`. There is no `unsafe-eval` and the default CSP is
unchanged.

## Development setup

Prerequisites: Node.js 20+ (verified with 24.18), Chrome 114+, Firefox 140+.

```bash
npm install
cp backend/.env.example backend/.env
openssl rand -hex 32          # paste the result as API_TOKEN in backend/.env
```

In `backend/.env`:
- Set `NOTION_TOKEN` to your internal integration secret, from
  <https://www.notion.so/profile/integrations>.
- Set `NOTION_DATABASE_ID` to the Content Library's ID or URL.
- In Notion, add the integration to the database under **••• → Connections**.

Then:

```bash
npm run dev:backend           # API on http://localhost:3000, restarts on change
npm run build                 # development builds: dist/chrome and dist/firefox
```

Check the API:

```bash
curl -s http://localhost:3000/health
curl -s -H "x-api-token: $YOUR_TOKEN" http://localhost:3000/api/ping
curl -s -H "x-api-token: $YOUR_TOKEN" http://localhost:3000/api/notion/schema
```

Other commands:

```bash
npm test                      # shared + backend + extension (Vitest)
npm run typecheck             # all workspaces
npm run lint:firefox          # web-ext lint on dist/firefox
```

## Configuration

### Extension: development vs production

The backend URL the extension uses **by default** is fixed when it is built.
Users can still change it in Settings.

| Build | Command | Default backend | Host permission in manifest |
| --- | --- | --- | --- |
| Development | `npm run build` | `http://localhost:3000` (or `SBC_API_URL` if set) | localhost + that URL |
| Production | `SBC_API_URL=https://api.example.com npm run build:prod` | `SBC_API_URL` | **only** that origin |

A production build:

- fails without `SBC_API_URL`, or with a URL that is not `https://`, is local,
  or contains credentials, a query or a fragment;
- fails if any built file contains a local backend URL, `api.notion.com`,
  something shaped like a Notion token, or `unsafe-eval`;
- is not minified, so store reviewers (and you) can read it.

Settings enforces the same rule: a backend on another computer must use
`https://`, so the API token is never sent unencrypted. The background also
refuses to contact a saved URL that breaks this rule.

### Backend environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `API_TOKEN` | Yes | Shared secret the extension sends as `x-api-token`. Use `openssl rand -hex 32`; under 32 characters triggers a startup warning |
| `NOTION_TOKEN` | Yes, for Notion | Internal integration secret. Never leaves the backend |
| `NOTION_DATABASE_ID` | Yes, for Notion | Content Library database ID or URL |
| `NOTION_DATA_SOURCE_ID` | Only with several data sources | `/api/notion/schema` lists them if needed |
| `PORT` | No (3000) | Port to listen on; most hosts set it |
| `TRUST_PROXY` | Behind a proxy | Number of reverse proxies in front of the API (usually `1` on a PaaS), so rate limiting sees each client's address. Unset: none |
| `CORS_ORIGINS` | No | Extra web origins allowed by CORS, comma-separated, exact (`https://app.example.com`). Extension origins are always allowed |

Locally they are read from `backend/.env` (gitignored). On a host, set them as
environment variables; they take precedence over any `.env` file.
`backend/.env.example` documents them with placeholders only.

## Build and package

```bash
npm run build                 # development, both browsers
npm run build:chrome          # or one browser
SBC_API_URL=https://api.example.com npm run build:prod        # production, both
SBC_API_URL=https://api.example.com npm run package           # production ZIPs
SBC_API_URL=https://api.example.com npm run package:firefox   # one browser
npm run build:backend         # backend/dist/server.js, run with: npm run start:backend
```

`npm run package` writes
`dist/packages/second-brain-capture-{chrome,firefox}-<version>.zip`, with
`manifest.json` at the root. That is the layout the Chrome Web Store and
addons.mozilla.org expect. The Firefox package is linted with
`web-ext lint --warnings-as-errors` first. Nothing is uploaded or published.

The build checks that every file the manifest references exists. Both
browsers are built from the same source; only the manifest differs.

## Install in Chrome

**Development (unpacked):**
1. Run `npm run dev:backend` and `npm run build`.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose `dist/chrome/`.
4. Pin the extension and open it. Click the gear (**Settings**), keep
   `http://localhost:3000`, paste the `API_TOKEN` from `backend/.env`, and save.
5. Reopen the popup. The footer should show **Backend ● Connected** and
   **Token ● Valid**.

**Production package:** with a hosted API, `npm run package:chrome` produces
the ZIP for the Chrome Web Store. To test it locally first, unzip it and load
the folder unpacked as above.

## Install in Firefox

**Development (temporary add-on):**
1. Run `npm run dev:backend` and `npm run build`.
2. Open `about:debugging#/runtime/this-firefox` and choose **Load Temporary
   Add-on…**.
3. Select `dist/firefox/manifest.json`.
4. Open the popup, then Settings. Paste the token and save. If Firefox asks for
   access to the backend address, allow it.

A temporary add-on is removed when Firefox restarts. Reload it after each
build.

**Production package:** `npm run package:firefox` produces the ZIP for
addons.mozilla.org. A permanent install requires Mozilla signing (see
[docs/deployment.md](docs/deployment.md)).

## Using the popup

- **Header:** product mark and name, the sun/moon theme toggle, and Settings.
  A thin line under the header animates while something is loading or saving.
- **Page card:** the source (YouTube, Medium, Substack, Web page; plus channel
  or publication), the title (up to three lines), the URL (one line, full
  address on hover) and the description. **Edit** opens the Title and URL
  fields; the card updates as you type.
- **Duplicate notice:** "Already in your library.", with the existing page's
  title, **Open Existing** and **Save Anyway**.
  - Focus goes to Open Existing, never to Save Anyway, so a stray Enter cannot
    create a duplicate.
  - The × button cancels and goes back to editing.
- **Fields:** Type, Status, Category and Next Action in two columns. Below
  them are the Type hint and **Reset preferences**, then **Why are you saving
  this?** and **Save to Notion**.
- **States:**
  - Reading the tab: skeleton card.
  - Reading page details: spinner in the card.
  - Loading options: "Loading…" in the dropdowns.
  - Ready.
  - Checking, then Saving: button label, spinner and status card.
  - Saved: green card with **Open in Notion**.
  - Error: red card, with the reason and what to do.
  - Unconfirmed: amber card. Saving stays paused until **Enable saving
    again**.
  - Each state also has its own icon and wording, not just colour.
- **Footer:** backend and token status, and **Retry**. The backend address and
  details appear when something needs attention, along with **Grant host
  access** if the browser has not granted it.

The popup is 360 px wide in both browsers. Both size a popup from the
document's preferred width, but measure it differently:
- **Firefox** (`docViewer.getContentSize`) ignores a width set on `<html>` and
  uses the content's natural width instead, so long titles or descriptions
  stretched the popup to its 800 px maximum.
- **Chrome** resolves viewport units against the popup's small starting
  viewport, so `max-width: 100vw` made it too narrow.

The width is therefore a fixed `360px` on `<body>`, with no viewport-relative
sizes, and a test keeps it that way. Chrome limits popups to 600 px in height.
The ready state is about 590 px; taller states (duplicate notice, long errors)
scroll vertically and never horizontally.

## Backend API

All `/api/*` routes need the `x-api-token` header and are rate-limited to 120
requests per minute per client. `/health` is public.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | `{ ok, service, version }` |
| `GET /api/ping` | Token check: `{ ok, authenticated }` |
| `GET /api/youtube/oembed?url=` | YouTube video details. Only YouTube video URLs are accepted; no redirects; 5 s timeout |
| `GET /api/notion/schema` | Read-only: database, data source, properties with options, and a check of the expected properties |
| `POST /api/check-duplicate` | Read-only. `{ url }` → `{ ok, isDuplicate: false, normalizedUrl }` or `{ ok, isDuplicate: true, normalizedUrl, page: { id, url, title }, matchCount }` |
| `POST /api/pages` | Creates one page → `201 { ok, created: true, page: { id, url } }` |

`POST /api/pages` request body:
- **Required:** `title`, `url` (http/https), `type`, `status`, `category`,
  `nextAction`.
- **Optional:** `whySaved`, and `allowDuplicate` (boolean, default `false`).

Any other field, including `rating`, is rejected.

How it handles errors:

| Situation | Response |
| --- | --- |
| A choice that is not a current option | `422 UNKNOWN_OPTION` |
| The link is already saved | `409 DUPLICATE`, with `error.existingPage`, unless `allowDuplicate: true` |
| Notion timed out | `504`: the page may exist, and nothing is retried |
| The duplicate check failed | `502`/`503`: nothing was created |

Errors always look like:

```json
{ "ok": false, "error": { "code": "VALIDATION", "message": "…" } }
```

The error codes are `UNAUTHORIZED`, `VALIDATION`, `UNKNOWN_OPTION`,
`DUPLICATE`, `NOTION_ERROR`, `RATE_LIMITED`, `NOT_FOUND`, `PAYLOAD_TOO_LARGE`
and `INTERNAL`. Missing Notion configuration returns `503 NOTION_ERROR`; Notion
failures return `502`; Notion rate limits return `503 RATE_LIMITED`. An unknown
route returns `404 NOT_FOUND` (under `/api`, only after a valid token), and a
JSON body over 64 KB returns `413 PAYLOAD_TOO_LARGE`.

Duplicate matching:
- Both links are normalised with `shared/src/url.ts` and must then be exactly
  equal.
- The API narrows candidates with Notion `contains` filters on Link (host and
  path, plus each query segment; for YouTube, the video and playlist ids, so
  links stored as `youtu.be` or with extra parameters are found), then
  compares each candidate exactly.
- Trashed pages don't count.
- There is no fuzzy matching.

## Security

- **Notion token:** only in the backend's environment. No response contains
  it, and production builds are scanned for anything token-shaped.
- **API token:**
  - Stored in the extension's `storage.local` (per browser profile).
  - Compared on the server in constant time (SHA-256 + `timingSafeEqual`).
  - Only ever sent over `https://`, or to this computer.
- **CORS:**
  - Extension origins and `CORS_ORIGINS` only; other web pages get no CORS
    access.
  - The token remains the real boundary, because extensions with host access
    are not bound by CORS.
- **Response headers:** `X-Content-Type-Options: nosniff` everywhere,
  `Cache-Control: no-store` on `/api/*`, no `X-Powered-By`.
- **Permissions:**
  - `storage`, `activeTab`, `scripting`.
  - Host access only for the backend (localhost in development, the hosted API
    in production).
  - `optional_host_permissions` lets a user point Settings at their own
    backend, after a prompt.
  - No access to all sites.
- **Untrusted page data:** the page snapshot is validated and size-capped;
  the popup writes text with `textContent`, never as HTML.
- **Links:**
  - Open Existing and Open in Notion accept only `https` links on
    `notion.so`/`notion.site`.
  - They open with `rel="noopener noreferrer"`.
- **CSP:** extension pages load only local scripts, with no inline script or
  handlers. `theme-init.js` is a separate file for that reason.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Footer: **Backend ● Unreachable** | Is the API running and is the URL in Settings right? Locally: `npm run dev:backend` and `curl http://localhost:3000/health` |
| **Token ● Invalid** | The token in Settings must equal `API_TOKEN` in the backend's environment |
| **No host access** / **Grant host access** | Click it and allow access to the backend address. For a custom URL this is asked when saving Settings |
| "Use HTTPS for a backend on another computer" | Settings only accepts `https://` for a remote API; `http://` is only for localhost |
| "Could not load the Notion options… Notion is not configured" | Set `NOTION_TOKEN` and `NOTION_DATABASE_ID` and restart the API |
| "Notion rejected…" / 403 / object not found | Add the integration to the Content Library (••• → Connections) |
| `422 UNKNOWN_OPTION` | The Notion options changed while the popup was open: **Reload options** |
| "Could not check whether this link is already in the Content Library" | Nothing was saved. Fix the reason shown and choose Save to Notion again |
| Unconfirmed save | Check Content Library in Notion; if the page is missing, **Enable saving again** |
| "Page details could not be extracted" | Restricted pages (browser stores, `chrome://`, PDFs) fall back to the tab's title and URL |
| Firefox add-on gone after restart | Temporary add-ons are removed on restart; load it again |
| Production build fails "needs the hosted API URL" | Set `SBC_API_URL=https://…` |
| Rate limited behind a proxy | Set `TRUST_PROXY=1` (or the number of proxies) on the API |

## Project layout

```text
backend/
  src/
    app.ts, server.ts
    config/env.ts
    middleware/
    services/notion/{notion-client,notion-schema,notion-pages,notion-duplicates}.ts
    services/youtube-oembed.ts
  tests/
docs/deployment.md
extension/
  manifests/manifest.{chrome,firefox}.json
  src/
    config.ts                            build-time defaults
    background/                          message routing, API calls
    compat/                              browser differences
    extractors/, page/                   metadata extraction
    storage/                             settings, preferences, theme (storage.local)
    ui/{theme.css,theme.ts,theme-init.ts}
    popup/, options/
  tests/
shared/src/{index,constants,url}.ts
scripts/{build,package,build-backend}.mjs
dist/                                    generated, gitignored
```

## Verification status

**Automated** means the Vitest suites, typecheck, builds, lint and packaging.
The popup and settings page also have behavioural tests
(`extension/tests/dom/`) that run their real HTML and scripts in happy-dom
against a fake browser API and background.
**Rendered** means the built popup in real headless Chrome 158 and Firefox 161
with a stubbed extension API (layout, themes and flows, not the real backend).
**Manual** means a person in a normal browser profile.

| Area | Automated | Rendered (Chrome / Firefox) | Manual (Chrome / Firefox) |
| --- | --- | --- | --- |
| Extraction (YouTube, playlist, Medium, Substack, blogs) | yes | n/a | YouTube video, YouTube in-page navigation, unsupported pages (both); Medium (Firefox). Others not yet |
| Schema discovery and page creation | yes | n/a | Backend save verified against real Notion in Phase 4; popup save not recorded |
| Duplicate detection, Open Existing, Save Anyway | yes | yes / yes | Not recorded. Real-Notion duplicate detection still needs confirmation |
| Preferences, Reset preferences | yes | yes / yes | Not recorded |
| Light/dark theme, persistence, system default | yes | yes / yes | Not yet |
| 360 px layout, no horizontal overflow | yes (CSS rules) | yes / yes | Not yet in real popups |
| Production build, packaging, Firefox lint | yes | n/a | n/a |

See [docs/deployment.md](docs/deployment.md) for what deployment still needs.
