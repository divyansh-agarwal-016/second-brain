# Privacy Policy: Second Brain Capture

*Draft prepared for store submission. Fill in the two bracketed items
(effective date and contact), then publish it at a stable public URL before
submitting. Effective date: [DATE OF FIRST PUBLICATION].*

Second Brain Capture is a browser extension that saves the web page you are
viewing to a Notion database, through a backend server ("the backend") that
the extension is configured to use. This policy explains what data the
extension handles, where it goes, and what is kept.

## Summary

- The extension does nothing on a page until **you open its popup** there.
- It sends page details to **the backend set in its Settings**, which passes
  them to **Notion** to create a page in your database. That is the whole
  purpose of the extension.
- **No analytics, tracking, advertising or telemetry.** No data is sold or
  shared for any other purpose.
- The backend **stores nothing**: what you save is kept only in your Notion
  database.

## Who operates the backend

The extension talks only to one backend: the address entered in its
Settings. **To use the extension, you run your own backend**, connected to
your own Notion database, and enter its address. The extension then talks
only to yours, and you are its operator. The developer receives nothing from
your use of the extension.

Published builds come with the developer's own backend
(`https://second-brain-7q4d.onrender.com`) as the pre-filled address. That
backend is private: it is connected to the developer's Notion database and
refuses every request without the developer's API token. If you leave that
address in place, the only requests that reach it are the status checks made
when the popup opens. They contain no page data and are refused, but its
host's access logs may record your IP address (see below).

The operator of the backend you use can receive the data described below.

## Data the extension handles

### When you open the popup

The extension reads, in the current tab only and without changing it:

- the page's address (URL) and title;
- its `<meta>` tags, canonical link and structured data (JSON-LD and
  microdata), which carry details such as the description, site name,
  author and preview image address;
- on YouTube, the visible video or playlist title and the channel name.

Structured-data values are read up to 1,000 characters each, so a page that
marks up its article text that way contributes the start of it. The
extension does not otherwise read the page's text, and never reads form
fields, cookies, passwords or other tabs. The details are used to fill in
the popup so you can review them. **They stay in your
browser** unless you save the page, with one exception: on a YouTube video
whose page details look out of date, the extension sends **the video's
address** to the backend, which asks YouTube's public oEmbed service
(`https://www.youtube.com/oembed`, operated by Google) for the video's
current title.

Opening the popup also checks the backend's status and loads your Notion
database's options (Type, Status, Category, Next Action). These requests
contain no page data.

### When you choose Save to Notion

The extension sends to the backend:

- the page title and URL (as shown, and as you edited them);
- your choices for Type, Status, Category and Next Action;
- your optional note ("Why are you saving this?").

Every request to the backend also carries the **API token** you entered in
Settings, which proves to your backend that the request is yours.

The backend first asks Notion whether a page with the same link already
exists, then creates a new page in the Notion database with these values.
The page's description, preview image and text are **never** sent.

### Stored in your browser

In the browser's extension storage (`storage.local`), on your device only:

- **Settings:** the backend address and the API token you entered. The token
  is stored like any extension setting, unencrypted in your browser profile.
- **Preferences:** your last Type, Category and Next Action choices. **Reset
  preferences** in the popup deletes them.
- **Theme:** light or dark.

Uninstalling the extension deletes all of it.

## What the backend does

- Uses the data only to answer the extension's request: check for a
  duplicate, create the Notion page, or look up a YouTube title.
- Sends it to **Notion** (Notion Labs, Inc., `api.notion.com`), and a
  YouTube video address to **YouTube's oEmbed service**. Notion's handling of
  the pages in your workspace is covered by Notion's own privacy policy.
- **Keeps no copy.** It has no database and does not write request contents
  to its logs.
- The backend's hosting provider (for the developer's backend:
  [Render](https://render.com); for yours: whichever host you choose) may
  keep standard access logs, such as the time, the requested path, the
  response status and the client IP address, for its own operation and
  security. For YouTube lookups, the requested path includes the video's
  address.

## Where your saved data lives

Saved pages are stored in the Notion database the backend is connected to,
and remain there until they are deleted in Notion. To delete a saved page,
delete it in Notion.

## Security

- The extension only sends the API token over HTTPS (or to the same
  computer, for a backend running locally).
- The backend checks the token on every request and limits the request rate.
- The Notion credentials are held only by the backend, never by the
  extension.

## Children

The extension is not directed at children and does not knowingly collect
data from them.

## Changes

Changes to this policy are published at this address, with a new effective
date. Material changes are also noted in the extension's release notes.

## Contact

Questions or requests: [CONTACT EMAIL OR SUPPORT URL].
