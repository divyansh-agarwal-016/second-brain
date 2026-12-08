# Second Brain Capture

Save the page you are reading or watching into your own **Notion Content
Library** in a few seconds, from Chrome or Firefox.

Open the extension on a YouTube video, a playlist, a Medium or Substack
article, or any blog or web page. It fills in a clean title and link and
suggests a type. You pick Type, Status, Category and Next Action from the
options in *your* Notion database, add an optional note on why you saved it,
and select **Save to Notion**. Each save adds a new page to your Content
Library.

> **Project status:** working and ready to deploy. The extension is **not
> published** in the Chrome Web Store or on Firefox Add-ons: you build it
> from this repository and load it into your browser yourself (both are
> explained below).

---

## Contents

1. [Features](#features)
2. [Screenshots](#screenshots)
3. [How it works](#how-it-works)
4. [Notion Content Library template](#notion-content-library-template)
5. [Prerequisites](#prerequisites)
6. [Notion setup](#notion-setup)
7. [Deploy the backend on Render](#deploy-the-backend-on-render)
8. [Run the backend on your own computer](#run-the-backend-on-your-own-computer)
9. [Install in Chrome](#install-in-chrome)
10. [Install in Firefox](#install-in-firefox)
11. [Configuration](#configuration)
12. [Security notes](#security-notes)
13. [Troubleshooting](#troubleshooting)
14. [Limitations and supported websites](#limitations-and-supported-websites)
15. [For developers](#for-developers)

More detail: [Deployment guide](docs/deployment.md) ·
[Store submission materials](docs/store/README.md) ·
[Privacy policy (draft)](docs/store/privacy-policy.md)

---

## Features

- **One-click capture** of YouTube videos and playlists, Medium and Substack
  articles, blogs and other web pages: title, link, and a suggested type.
- **Clean links:** tracking parameters such as `utm_*`, `fbclid` and `gclid`
  are removed. YouTube links are saved in one standard form
  (`youtube.com/watch?v=…`; `youtu.be` links and parameters such as `t` and
  `si` are dropped).
- **Your own options:** Type, Status, Category and Next Action are read live
  from your Notion database every time you open the popup. Change them in
  Notion and the extension follows. Nothing is hard-coded, and the extension
  never creates new options.
- **Duplicate check:** before saving, it looks for the same link in your
  Content Library. If it finds one, you can **Open Existing** or **Save
  Anyway**.
- **Optional note:** "Why are you saving this?" goes into the *Why Saved?*
  property.
- **Remembers your choices:** your last Type, Category and Next Action, per
  browser. Status starts at **Later**.
- **Edit before saving:** correct the title or link if the page's own data
  is wrong.
- **Light and dark themes:** follows your system setting, or choose one with
  the sun/moon button.
- **Safe saving:** existing Notion pages are never changed, the database's
  structure is never modified, and a save whose result is uncertain (for
  example after a timeout) is never retried automatically.
- **No analytics or tracking.**

## Screenshots

No screenshots are included in the repository yet. A shot list for them is
in [docs/store/screenshots.md](docs/store/screenshots.md).

## How it works

Second Brain Capture has **two separate parts**, and you need both:

```
Your browser                                Your backend                       Notion
┌──────────────────────────┐   HTTPS +    ┌──────────────────────────┐       ┌─────────────────┐
│ Browser extension        │  API token   │ Express backend          │       │ Your Content    │
│ (Chrome or Firefox)      │ ───────────► │ holds your Notion token  │ ────► │ Library database│
│ reads the page, shows    │              │ (on Render, or on your   │       │                 │
│ the form, sends the save │              │  own computer)           │       │                 │
└──────────────────────────┘              └──────────────────────────┘       └─────────────────┘
```

**A. The browser extension** (Chrome and Firefox)
- Installed in your browser, from this repository (it is not in the
  extension stores yet).
- When you open it on a page, it reads the page's title, link and
  description.
- Shows the form, sends your save to the backend, and shows the result.
- Knows only the backend's address and the backend's **API token**. It never
  sees your Notion token.

**B. The Express backend** (Node.js)
- A small web server, in `backend/`.
- Checks the API token on every request.
- Holds your **Notion token** and **database ID** and is the only part that
  talks to Notion.
- Runs on a hosting service such as **Render** (always reachable, from any
  computer), or on your own computer (for trying it out or for development).

> **Render hosts only the backend.** The extension is always installed in
> your browser. After deploying the backend, you enter its URL and API
> token in the extension's Settings.

**One backend serves one Notion database.** There are no user accounts and
no "Sign in with Notion". Everyone who uses Second Brain Capture with their
own Notion runs their own backend with their own Notion connection. Anyone
holding a backend's API token can add pages to that backend's database, so
never share yours.

## Notion Content Library template

**Template:**
<https://wiggly-fruitadens-61f.notion.site/Content-Library-Template-42ebf3596d2d803789a1e2cf6235ac24?source=copy_link>

This is the recommended starting point. It contains a **Content Library**
database with every property the extension needs.

- **Duplicate it** into your own Notion workspace. The extension works with
  **your copy**, never with the public template itself.
- **Create your own Notion connection** (integration) and give it access to
  your copy.
- Configure **your own** Notion token and database ID in **your** backend.
- **Never use someone else's Notion token, database ID or API token**, and
  never give yours to anyone.

### Required properties

The backend checks these before every save. Names must match exactly,
including capitals, spaces and the question mark in `Why Saved?`.

| Property | Notion type | Filled in by the extension |
| --- | --- | --- |
| `Title` | Title | The page title |
| `Link` | URL | The page link (also used for the duplicate check) |
| `Type` | Select | Your choice |
| `Status` | Select or Status | Your choice (starts at **Later** if that option exists) |
| `Category` | Select or Multi-select | Your choice |
| `Next Action` | Select, Multi-select or Status | Your choice |
| `Why Saved?` | Text | Your optional note (up to 2,000 characters) |
| `Rating` | Select or Number | Never set by the extension; for your own use in Notion |

If a property is missing, renamed or of the wrong type, saving stops and the
popup says which one. Rating must exist even though the extension does not
fill it in.

### Options in the template

| Property | Options |
| --- | --- |
| Type | Video, Podcast, Blog, Paper, Book, Course, Article |
| Status | Later, Current, Done |
| Category | Tech, Non-Tech |
| Next Action | Read & Summarize, Implement/Build Project, Watch & Summarize, Notes in Obsidian, Listen & Summarize |
| Rating | ⭐ to ⭐⭐⭐⭐ |

You can rename, add or remove **options** in your copy at any time. Each
choice property needs at least one option. The extension suggests a Type
(**Video**, **Course**, **Podcast** or **Blog**; see [supported
websites](#limitations-and-supported-websites)), but only when your database
has an option with that exact name. Your last chosen Type takes precedence
over the suggestion.

You can also build the database yourself instead of duplicating the
template, as long as it has the properties above.

## Prerequisites

- A **Notion** account, and a workspace where you are the **owner** (needed
  to create a connection; a personal workspace qualifies).
- **Chrome 114+** or **Firefox 140+** (desktop).
- **Node.js 20 or later** (tested with 24) and npm, to build the extension
  and run or deploy the backend.
- **Git**, to download this repository.
- For hosting: a **GitHub** account with your own copy (fork) of this
  repository, and a **Render** account. Not needed if you only run the
  backend on your own computer.

## Notion setup

### 1. Duplicate the template

1. Open the [Content Library template](https://wiggly-fruitadens-61f.notion.site/Content-Library-Template-42ebf3596d2d803789a1e2cf6235ac24?source=copy_link).
2. Select **Duplicate** (top right) and choose your workspace.

From now on, work only with your copy: a page called *Content Library
Template* containing the **Content Library** database.

### 2. Create a Notion connection

Notion calls this an *internal connection* (older pages say *internal
integration*).

1. Go to <https://app.notion.com/developers/connections>.
2. Select **New connection**. Name it, for example *Second Brain Capture*,
   choose the workspace with your copy, choose **API token** as the
   authentication method, and select **Create connection**.
3. On the **Configuration** tab, set the capabilities:
   - **Read content:** on (to read your options and check for duplicates).
   - **Insert content:** on (to create pages).
   - **Update content:** off (the extension never changes existing pages).
   - Comments: off. User information: **No user information**.
4. Copy the **API token** from the Configuration tab. This is your
   `NOTION_TOKEN`. Keep it private, for example in a password manager.

Notion's guide: [Internal connections](https://developers.notion.com/guides/get-started/internal-connections).
Notion renames menus from time to time; if a label differs, look for the
closest match.

### 3. Connect it to your database

A new connection can access nothing until you add it:

1. Open **your copy** of the template in Notion.
2. Select **•••** (top right) → **Connections** → **+ Add connection**, find
   your connection and confirm. The database inside the page is included.

(Alternatively: in the developer portal, your connection → **Content
access** → **Edit access** → select your copy.)

### 4. Find your database ID

1. In your copy, open the **Content Library** database as a full page
   (hover over the database title and select the open-as-full-page arrow).
2. Copy the link (**Share → Copy link**, or the address bar). It looks like
   `https://www.notion.so/<workspace>/<32 characters>?v=<…>`.
3. The 32 characters before `?v=` are your database ID. You can give the
   backend either that ID or the whole link as `NOTION_DATABASE_ID`.

> **Don't use the ID from the template link.** It belongs to the template's
> owner. Also don't use your copied page's own ID (the address before you
> open the database as a full page): the backend will report that it is a
> page, not a database.

### 5. Create an API token for your backend

`API_TOKEN` is a password you make up for your own backend; the extension
sends it with every request. Generate a long random one:

```bash
openssl rand -hex 32
# or, without openssl:
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

You now have three values: `NOTION_TOKEN`, `NOTION_DATABASE_ID` and
`API_TOKEN`. Never put them in Git, an issue, a screenshot or a chat. Next,
choose where the backend runs: [Render](#deploy-the-backend-on-render)
(recommended for daily use) or [your own
computer](#run-the-backend-on-your-own-computer).

## Deploy the backend on Render

[Render](https://render.com) runs the backend for you with HTTPS, so the
extension can reach it from any computer. **Only the backend goes on
Render**; the extension stays in your browser.

Full guide, including the optional `render.yaml` Blueprint, checks after
deploying, updates and rollback: **[docs/deployment.md](docs/deployment.md)**.
In short:

1. Fork this repository to your GitHub account.
2. In Render: **New → Web Service**, connect your fork, and enter:

| Setting | Value |
| --- | --- |
| Service type | Web Service |
| Language (runtime) | Node |
| Branch | `main` |
| Region | A US region (Oregon or Virginia) is closest to Notion's API. Cannot be changed later |
| Root Directory | *leave empty* (the repository root) |
| Build Command | `npm ci --include=dev && npm run build:backend` |
| Start Command | `npm run start:backend` |
| Instance type | Free |
| Health Check Path | `/health` (under **Advanced**; the grey `/healthz` is only placeholder text) |
| Instances | 1 (the default; the rate limiter keeps its counts in memory) |

3. Add these **environment variables**:

| Key | Value |
| --- | --- |
| `API_TOKEN` | Your API token from Notion setup step 5 |
| `NOTION_TOKEN` | Your Notion connection's API token |
| `NOTION_DATABASE_ID` | Your copy's database ID or link |
| `TRUST_PROXY` | `1` |
| `NODE_VERSION` | `24` |

   Don't set `PORT`: Render provides it. No quotes around values.

4. Select **Deploy web service** and wait until it shows **Live**. Your
   backend's address is shown at the top, in the form
   `https://<your-service-name>.onrender.com`. That is your **backend URL**
   (a placeholder here: yours will differ).
5. Check it in a browser: `https://<your-service-name>.onrender.com/health`
   should show `{"ok":true,...}`.
6. Install the extension ([Chrome](#install-in-chrome) or
   [Firefox](#install-in-firefox)) and enter this backend URL and your
   `API_TOKEN` in its Settings.

> **Render Free sleeps.** A free service spins down after about 15 minutes
> without requests. The next request wakes it, which takes around a minute:
> the popup shows **Backend ● Unreachable** meanwhile. Wait, then select
> **Retry**. Render's paid always-on instance avoids this (about $7/month;
> see the deployment guide).

Changed an environment variable? Render redeploys automatically. After
changing `API_TOKEN`, enter the new one in the extension's Settings too.

## Run the backend on your own computer

For trying it out, or for development. The extension can then only save
while this computer is on and the backend is running.

```bash
git clone <your fork's URL> second-brain
cd second-brain
npm install
cp backend/.env.example backend/.env
```

Edit `backend/.env` and set `API_TOKEN`, `NOTION_TOKEN` and
`NOTION_DATABASE_ID` (comments in the file explain each). Then:

```bash
npm run dev:backend       # starts http://localhost:3000
```

Check it: open <http://localhost:3000/health>. `backend/.env` is ignored by
Git. The backend reads it only at start-up: after editing it, stop the
backend (Ctrl+C) and run `npm run dev:backend` again.

To run your own backend on a server other than Render, see
[docs/deployment.md §12](docs/deployment.md#12-deploying-elsewhere): any host
with Node.js 20+, HTTPS and a single instance works.

| | Backend on Render (or another host) | Backend on your computer |
| --- | --- | --- |
| Reachable | From any computer, any time (after waking, on the free plan) | Only while your computer and the backend are running |
| Backend URL in the extension | `https://<your-service-name>.onrender.com` | `http://localhost:3000` (the default) |
| Where the Notion token lives | Render's environment variables | `backend/.env` |
| Best for | Daily use | Trying it out, development |

## Install in Chrome

The extension is not in the Chrome Web Store, so you build it and load it
yourself.

1. Build it (from the repository folder, after `npm install`):
   ```bash
   npm run build:chrome
   ```
   This creates `dist/chrome/`.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Select **Load unpacked** and choose the `dist/chrome` folder.
4. Pin the extension (puzzle-piece icon → pin) so its icon stays in the
   toolbar.
5. Configure it: see [Configuration](#configuration).

The extension stays installed after restarting Chrome. After rebuilding,
select the reload icon on its card in `chrome://extensions`.

## Install in Firefox

The extension is not on Firefox Add-ons (AMO).

1. Build it:
   ```bash
   npm run build:firefox
   ```
   This creates `dist/firefox/`.
2. Open `about:debugging#/runtime/this-firefox` and select **Load Temporary
   Add-on…**.
3. Choose `dist/firefox/manifest.json`.
4. Configure it: see [Configuration](#configuration).

**A temporary add-on is removed when Firefox restarts**; load it again each
time. A permanent install needs a version signed by Mozilla, which requires
choosing the add-on's permanent ID first: see
[docs/store/firefox-add-ons.md](docs/store/firefox-add-ons.md).

## Configuration

### Extension settings

Open **Settings**: click the extension's icon, then the gear in the popup.
(Also: Chrome → `chrome://extensions` → Details → Extension options; Firefox
→ `about:addons` → the extension → Options.)

| Setting | Value |
| --- | --- |
| **Backend URL** | Your backend's address: `https://<your-service-name>.onrender.com`, or `http://localhost:3000` for a local backend. Anything other than this computer must use `https://` |
| **API token** | The `API_TOKEN` from your backend's configuration |

Select **Save settings**. For a backend other than localhost, the browser
asks for permission to access that address: allow it. Then open the popup on
any page. The footer should show **Backend ● Connected** and **Token ●
Valid**, and the lists should show your Notion options.

The settings are stored only in this browser profile. The extension never
asks for your Notion token.

### Building with your backend URL built in (optional)

`npm run build:chrome` and `npm run build:firefox` make **development
builds**: their default backend is `http://localhost:3000`, and you change
it in Settings. A **production build** has your hosted backend as its
default and is only allowed to contact that address:

```bash
SBC_API_URL=https://<your-service-name>.onrender.com npm run build:prod
```

It refuses an `http://`, local or placeholder address. To create store-ready
ZIP files instead, see [docs/deployment.md §6](docs/deployment.md#6-build-and-package-the-extensions).

### Backend environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `API_TOKEN` | **Yes** | The password the extension sends. The backend won't start without it, or with the example value from `.env.example`; under 32 characters triggers a warning |
| `NOTION_TOKEN` | Yes, to save | Your Notion connection's API token |
| `NOTION_DATABASE_ID` | Yes, to save | Your copy's database ID or link |
| `TRUST_PROXY` | On a host | Number of proxies in front of the backend: `1` on Render. Leave unset locally. Never set it higher than the real number: see [docs/deployment.md](docs/deployment.md#trust_proxy) |
| `NODE_VERSION` | On Render | `24` |
| `NOTION_DATA_SOURCE_ID` | Rarely | Only if your database has several data sources |
| `PORT` | No | Default 3000; hosts set it |
| `CORS_ORIGINS` | No | Leave unset (only for a web page, not the extension, calling the API) |

Locally they are read from `backend/.env`; on a host, from its environment
variables. Without `NOTION_TOKEN` and `NOTION_DATABASE_ID` the backend still
starts, but saving reports that Notion is not configured.

## Security notes

- **Your Notion token stays in your backend.** It is never sent to the
  extension or included in any response or build.
- **The API token is the key to your backend.** Anyone who has it can add
  pages to your Content Library, read your database's options and look up
  titles already in it. Don't share it. If it leaks (or a device is lost),
  generate a new one, update `API_TOKEN` on the backend and in Settings.
- **The extension stores the API token in the browser's extension storage**,
  unencrypted, like any extension setting. Use it only in browser profiles
  you trust.
- **HTTPS only:** the extension refuses to send the token over plain `http://`
  except to this computer. Render provides HTTPS.
- **The backend:**
  - compares the token in constant time;
  - limits each client to 120 requests per minute;
  - accepts request bodies up to 64 KB;
  - lets other websites read nothing (CORS);
  - stores nothing, and never logs request contents or tokens.
- **What leaves your browser:** only when you save: the title, link, your
  four choices and your note, sent to **your** backend. Opening the popup
  sends no page data, except a YouTube video's link when its page data looks
  out of date (to look up the correct title). The page's description and
  text are never sent. Details: [privacy policy draft](docs/store/privacy-policy.md).
- **Permissions:** access to the current tab only when you open the popup
  (`activeTab`, `scripting`), local storage (`storage`), and your backend's
  address. No access to all websites, and nothing runs until you open the
  popup.
- **No analytics, tracking or telemetry.**

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| **Backend ● Unreachable** | Check the Backend URL in Settings. A free Render service may be asleep: wait a minute and select **Retry**. Locally: is `npm run dev:backend` running? |
| **Token ● Invalid** | The API token in Settings must equal `API_TOKEN` on the backend exactly |
| **Grant host access** in the footer | Select it and allow access to your backend's address |
| "Use HTTPS for a backend on another computer" | Use the `https://` address of your hosted backend |
| "Notion is not configured" | Set `NOTION_TOKEN` and `NOTION_DATABASE_ID` on the backend (on Render: Environment; locally: `backend/.env`, then restart) |
| "Notion could not find the database, or it is not shared with the integration" | Wrong database ID (often the template's), or the connection was not added to your copy: [Notion setup](#notion-setup) steps 3 and 4 |
| "…is a database ID, not a page or data source ID" | You used the page's ID; open the database as a full page and copy that link: step 4 |
| "Notion rejected the integration token" | `NOTION_TOKEN` is wrong or the connection was deleted; copy the API token again |
| "The Content Library no longer matches…" | A required property was renamed, deleted or changed type; the message names it. Restore it in Notion |
| `Status "…" is not an option` | Options changed in Notion while the popup was open: select **Reload options** |
| The Render deploy fails or the service won't start | Check the **Logs** tab. "API_TOKEN is required" or "still the example value": set a real `API_TOKEN`. Build errors: check the Root Directory is empty and the commands match the table above |
| Saving result unconfirmed (amber) | Check your Content Library in Notion; if the page is missing, select **Enable saving again** |
| Firefox: the extension disappeared | Temporary add-ons are removed on restart; load it again |
| A page shows a poor title | Select **Edit** and correct it before saving |

More, including every Notion error message:
[docs/deployment.md §10–11](docs/deployment.md#10-troubleshooting).

## Limitations and supported websites

**Recognised specially:**

| Site | What you get |
| --- | --- |
| YouTube videos | Video title and channel, link as `youtube.com/watch?v=…`, Type suggestion **Video** (**Podcast** when YouTube marks the page as a podcast) |
| YouTube playlists | Playlist title and owner, link as `youtube.com/playlist?list=…`, Type suggestion **Course** |
| Medium | Article title and publication, Type suggestion **Blog** |
| Substack | Article title and publication, Type suggestion **Blog** |
| Any other web page (blogs, documentation, news…) | Title from the page's metadata, cleaned link, Type suggestion **Blog**: change it if the page is something else |

**Limitations:**
- **One backend, one Notion database, one owner.** No user accounts, no
  "Sign in with Notion" (OAuth), no shared hosted service.
- **Not in the extension stores yet.** Chrome: load unpacked. Firefox:
  temporary add-on, unless you sign it yourself through Mozilla.
- **YouTube Shorts** are suggested as Video but keep their `/shorts/` link;
  they are outside the tested scope.
- **Browser pages, extension stores and PDFs** can't be read; the popup
  falls back to the tab's title and link.
- **Only new pages are created.** The extension never edits existing Notion
  pages and never fills in Rating.
- **Duplicates are matched by exact link** (after cleaning), not by title.
- **Render Free** spins down when idle; the first request takes about a
  minute.
- **Desktop browsers** only have been tested.

## For developers

```bash
npm install
npm run dev:backend           # backend with auto-restart, http://localhost:3000
npm run build                 # development builds: dist/chrome and dist/firefox
npm test                      # all tests (Vitest)
npm run typecheck             # TypeScript, all workspaces
npm run lint:firefox          # web-ext lint on dist/firefox
npm run build:backend         # production backend bundle: backend/dist/server.js
npm run start:backend         # run that bundle
SBC_API_URL=https://<your-api> npm run package   # store ZIPs in dist/packages/
```

**Repository layout:**

```text
backend/      Express API: the only code that talks to Notion
extension/    browser extension; one source for Chrome and Firefox
  manifests/  manifest.chrome.json, manifest.firefox.json
shared/       request/response schemas and the URL cleaner, used by both
scripts/      build, package and backend-bundle scripts
docs/         deployment guide; store/ has store listings and the release checklist
render.yaml   optional Render Blueprint
```

**Backend API** (all `/api/*` routes need the `x-api-token` header):

| Route | Purpose |
| --- | --- |
| `GET /health` | Public status: `{ ok, service, version }` |
| `GET /api/ping` | Checks the token |
| `GET /api/notion/schema` | Read-only: your database's properties and options |
| `POST /api/check-duplicate` | Read-only: is this link already saved? |
| `POST /api/pages` | Creates one page |
| `GET /api/youtube/oembed` | Current title of a YouTube video |

Errors always have the form
`{ "ok": false, "error": { "code": "…", "message": "…" } }`.

**Browser differences** are limited to the two manifests, `extension/src/compat/`
and one Chrome-only stylesheet (`extension/src/popup/popup.chrome.css`).
Chrome uses a service worker, Firefox an event page.
