# Firefox Add-ons (AMO) submission

Everything to enter on addons.mozilla.org. **Nothing has been submitted or
signed.** Items are marked **READY** (paste as is) or **DECIDE** (needs your
decision, information or an external step).

## Step 1: the permanent add-on ID (DONE)

```json
"browser_specific_settings": { "gecko": { "id": "second-brain-capture@divyansh-agarwal-016.github.io" } }
```

Chosen by the owner on 2026-12-08 and set in
`extension/manifests/manifest.firefox.json`. A test
(`extension/tests/manifests.test.ts`) fails if it changes.

- **Nothing to obtain from Mozilla.** For a Manifest V3 add-on, the developer
  chooses the ID and writes it into the manifest before the first upload; AMO
  only checks that it is unique. (Extension Workshop: "For Manifest V3
  extensions you must add an ID to your extension's manifest.json file before
  it's submitted to AMO.")
- **Format** (MDN, `browser_specific_settings`): email-like, at most 80
  characters, matching `^[a-zA-Z0-9-._]*@[a-zA-Z0-9-._]+$` (this one: 51
  characters). It is not an email address and receives no mail.
- **Never change it.** It is the add-on's permanent identity: updates, the
  listing and users' saved settings are tied to it. A different ID would be
  a different add-on, and existing users would not receive its updates.
- **Uniqueness** is checked by AMO at the first upload. If AMO reports it as
  taken (unlikely, because only the `divyansh-agarwal-016` GitHub account can
  own that github.io domain), choose another before any release.

## Step 2: Package

| Item | Value | Status |
| --- | --- | --- |
| File | `dist/packages/second-brain-capture-firefox-0.1.0.zip`, linted with `web-ext lint --warnings-as-errors` by the package command | READY |
| Manifest | Version 3, background event page (`background.scripts`), Firefox 140+ (desktop), 142+ (Android) | READY |
| Built-in backend | `https://second-brain-7q4d.onrender.com` | READY |
| Remote code | None; no `eval`. Zod runs in its eval-free mode. Default extension CSP | READY |

## Step 3: Distribution channel (DECIDE)

| Channel | Review | Who can install |
| --- | --- | --- |
| **On this site** (listed: public) | Automated, then human review, which can happen after publication | Anyone, from the public listing |
| **On your own** (unlisted, self-distributed) | Automated signing only | Anyone you give the signed `.xpi` to |

A public listing needs everything below. Self-distribution needs only the
package and the source code.

## Step 4: Source code (READY: instructions)

esbuild **bundles** the TypeScript sources, so AMO requires the source code
with **every** version. The output is not minified.

From the exact commit that was packaged (only tracked files are included,
so `.env`, `node_modules` and `dist` are left out):

```bash
git archive --format=zip -o dist/second-brain-capture-source-0.1.0.zip HEAD
```

**Notes to reviewer** (paste):

```text
BUILD ENVIRONMENT: any OS with Node.js 24 (tested with 24.18; AMO's default 24.14 works) and npm 10 or 11. No other tools.

BUILD:
  npm ci
  SBC_API_URL=https://second-brain-7q4d.onrender.com npm run build:prod:firefox
The output is dist/firefox/, identical to the uploaded package. "npm run package:firefox" additionally lints it with web-ext and zips it. SBC_API_URL is the default backend address built into the extension; it is not a secret.

HOW IT IS BUILT: scripts/build.mjs bundles extension/src with esbuild (bundled, not minified), copies the HTML, CSS and icons, and writes the manifest from extension/manifests/manifest.firefox.json.

WHAT IT DOES: when the user opens the popup, it reads the current tab's title, link and meta tags (activeTab + scripting, read-only). When the user chooses Save, it sends the title, link, the user's chosen labels and optional note, with the user's API token, to the backend configured in Settings, which creates a page in the user's own Notion database. It contacts no other server.

TESTING: the extension needs a backend and an API token: [DEMO BACKEND URL AND TOKEN, see chrome-web-store.md "Test instructions"].
```

## Step 5: Listing (public listing only)

**Name:** `Second Brain Capture`. READY

**Summary** (245 of 250 characters). READY

```text
Save YouTube videos and playlists, Medium and Substack articles and any web page to your own Notion Content Library: clean title and link, your own Notion labels, a note and a duplicate check. Needs the free Notion template and your own backend.
```

**Description.** READY: plain text with full addresses (AMO turns them into
links).

```text
Save what you read and watch into your own Notion Content Library in a few seconds.

GET THE NOTION TEMPLATE FIRST
Second Brain Capture saves into a Content Library database in your own Notion workspace. Duplicate the free template into your workspace:
https://wiggly-fruitadens-61f.notion.site/Content-Library-Template-42ebf3596d2d803789a1e2cf6235ac24?source=copy_link
The add-on's Settings page links to it too.

WHAT IT DOES
Open Second Brain Capture on a YouTube video or playlist, a Medium or Substack article, or any blog or web page. It fills in a clean title and link (tracking parameters removed) and suggests a type. You choose Type, Status, Category and Next Action from the options in your own Notion database, add an optional note on why you are saving it, and select Save to Notion. Each save adds a new page to your Content Library.

• Options come live from your Notion database: change them in Notion and the add-on follows.
• Duplicate check: if the link is already in your library, open the existing page instead of saving it twice.
• Edit the title or link before saving.
• Remembers your last choices. Light and dark themes.
• Existing Notion pages are never changed, and nothing runs on a page until you open the add-on there.
• No analytics or tracking.

WHAT YOU NEED
Second Brain Capture saves through a small backend that you run, which holds your Notion connection, so your Notion token never enters the browser. There is no shared account to sign up for: each user runs their own backend, connected to their own Notion.
1. Duplicate the Notion template (link above).
2. Create a Notion connection and give it access to your copy.
3. Deploy the backend: for free on Render (step-by-step guide below), or on your own computer or server.
4. In the add-on's Settings, enter your backend's address and the API token you chose for it. The pre-filled address is the developer's private backend: replace it with yours.

Setup guide (Notion, Render, self-hosting):
https://github.com/divyansh-agarwal-016/second-brain#readme

Notion is a trademark of Notion Labs, Inc. Second Brain Capture is an independent project, not made by or affiliated with Notion.
```

**Category:** Bookmarks (alternatively Other). DECIDE: pick the closest
category offered.

**Tags:** notion, productivity, bookmarks, read later, youtube. READY

| Field | Value | Status |
| --- | --- | --- |
| Homepage | `https://github.com/divyansh-agarwal-016/second-brain` | READY |
| Support website | `https://github.com/divyansh-agarwal-016/second-brain/issues`, if Issues is enabled | DECIDE |
| Support email | Optional; a real address is public | DECIDE |
| License | Required choice on submission; the repository has no license yet | DECIDE |
| Privacy policy | Required (the add-on transmits data). Paste [privacy-policy.md](privacy-policy.md) once its two bracketed items are filled in | DECIDE |
| Screenshots | [screenshots.md](screenshots.md); none exist yet | DECIDE |

## Data collection declaration (READY)

Declared in the manifest, as Firefox requires for new add-ons (Firefox shows
it at install; the user must accept it to install):

```json
"data_collection_permissions": {
  "required": ["browsingActivity", "websiteContent", "authenticationInfo"]
}
```

| Category | Mozilla's definition | What the add-on sends |
| --- | --- | --- |
| `browsingActivity` | Websites visited, "such as specific URLs" | The link of the page being saved (and of a YouTube video whose page data looks out of date) |
| `websiteContent` | Anything visible on a website, such as text | The page title being saved |
| `authenticationInfo` | Credentials, such as passwords | The API token the user enters, sent to the user's backend |

These match the Chrome disclosures and the privacy policy. A test
(`extension/tests/manifests.test.ts`) keeps the manifest in step.

## Screenshots

AMO accepts PNG or JPG; 1280×800 works well. Use the same set as Chrome:
[screenshots.md](screenshots.md).
