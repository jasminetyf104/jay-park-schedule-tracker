# jay-park-schedule-tracker
A simple static web app listing Jay Park's concerts, releases, appearances and tours, with category filtering and date sorting.

> **Note:** Events with `"auto": true` in `events.json` are pulled from the official schedule (https://www.jaypark.com/schedule/list) by `npm run update`; re-verify before relying on them.

## Run

`events.json` is loaded with `fetch`, so serve the folder over HTTP:

```sh
npm start        # serves on http://localhost:3000 (uses npx serve)
# or
python3 -m http.server 8000
```

Then open the printed URL.

## Add events

Edit `events.json` and add an object to the array:

```json
{
  "title": "Event name",
  "date": "2027-03-15",
  "time": "19:30",
  "location": "Venue, City, Country",
  "category": "Concert",
  "url": "https://official-source.example",
  "notes": "Optional details"
}
```

- `date`: `YYYY-MM-DD` (required); `time`: 24h `HH:MM` (optional, local to the venue); `timezone`: optional IANA name such as `Asia/Seoul` so the calendar shows the right local time.
- `category`: any string, e.g. `Concert`, `Release`, `Appearance`, `Tour`. New categories appear in the filter automatically.
- `url` and `notes` are optional. Clicking an event opens `ticketUrl` if set (ticket purchase page), otherwise `url` (event page). Use only official or clearly named ticket sellers. Don't set `"auto": true` on manual entries (the updater owns those).
- `events.json` starts with no manual entries. For auto events, add `ticketUrl`, `location` or `notes` under `overrides` in `sources.json` (keyed by event `id`), since the updater rewrites `events.json`. Run `npm run calendar` after manual edits to rebuild `calendar.ics`.

## Automatic updates, notifications and calendar

`npm run update` (Node 18+, no dependencies) does the following:

1. **Events:** reads the official schedule and adds, changes or removes `"auto": true` events in `events.json`. Manual entries are never touched. Per-event fixes (English title, timezone) go in `overrides` in `sources.json`, keyed by the event `id`.
2. **Calendar:** regenerates `calendar.ics` (each event links to its ticket or event page and has a reminder: one day before for timed events, 9am the day before for all-day ones).
3. **Leads:** scans his and MORE VISION's YouTube feeds, the official notice page and Google News for concert, tour, festival or ticket mentions. These are **unverified leads** in `leads.json` and are never added to the calendar automatically. Check each one against an official source, then add it to `events.json` by hand. Leads can be stale, for example a re-dated news article about a past show.
4. **Accounts:** checks that the Instagram and X handles in `sources.json` are still listed in his latest official YouTube video descriptions and still resolve. Anything not listed is flagged ⚠️ in the report so you can look for a changed handle.

Instagram, X, TikTok and Weibo cannot be scraped reliably (login walls, bot blocking, terms of service), so they are not read automatically. Check those accounts by hand; the YouTube cross-check is how handle changes are caught.

The summary is written to `.update-report.md` (git-ignored).

### Notifications on your Mac

```sh
scripts/install-mac-agent.sh            # install
scripts/install-mac-agent.sh uninstall  # remove
```

This installs two LaunchAgents for the folder you run it from (re-run it if you move or delete the folder):

- Runs `npm run update:notify` every 6 hours and shows a macOS notification on new, changed or removed events, new leads, or accounts needing a check.
- Serves the folder on `http://127.0.0.1:8765` for the calendar subscription below.

### Subscribe in Calendar on your Mac

After installing the agents: **Calendar > File > New Calendar Subscription…** and enter `http://127.0.0.1:8765/calendar.ics`. Set Auto-refresh to Every hour or Every day.

This only works while your Mac is on. For access from other devices, make the repo public and subscribe to the raw file URL
`https://raw.githubusercontent.com/jasminetyf104/jay-park-schedule-tracker/main/calendar.ics`, or use a secret gist. To import once without live updates, use **File > Import…** on `calendar.ics`.

### Notifications from GitHub (works without your Mac)

`.github/workflows/update.yml` runs `npm run update` every 6 hours (and on demand from the Actions tab), commits changes to `events.json`, `calendar.ics`, `leads.json` and `state.json`, and opens an issue when there is something new. GitHub emails you or sends a push notification through the GitHub mobile app for new issues. Scheduled workflows only run from the default branch, so merge this branch into `main` first.

## Where to verify events

Check these before adding an event (handles as of 2026-12-07; artists change them, so rely on `npm run update` to flag changes):

- Official site: https://www.jaypark.com/schedule/list and https://www.jaypark.com/notice
- Jay Park: Instagram [@moresojuplease](https://www.instagram.com/moresojuplease/), X [@JAYBUMAOM](https://x.com/JAYBUMAOM), YouTube channel "JAY PARK"
- Company MORE VISION: https://morevision.kr/, Instagram [@morevision.kr](https://www.instagram.com/morevision.kr/), X [@MOREVISIONKR](https://x.com/MOREVISIONKR)
- Other labels he founded: H1GHR MUSIC (Instagram [@h1ghrmusic](https://www.instagram.com/h1ghrmusic)), AOMG

## Files

- `index.html`, `style.css`, `app.js`: the app
- `events.json`: event data (manual and auto)
- `calendar.ics`: generated calendar feed
- `sources.json`: sources, accounts to check, keywords and per-event overrides
- `scripts/update.mjs`: updater; `scripts/install-mac-agent.sh`: macOS background agents
- `leads.json`, `state.json`: unverified leads and what has already been seen
