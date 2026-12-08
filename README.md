# Second Brain Capture

A Chrome and Firefox extension, with a small Express API, for saving the page
you are reading into a Notion database called **Content Library**.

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
The Notion token lives only in the API's environment.

**Status:** feature-complete and prepared for deployment, but **not
deployed** and **not published** in any store. See
[docs/deployment.md](docs/deployment.md) to host the API and
[docs/store/](docs/store/README.md) for the store submissions.

---

## Contents

1. [Who can use Second Brain Capture](#who-can-use-second-brain-capture)
2. [Connect your Notion database](#connect-your-notion-database) (step-by-step)
3. [Features](#features)
4. [Architecture](#architecture)
5. [Development setup](#development-setup)
6. [Configuration](#configuration)
7. [Build and package](#build-and-package)
8. [Install in Chrome](#install-in-chrome)
9. [Install in Firefox](#install-in-firefox)
10. [Using the popup](#using-the-popup)
11. [Backend API](#backend-api)
12. [Security and privacy](#security-and-privacy)
13. [Troubleshooting](#troubleshooting)
14. [Project layout](#project-layout)
15. [Verification status](#verification-status)

Other guides: [Deployment](docs/deployment.md) ·
[Store submission materials](docs/store/README.md) ·
[Privacy policy](docs/store/privacy-policy.md) ·
[Release checklist](docs/store/release-checklist.md)

---

## Who can use Second Brain Capture

**One backend serves exactly one Notion database.** The backend holds one
Notion token and one database ID in its environment, and anyone who presents
its API token saves into that database. There are no user accounts and no
per-user Notion connections.

| Setup | Supported | What it means |
| --- | --- | --- |
| **Personal hosted instance** | Yes | You deploy one backend (for example on Render) for your own Notion database and use it from your own browsers. You are the only person with its API token |
| **Self-hosted by someone else** | Yes | Each person runs **their own** backend with **their own** Notion connection and database: locally, or on their own hosting account. They point the extension's Settings at their backend |
| **Public multi-user service** (one shared backend, every user connects their own Notion) | **No** | Would need user accounts, Notion OAuth and per-user token storage. Not built |

**Never share your API token** to "let someone else use your backend". It
gives them the ability to add pages to *your* Content Library, to read your
database's property options, and to look up titles of pages already in it
(through the duplicate check). It does not give them your Notion token.

## Connect your Notion database

Seven steps, from nothing to the first saved page. You need a Notion account,
and you must be the owner of the Notion workspace you duplicate the template
into (a personal workspace always is).

> **Where does the backend run?** These instructions are for a backend that
> **you** run: on your computer, or on your own hosting account. The Notion
> token is configured in the backend, never in the extension. If someone else
> runs a backend, it is connected to *their* Notion database, and you cannot
> connect yours to it.

### Step 1: Duplicate the template

1. Open the **Content Library template**:
   <https://wiggly-fruitadens-61f.notion.site/Content-Library-Template-42ebf3596d2d803789a1e2cf6235ac24?source=copy_link>
2. Click **Duplicate** (top right) and choose your workspace.
3. Work only with **your copy** from now on. The template link belongs to the
   template's owner; the extension must be connected to the database in your
   own workspace.

Your copy is a page called *Content Library Template* that contains the
**Content Library** database. The database must keep these properties, with
these exact names (the question mark in `Why Saved?` included):

| Property | Notion type | Used for |
| --- | --- | --- |
| `Title` | Title | The page title |
| `Link` | URL | The page address; also used to find duplicates |
| `Type` | Select | Video, Podcast, Blog, Paper, Book, Course, Article |
| `Status` | Select (or Status) | Later, Current, Done |
| `Category` | Select (or Multi-select) | Tech, Non-Tech |
| `Next Action` | Select (or Multi-select, Status) | Read & Summarize, Implement/Build Project, … |
| `Why Saved?` | Text | Your optional note |
| `Rating` | Select (or Number) | Not set by the extension; for your own use |

You can rename, add or remove **options** in Notion at any time: the
extension reads them live every time the popup opens and never creates an
option itself. Renaming or deleting a **property** breaks saving until you
change it back.

### Step 2: Create a Notion connection

Notion calls this an *internal connection* (older pages say *internal
integration*). It is what the backend uses to reach your database.

1. Go to <https://app.notion.com/developers/connections> (the older address
   <https://www.notion.so/profile/integrations> leads to the same place).
2. On **Developer connections**, select **New connection**.
3. Name it, for example *Second Brain Capture*. Choose the workspace that
   holds your copy of the template. Under **Authentication method**, choose
   **API token**. Select **Create connection**.
4. Open the **Configuration** tab and set the capabilities:
   - **Read content:** on. Needed to read the database's properties and
     options and to check for duplicates.
   - **Insert content:** on. Needed to create the new pages.
   - **Update content:** off. The extension never changes existing pages.
   - Comment capabilities: off.
   - User information: **No user information**.
5. Still on **Configuration**, copy the **API token**. This is your
   `NOTION_TOKEN`. Keep it somewhere private, such as a password manager.

Notion's own guide: [Internal connections](https://developers.notion.com/guides/get-started/internal-connections).
Notion changes its menus from time to time; if a label differs slightly,
look for the closest match.

### Step 3: Give the connection access to your database

Creating a connection gives it access to **nothing**. You must add it to
your database:

1. In Notion, open **your copy** of the template.
2. Click **•••** (top right of the page) → **Connections** → **+ Add
   connection**.
3. Search for the connection's name, select it, and confirm. Access is
   inherited, so adding it to the template page also covers the Content
   Library database inside it.

Alternatively: in the developer portal, open your connection → **Content
access** → **Edit access**, and select your copy of the template.

### Step 4: Find your database ID

The backend needs the ID of **your copy of the Content Library database**.
It is easiest to give it the database's full URL; the backend extracts the ID.

1. In your copy, open the database itself as a full page: hover over the
   database and click the arrow/**Open as full page** control next to its
   title, *Content Library*.
2. Copy the address: **Share → Copy link**, or the browser's address bar.
   It looks like
   `https://www.notion.so/<workspace>/<32 characters>?v=<more characters>`.
3. The 32 characters before `?v=` are the database ID. You can use either the
   whole URL or just those 32 characters as `NOTION_DATABASE_ID`.

> **Do not copy an ID from the template link in step 1.** That ID belongs to
> the template's owner, not to you, and it is the page that *contains* the
> database, not the database. Also avoid the ID of your copied page (the
> address before you open the database as a full page): the backend reports
> "Check that NOTION_DATABASE_ID is a database ID, not a page or data source
> ID" if you use it.

### Step 5: Configure the backend

The backend needs three values:

| Variable | Value |
| --- | --- |
| `NOTION_TOKEN` | The API token from step 2 |
| `NOTION_DATABASE_ID` | The database URL or ID from step 4 |
| `API_TOKEN` | A new random secret that the extension will send to your backend |

Generate `API_TOKEN` with either command and copy the output:

```bash
openssl rand -hex 32
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The backend refuses to start with the example value from `.env.example`.

Never paste any of these into GitHub, a README, a screenshot or an issue.

**A. Backend on your computer** (for trying it out, or for development):

```bash
npm install
cp backend/.env.example backend/.env
# edit backend/.env: set API_TOKEN, NOTION_TOKEN and NOTION_DATABASE_ID
npm run dev:backend            # http://localhost:3000
```

`backend/.env` is ignored by Git. After changing it, stop the backend
(Ctrl+C) and run `npm run dev:backend` again: the file is read only at
start-up.

**B. Backend on your own hosting account** (always available, for daily use):
follow [docs/deployment.md](docs/deployment.md). There you set the same three
values as environment variables in the host's dashboard (never in a file in
Git). Saving them redeploys the backend.

**Check it** (use your backend's address):

```bash
curl -s http://localhost:3000/health
curl -s -H "x-api-token: $API_TOKEN" http://localhost:3000/api/notion/schema | head -c 400
```

The second command should start with `{"ok":true` and list your properties.
If it shows an error, see [Common Notion errors](docs/deployment.md#11-common-notion-errors).

### Step 6: Configure the extension

1. Install the extension ([Chrome](#install-in-chrome),
   [Firefox](#install-in-firefox)).
2. Open its **Settings**: click the extension's toolbar icon, then the gear
   in the popup. (Also: Chrome → `chrome://extensions` → Details → Extension
   options; Firefox → `about:addons` → the extension → Options.)
3. **Backend URL:** your backend's address, for example
   `http://localhost:3000` or `https://your-api.onrender.com`. Anything other
   than this computer must use `https://`.
4. **API token:** the `API_TOKEN` from step 5.
5. Select **Save settings**. If the browser asks for permission to access
   your backend's address, allow it.
6. Open the popup on any web page. The footer should show
   **Backend ● Connected** and **Token ● Valid**, and the Type, Status,
   Category and Next Action lists should show your database's options. If
   they show "Could not load the Notion options", the message says why; see
   [Troubleshooting](#troubleshooting).

The extension stores the backend URL and API token only in this browser
profile. It never asks for, or stores, your Notion token.

### Step 7: Save your first page

1. Open a page you want to keep, for example a YouTube video or an article,
   and click the extension's icon.
2. Check the title and URL in the page card. **Edit** lets you correct them.
3. Choose **Type**, **Status**, **Category** and **Next Action**. Optionally
   add **Why are you saving this?**
4. Select **Save to Notion**. The extension first checks whether the link is
   already in your library; if it is, it offers **Open Existing** or **Save
   Anyway**.
5. When the green **Saved to your Content Library** card appears, select
   **Open in Notion** to see the new page, or open the Content Library
   database: the page is there with the choices you made.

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
| Browser differences | **Only** `extension/manifests/manifest.{chrome,firefox}.json`, `extension/src/compat/` (namespace, messaging, script injection) and `extension/src/popup/popup.chrome.css` (Chrome-only spacing, appended at build time). There is no `if (isFirefox)` anywhere else |
| Background (API calls, extraction, message routing) | `extension/src/background/`, `extension/src/extractors/`, `extension/src/page/` |
| Storage | `extension/src/storage/`: `settings`, `preferences` and `theme`, each under its own `storage.local` key |
| Presentation | `extension/src/popup/`, `extension/src/options/`, `extension/src/ui/` (design tokens, theme) |
| Build-time configuration | `extension/src/config.ts`, filled in by `scripts/build.mjs` |

Message flow: the popup sends the background a message, the background calls
the API, and the API calls Notion.

| Popup message | API call | When |
| --- | --- | --- |
| `GET_STATUS` | `GET /health`, `GET /api/ping` | Popup opens, **Retry** |
| `GET_ACTIVE_PAGE`, `GET_PAGE_METADATA` | None, or `GET /api/youtube/oembed` | Popup opens; oEmbed only for a YouTube video whose page data looks stale |
| `GET_NOTION_SCHEMA` | `GET /api/notion/schema` | Popup opens, **Reload options** |
| `CHECK_DUPLICATE` | `POST /api/check-duplicate` | **Save to Notion** |
| `SAVE_PAGE` | `POST /api/pages` | **Save to Notion**, **Save Anyway** |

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
cp backend/.env.example backend/.env    # then fill it in: see step 5 above
npm run dev:backend                     # API on http://localhost:3000, restarts when code changes
npm run build                           # development builds: dist/chrome and dist/firefox
```

Other commands:

```bash
npm test                      # shared + backend + extension (Vitest)
npm run typecheck             # all workspaces
npm run lint:firefox          # web-ext lint on dist/firefox
npm run build:backend         # production bundle: backend/dist/server.js
npm run start:backend         # run that bundle
```

## Configuration

### Extension: development vs production

The backend URL the extension uses **by default** is fixed when it is built.
Users can still change it in Settings.

| Build | Command | Default backend | Host permission in manifest |
| --- | --- | --- | --- |
| Development | `npm run build` | `http://localhost:3000` (or `SBC_API_URL` if set) | localhost + that URL |
| Production | `SBC_API_URL=https://<your-api> npm run build:prod` | `SBC_API_URL` | **only** that origin |

A production build:

- fails without `SBC_API_URL`, or with a URL that is not `https://`, is local
  or on a private network, is a documentation placeholder such as
  `api.example.com`, or contains credentials, a query or a fragment;
- fails if any built file contains a local backend URL, `api.notion.com`,
  something shaped like a Notion token, or `unsafe-eval`;
- is not minified, so store reviewers (and you) can read it.

Settings enforces the same rule: a backend on another computer must use
`https://`, so the API token is never sent unencrypted. The background also
refuses to contact a saved URL that breaks this rule.

### Backend environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `API_TOKEN` | Yes | Shared secret the extension sends as `x-api-token`. Use `openssl rand -hex 32`; under 32 characters triggers a startup warning, and the `.env.example` value is refused |
| `NOTION_TOKEN` | Yes, for Notion | API token of your Notion internal connection. Never leaves the backend |
| `NOTION_DATABASE_ID` | Yes, for Notion | ID or URL of your copy of the Content Library database |
| `NOTION_DATA_SOURCE_ID` | Only with several data sources | `/api/notion/schema` lists them if needed |
| `PORT` | No (3000) | Port to listen on; most hosts set it |
| `TRUST_PROXY` | Behind a proxy | Exact number of reverse proxies in front of the API (`1` on Render), so rate limiting sees each client's address. Unset: none. See [docs/deployment.md](docs/deployment.md#trust_proxy) |
| `CORS_ORIGINS` | No | Extra web origins allowed by CORS, comma-separated, exact (`https://app.my-domain.dev`). Extension origins are always allowed |

Locally they are read from `backend/.env` (gitignored). On a host, set them as
environment variables; they take precedence over any `.env` file.
`backend/.env.example` documents them with placeholders only.

## Build and package

```bash
npm run build                 # development, both browsers
npm run build:chrome          # or one browser
SBC_API_URL=https://<your-api> npm run build:prod        # production, both
SBC_API_URL=https://<your-api> npm run package           # production ZIPs
SBC_API_URL=https://<your-api> npm run package:firefox   # one browser
npm run build:backend         # backend/dist/server.js, run with: npm run start:backend
```

`npm run package` writes
`dist/packages/second-brain-capture-{chrome,firefox}-<version>.zip`, with
`manifest.json` at the root. That is the layout the Chrome Web Store and
addons.mozilla.org expect. The Firefox package is linted with
`web-ext lint --warnings-as-errors` first, and is refused while the Firefox
add-on ID is still a placeholder. Nothing is uploaded or published.

The build checks that every file the manifest references exists. Both
browsers are built from the same source; only the manifest and a small
Chrome-only stylesheet differ.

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
addons.mozilla.org. A permanent install needs a Mozilla-signed package: see
[docs/store/firefox-add-ons.md](docs/store/firefox-add-ons.md).

## Using the popup

- **Header:** product mark and name, the sun/moon theme toggle, and Settings.
  A thin line under the header animates while something is loading or saving.
- **Page card:** the source (YouTube, Medium, Substack, Web page; plus channel
  or publication), the title (up to three lines), the URL (one line, full
  address on hover) and the description. **Edit** opens the Title and URL
  fields; the card updates as you type.
- **Duplicate notice:** "Already in your library", with the existing page's
  title, **Open Existing** and **Save Anyway**.
  - Focus goes to Open Existing, never to Save Anyway, so a stray Enter cannot
    create a duplicate.
  - The × button cancels and goes back to editing.
- **Fields:** Type, Status, Category and Next Action, one per row with the
  label beside a full-width list, so long options such as "Implement/Build
  Project" fit. Below them are the Type hint and **Reset preferences**, then
  **Why are you saving this?** (drag its corner to enlarge it) and **Save to
  Notion**.
- **Save to Notion** stays at the bottom edge of the popup whenever the
  content is taller than the popup, so a long note or title never pushes it
  out of view.
- **States:**
  - Reading the tab: skeleton card.
  - Reading page details: spinner in the card.
  - Loading options: "Loading…" in the lists.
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

The popup is 348 px wide in both browsers, set as a fixed width on `<body>`
with no viewport-relative sizes, and every grid column may shrink below its
content, so long titles and URLs never widen or clip it. Both browsers cap
popups at 600 px in height. Chrome's spacing is slightly tighter
(`popup.chrome.css`) because Chrome shows a permanent scrollbar when content
overflows, where Firefox's fades away; typical pages fit without one. Taller
states (a duplicate notice, a long error, a large note) scroll vertically,
never horizontally.

## Backend API

All `/api/*` routes need the `x-api-token` header and are rate-limited to 120
requests per minute per client. `/health` is public.

| Method and path | Purpose |
| --- | --- |
| `GET /health` | `{ ok, service, version }` |
| `GET /api/ping` | Token check: `{ ok, authenticated }` |
| `GET /api/youtube/oembed?url=` | YouTube video details. Only YouTube video URLs are accepted; no redirects; 5 s timeout |
| `GET /api/notion/schema` | Read-only: database, data source, properties with options, and a check of the expected properties (`schema.contract.valid`) |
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

## Security and privacy

- **What leaves the browser:** only to the backend URL in Settings.
  - **On Save:** the title and URL (both editable before saving), your four
    choices and your optional note.
  - **On opening the popup:** status and schema requests with no page data,
    and, only for a YouTube video whose page data looks stale, that video's
    URL (for the oEmbed lookup).
  - **Never sent:** the page's description, thumbnail or text, your browsing
    history, or any page you don't open the popup on.
- **What the backend does with it:** sends it to Notion (and a YouTube video
  URL to YouTube's public oEmbed endpoint). It stores nothing and logs no
  request content. See the [privacy policy](docs/store/privacy-policy.md).
- **Notion token:** only in the backend's environment. No response contains
  it, and production builds are scanned for anything token-shaped.
- **API token:**
  - Stored in the extension's `storage.local`, unencrypted, like any browser
    extension setting: anyone with access to your browser profile could read
    it. Rotate it (section "Updating the backend" in the deployment guide) if
    a device is lost.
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
  - No access to all sites, and nothing runs on a page until you open the
    popup on it.
- **Untrusted page data:** the page snapshot is validated and size-capped;
  the popup writes text with `textContent`, never as HTML.
- **Links:**
  - Open Existing and Open in Notion accept only `https` links on
    `notion.so`/`notion.site`.
  - They open with `rel="noopener noreferrer"`.
- **CSP:** extension pages load only local scripts, with no inline script or
  handlers. `theme-init.js` is a separate file for that reason.
- **No analytics, tracking or telemetry** of any kind.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| Footer: **Backend ● Unreachable** | Is the API running and is the URL in Settings right? Locally: `npm run dev:backend` and `curl http://localhost:3000/health`. A free hosted instance may be asleep: wait a minute and **Retry** |
| **Token ● Invalid** | The token in Settings must equal `API_TOKEN` in the backend's environment |
| **No host access** / **Grant host access** | Click it and allow access to the backend address. For a custom URL this is asked when saving Settings |
| "Use HTTPS for a backend on another computer" | Settings only accepts `https://` for a remote API; `http://` is only for localhost |
| "Could not load the Notion options… Notion is not configured" | Set `NOTION_TOKEN` and `NOTION_DATABASE_ID` and restart the API |
| "Notion could not find the database, or it is not shared with the integration" | Wrong `NOTION_DATABASE_ID` (often the template's), or the connection was not added: step 3 |
| "…is a database ID, not a page or data source ID" | You used the page's ID, not the database's: step 4 |
| `422 UNKNOWN_OPTION` | The Notion options changed while the popup was open: **Reload options** |
| "Could not check whether this link is already in the Content Library" | Nothing was saved. Fix the reason shown and choose Save to Notion again |
| Unconfirmed save | Check Content Library in Notion; if the page is missing, **Enable saving again** |
| "Page details could not be extracted" | Restricted pages (browser stores, `chrome://`, PDFs) fall back to the tab's title and URL |
| Firefox add-on gone after restart | Temporary add-ons are removed on restart; load it again |
| Backend refuses to start: "API_TOKEN is still the example value" | Generate a real token: step 5 |

More, including every Notion error message:
[docs/deployment.md](docs/deployment.md#10-troubleshooting).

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
docs/
  deployment.md
  store/                                 store listings, privacy policy, checklist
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
scripts/{build,package,build-backend,backend-url}.mjs
render.yaml                              optional Render Blueprint (not applied)
dist/                                    generated, gitignored
```

## Verification status

**Automated** means the Vitest suites, typecheck, builds, lint and packaging.
The popup and settings page also have behavioural tests
(`extension/tests/dom/`) that run their real HTML and scripts in happy-dom
against a fake browser API and background.
**Rendered** means the built extension in real headless Chrome 158 and
Firefox, against a mock backend (layout, themes and flows, not real Notion).
**Manual** means a person in a normal browser profile.

| Area | Automated | Rendered (Chrome / Firefox) | Manual (Chrome / Firefox) |
| --- | --- | --- | --- |
| Extraction (YouTube, playlist, Medium, Substack, blogs) | yes | n/a | YouTube video, YouTube in-page navigation, unsupported pages (both); Medium (Firefox). Others not yet |
| Schema discovery and page creation | yes | n/a | Backend save verified against real Notion during development; popup save not recorded |
| Duplicate detection, Open Existing, Save Anyway | yes | yes / yes | Not recorded. Real-Notion duplicate detection still needs confirmation |
| Preferences, Reset preferences | yes | yes / yes | Not recorded |
| Light/dark theme, persistence, system default | yes | yes / yes | Reviewed by the owner in both browsers |
| 348 px layout, no clipping or horizontal overflow | yes (CSS rules) | yes / yes | Reviewed by the owner in both browsers |
| Production backend build: auth, rate limit, `TRUST_PROXY`, shutdown | yes | n/a | Run locally from `backend/dist/server.js`; **not yet on a real host** |
| Production extension build, packaging, Firefox lint | yes | n/a | n/a |
| Hosted deployment | n/a | n/a | **Not deployed** |
