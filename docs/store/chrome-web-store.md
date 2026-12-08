# Chrome Web Store submission

Everything to paste into the Chrome Web Store Developer Dashboard.
**Nothing has been submitted.** Each item is marked:

- **READY:** final text or answer; paste as is.
- **DECIDE:** needs your decision, information or an external step.

Requirements were checked against the Chrome Web Store documentation in
December 2026 (images, privacy practices). The dashboard's wording changes:
re-check it when you submit.

## Package

| Item | Value | Status |
| --- | --- | --- |
| File | `dist/packages/second-brain-capture-chrome-0.1.0.zip` (`manifest.json` at the root) | READY |
| Manifest | Version 3, service worker background, `minimum_chrome_version` 114 | READY |
| Built-in backend | `https://second-brain-7q4d.onrender.com` (the only host permission) | READY |
| Remote code | None: every script is in the package; no `eval`, no `unsafe-eval` | READY |
| Version | `0.1.0`. Suggested first public version `1.0.0` (release-notes.md) | DECIDE |

## Store listing tab

**Name:** `Second Brain Capture` (from the manifest). READY

**Summary** (from the manifest `description`; 77 of 132 characters). READY

> Save YouTube, Medium, Substack and blog pages to your Notion Content Library.

**Description.** READY: plain text. The Chrome Web Store does not render
Markdown and may not make links clickable, so the addresses are written out
in full.

```text
Save what you read and watch into your own Notion Content Library in a few seconds.

GET THE NOTION TEMPLATE FIRST
Second Brain Capture saves into a Content Library database in your own Notion workspace. Duplicate the free template into your workspace:
https://wiggly-fruitadens-61f.notion.site/Content-Library-Template-42ebf3596d2d803789a1e2cf6235ac24?source=copy_link
The extension's Settings page links to it too.

WHAT IT DOES
Open Second Brain Capture on a YouTube video or playlist, a Medium or Substack article, or any blog or web page. It fills in a clean title and link (tracking parameters removed) and suggests a type. You choose Type, Status, Category and Next Action from the options in your own Notion database, add an optional note on why you are saving it, and select Save to Notion. Each save adds a new page to your Content Library.

• Options come live from your Notion database: change them in Notion and the extension follows.
• Duplicate check: if the link is already in your library, open the existing page instead of saving it twice.
• Edit the title or link before saving.
• Remembers your last choices. Light and dark themes.
• Existing Notion pages are never changed, and nothing runs on a page until you open the extension there.
• No analytics or tracking.

WHAT YOU NEED
Second Brain Capture saves through a small backend that you run, which holds your Notion connection, so your Notion token never enters the browser. There is no shared account to sign up for: each user runs their own backend, connected to their own Notion.
1. Duplicate the Notion template (link above).
2. Create a Notion connection and give it access to your copy.
3. Deploy the backend: for free on Render (step-by-step guide below), or on your own computer or server.
4. In the extension's Settings, enter your backend's address and the API token you chose for it. The pre-filled address is the developer's private backend: replace it with yours.

Setup guide (Notion, Render, self-hosting):
https://github.com/divyansh-agarwal-016/second-brain#readme

Notion is a trademark of Notion Labs, Inc. Second Brain Capture is an independent project, not made by or affiliated with Notion.
```

**Category:** Productivity; choose the closest sub-category the dashboard
offers (for example *Workflow & Planning* or *Tools*). DECIDE

**Language:** English. READY

**Graphic assets:** [screenshots.md](screenshots.md). DECIDE: none exist yet.

**Additional fields:**

| Field | Value | Status |
| --- | --- | --- |
| Homepage URL | `https://github.com/divyansh-agarwal-016/second-brain` (public repository) | READY |
| Support URL | `https://github.com/divyansh-agarwal-016/second-brain/issues`, if Issues is enabled on the repository, or a support email | DECIDE |
| Mature content | No | READY |

## Privacy practices tab

**Single purpose.** READY

> Save the web page the user is viewing (its title and link, plus the
> user's chosen labels and note) as a new page in the user's own Notion
> database, through the backend the user configures.

**Permission justifications.** READY

| Permission | Justification |
| --- | --- |
| `activeTab` | Gives temporary access to the current tab only when the user opens the popup, to read that page's title, link and description. No access to other tabs, and none until the user acts |
| `scripting` | Runs one read-only function in the current tab, after the user opens the popup, that collects the page's title, link, meta tags, canonical link and structured data (description, site name, author), and on YouTube the visible video title and channel name. Nothing is injected into pages otherwise and nothing on the page is changed. Values are capped at 1,000 characters each and used to fill in the popup; only the title and link are sent, when the user saves |
| `storage` | Stores the user's backend address and API token, their last chosen labels, and the light/dark theme, locally in the browser |
| Host permission `https://second-brain-7q4d.onrender.com/*` | The default backend that saves to Notion. The extension contacts no other site on its own |
| Optional host permissions `http://*/*`, `https://*/*` | Not granted at install. Requested at runtime only for the single address the user enters as their own backend in Settings. Plain `http://` is accepted only for a backend on the user's own computer |

**Remote code:** No, I am not using remote code. READY

**Data usage:** what the extension transmits off the device. READY

| Category | Declare | Why |
| --- | --- | --- |
| Website content | **Yes** | Title of the page the user saves |
| Web history | **Yes** | Link of the page the user saves (and, for a YouTube video whose page data looks out of date, its link when the popup opens) |
| Authentication information | **Yes** | The API token the user enters is sent to the user's backend with each request |
| Personally identifiable information | No | |
| Health information | No | |
| Financial and payment information | No | |
| Personal communications | No | The optional note is written by the user for their own database, not a communication with others |
| Location | No | |
| User activity | No | No monitoring of clicks, keystrokes or scrolling |

**Certifications:** check all three; all are true for this extension. READY
- Not selling or transferring user data to third parties, outside of the
  approved use cases.
- Not using or transferring user data for purposes unrelated to the item's
  single purpose.
- Not using or transferring user data to determine creditworthiness or for
  lending purposes.

**Privacy policy URL.** DECIDE: fill in the two bracketed items in
[privacy-policy.md](privacy-policy.md), commit and push, then use
`https://github.com/divyansh-agarwal-016/second-brain/blob/main/docs/store/privacy-policy.md`
(or host it elsewhere).

## Distribution tab

| Item | Value | Status |
| --- | --- | --- |
| Visibility | **Public** (as planned), or **Unlisted** for a quieter first release | DECIDE |
| Regions | All | READY |
| Developer account | Registration and its one-time fee | DECIDE |

## Test instructions for the reviewer (DECIDE)

Reviewers must be able to use the extension, and it needs a backend and an
API token to do anything. **Do not give reviewers the token of your own
backend**: anyone holding it can add pages to your Notion database.

Recommended: a separate **demo backend** (a second free Render service)
connected to a separate **demo Notion database** (a duplicate of the
template in a demo workspace), with its own token that you revoke after
review. Draft instructions once it exists:

```text
1. Click the extension icon, then the gear (Settings).
2. Backend URL: [DEMO BACKEND URL]. API token: [DEMO TOKEN]. Select Save settings and allow access to the address when asked.
3. Open any article (for example https://en.wikipedia.org/wiki/Personal_knowledge_management) and click the icon. The footer shows "Backend ● Connected" and "Token ● Valid". The demo backend runs on a free plan: if it shows "Unreachable", wait one minute and select Retry.
4. Choose Type, Status, Category and Next Action, then Save to Notion. A green "Saved" card appears with a link to the new page in the demo Notion database: [PUBLIC LINK TO DEMO DATABASE].
```
