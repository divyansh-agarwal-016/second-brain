# Store submission materials

Everything prepared for the Chrome Web Store and Firefox Add-ons (AMO).
**Nothing has been submitted, signed or published.**

| Document | Contents |
| --- | --- |
| [release-checklist.md](release-checklist.md) | Every release step, with its current status |
| [chrome-web-store.md](chrome-web-store.md) | Listing text, permission justifications, privacy-practices answers, reviewer instructions |
| [firefox-add-ons.md](firefox-add-ons.md) | Add-on ID decision, listed vs self-distributed, source-code submission, listing text, data-collection declaration |
| [privacy-policy.md](privacy-policy.md) | Draft privacy policy (fill in the bracketed items and publish it) |
| [screenshots.md](screenshots.md) | Required images, sizes, and the shot list |
| [release-notes.md](release-notes.md) | Version numbering and the notes for the first release |

## Read this first: what kind of listing can this be?

The extension is not a standalone product: it needs a backend, and **one
backend serves one Notion database** (the README, "Who can use Second Brain
Capture"). That decides what a store listing can promise.

| Question | Answer, from the code |
| --- | --- |
| Can several people connect *their own* Notion to one hosted backend? | **No.** The Notion token and database ID are backend environment variables; there are no accounts |
| Is a shared API token suitable for a public extension? | **No.** The token is not built into the extension (users paste it into Settings), but anyone who has it can add pages to the backend's database, read its options, and look up existing titles and links through the duplicate check |
| Can the token be extracted? | Not from the package: the build fails if a token-shaped string is found, and none is ever configured at build time. It **can** be read from a browser profile where it was entered (it is stored like any extension setting), and from anywhere it was shared |
| Could one user's Notion data reach another user? | Only by sharing a token: every holder of a backend's token works on the same database. Separate backends are completely separate |
| Per-user Notion credentials? | **Not supported** |
| What would a public multi-user service need? | A Notion **public** integration with OAuth (each user authorises access to their own workspace), user accounts or per-install keys, encrypted storage of each user's Notion token on the server (a database), per-user rate limits, and account deletion. That is a new architecture, and a decision for the owner |

### Readiness, decided separately

| Use | Ready? | Why / what is missing |
| --- | --- | --- |
| **Personal hosted use** | **Ready to deploy**: not yet deployed or verified on a host | Deploy the backend (docs/deployment.md), package the extension for its URL, install it in your own browsers: Chrome unpacked or as an *unlisted/private* item; Firefox *self-distributed* (signed, unlisted) |
| **Self-hosted use by other people** | **Ready**, with the documentation in the README | Each person deploys their own backend, then either builds the extension with `SBC_API_URL` set to their backend, or installs your build and enters their backend URL in Settings (the browser asks for host access) |
| **Public Chrome Web Store listing** | **Blocked** | A store build defaults to *your* backend, which strangers cannot use; reviewers need a working backend and token; and the listing must clearly say a self-hosted backend is required. See the options below |
| **Public Firefox Add-ons listing** | **Blocked** | Same as Chrome, plus the permanent add-on ID is not chosen yet |

### Options for a public listing (owner's decision; none implemented)

1. **"Bring your own backend" listing (smallest change).**
   - **Listing:** states plainly that a self-hosted backend is required and
     links to the setup guide.
   - **Build:** made with a neutral default instead of your personal URL.
     That needs a small build change: allow a production build with no
     built-in backend, so Settings opens empty and asks for one. Not done:
     it changes how the extension starts.
   - **Reviewers:** you provide a **separate demo backend** connected to a
     **separate demo Notion database**, with a token you revoke after review.
     That is a second hosted service (possibly paid).
2. **Unlisted / self-distributed only.** No public listing. You share the
   extension and the setup guide with people you choose. Needs no further
   code changes.
3. **Multi-user hosted service.** Notion OAuth, accounts and server-side
   storage, as above. A redesign: only on your explicit decision.

Recommendation: **option 2 now** (personal and self-hosted use is fully
supported). Option 1 only once someone besides you wants to install it from
a store.
