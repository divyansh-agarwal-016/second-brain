# Release checklist

Status as of the deployment-preparation audit (2026-12-07, uncommitted
working tree on top of `8bb87cb`). Update the status column as you go.

**PASS:** verified. **FAIL:** verified broken. **BLOCKED:** waiting on a
decision or an external step. **NOT TESTED:** not yet verified.

"Stand-in URL" means production builds were made with
`https://sbc-verify-placeholder.onrender.com`, which is not a real
deployment, only to verify the build. The packages were deleted afterwards.

## A. Backend

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| A1 | Unit and integration tests (shared 36, backend 282, extension 735) | PASS | `npm test` |
| A2 | Typecheck, all workspaces | PASS | `npm run typecheck` |
| A3 | Production bundle builds | PASS | `npm run build:backend` → `backend/dist/server.js` |
| A4 | `/health` public; `/api/*` 401 without or with a wrong token | PASS | Local run of the production bundle |
| A5 | Rate limit 429 with `Retry-After` after 120 requests/min | PASS | Local run, 125 requests |
| A6 | `TRUST_PROXY=1` behind one proxy resists spoofed `X-Forwarded-For` | PASS | Local stand-in load balancer; `2` shown to be bypassable |
| A7 | 64 KB body limit (413), 404 for unknown routes, `nosniff`, `no-store`, no `X-Powered-By` | PASS | Local run |
| A8 | CORS: none for web origins, allowed for extension origins | PASS | Local run |
| A9 | Example `API_TOKEN` refused at startup | PASS | Test + local run |
| A10 | Notion errors return 502 without echoing tokens; logs contain no secrets | PASS | Real api.notion.com with a fake token |
| A11 | Clean shutdown on SIGTERM (10 s limit) | PASS | Local run |
| A12 | Production dependencies: `npm audit --omit=dev` | PASS | 0 vulnerabilities. Dev chain (`web-ext` → minimatch): 3 moderate, not shipped |
| A13 | Choose a host plan (Render free sleeps; `0.5c-512mb` about $7/month) | BLOCKED | Owner's decision; no account or resource created |
| A14 | Deploy; set `API_TOKEN`, `NOTION_TOKEN`, `NOTION_DATABASE_ID`, `TRUST_PROXY=1` | BLOCKED | After A13; docs/deployment.md §3 |
| A15 | Deployed checks: HTTPS, health, 401, schema `contract.valid`, spoof test | NOT TESTED | docs/deployment.md §5 |
| A16 | Real Notion page creation through the deployed backend | NOT TESTED | Needs the owner's explicit permission: creates one real page |

## B. Chrome

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| B1 | Production build with an HTTPS URL; host permission only for that origin | PASS | Stand-in URL |
| B2 | Build refuses missing, `http://`, local, private and placeholder URLs | PASS | Tests |
| B3 | Package contents: 19 files, about 120 KB, no `.env`, maps, tests or tokens; no localhost, `api.notion.com` or `eval` | PASS | Stand-in package scanned, then deleted |
| B4 | Permissions justified (`storage`, `activeTab`, `scripting`, backend host, optional hosts) | PASS | chrome-web-store.md |
| B5 | Package built for the real backend URL | BLOCKED | After A14 |
| B6 | Manual test of the production package against the deployed backend | NOT TESTED | After B5 |
| B7 | Screenshots and promo tile | NOT TESTED | screenshots.md; none exist yet |
| B8 | Privacy policy published at a public URL | BLOCKED | Fill in the bracketed items, choose where to host it |
| B9 | Listing visibility (unlisted, private, or public) and reviewer access | BLOCKED | store/README.md; owner's decision |

## C. Firefox

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| C1 | Production build; `web-ext lint --warnings-as-errors`: 0 errors, warnings, notices | PASS | Stand-in URL |
| C2 | Package contents, as B3 | PASS | Scanned, then deleted |
| C3 | `data_collection_permissions` matches the privacy policy | PASS | firefox-add-ons.md |
| C4 | Permanent add-on ID (gecko ID) | BLOCKED | Placeholder `…@example.com`; `npm run package:firefox` refuses it, as intended |
| C5 | Source-code archive and reviewer build notes | PASS (prepared) | firefox-add-ons.md; create the archive from the release tag |
| C6 | Listed or self-distributed | BLOCKED | Owner's decision |
| C7 | Signed package installed and tested against the deployed backend | NOT TESTED | After A14 and C4 |
| C8 | License for a public listing | BLOCKED | The repository has none |

## D. Documentation

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| D1 | README: who can use it, 7-step Notion connection guide, current UI facts | PASS | README.md |
| D2 | Template properties match the backend's expectations | PASS | Read from the public template (no changes made) |
| D3 | docs/deployment.md commands match `package.json` scripts | PASS | Checked by hand |
| D4 | `.env.example` has placeholders only | PASS | Secret scan |
| D5 | Notion connection steps followed end to end by a new user | NOT TESTED | Based on Notion's current docs; do it once with a fresh connection |
| D6 | Store materials (listings, privacy policy, screenshots plan, release notes) | PASS (drafts) | docs/store/; bracketed items to fill in |

## E. Release

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| E1 | Secret scan of the working tree and packages | PASS | No real tokens or IDs found |
| E2 | Git history | PASS, with a note | No tokens. The real Notion database ID appears in old test fixtures (not a secret on its own; rewriting history is optional and the owner's decision) |
| E3 | Versions equal in all seven places | PASS | Test `release-versions` |
| E4 | Choose the release version (suggested 1.0.0) and tag it | NOT TESTED | release-notes.md |
| E5 | Commit the release-preparation changes | BLOCKED | Owner's review |
| E6 | Submit to Chrome Web Store / AMO | BLOCKED | Not to be done without the owner |
