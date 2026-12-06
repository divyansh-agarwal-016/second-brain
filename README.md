# Second Brain Capture

One Chrome/Firefox extension and one Express API for saving pages into an
existing Notion database called **Content Library**.

**Current status: Phase 2 implementation complete. Phase 1 and Phase 2 were both
smoke-tested in headless Chrome and Firefox. Please do one manual
developer-mode check in your own browsers — see
[Phase 1 acceptance](#phase-1-acceptance) and
[Phase 2 acceptance](#phase-2-acceptance).**

The extension does not write to Notion yet. Phase 1 built the shared foundation:
the monorepo, the two builds, the compatibility layer, token-authenticated
backend endpoints, the options page, and a popup that reports backend and token
health. Phase 2 adds active-tab detection: the popup shows the current page's
title, URL, hostname, and detected site (YouTube, Medium, Substack, or generic),
and explains why a page cannot be saved.

---

## Architecture

npm workspaces monorepo with three packages:

| Package | Responsibility |
| --- | --- |
| `shared/` | Zod schemas, types and constants for the HTTP contract |
| `backend/` | Express + TypeScript API; the only place a Notion token will live |
| `extension/` | One TypeScript source tree, bundled twice |

The extension is bundled by esbuild into two self-contained builds:

- `dist/chrome/` uses `background.service_worker`.
- `dist/firefox/` uses `background.scripts` as an event page.

Browser-specific knowledge is confined to:

- `extension/manifests/manifest.chrome.json`
- `extension/manifests/manifest.firefox.json`
- `extension/src/compat/` (the namespace and messaging wrappers)

There is no `if (isFirefox)` branch anywhere in the application code.

Phase 1 request flow:

```
popup → background (runtime.sendMessage)
      → permission check → fetch /health and /api/ping
      → status response → popup
```

Phase 2 request flow:

```
popup → background (GET_ACTIVE_PAGE)
      → tabs.query({ active: true, lastFocusedWindow: true })
      → classify URL/title in page/page-info.ts
      → page response → popup
```

The background listener uses `sendResponse` and returns `true` so Chrome and
Firefox both keep the message channel open. The sender uses the promise form of
`runtime.sendMessage`, which Chrome 99+ and Firefox both support.

### Browser differences handled in Phase 1

| Area | Chrome | Firefox | Implementation |
| --- | --- | --- | --- |
| Background | Service worker (MV3) | Event page via `background.scripts` | Two manifests, same stateless bundle |
| Extension ID | Assigned by Chrome | `browser_specific_settings.gecko.id` | Set only in the Firefox manifest |
| Host permissions | Granted at install, user-revocable | May not be granted under MV3 | `permissions.contains` in background; request from Settings/popup user gesture |
| Namespace | `chrome.*` | `browser.*` | `src/compat/browser.ts` exports one object |
| Origin | `chrome-extension://<id>` | Random `moz-extension://<uuid>` per install | Auth by `x-api-token`, never by Origin |
| Icons | PNG required | PNG accepted | 16/32/48/128 PNGs |

Documentation was checked on 6 December 2026 against MDN WebExtensions, Chrome
extension docs, and the Notion API versioning docs. Relevant findings:

- Firefox MV3 still does not support `background.service_worker`; it uses
  `background.scripts`.
- Firefox now expects
  `browser_specific_settings.gecko.data_collection_permissions`. This extension
  transmits page metadata to the user's backend, so the Firefox manifest
  declares `websiteActivity` and `websiteContent` rather than `none`.
- `optional_host_permissions` is supported from Firefox 128, and
  `data_collection_permissions` from Firefox 140. That is why the Firefox
  minimum is 140, not the brief's 115.
- Chrome permissions promises are available from Chrome 96; the extension's
  minimum is Chrome 114.
- The latest Notion API version at the time of writing is `2026-12-01`, while
  the JavaScript SDK default is `2025-09-03`. The Notion layer is Phase 4; it
  will pin a version explicitly before any database or data-source code is
  written. No Notion code exists yet.

### Extension CSP and Zod

Firefox MV3 enforces `script-src 'self'` for extension pages, so `eval` and
`new Function` are blocked. Zod v4 normally probes `new Function("")` when it
creates an object schema to decide whether to JIT-compile parsers. Firefox
reports that caught probe as a CSP violation in `background.js`. The shared
contract calls `z.config({ jitless: true })` at import time, which skips the
probe and keeps parsing interpreted. The CSP is unchanged and no `unsafe-eval`
is added; a shared test asserts the setting stays enabled.

---

## Setup

Prerequisites:

- Node.js 20 or newer (verified with Node 24.18)
- Chrome 114 or newer
- Firefox 140 or newer

The brief suggested Firefox 115+, but two required manifest features are newer:
`optional_host_permissions` arrived in Firefox 128 and
`browser_specific_settings.gecko.data_collection_permissions` requires Firefox
140. Declaring 140 keeps the manifest honest and `web-ext lint` clean. The
`gecko_android` minimum is 142 only because the manifest validator requires
that version for those keys; Android is not an acceptance target and was not
tested.

```bash
npm install
cp backend/.env.example backend/.env
```

Edit `backend/.env` and set a real `API_TOKEN`. Generate one with:

```bash
openssl rand -hex 32
```

Start the backend:

```bash
npm run dev:backend
```

The API listens on `http://localhost:3000` by default.

Verify it:

```bash
curl -s http://localhost:3000/health
# {"ok":true,"service":"second-brain-capture-api","version":"0.1.0"}

curl -s -H "x-api-token: YOUR_TOKEN" http://localhost:3000/api/ping
# {"ok":true,"authenticated":true}
```

A missing or wrong token returns HTTP 401 with the shared error shape. The
`API_TOKEN` value must only live in `backend/.env`; `.env` is gitignored.

---

## Build

```bash
npm run build:chrome    # dist/chrome/
npm run build:firefox   # dist/firefox/
npm run build           # both
```

Both builds bundle the same source. The build script also verifies that every
file referenced by the manifest exists in the output.

Other commands:

```bash
npm run typecheck       # all workspaces
npm test                # shared + backend + extension tests (Vitest)
npm run lint:firefox    # web-ext lint --source-dir dist/firefox
```

---

## Load and test in Chrome

1. Start the backend (`npm run dev:backend`).
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and choose `dist/chrome/`.
5. Click the extension icon.
6. It should say the backend is unreachable until settings are saved, or show
   the token as **Not set**.
7. Click **Settings**, keep `http://localhost:3000`, paste the `API_TOKEN` from
   `backend/.env`, and click **Save settings**.
8. Reopen the popup. It should show **Connected** and **Valid**.

Chrome grants the default localhost host permission at install. If host access
is ever withheld, the popup shows **Grant host access**.

## Load and test in Firefox

1. Start the backend.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…**.
4. Choose `dist/firefox/manifest.json`.
5. Open the extension popup.
6. Open **Settings**, keep the default URL, paste the token, and click **Save
   settings**. Firefox should ask for host access for `http://localhost:3000`.
7. Grant it. Reopen the popup. It should show **Connected** and **Valid**.

Firefox MV3 host permissions were granted at install in the Firefox 161 test run,
so saving did not prompt. The popup still offers **Grant host access** and the
background reports a clear error if the permission is missing. A temporary
add-on is removed when Firefox restarts; reload it from `about:debugging` after
each build.

---

## Phase 1 acceptance

Automated smoke tests were run on 6 December 2026 against the built output. They
drove the real extension pages in headless Chrome for Testing 158 and headless
Firefox 161 through WebDriver, against the real backend. A manual check in your
normal browser profile is still worthwhile before you accept Phase 1.

| Acceptance item | Chrome | Firefox | Notes |
| --- | --- | --- | --- |
| `dist/chrome` / `dist/firefox` loads in developer mode | [x] | [x] | Chrome unpacked load; Firefox temporary add-on |
| Popup opens and shows backend health | [x] | [x] | Showed Connected · v0.1.0 with the backend running |
| Popup shows token status | [x] | [x] | Not set → Valid → Invalid tested |
| Settings save backend URL and token | [x] | [x] | Saved to `storage.local` and verified |
| Host permission is requested when missing | [ ] | [ ] | Not exercised: the localhost host permission was already granted |
| `web-ext lint` is clean | n/a | [x] | 0 errors, 0 warnings |

Phase 1 does **not** implement metadata extraction, Notion writes, preferences,
or duplicate detection. Those are Phases 3–5.

---

## Phase 2: active page detection

When the popup opens it asks the background for the current page. The background
queries the active tab in the last focused window and classifies it with two pure
modules:

- `extension/src/page/page-info.ts` — parses and classifies a URL. It recognises
  `youtube.com`/`youtu.be` and their subdomains as **YouTube**,
  `medium.com` subdomains as **Medium**, `substack.com` subdomains as
  **Substack**, and any other `http:`/`https:` page as a generic **Web page**.
- `extension/src/page/active-page.ts` — turns a tab snapshot into a response,
  including plain-language reasons for missing tabs and unsupported URLs.

Supported pages show a title, a URL, and a site badge. Unsupported pages (browser
pages like `chrome://` or `about:`, extension pages, local files, `ftp:`, or a
tab with no exposed URL) show a short explanation instead. Detection is
read-only: it does not read page content, does not fetch the page, and does not
contact the backend or Notion.

Phase 2 adds no new permissions. It uses the existing `tabs` access and the
`activeTab` grant that the action already has.

### Phase 2 acceptance

| Acceptance item | Chrome | Firefox | Notes |
| --- | --- | --- | --- |
| Popup shows the active tab's title and URL | [x] | [x] | Real pages verified over CDP and WebDriver |
| YouTube page shows the YouTube badge | [ ] | [x] | Firefox: real `https://www.youtube.com/` |
| Medium page shows the Medium badge | [ ] | [x] | Firefox: real `https://medium.com/` |
| Substack page shows the Substack badge | [ ] | [x] | Firefox: real `https://substack.com/` |
| Generic blog shows the Web page badge | [x] | [x] | Chrome local page; Firefox `overreacted.io` |
| Browser/extension/local page shows a clear reason | [x] | [x] | Chrome `chrome://version`; Firefox `about:blank` |
| URL classification and response building | [x] | [x] | 37 unit tests across both packages |

Chrome's `activeTab` grant only applies after a real toolbar click. Automated
Chrome runs therefore verified detection on host-permitted pages (a localhost
test page) rather than by clicking the toolbar. The popup code and background
query are identical in both browsers.

---

## Compatibility checklist

This checklist is maintained across phases. A row is checked only for a browser
that was actually tested. `n/a` means the feature is not implemented yet.

| Feature | Chrome | Firefox | Notes |
| --- | --- | --- | --- |
| Developer-mode install | [x] | [x] | Automated: unpacked Chrome load, Firefox temporary add-on |
| Popup opens | [x] | [x] | Phase 1 |
| Settings storage (`storage.local`) | [x] | [x] | Phase 1 |
| Backend requests | [x] | [x] | `/health` and `/api/ping` from the popup |
| Host permission prompt | [ ] | [ ] | Not exercised; permission was already granted |
| Error handling / plain-language errors | [x] | [x] | 401 and no-token states tested |
| Active tab detection | [x] | [x] | Phase 2; title, URL, hostname, site |
| Metadata extraction | n/a | n/a | Phase 3 |
| Notion save | n/a | n/a | Phase 4 |
| Duplicate detection | n/a | n/a | Phase 5 |
| Preference persistence | n/a | n/a | Phase 5 |

---

## Backend API (current)

All `/api/*` routes require `x-api-token`. `/health` is public.

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /health` | No | `{ ok, service, version }` |
| `GET /api/ping` | Yes | `{ ok, authenticated }` |

Errors always use:

```json
{ "ok": false, "error": { "code": "UNAUTHORIZED", "message": "..." } }
```

Current codes: `UNAUTHORIZED`, `VALIDATION`, `UNKNOWN_OPTION`, `DUPLICATE`,
`NOTION_ERROR`, `RATE_LIMITED`, `INTERNAL`.

Authentication compares SHA-256 digests with `crypto.timingSafeEqual`, so the
comparison is constant-time. CORS allows any origin by design: Firefox's
extension origin is random per install, so the API token is the security
boundary, not CORS. `/api/*` is rate-limited to 120 requests per minute per
client.

---

## Project tree

```text
.
├── backend/
│   ├── .env.example
│   ├── src/
│   │   ├── config/env.ts
│   │   ├── middleware/auth.ts
│   │   ├── middleware/error-handler.ts
│   │   ├── utils/api-error.ts
│   │   ├── app.ts
│   │   └── server.ts
│   └── tests/app.test.ts
├── extension/
│   ├── assets/
│   │   ├── icon.svg
│   │   └── icons/icon-{16,32,48,128}.png
│   ├── manifests/
│   │   ├── manifest.chrome.json
│   │   └── manifest.firefox.json
│   └── src/
│       ├── background/index.ts
│       ├── compat/browser.ts
│       ├── compat/messaging.ts
│       ├── options/
│       ├── page/
│       │   ├── active-page.ts
│       │   └── page-info.ts
│       ├── popup/
│       ├── storage/settings.ts
│       ├── utils/errors.ts
│       └── messages.ts
├── extension/tests/
│   ├── active-page.test.ts
│   └── page-info.test.ts
├── shared/
│   ├── src/
│   │   ├── constants.ts
│   │   └── index.ts
│   └── tests/schemas.test.ts
├── scripts/build.mjs
├── dist/                  # generated, gitignored
├── package.json
├── tsconfig.base.json
└── README.md
```

---

## Verification log

Run on 6 December 2026:

- [x] `npm install` — 475 packages, no install failures
- [x] `npm run typecheck` — all three workspaces pass
- [x] `npm test` — 5 shared + 5 backend + 32 extension tests (42 total) pass
- [x] `npm run build` — `dist/chrome` and `dist/firefox` built
- [x] `npm run lint:firefox` — 0 errors, 0 warnings
- [x] CSP review — Zod's `new Function("")` probe disabled with `jitless`; simulated blocked-eval harness went from 1 probe call to 0, and Firefox 161 logged no CSP violations after the popup loaded the background
- [x] Chrome 158 (Chrome for Testing, headless) — unpacked extension loaded; options save, popup health, valid/invalid token, and no-settings states verified over CDP
- [x] Firefox 161 (headless) — temporary add-on installed via WebDriver; same options → background → backend → popup flow verified
- [x] Real backend requests from both browser popups — `/health` and `/api/ping`
- [x] Phase 2 Chrome — popup rendered a real localhost page's title, URL, and **Web page** badge; `chrome://version` produced the unsupported-page message
- [x] Phase 2 Firefox — real `youtube.com`, `medium.com`, `substack.com`, and `overreacted.io` pages each showed the correct site badge, title, and URL; `about:blank` showed the browser-page message
- [ ] Phase 2 Chrome YouTube/Medium/Substack — not exercised; those hosts need an `activeTab` grant that automation cannot trigger
- [ ] Host-permission prompt path — not exercised; the localhost permission was granted at install in both browsers
- [ ] Manual developer-mode load in a normal desktop profile — recommended before accepting Phase 2

Raw HTTP checks against the backend:

```text
GET  /health                         200 {"ok":true,"service":"second-brain-capture-api","version":"0.1.0"}
GET  /api/ping (no token)            401 {"ok":false,"error":{"code":"UNAUTHORIZED",...}}
GET  /api/ping (valid token)         200 {"ok":true,"authenticated":true}
GET  /nope                           404 {"ok":false,"error":{"code":"INTERNAL",...}}
POST /api/ping (bad JSON)            400 {"ok":false,"error":{"code":"VALIDATION",...}}
```

---

## Security notes

- The Notion integration token is not present anywhere yet. In Phase 4 it will
  go only in `backend/.env`.
- The extension stores the backend URL and API token in `storage.local`. Any
  code running in the extension's own origin can read that token; this is the
  same trust model as the extension itself. Do not use a shared production token
  for personal use.
- CORS is open, but every `/api/*` route is token-gated.
- Host permissions are requested for the backend origin only. The popup does not
  request access to every site.
- `activeTab` is declared and used to read the current tab's URL and title after
  the action is invoked. Phase 1 and Phase 2 do not request `scripting`; Phase 3
  will add it if metadata extraction needs it.

---

## Deliberately not built yet

Phases 3–7 remain:

1. Site extractors (YouTube, Medium, Substack, generic) and fixtures.
2. Notion schema fetch, select validation, page creation, and backend tests.
3. Preferences, duplicate warning, saved/error states.
4. Full Chrome/Firefox compatibility pass.
5. Packaging (ZIP), README finalization, and fresh-clone verification.

No PostgreSQL, Redis, AI summaries, auto-categorization, search, reading
progress, recommendations, or quick-save will be added.
