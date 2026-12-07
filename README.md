# Second Brain Capture

One Chrome/Firefox extension and one Express API for saving pages into an
existing Notion database called **Content Library**.

**Current status: Phases 1–4 are complete. Phase 5: remembered choices are
complete; duplicate URL detection is implemented and awaiting manual testing
against the real Content Library — see
[Duplicate detection](#duplicate-detection-phase-5).**

The extension does not write to Notion yet.

- **Phase 1** built the shared foundation: the monorepo, the two builds, the
  compatibility layer, token-authenticated backend endpoints, the options page,
  and a popup that reports backend and token health.
- **Phase 2** added active-tab detection: the popup shows the current page's
  title, URL and detected site, and explains why a page cannot be saved.
- **Phase 3** reads the page itself. Site extractors for YouTube, Medium,
  Substack and generic blogs produce a title, clean URL, suggested type,
  description and publication. The popup shows them in an editable review form.
  Edits live only while the popup is open; nothing is saved yet.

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
- `extension/src/compat/` (the namespace, messaging and script-injection wrappers)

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

Phase 3 request flow:

```
popup → background (GET_PAGE_METADATA)
      → tabs.query → classify URL (unsupported pages stop here, nothing injected)
      → scripting.executeScript(collectPageSnapshot)   top frame, isolated world
      → parsePageSnapshot (untrusted input) + same-document check
            └─ on refusal, error or bad data: snapshot built from the tab's title/URL
      → selectExtractor(url).extract()   youtube | medium | substack | generic
            └─ YouTube page data looks stale → backend GET /api/youtube/oembed
      → { metadata, extractor, snapshotSource } → popup review form
```

The popup sends `GET_STATUS`, `GET_ACTIVE_PAGE` and `GET_PAGE_METADATA` in
parallel, so the tab's title and URL appear at once and the extracted details
replace them when ready.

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

Edit `backend/.env` and set a real `API_TOKEN`. For Notion (Phase 4), also set
`NOTION_TOKEN` (the internal integration secret) and `NOTION_DATABASE_ID` (the
Content Library database ID or its URL), and add the integration to the
database under ••• → Connections. The backend starts without the Notion
settings. Generate an API token with:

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

## Phase 3: metadata extraction

### What is extracted

Every extractor returns the same shape (`extension/src/extractors/types.ts`):

| Field | Notes |
| --- | --- |
| `title` | Site suffixes such as " - YouTube" and YouTube's "(3)" notification count removed; max 300 characters |
| `url` | Normalised: `utm_*`, `si`, `fbclid` and `gclid` removed; `v`, `list`, `t` and the fragment kept. Canonical links are used only when they stay on the same site |
| `type` | Suggested `Video`, `Course`, `Blog` or `Podcast`, or `null` when it cannot be told reliably |
| `description` | From Open Graph, Twitter, meta description or Schema.org; max 1,000 characters |
| `publication` | Channel, publication or site name. For a YouTube playlist, only the owner shown in the playlist header; empty if that cannot be read |
| `thumbnailUrl` | Extracted but not shown yet |
| `warning` | Set when the details may be unreliable |

| Extractor | Matches | Type rules |
| --- | --- | --- |
| `youtube` | `youtube.com`, its subdomains, `youtu.be` | `watch?v=` (also with `&list=`) → Video; `/playlist?list=` → Course; `/podcasts` or clear podcast markers → Podcast. A playlist with "podcast" only in its title stays Course. Channel, search and home pages → `null` |
| `medium` | `medium.com` and subdomains | Blog |
| `substack` | `substack.com` and subdomains | Blog; publication from `og:site_name`, then publisher, then the subdomain |
| `generic` | Everything else (fallback) | Blog |

Medium and Substack publications on custom domains use the generic extractor.
YouTube Shorts are out of scope.

### How the page is read

`collect-page-snapshot.ts` is a self-contained function that
`scripting.executeScript` serialises and runs in the tab's top frame, in the
extension's isolated world, using the `activeTab` grant from the toolbar click.
It collects the document title, meta tags, the canonical link, JSON-LD and
microdata (kept as separate nodes so a site's WebSite or Organization data never
replaces the article's), and a few YouTube elements.

The background treats the result as untrusted: `validate-snapshot.ts` checks
every field's type, caps sizes, and discards the snapshot if it describes a
different page than the tab. Restricted pages (such as extension stores),
injection errors and bad results all fall back to the tab's title and URL, and
the popup says so.

### YouTube in-page navigation

YouTube changes videos without reloading, so its `<head>` metadata can still
describe the previous video. The YouTube extractor compares the visible heading,
`document.title` and `og:title`, and checks whether the canonical link names a
different video. If they disagree it drops the head data, uses the current title
and asks the backend's `/api/youtube/oembed` route for the video's details. If
that is unavailable, the popup shows a warning to check the title. The extension
never contacts YouTube itself.

### Review form

The popup shows the extracted details as a form:

- **Title**, **URL** and **Type** are editable. Title and URL are checked as you
  type (required; URL must be `http://` or `https://`). Type is a choice of
  Video, Course, Blog, Podcast or Not set, pre-selected from the suggestion.
- **Publication** and **Description** are shown read-only when available.
- Edits are kept only while the popup is open. Pressing Enter does not reload
  the popup. Saving arrives in Phase 4.

Unsupported pages keep the Phase 2 explanation and show no form.

### Permissions

Phase 3 adds `scripting`, used only with the `activeTab` grant. Neither browser
gets access to all sites: the only required host permissions are for the
backend on `localhost:3000`/`127.0.0.1:3000`, plus optional ones for a custom
backend URL.

### Phase 3 acceptance

**Manual** means tested by hand in a normal browser profile. **Automated** means
covered by the Vitest suite, which uses fixture snapshots and mocked browser APIs
and makes no network requests.

| Acceptance item | Chrome | Firefox | Automated | Notes |
| --- | --- | --- | --- | --- |
| Extension loads, backend connected, token valid | [x] | [x] | yes | Manual |
| Unsupported pages show a reason and no form | [x] | [x] | yes | Manual |
| YouTube video: title, URL, type Video | [x] | [x] | yes | Manual |
| YouTube in-page navigation A → B shows B | [x] | [x] | yes | Manual |
| Medium article → Blog | [ ] | [x] | yes | Manual in Firefox |
| Substack post → Blog with publication | [ ] | [ ] | yes | Not yet tested by hand |
| Personal/engineering blog → Blog | [ ] | [ ] | yes | Not yet tested by hand |
| YouTube playlist page → Course | [ ] | [ ] | yes | Not yet tested by hand |
| `watch?v=…&list=…` → Video, `list` kept | [ ] | [ ] | yes | Not yet tested by hand |
| Tracking parameters removed from URL | [ ] | [ ] | yes | Not yet tested by hand |
| Editable Title/URL/Type; Publication and Description shown | [ ] | [ ] | logic and markup only | New; no DOM test environment |
| Stale YouTube page with backend down shows a warning | [ ] | [ ] | yes | Optional |
| Restricted page falls back to tab title and URL | [ ] | [ ] | yes | Optional |

---

## Phase 4: saving from the popup

The popup saves the reviewed page as a new Content Library page. The extension
only talks to the backend; it never calls Notion and never sees the Notion
token.

```
popup → background (GET_NOTION_SCHEMA) → GET /api/notion/schema  → dropdown options
popup → background (SAVE_PAGE)         → POST /api/pages          → new Notion page
```

- **Options are live.** Type, Status, Category and Next Action are filled from
  the schema the backend reads from Notion; nothing is hardcoded. Type starts
  at the extractor's suggestion and Status at "Later", each only if Notion has
  that option. Category and Next Action start empty. Rating is never shown or
  sent. Saving stays disabled until the options have loaded.
- **States.** Loading options → ready → saving (form locked, button disabled)
  → saved (message and an **Open in Notion** link, which is shown only for
  `notion.so`/`notion.site` links) or error (with the backend's explanation and
  a hint, and saving allowed again).
- **No duplicate saves by accident.** A completed save cannot be resubmitted
  until **Enable saving again** is chosen. Clicks while saving are ignored, and
  the background sends identical concurrent saves to the backend only once.
- **Unconfirmed saves.** If the backend times out (504), reports that Notion
  did not confirm the page, or does not answer within 45 seconds, the popup
  says the outcome could not be confirmed and asks you to check Content
  Library. It never resends on its own.

The logic lives in `extension/src/popup/save-form.ts` (options, defaults,
request, save state) and `extension/src/background/notion-api.ts` (backend
calls and error mapping). Both are unit-tested with the backend mocked.

### Remembered choices (Phase 5)

The popup remembers the last **Type**, **Category** and **Next Action** you
chose, in this browser's `storage.local` under its own `preferences` key
(`extension/src/storage/preferences.ts`). A choice is remembered when you
change that dropdown, and restored the next time the popup opens, but only if
Notion still has that option; an obsolete one is ignored and nothing is
substituted. A remembered Type takes priority over the extractor's suggestion.
Status is not remembered (it starts at "Later"), Why Saved? always starts
empty, and nothing is sent to the backend or Notion. **Reset preferences**
forgets all three and returns the form to its defaults, without touching the
backend URL or API token. Chrome and Firefox each keep their own preferences.

### Duplicate detection (Phase 5)

When you choose **Save to Notion**, the popup first asks the backend whether
the link is already in the Content Library (`POST /api/check-duplicate`):

- **New link:** the page is saved as before.
- **Already saved:** "This resource already exists in your Content Library."
  with the existing page's title and three choices. The form is locked while
  the warning is shown, and Save to Notion is disabled.
  - **Open Existing** opens the existing page in a new tab. Only an `https`
    link on `notion.so` or `notion.site` is ever opened; anything else is not
    offered.
  - **Save Anyway** creates a new, separate page with exactly the details that
    were checked (`allowDuplicate: true`). The existing page is not touched.
  - **Cancel** returns to editing.
- **Check failed** (backend or Notion unavailable, rate limit, unreadable
  reply): nothing is saved, the reason is shown, and Save to Notion tries
  again. A failed check is never treated as "no duplicate".

**What counts as a duplicate.** Both links are normalised with the same
function the extension uses when it extracts the URL
(`shared/src/url.ts`: tracking parameters `utm_*`, `fbclid`, `gclid` and `si`
removed; everything else, including YouTube `v`, `list`, `t` and `index`,
kept) and must then be exactly equal. The backend asks Notion only for
candidate pages whose Link contains the host and path and each query
parameter, then compares each candidate exactly, so another video on the same
`/watch` path, a longer path, or a different parameter value is not a match.
Pages in Notion's trash are not counted. There is no fuzzy matching.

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
| Metadata extraction | [x] | [x] | Phase 3; manual for YouTube and unsupported pages in both, Medium in Firefox |
| Editable review form | [ ] | [ ] | Phase 3; not yet tested by hand |
| Notion save | [ ] | [ ] | Phase 4; backend save verified against real Notion, popup save not yet tested by hand |
| Duplicate detection | [ ] | [ ] | Phase 5; not yet tested by hand or against real Notion |
| Preference persistence | [ ] | [ ] | Phase 5; not yet tested by hand |

---

## Backend API (current)

All `/api/*` routes require `x-api-token`. `/health` is public.

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /health` | No | `{ ok, service, version }` |
| `GET /api/ping` | Yes | `{ ok, authenticated }` |
| `GET /api/youtube/oembed?url=` | Yes | `{ ok, metadata: { title, thumbnailUrl, authorName, providerName } }` |
| `GET /api/notion/schema` | Yes | `{ ok, schema: { notionVersion, database, dataSource, properties, contract } }` |
| `POST /api/check-duplicate` | Yes | Read-only. `{ url }` → `{ ok, isDuplicate: false, normalizedUrl }` or `{ ok, isDuplicate: true, normalizedUrl, page: { id, url, title }, matchCount }` |
| `POST /api/pages` | Yes | Creates one new Content Library page: `201 { ok, created: true, page: { id, url } }`; `409 DUPLICATE` if the link exists, unless `allowDuplicate: true` |

`/api/notion/schema` (Phase 4) is read-only: it makes two `GET` requests to
Notion, retrieving the database and then its data source, and returns every
property with its type and its select, multi-select or status options. It also
checks the properties the extension needs (Title, Link, Type, Status,
Category, Next Action, Why Saved?, Rating) and reports any that are missing or
have an unexpected type. Requests use Notion API version `2026-12-01`, pinned
in `backend/src/services/notion/notion-client.ts`. Missing configuration
returns 503 `NOTION_ERROR`; Notion failures (bad token, database not shared,
no data source) return 502 `NOTION_ERROR` with a plain explanation; Notion
rate limits return 503 `RATE_LIMITED`. The Notion token is never sent to the
extension or included in responses.

`POST /api/pages` (Phase 4) takes `title`, `url` (http/https), `type`,
`status`, `category`, `nextAction` and an optional `whySaved`. Any other
field, including `rating`, is rejected with 400 `VALIDATION`. Before writing it
reads the live schema and checks each choice against the property's current
options by exact name; an unknown choice returns 422 `UNKNOWN_OPTION` and
nothing is written. This matters because Notion would otherwise silently add
the unknown option to the database. The page is created with
`parent: { type: "data_source_id", data_source_id }`; Rating is never set and
existing pages are never updated. Saves are not retried automatically: after a
timeout (504) or lost connection the page may already exist, and the error
says so.

Unless `allowDuplicate` is exactly `true`, `POST /api/pages` then runs the same
duplicate check as `/api/check-duplicate` and refuses a link that is already in
the Content Library with 409 `DUPLICATE`, including the existing page as
`error.existingPage: { id, url, title }`. This also catches a page added after
the popup's own check. `allowDuplicate` skips only that check: token, field
validation and option validation still apply, and it is never sent to Notion.
If the duplicate check itself fails, nothing is created and the error is a
definite failure (502 `NOTION_ERROR`, or 503 `RATE_LIMITED`).

`/api/youtube/oembed` accepts only YouTube video URLs (`watch`, `youtu.be`,
`embed`, `live`; 11-character ID) and rewrites them to a canonical watch URL
before contacting YouTube's fixed oEmbed endpoint, so it cannot be used to
fetch arbitrary addresses. The request refuses redirects, times out after 5
seconds and caps the response size. Bad input returns 400 `VALIDATION`; any
YouTube failure returns 502 `INTERNAL`.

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
│   │   ├── services/youtube-oembed.ts
│   │   ├── utils/api-error.ts
│   │   ├── app.ts
│   │   └── server.ts
│   └── tests/
│       ├── app.test.ts
│       └── youtube-oembed.test.ts
├── extension/
│   ├── assets/
│   │   ├── icon.svg
│   │   └── icons/icon-{16,32,48,128}.png
│   ├── manifests/
│   │   ├── manifest.chrome.json
│   │   └── manifest.firefox.json
│   └── src/
│       ├── background/
│       │   ├── index.ts
│       │   └── youtube-oembed.ts      # backend oEmbed client
│       ├── compat/
│       │   ├── browser.ts
│       │   ├── messaging.ts
│       │   └── scripting.ts           # executeScript wrapper
│       ├── extractors/
│       │   ├── collect-page-snapshot.ts   # runs in the page
│       │   ├── validate-snapshot.ts
│       │   ├── registry.ts
│       │   ├── youtube.ts, medium.ts, substack.ts, generic.ts
│       │   └── helpers.ts, url.ts, youtube-url.ts, snapshot.ts, types.ts
│       ├── options/
│       ├── page/
│       │   ├── active-page.ts
│       │   ├── page-info.ts
│       │   └── page-metadata.ts
│       ├── popup/
│       │   ├── popup.html, popup.css, popup.ts
│       │   └── review-form.ts         # review field logic
│       ├── storage/settings.ts
│       ├── utils/errors.ts
│       └── messages.ts
├── extension/tests/
│   ├── fixtures/snapshots.ts
│   ├── extractors/, background/, compat/, popup/
│   ├── active-page.test.ts
│   ├── page-info.test.ts
│   └── page-metadata.test.ts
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

Phase 3, run on 6 December 2026:

- [x] `npm run typecheck` — all three workspaces pass
- [x] `npm test` — 5 shared + 37 backend + 362 extension tests (404 total) pass
- [x] `npm run build` — `dist/chrome` and `dist/firefox` built
- [x] `npm run lint:firefox` — 0 errors, 0 warnings
- [x] Manual, Chrome and Firefox — loading, backend and token, unsupported pages, YouTube video, YouTube in-page navigation A → B
- [x] Manual, Firefox — Medium article
- [ ] Manual — Substack, personal blog, playlist page, `watch?v&list`, tracking-parameter removal, editable review form

---

## Security notes

- The Notion integration token lives only in `backend/.env` and is used only by
  the backend. No endpoint returns it, and the schema endpoint only reads.
- The extension stores the backend URL and API token in `storage.local`. Any
  code running in the extension's own origin can read that token; this is the
  same trust model as the extension itself. Do not use a shared production token
  for personal use.
- CORS is open, but every `/api/*` route is token-gated.
- Host permissions are requested for the backend origin only. The popup does not
  request access to every site.
- `activeTab` is declared and used to read the current tab after the action is
  invoked. Phase 3 adds `scripting` to run the snapshot collector in that tab
  only; it gives no access to other tabs or sites.
- Data returned from the page is treated as untrusted and validated before use.
  The popup writes it with `textContent` and form values, never as HTML.
- The backend's oEmbed route accepts only YouTube video URLs, so it cannot be
  used to fetch arbitrary addresses.

---

## Deliberately not built yet

Phases 4–7 remain:

1. Notion schema fetch, select validation, page creation, the save form, and
   backend tests.
2. Preferences, duplicate warning, saved/error states (implemented; duplicate
   detection awaiting manual verification).
3. Full Chrome/Firefox compatibility pass.
4. Packaging (ZIP), README finalization, and fresh-clone verification.

No PostgreSQL, Redis, AI summaries, auto-categorization, search, reading
progress, recommendations, or quick-save will be added.
