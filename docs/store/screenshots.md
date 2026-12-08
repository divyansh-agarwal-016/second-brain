# Store images

**Status: DECIDE.** No screenshots or promotional images exist yet. The only
image assets in the repository are the extension icons
(`extension/assets/icons/icon-{16,32,48,128}.png`).

Capture screenshots from the **production build**, connected to a backend
with a realistic but non-private Content Library: ideally the demo backend
and demo database suggested for reviewers. Never show an API token, the
Settings page with the token field filled in, or private pages from your
Notion workspace.

## Requirements

| Asset | Chrome Web Store | Firefox Add-ons | Status |
| --- | --- | --- | --- |
| Icon 128×128 PNG | Required; taken from the package (`icons/icon-128.png`) | Taken from the package | READY |
| Screenshots | At least 1, up to 5; **1280×800** (or 640×400), full bleed, square corners; shown at 640×400 | Recommended; PNG or JPG, 1280×800 works | DECIDE |
| Small promo tile | **440×280**, recommended: listings without one are shown after listings that have one | Not used | DECIDE |
| Marquee | 1400×560, only needed to be featured | Not used | Optional |

Chrome's guidance for promo images: little or no text, works at half size,
fills the whole area, assumes a light grey page background, well-defined
edges.

## Shot list

The popup is 348 px wide: place it on a 1280×800 canvas next to the page
it captures. A browser window with the popup open, cropped to 1280×800,
works.

1. **Saving an article** (dark theme): a well-known public article with the
   popup open and the four choices filled in.
2. **A YouTube video:** the popup on a public video, showing the cleaned
   title and Type = Video.
3. **Saved:** the green "Saved to your Content Library" card with **Open in
   Notion**.
4. **Duplicate check:** "Already in your library" with **Open Existing** and
   **Save Anyway**.
5. **Getting started:** the Settings page, showing the **Get Notion
   Template** card and an **empty** API token field, next to the Notion
   template.

**Promo tile (440×280):** the bookmark icon and "Second Brain Capture" on a
plain background, optionally the words "Save to Notion". No screenshots
inside it.

Do not use the Notion logo, and do not suggest that Notion made or endorses
the extension.
