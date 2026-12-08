# Release checklist

Status as of 2026-12-08: public store release preparation, uncommitted
working tree on top of `e344056`.

**PASS:** verified. **FAIL:** verified broken. **DECIDE:** waiting on the
owner's decision or an external step. **NOT TESTED:** not yet verified.

## A. Backend (Render)

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| A1 | Unit and integration tests (backend 282, shared 36) | PASS | `npm test` |
| A2 | Production bundle builds | PASS | `npm run build:backend` |
| A3 | Deployed on Render Free: `https://second-brain-7q4d.onrender.com` | PASS | Live since 2026-12-08, after fixing the Health Check Path typo |
| A4 | Live `/health` 200, `/api/ping` 401 without a token, CORS allows extension origins | PASS | Checked by the owner and with curl |
| A5 | Real Notion save through the deployed backend | NOT TESTED | Needs the owner's permission: creates one real page |
| A6 | `TRUST_PROXY=1` spoof check on Render (docs/deployment.md §5) | NOT TESTED | Verified locally behind a stand-in proxy only |

## B. Chrome Web Store

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| B1 | Package `dist/packages/second-brain-capture-chrome-0.1.0.zip` | PASS | Built with the Render URL; 14 files, 120 KB |
| B2 | Package contents: no secrets, `.env`, source maps, local backend URL, `api.notion.com` or `eval` | PASS | Scanned |
| B3 | Host permission only the Render backend; `storage`, `activeTab`, `scripting` | PASS | Manifest + test |
| B4 | Listing text with the Notion template link first | PASS | chrome-web-store.md |
| B5 | Permission justifications, data disclosures, certifications | PASS | chrome-web-store.md |
| B6 | Version for the first public release (`0.1.0` or `1.0.0`) | DECIDE | release-notes.md; all seven places, enforced by a test |
| B7 | Developer account and fee | DECIDE | |
| B8 | Screenshots (1+) and small promo tile | DECIDE | screenshots.md; none exist |
| B9 | Privacy policy: effective date, contact, public URL | DECIDE | privacy-policy.md |
| B10 | Support URL | DECIDE | GitHub Issues or an email |
| B11 | Reviewer demo backend + demo Notion database + token | DECIDE | chrome-web-store.md "Test instructions" |
| B12 | Manual test of the packaged build against the Render backend | NOT TESTED | Load the unzipped package, enter the token |

## C. Firefox Add-ons

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| C1 | Permanent add-on ID `second-brain-capture@divyansh-agarwal-016.github.io` | PASS | Chosen by the owner; pinned by a test |
| C2 | Package `dist/packages/second-brain-capture-firefox-0.1.0.zip` | PASS | Built with the Render URL; 14 files, 120 KB |
| C3 | `web-ext lint --warnings-as-errors`: 0 errors, warnings, notices | PASS | Run by the package command and again separately |
| C4 | Package contents, as B2 | PASS | Scanned |
| C5 | `data_collection_permissions`: `browsingActivity`, `websiteContent`, `authenticationInfo` | PASS | Corrected from `websiteActivity` (Mozilla: clicks and typing); matches Chrome disclosures and the privacy policy |
| C6 | Listing text with the Notion template link first; summary 245/250 | PASS | firefox-add-ons.md |
| C7 | Source-code archive from the release commit | DECIDE | `git archive` after committing; instructions ready |
| C8 | Listed (public) or self-distributed | DECIDE | Public listing planned |
| C9 | License | DECIDE | The repository has none |
| C10 | Screenshots, privacy policy, support, reviewer access | DECIDE | As B8–B11 |
| C11 | Signed package installed and tested | NOT TESTED | After AMO signing |

## D. Extension and documentation

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| D1 | Extension tests (741) and typecheck, all workspaces | PASS | `npm test`, `npm run typecheck` |
| D2 | Settings page "Get Notion Template" link: exact URL, new tab, `noopener noreferrer`, above the form | PASS | Markup and DOM tests; rendered in Chrome (light, dark) and Firefox |
| D3 | Chrome/Firefox parity: same files; only background, Firefox settings, Chrome minimum version and Chrome-only CSS differ | PASS | Package comparison + manifest test |
| D4 | README: template callout at the top, sections in the agreed order, commands and links checked | PASS | |
| D5 | Template link opens and duplicates for a signed-in Notion user | NOT TESTED | Check once in a normal browser |

## E. Release

| # | Item | Status | Evidence / next step |
| --- | --- | --- | --- |
| E1 | Secret scan of the working tree and both packages | PASS | None of the backend's real values found |
| E2 | Commit the release-preparation changes | DECIDE | Owner's review |
| E3 | Tag the release commit and rebuild packages from it | DECIDE | So the AMO source archive matches |
| E4 | Submit to Chrome Web Store / AMO | DECIDE | Not done; owner only |
