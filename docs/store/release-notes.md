# Release notes and versioning

## Version numbering

- **Format:** `MAJOR.MINOR.PATCH`, the same number in all seven places (see
  docs/deployment.md, "Updating the extension"). A test enforces it. Both
  stores accept up to four dot-separated numbers, and each upload must be
  higher than the previous one.
- **PATCH:** fixes with no visible change in behaviour (`1.0.1`).
- **MINOR:** new features, or extension changes that still work with the
  previous backend (`1.1.0`).
- **MAJOR:** a change that needs the backend and the extension to be updated
  together, such as a changed API request.
- **Current version:** `0.1.0`, never released. Suggested first store
  version: **`1.0.0`**, set in one commit just before packaging. Stay on
  `0.x` if you only use it yourself.
- **Tags:** tag each release commit (`git tag v1.0.0`) so the AMO source
  archive and any rollback build can be reproduced from it.

## Draft: 1.0.0 (first release)

Store "What's new" text:

> First release.
> • Save YouTube videos and playlists, Medium and Substack articles, and any
>   web page to your Notion Content Library.
> • Clean titles and links (tracking parameters removed; one canonical form
>   for YouTube links).
> • Type, Status, Category and Next Action come live from your Notion
>   database. Your last choices are remembered.
> • Duplicate check before saving, with Open Existing and Save Anyway.
> • Light and dark themes.
> • Requires a Second Brain Capture backend connected to your Notion
>   database.

Changes since development builds, for the repository changelog:

- Production builds refuse documentation placeholder backend URLs, and
  Firefox packaging refuses the placeholder add-on ID.
- The backend refuses to start with the example `API_TOKEN` from
  `.env.example`.
- Error logs contain only stack traces, never request data; shutdown exits
  within 10 seconds of `SIGTERM`.
- Error messages about Notion settings no longer assume a local
  `backend/.env`.
