# Store submission materials

Everything prepared for the Chrome Web Store and Firefox Add-ons (AMO).
**Nothing has been submitted, signed or published.**

| Document | Contents |
| --- | --- |
| [release-checklist.md](release-checklist.md) | Every release step, with its current status |
| [chrome-web-store.md](chrome-web-store.md) | Listing text, permission justifications, privacy-practices answers, reviewer instructions |
| [firefox-add-ons.md](firefox-add-ons.md) | Add-on ID, listed vs self-distributed, source-code submission, listing text, data-collection declaration |
| [privacy-policy.md](privacy-policy.md) | Privacy policy, ready apart from the effective date and contact |
| [screenshots.md](screenshots.md) | Image requirements and the shot list |
| [release-notes.md](release-notes.md) | Version numbering and the notes for the first release |

Both store descriptions start with the **Notion Content Library template**
link, and the extension's Settings page links to it, so someone who finds
the extension in a store can get started without visiting GitHub first.

## What a public listing promises

The extension is not a standalone service: it needs a backend, and **one
backend serves one Notion database**. The listings therefore say plainly
that each user runs their own backend (free on Render, or self-hosted),
connected to their own Notion. They never offer the developer's backend.

| Question | Answer, from the code |
| --- | --- |
| Can several people connect *their own* Notion to one backend? | **No.** The Notion token and database ID are backend environment variables; there are no accounts |
| Can store users use the developer's backend? | **No.** It is connected to the developer's Notion and refuses requests without the developer's token. Published builds pre-fill its address; users replace it with their own in Settings (the browser asks for access) |
| Could one user's Notion data reach another user? | Only by sharing an API token. Separate backends are completely separate |
| Is the API token in the package? | No. Users enter it in Settings; builds fail if anything token-shaped is found |
| What would a shared multi-user service need? | Notion OAuth, user accounts, server-side token storage (a database), per-user limits. Not built; a separate decision |

## Readiness

| Use | Status | What is missing |
| --- | --- | --- |
| **Personal use** (you) | **Ready** | Backend live on Render. Load the production build and enter your token |
| **Self-hosted use by others** | **Ready** | README covers Notion, Render and local setup |
| **Public Chrome Web Store listing** | **Ready to submit after your decisions** | Developer account, screenshots, privacy policy URL, reviewer demo backend, support URL |
| **Public Firefox Add-ons listing** | **Ready to submit after your decisions** | Account, source archive (from the release commit), screenshots, privacy policy, license, reviewer access. The permanent add-on ID is set |

## Known trade-off: the pre-filled backend address

Production builds use `https://second-brain-7q4d.onrender.com` as the
default backend and as their only install-time host permission. For store
users this is the developer's private backend, so they must replace it in
Settings. The store listings and the README say so; the Settings page shows the address as the "Default".

Removing the built-in address from store builds (Settings would start empty)
would make this cleaner. It needs a small build change, which has not been
made: it alters how the extension starts, so it is your decision.
