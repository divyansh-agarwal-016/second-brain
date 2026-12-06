# Second Brain Capture

One Chrome/Firefox extension and one Express API for saving pages into an
existing Notion database called **Content Library**.

**Current status: Phase 1 implementation complete and smoke-tested in headless
Chrome and Firefox. Please do one manual developer-mode check in your own
browsers — see [Phase 1 acceptance](#phase-1-acceptance).**

The extension does not write to Notion yet. Phase 1 is the shared foundation:
the monorepo, the two builds, the compatibility layer, token-authenticated
backend endpoints, the options page, and a popup that reports backend and token
health.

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
npm test                # backend tests (Vitest + supertest)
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

Phase 1 does **not** implement tab detection, metadata extraction, Notion
writes, preferences, or duplicate detection. Those are Phases 2–5.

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
| Active tab detection | n/a | n/a | Phase 2 |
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
│       ├── popup/
│       ├── storage/settings.ts
│       ├── utils/errors.ts
│       └── messages.ts
├── shared/src/index.ts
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
- [x] `npm test` — 5/5 backend tests pass
- [x] `npm run build` — `dist/chrome` and `dist/firefox` built
- [x] `npm run lint:firefox` — 0 errors, 0 warnings
- [x] Chrome 158 (Chrome for Testing, headless) — unpacked extension loaded; options save, popup health, valid/invalid token, and no-settings states verified over CDP
- [x] Firefox 161 (headless) — temporary add-on installed via WebDriver; same options → background → backend → popup flow verified
- [x] Real backend requests from both browser popups — `/health` and `/api/ping`
- [ ] Host-permission prompt path — not exercised; the localhost permission was granted at install in both browsers
- [ ] Manual developer-mode load in a normal desktop profile — recommended before accepting Phase 1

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
- `activeTab` and `scripting` are declared now for Phase 2 but are unused in
  Phase 1.

---

## Deliberately not built yet

Phases 2–7 remain:

1. Active-tab URL/title extraction.
2. Site extractors (YouTube, Medium, Substack, generic) and fixtures.
3. Notion schema fetch, select validation, page creation, and backend tests.
4. Preferences, duplicate warning, saved/error states.
5. Full Chrome/Firefox compatibility pass.
6. Packaging (ZIP), README finalization, and fresh-clone verification.

No PostgreSQL, Redis, AI summaries, auto-categorization, search, reading
progress, recommendations, or quick-save will be added.
