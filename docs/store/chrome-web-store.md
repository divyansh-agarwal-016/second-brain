# Chrome Web Store submission

Prepared text and answers for the Chrome Web Store Developer Dashboard.
**Nothing has been submitted.** Read [README.md](README.md) first: it
explains which kind of listing this project can support today.

Requirements checked against the Chrome Web Store documentation in
December 2026 (images, privacy practices). Re-check the dashboard when you
submit; its wording changes.

## Before you start

- [ ] A developer account (a one-time registration fee applies: your
      decision).
- [ ] The backend is deployed and `/health` answers over HTTPS
      (docs/deployment.md).
- [ ] The privacy policy is published at a public URL
      (`privacy-policy.md`, with the bracketed items filled in).
- [ ] The package is built for the real backend:
      `SBC_API_URL=https://<your-api> npm run package:chrome`.

## Package

- **File:** `dist/packages/second-brain-capture-chrome-<version>.zip`
  (`manifest.json` at the root).
- **Manifest V3**, service worker background, `minimum_chrome_version` 114.
- **No remote code:** all scripts are in the package. No `eval`, no
  `unsafe-eval`, no remotely loaded scripts.
- **Size:** about 120 KB zipped. The code is bundled but not minified.

## Store listing tab

**Name** (from the manifest): `Second Brain Capture`

**Summary** (the manifest `description`, 132 characters at most; currently
77):

> Save YouTube, Medium, Substack and blog pages to your Notion Content Library.

**Description:**

> Save what you are reading or watching to your Notion Content Library in a
> few seconds, with the details already filled in.
>
> Open Second Brain Capture on a YouTube video or playlist, a Medium or
> Substack article, or any blog or web page. It reads the title and a clean
> link (tracking parameters removed), suggests a type, and lets you choose
> Type, Status, Category and Next Action from your own Notion database, plus
> an optional note on why you are saving it.
>
> • Options come live from your Notion database: rename or add them in
>   Notion and the extension follows.
> • Duplicate check: if the link is already in your library, you can open the
>   existing page instead of saving it twice.
> • Remembers your last choices. Light and dark themes.
> • Nothing happens on a page until you open the extension there. No
>   analytics or tracking.
>
> **Requires a Second Brain Capture backend.** The extension saves through
> a small server that holds the Notion connection; your Notion token never
> enters the browser. [Adjust to the listing type you choose; see
> docs/store/README.md: for example "This extension is configured for a
> private backend and is not usable without one" or "Run your own backend:
> setup guide at <link>".]
>
> Notion is a trademark of Notion Labs, Inc. This extension is not made by or
> affiliated with Notion.

**Category:** Productivity → **Workflow & Planning** (alternative: Tools).

**Language:** English.

**Graphic assets:** see [screenshots.md](screenshots.md).
- Store icon: 128×128 PNG, from `extension/assets/icons/icon-128.png`.
- At least one screenshot, 1280×800 (shown at 640×400).
- Small promo tile, 440×280: recommended. Without one, the listing is shown
  after listings that have one.
- Marquee 1400×560: only needed to be featured.

**Additional fields:**
- **Homepage URL:** [repository or project page].
- **Support URL:** [issue tracker or support email page].

## Privacy practices tab

**Single purpose:**

> Save the web page the user is viewing (title, link and the user's chosen
> labels and note) as a new page in the user's Notion database, through the
> user's configured backend.

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `activeTab` | Gives temporary access to the current tab only when the user opens the popup, to read that page's title, link and description. No access to other tabs or pages, and none until the user acts |
| `scripting` | Runs one read-only function in the current tab, after the user opens the popup, that collects the page's title, link, meta tags, canonical link and structured data (description, site name, author), and on YouTube the visible video title and channel name. Nothing is injected into pages otherwise, nothing on the page is changed. Values are capped at 1,000 characters each, used only to fill in the popup, and only the title and link are ever sent (when the user saves) |
| `storage` | Stores the user's backend address and API token, their last chosen labels, and the light/dark theme, locally in the browser |
| Host permission (`https://<your-api>/*`) | The extension's only network destination: the backend that saves to Notion. No other site is contacted |
| Optional host permissions (`http://*/*`, `https://*/*`) | Not granted at install. Requested at runtime, only for the single origin the user types as a custom backend address in Settings (for example their own self-hosted server). Plain `http://` is accepted only for a backend on the user's own computer |

**Remote code:** No, I am not using remote code.

**Data usage**, what the extension collects (transmits off the device):

| Category | Declare | Why |
| --- | --- | --- |
| Website content | **Yes** | Title of the page the user saves |
| Web history | **Yes** | Link of the page the user saves (and, for a stale YouTube video, its link when the popup opens) |
| Authentication information | **Yes** | The API token the user enters is sent to the user's backend with each request |
| Personally identifiable information | No | |
| Health information | No | |
| Financial and payment information | No | |
| Personal communications | No | The optional note is content the user writes for their own database, not communication with others. Revisit if you disagree |
| Location | No | |
| User activity | No | No monitoring of clicks, keystrokes or scrolling |

**Certifications** (check all three; all are true for this extension):
- Not selling or transferring user data to third parties, outside of the
  approved use cases.
- Not using or transferring user data for purposes unrelated to the item's
  single purpose.
- Not using or transferring user data to determine creditworthiness or for
  lending purposes.

**Privacy policy URL:** the published `privacy-policy.md`.

## Distribution tab

- **Visibility:** see README.md. For a personal instance, **Unlisted** (only
  people with the link) or **Private** (named testers or a Google Group).
  Public only after the open questions in README.md are settled.
- **Regions:** all, unless you have a reason to restrict.

## Test instructions (for the reviewer)

Chrome reviewers must be able to use the extension. It does nothing useful
without a backend and API token, so the reviewer needs one. **Do not give
reviewers the token of the backend connected to your personal Notion
database:** it would let them add pages to it. Options, in README.md: a
separate demo backend connected to a separate demo Notion database, with
its own token, which you revoke after review.

Draft text once a demo backend exists:

> 1. Click the extension icon, then the gear (Settings).
> 2. The backend URL is pre-filled. Paste this API token: [DEMO TOKEN].
>    Save settings.
> 3. Open any article (for example https://en.wikipedia.org/wiki/Notion_(productivity_software))
>    and click the icon. The footer shows "Backend ● Connected, Token ● Valid".
> 4. Choose Type, Status, Category and Next Action, then Save to Notion. A
>    green "Saved" card appears, with a link to the new page in our demo
>    Notion database (shared publicly: [DEMO DATABASE LINK]).
