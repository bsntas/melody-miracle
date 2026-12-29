# Melody Miracle

A Progressive Web App for managing bhajan (devotional song) sessions. Built for Sai bhajan groups — record which bhajans are sung, by whom, at what pitch, track session history, and coordinate live sessions across multiple devices in real time.

## Features

- **Live session hosting** — start a session; others in your series see it and join
- **Real-time sync** — Firebase Realtime Database keeps all participants in sync as bhajans are added
- **Bhajan catalog** — ~3 640 bhajans with deity, raga, beat, tempo, pitch, lyrics and meaning; search tolerates spelling variants
- **Listen** — ~1 800 bhajans with recordings, a mini-player that keeps playing as you move around, and your own playlist
- **Watch** — ~750 bhajans with YouTube videos, played in place one after another
- **Native-script lyrics** — switch between Roman and Devanagari, Tamil, Telugu and other scripts
- **Favourites** — kept with your Google account
- **Deity tracking** — every bhajan is tagged by deity; session headers show a colour-coded deity summary so singers can pick variety
- **Pitch guidance** — gents/ladies pitch in Indian (Pancham/Madhyam) and Western notation
- **Session history** — completed sessions committed to GitHub, one file per series; browse by date or singer
- **Singer profiles** — per-singer stats: session count, bhajan count, deity distribution, usual pitch
- **Funds** — weekly contributions per house, with receipts approved by the series' cashier
- **Works offline** — the service worker keeps the app and the last loaded bhajans and history; signing in, live sessions, recordings and videos need the network. After an app update, open it once online
- **Installable PWA** — add to home screen on iOS/Android; works like a native app

## Tech stack

Vanilla JS · No framework · No build step · ES modules · Firebase (Realtime DB + Auth) · GitHub Contents API · Service Worker

## Getting started

Serve the directory with any static server and open it there. No build step required. (Opening `index.html` as a file doesn't work: browsers block ES modules from `file://`.)

```
npx serve .
# or
python3 -m http.server
```

Anyone can browse bhajans without signing in. Sessions, singers and funds open once you sign in with Google and an admin of a series has added you, either by email or by accepting your request to join.

To sync completed sessions to GitHub, the app admin enters a [GitHub PAT](https://github.com/settings/tokens) for the [melody-miracle-data](https://github.com/bsntas/melody-miracle-data) repository only, with `Contents: Read and write`, in **Settings** and turns sync on for each series they trust. That series' admins, and members allowed to save sessions, then sync automatically.

## Adding bhajans

1. `git pull` here and in your checkout of [melody-miracle-data](https://github.com/bsntas/melody-miracle-data), which holds the catalog: the app saves there too.
2. Create or edit a Markdown file in `bhajans/` — see any existing file for the layout.
3. Run both scripts, in this order:
   ```
   python scripts/build-bhajans.py
   python scripts/add-pitch-scale.py
   ```
   The scripts expect that checkout next to this one (or its path in `MELODY_DATA`). The first regenerates `data/bhajans.json` there; the second adds back the split pitches and scale, which the first leaves out.
4. Commit the `.md` file here and the updated `data/bhajans.json` in `melody-miracle-data`.

Members whose app syncs to GitHub can also add and edit bhajans in the app. Edits by several people are merged, and wait on the device if GitHub can't be reached. That changes `data/bhajans.json` only, not the Markdown. The scripts keep what was edited in the app, and list it as "Kept from the app".

### Data scripts

Run from the repo root, after a `git pull` in both repositories. Each script's header has the details.

| Script | What it does |
|---|---|
| `build-bhajans.py` | Markdown → `data/bhajans.json` |
| `add-pitch-scale.py` | Splits pitches into Indian / Western and adds the scale |
| `discover-sairhythms.py`, `fetch-sairhythms.py` | Find and import bhajans from Sai Rhythms |
| `fetch-mediacentre.py` | Recordings from the Sri Sathya Sai Media Centre |
| `fetch-youtube.py`, `fetch-youtube-lyrics.py` | Videos, and lyrics from their descriptions |
| `transliterate-lyrics.py` | Lyrics in native scripts (dictionaries in `scripts/translit/`) |
| `bhajan_match.py`, `catalog.py` | Shared title matching and catalog writing, used by the others |

## Project layout

```
index.html          App shell (all views as hidden divs)
js/app.js           Startup, routing, dialogs
js/app/             Everything else on screen, one file per area
js/store.js         BhajanStore + SessionStore
js/session-base.js  Statistics shared by both session stores
js/github-store.js  Commits a series' history (data/series/<slug>.json) to GitHub via PAT
js/session-sync.js  Tracks edits not yet on GitHub and merges conflicts
js/series.js        Series members, roles, invites and requests in Firebase
js/funds-live.js    A series' funds in Firebase
js/live.js          Firebase live-session sync
js/firebase.js      Firebase config
js/auth.js          Google Auth via Firebase
js/favourites.js    Per-user favourites and playlist in Firebase
css/style.css       All styles
bhajans/            Markdown source files, one per bhajan
scripts/            Python data-pipeline scripts, and bump.mjs (the version)
tests/              Unit, browser and Firebase emulator tests
sw.js               Service worker (cache-first shell)
firebase-access-rules.json  Realtime Database rules
```

`CLAUDE.md` describes how the parts fit together, for developers as well as for Claude.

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

**Ganesha first**: a dashed placeholder appears at position 1 until a Ganesha bhajan is added, and Ganesha bhajans are placed at the top. Other bhajans are placed by tempo, slow to fast; the order can be changed.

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

Observers join from **Open Sessions** in the Session tab, which lists the series' sessions dated from yesterday to 6 days ahead. **Join by Date** opens any other. Observers can add bhajans (in setup phase) and edit pitches/singers in edit mode. If the host disconnects, any observer can tap **Claim host** to take over; the previous host then becomes a co-editor. Several people can edit at the same time.

### Backdated sessions

Use **History → + Add Past Session** to record sessions that weren't tracked live. Backdated sessions are saved directly to the completed-sessions store and are editable from the session detail view.

## Deployment

The app is a static site — deploy the repository root to any static host (GitHub Pages, Netlify, Vercel, etc.).

After changing the app (`index.html`, `sw.js`, or anything in `js/`, `css/` or `icons/`), give it a new version in the same commit, so the service worker refreshes all clients:

```
npm run bump
```

## Checks

```
npm install
npm test                # version, lint, unit and browser tests
npm run test:emulator   # Firebase rules and live sessions (needs Java)
```

The browser tests need Chromium: `npx playwright install chromium`. GitHub Actions runs everything on pull requests and on `main`.

## Firebase setup

Publish `firebase-access-rules.json` as the Realtime Database rules (Firebase console → Realtime Database → Rules). Publish them again whenever the file changes: without them, series don't open, live sessions don't start and the series list doesn't load.

The app uses the `melody-miracle` Firebase project (`asia-southeast1`). To run your own instance, replace the Firebase config object in `js/firebase.js`, and update the Realtime Database paths accordingly.
