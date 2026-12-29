# Melody Miracle

A Progressive Web App for managing bhajan (devotional song) sessions. Built for Sai bhajan groups — record which bhajans are sung, by whom, at what pitch, track session history, and coordinate live sessions across multiple devices in real time.

## Features

- **Live session hosting** — start a session; others in your series see it and join
- **Real-time sync** — Firebase Realtime Database keeps all participants in sync as bhajans are added
- **Bhajan catalog** — ~1 450 bhajans with deity, raga, beat, tempo, pitch, lyrics, and audio links
- **Deity tracking** — every bhajan is tagged by deity; session headers show a colour-coded deity summary so singers can pick variety
- **Pitch guidance** — gents/ladies pitch in Indian (Pancham/Madhyam) and Western notation
- **Session history** — completed sessions committed to GitHub, one file per series; browse by date or singer
- **Singer profiles** — per-singer stats: session count, bhajan count, deity distribution, usual pitch
- **Offline-first** — service worker caches the app shell; only data files (bhajans, sessions) need the network
- **Installable PWA** — add to home screen on iOS/Android; works like a native app

## Tech stack

Vanilla JS · No framework · No build step · ES modules · Firebase (Realtime DB + Auth) · GitHub Contents API · Service Worker

## Getting started

Open `index.html` in a browser (or serve the directory with any static server). No build step required.

```
npx serve .
# or
python3 -m http.server
```

Anyone can browse bhajans without signing in. Sessions, singers and funds open once you sign in with Google and an admin of a series has added you, either by email or by accepting your request to join.

To sync completed sessions to GitHub, the app admin enters a [GitHub PAT](https://github.com/settings/tokens) with `contents: write` scope in **Settings** and turns sync on for each series they trust. That series' admins, and members allowed to save sessions, then sync automatically.

## Adding bhajans

1. Create or edit a Markdown file in `bhajans/` — see any existing file for the front-matter schema.
2. Run the build script:
   ```
   python scripts/build-bhajans.py
   ```
   This regenerates `data/bhajans.json`.
3. Commit both the `.md` file and the updated `data/bhajans.json`.

## Project layout

```
index.html          App shell (all views as hidden divs)
js/app.js           Main controller — routing, rendering, all UI logic
js/store.js         BhajanStore + SessionStore
js/github-store.js  Commits a series' history (data/series/<slug>.json) to GitHub via PAT
js/series.js        Series members and invites in Firebase
js/funds-live.js    A series' funds in Firebase
js/live.js          Firebase live-session sync
js/auth.js          Google Auth via Firebase
js/favourites.js    Per-user favourites in Firebase
css/style.css       All styles
data/bhajans.json   Generated bhajan catalog (do not edit manually)
data/sessions.json  Committed session history
bhajans/            Markdown source files, one per bhajan
scripts/            Python data-pipeline scripts
sw.js               Service worker (cache-first shell, network-first data)
```

## Deity colour system

Bhajans are grouped by deity and displayed with colour-coded pills:

| Deity | Slug | Colour |
|---|---|---|
| Ganesha / Ganapati | `ganesha` | Amber |
| Shiva / Mahadeva | `shiva` | Indigo |
| Vishnu / Narayana | `vishnu` | Emerald |
| Devi / Durga / Lakshmi | `devi` | Pink |
| Rama | `rama` | Green |
| Krishna / Govinda | `krishna` | Violet |
| Hanuman / Anjaneya | `hanuman` | Orange |
| Murugan / Subrahmanya | `murugan` | Yellow |
| Ayyappa | `ayyappa` | Light green |
| Everything else | `other` | Muted |

The **Ganesha-first convention** is enforced: a dashed placeholder appears at position 1 until a Ganesha bhajan is added.

## Session management

### Multiple sessions per series

Each session has a deterministic ID from its series name and date (`series-slug-YYYY-MM-DD`). This means:

- **Same series, same date** → blocked; the app redirects to the existing session.
- **Same series, different dates** → fully allowed. Each date produces a separate session.

You can set up sessions for future dates (next Sunday, next month) in advance. Only one session can be **actively in setup or playing** at a time per browser, but others can be backgrounded.

### Series

A series is a group with its own members, sessions, singers and funds. The app shows one at a time.

- Tap the series name in the header to see members, add someone by their Google email, switch series or create one.
- A series has **admins**, one **cashier** and **members**. Admins rename the series, add and remove people and choose the other admins, the cashier and who can save sessions. The cashier records payments. Whoever creates a series is its first admin.
- Someone who isn't in a series can only browse bhajans and see the list of series.
- The same page lists every series. **Ask to join** sends a request that any of its admins can accept or decline.
- Switching with a live session open sends it to **My Sessions** in its own series, still open for others.

Backgrounded sessions expire automatically after 2 days if not resumed, and their Firebase nodes are cleaned up.

### Observer flow

Observers join via **Live Now** on the dashboard — the app looks for the series' open sessions dated ranging from yesterday to +6 days ahead. Observers can add bhajans (in setup phase) and edit pitches/singers in edit mode. If the host disconnects, any observer can tap **Claim Host** to take over.

### Backdated sessions

Use **History → + Add Past Session** to record sessions that weren't tracked live. Backdated sessions are saved directly to the completed-sessions store and are editable from the session detail view.

## Deployment

The app is a static site — deploy the repository root to any static host (GitHub Pages, Netlify, Vercel, etc.).

After changing `js/app.js` or `css/style.css`, bump the version strings so the service worker refreshes all clients:

1. Increment `V_APP` and/or `V_CSS` in `sw.js` (format: `YYYYMMDD.N`).
2. Bump `CACHE` to the same value.
3. Update the matching `?v=` query strings in `index.html`.

## Firebase setup

Publish `firebase-access-rules.json` as the Realtime Database rules (Firebase console → Realtime Database → Rules). Publish them again whenever the file changes: without them, series don't open and the series list doesn't load.

The app uses the `melody-miracle` Firebase project (`asia-southeast1`). To run your own instance, replace the Firebase config object in `js/auth.js`, `js/live.js`, `js/series.js`, `js/favourites.js` and `js/funds-live.js`, and update the Realtime Database paths accordingly.
