# Firefox Add-ons (AMO) submission

Prepared text and answers for addons.mozilla.org. **Nothing has been
submitted or signed.** Read [README.md](README.md) first.

## Decision needed first: the permanent add-on ID

`extension/manifests/manifest.firefox.json` contains:

```json
"browser_specific_settings": { "gecko": { "id": "second-brain-capture@example.com" } }
```

That is a **placeholder**, and `npm run package:firefox` refuses to package
while it is there.

**Why it matters:** the ID is the add-on's identity on AMO and in Firefox.
- **Permanent:** once a version is uploaded with an ID, every later version
  must use the same one. Changing it means a new add-on with a new listing.
  Existing users would not update, and their stored settings (backend URL,
  token, preferences) would stay with the old add-on.
- **Format:** either email-like (`name@domain`) or a UUID in braces. It must
  be unique on AMO. An email-like ID should use a domain you control, so no
  one else can claim it.

**Options:**

| ID | Notes |
| --- | --- |
| `second-brain-capture@<a domain you own>` | Readable; needs a domain you control |
| `{<new UUID>}` (for example from `uuidgen`) | Needs no domain; unreadable but guaranteed unique |
| `second-brain-capture@<your GitHub username>.github.io` | Readable; uses a GitHub Pages domain that only your account can claim |

Choose one, set it in the manifest, and never change it afterwards. It was
deliberately **not** chosen for you.

## Distribution: listed or self-distributed

| Channel | Review | Who can install | Fits |
| --- | --- | --- | --- |
| **On this site** (listed) | Automated, then human review that can happen after publication | Anyone, from the public listing | A product strangers can use: see README.md |
| **On your own** (unlisted) | Automated signing only | Anyone you give the signed `.xpi` to | A personal instance, or a small group that runs their own backends |

For personal use, **On your own** is enough: upload the ZIP, download the
signed `.xpi` and install it in Firefox (**about:addons → ⚙ → Install Add-on
From File**). It keeps working after restarts, unlike a temporary add-on.
Updates are uploaded the same way, with a higher version.

## Package

- **File:** `dist/packages/second-brain-capture-firefox-<version>.zip`,
  built by `SBC_API_URL=https://<your-api> npm run package:firefox`. That
  command runs `web-ext lint --warnings-as-errors` first.
- **Manifest V3**, background event page (`background.scripts`).
  `strict_min_version` 140.0 (desktop) and 142.0 (Android).
- **No remote code, no `eval`.** Zod runs in its eval-free mode
  (`jitless`). The default extension CSP is unchanged.

## Source code (required)

esbuild **bundles** (combines) the TypeScript sources, so AMO requires the
source code with **every** version. The output is not minified.

Create the source archive from the exact commit you packaged. `git archive`
includes only tracked files, so `.env`, `node_modules` and `dist` are left
out:

```bash
git archive --format=zip -o dist/second-brain-capture-source-<version>.zip HEAD
```

**Notes to reviewer** (paste, and fill in the URL used for the package):

> **Build environment:** any OS with Node.js 24 (tested with 24.18; AMO's
> default 24.14 is fine) and npm 10 or 11. No other tools.
>
> **Build:**
> ```
> npm ci
> SBC_API_URL=[THE EXACT URL USED] npm run build:prod:firefox
> ```
> The output is `dist/firefox/`, identical to the uploaded package.
> `npm run package:firefox` additionally lints it with web-ext and zips it.
> `SBC_API_URL` is the backend address built in as the default; it is not a
> secret.
>
> **Build steps:** `scripts/build.mjs` bundles `extension/src` with esbuild
> (bundled, not minified), copies the HTML, CSS and icons, and writes the
> Firefox manifest from `extension/manifests/manifest.firefox.json`.
>
> **What the extension does:** when the user opens the popup, it reads the
> current tab's title, link and meta tags (via `activeTab` + `scripting`,
> read-only) and, when the user chooses Save, sends the title, link and the
> user's chosen labels and note to the user's configured backend, which
> creates a page in the user's Notion database. It contacts no other server.
>
> **Testing:** the extension needs its backend and an API token: [DEMO BACKEND
> AND TOKEN, if you provide one, see README.md].

## Listing text

**Name:** `Second Brain Capture`

**Summary** (250 characters at most):

> Save YouTube videos, playlists, Medium and Substack articles and any web
> page to your Notion Content Library: clean title and link, your own labels
> from Notion, an optional note and a duplicate check. Requires a Second Brain
> Capture backend.

**Description:** use the Chrome description in
[chrome-web-store.md](chrome-web-store.md). Keep the "Requires a backend"
paragraph and the Notion trademark note.

**Category:** Bookmarks (alternatively Other). Categories change: pick
the closest one offered.

**Tags:** notion, productivity, bookmarks, read later, youtube.

**Support:** [support email or URL]. **Homepage:** [repository or project
page].

**Privacy policy:** required, because the add-on transmits data. Paste the
text of `privacy-policy.md` (AMO hosts it on the listing).

**License:** choose one on submission. The repository does not declare a
license yet: decide which one before a public listing.

## Data collection declaration

The manifest already declares, as Firefox requires for add-ons that
transmit data:

```json
"data_collection_permissions": { "required": ["websiteActivity", "websiteContent"] }
```

- **`websiteActivity`:** the link of the page being saved (and of a stale
  YouTube video, for the title lookup).
- **`websiteContent`:** the page title being saved.

Firefox shows these at install. They match the privacy policy.

`authenticationInfo` is not declared: the API token is a credential for
the extension's own backend, not the user's credentials for a website.
Mozilla's reviewers may see it differently. If they ask, adding it is a
manifest change and a new version.

## Screenshots

AMO accepts PNG/JPG; 1280×800 works well. Use the same set as Chrome:
[screenshots.md](screenshots.md).
