# Melody Miracle — Codebase Context

## IMPORTANT: Version bump required on every change

Whenever `index.html`, `manifest.json`, `sw.js`, an icon, or anything in `js/` or `css/` changes, run this in the same commit:

```
npm run bump        # needs only Node, no npm install
```

It sets one new version (`YYYYMMDD.N`) for the whole app: `VERSION` in `sw.js`, and every `?v=` in `index.html` and in the `import` lines. Without it the service worker keeps serving the old files. Never edit a `?v=` by hand: a module imported under two versions loads twice (`session-sync.js` holds the series scope, so that breaks saving). After a merge conflict in the versions, take either side and run it again.

A new file in `js/` is imported with a `?v=` and listed in `CODE` in `sw.js`. The checks fail if either is missing, or if the app changed and the version didn't.

## What this is

A **vanilla JS PWA** for managing bhajan (devotional song) sessions. No framework, no build step (`package.json` is only for the checks) — plain HTML5, CSS, and ES modules. Works offline via a service worker and syncs sessions to GitHub as JSON files, one per series, in a repository of their own (see "The data repository"). Anyone can browse bhajans; everything else opens only for members of a series.

## Architecture at a glance

```
index.html          Single-page shell; all views declared here as hidden divs
js/app.js           The App class: startup, routing, dialogs, toasts; mixes in the parts below
js/app/             The rest of App, by area (see "How app.js is split")
js/store.js         BhajanStore (catalog, search) + SessionStore (localStorage + fetch)
js/session-base.js  SessionBase: what both session stores share (statistics, draft, lookups)
js/github-store.js  One series' SessionStore on GitHub: commits data/series/<slug>.json (and the shared bhajan catalog) via PAT
js/series.js        Series membership in Firebase: members, invites, public series list, requests to join, roles, creating
js/funds-live.js    A series' funds in Firebase
js/session-sync.js  Tracks session edits not yet on GitHub; three-way merge on conflict
js/live.js          Firebase Realtime DB — live session sync between host and participants
js/auth.js          Google auth via Firebase
js/favourites.js    Per-user favourites and Listen playlist in Firebase
js/firebase.js      Firebase config and the one app: getApp(), getDb()
sw.js               Service worker: cache-first shell (the data is kept by store.js)
firebase-access-rules.json  All Realtime Database rules (published by hand in the console)
css/style.css       All styles in one file (~3 300 lines, light + dark)
bhajans/            Markdown source files, one per bhajan
scripts/            Python data-pipeline scripts, and bump.mjs (the version)
tests/              Unit, browser and emulator tests (see "Checking a change")
docs/PENDING.md     Known issues and to-dos: check it before starting, tick off what you finish
```

## The data repository

`data/bhajans.json` (generated catalog of ~3 640 bhajans, ~10 MB, see "How to add a bhajan") and `data/series/<slug>.json` (session history, one file per series, the source of truth for the history view) are in **`bsntas/melody-miracle-data`** (`DATA_REPO`, store.js), not here. The token that saves them is on many devices, so it may reach only that repository: `GitHubStore.testPat()` refuses one that can write to this one. The data repository has to be public, because guests and members without sync read it with no token: from `raw.githubusercontent.com` (main can be 5 minutes old there) or GitHub's API (60 requests an hour per address without a token).

## How app.js is split

Each file in `js/app/` exports a class (`FundsPart`, …) whose methods `app.js` copies onto `App.prototype`. So `this` is the app in every file, any method can call any other, and a name can be used only once (starting the app fails otherwise). State is set up in `App`'s constructor, not as class fields. Constants and helpers used by several parts are in `js/app/shared.js`.

| File | Holds |
|---|---|
| `series.js` | startup access, series page, members, roles, requests, creating, switching |
| `settings.js` | settings, GitHub connection, sync indicator, no-sync warning, theme |
| `account.js` | sign-in, account menu, singer name, favourites |
| `dashboard.js` | dashboard and singers directory |
| `browse.js` | search, filters, All / Listen / Watch lists, Sung Bhajans |
| `player.js` | inline Watch player, mini-player, playlist |
| `bhajan.js` | bhajan detail sheet |
| `bhajan-form.js` | New / Edit Bhajan, uploading catalog edits |
| `add-bhajan.js` | Add Bhajan sheet |
| `session-home.js` | Session view with none open: My Sessions, Open Sessions, new session form, joining, background sessions, the draft |
| `live-session.js` | the live session: hosting, playing, taking over, ending |
| `entry.js` | one bhajan of a session, live or saved: its HTML, editing it in place, Undo |
| `reorder.js` | reordering a session's bhajans, by dragging or with the arrow keys |
| `history.js` | history list, saved session |
| `funds.js` | funds view: weekly grid, transactions, loading and saving |
| `funds-dues.js` | weeks, houses, what each owes and has paid |
| `funds-forms.js` | recording payments, receipts, funds settings |
| `install.js` | install prompt |

## Key data models

**Bhajan** (from `data/bhajans.json`):
```
id, title, deity, language, raga, beat, tempo, level,
gents_pitch, ladies_pitch, gents_pitch_indian, gents_pitch_western,
ladies_pitch_indian, ladies_pitch_western, scale, lyrics, meaning,
audio_url, source_url, type, tags[], audio_tracks[{type, label, url, source?}],
videos?[{id, title, start?, end?}], lyrics_native?, lyrics_script?
```
`type` is a key of `SONG_TYPES` (bhajan, stotram, prayer, arathi, kriti, carol, song); missing means bhajan. Many fields can be null or `''`: about 1 100 bhajans have no tempo or level, about 280 no deity.

**Session** (stored in `data/series/<slug>.json` and localStorage draft):
```
id, label, date, series, status ("live"|"completed"), phase ("setup"|"playing"|"ended"),
roomCode, createdAt, startTime, startedAt, endedAt, duration, isBackdated,
currentBhajan, singers[], bhajans[]
```

**Session bhajan entry** (each item in `session.bhajans[]`):
```
id, bhajan_id, bhajan_title, bhajan_deity, pitch, pitch_indian, pitch_western,
singers[], notes, addedAt, autoAarti? (live only, see "Closing Aarati")
```
History holds older shapes too: most fields can be missing, entries may have `singer` instead of `singers`, ids come in several formats (below), and one session was saved without an `id` (`withIds()` in session-sync.js gives it one on load, stored with the next upload). Read an entry's singers with `entrySingers(e)` and a deity string with `splitDeities()` (session-sync.js) or `isGanesha()` (shared.js), and change a saved session's entries with `withBhajans(session, bhajans)` (shared.js), which keeps `session.singers` right. `duration` is null for a session that was never started.

## Routing

Hash-based: `location.hash = '#view/param'`. All routing handled in `app.js` via a `_route()` method. Views: `#dashboard`, `#browse[/listen|/watch]`, `#session`, `#session-detail/<id>`, `#history`, `#singers`, `#singer/<name>`, `#sung`, `#funds`, `#series`.

`#bhajan/<id>` is a permalink, not a view: the detail modal over the view it was opened from (Browse if opened directly), with its own history entry so Back closes it. While it is open, `_viewHash()` gives the hash of the view behind it: use that, not `location.hash`, to ask which view is showing.

## Series: one group, one app

A series is a group that uses the app without seeing or affecting the others. The app shows exactly one at a time (`this.series = { id, name, createdBy }`); there is no "All" view and no series picker in any form.

- **Startup**: `_init()` → `_onAuthStateChange()` → signed out or in no series: `_openGuest()`; otherwise `_openSeries()` → `_start()` (the old init) → `_onSignedIn()`. The gate (`#gate`, `_showGate('error')`) is only for a failed series check. The user's list is cached in `mm-my-series:<uid>` so the app opens at once and offline, then checked by `_refreshMySeries()`.
- **Guests** (`_openGuest()`: signed out, or signed in but in no series; `this.series` is null, `this._guest` true): only `GUEST_VIEWS` (`#browse`, `#series`, bhajan permalinks) route; anything else is redirected in `_route()`. `body.is-guest` / `body.is-signed-out` drive the `.member-only`, `.guest-only`, `.signed-in-only`, `.signed-out-only` classes: put `.member-only` on any new UI that belongs to a series. The session store is `new SessionStore(null)`, always empty, so series data cached on the device isn't read. Signing in or being added reloads the page.
- **Series list and requests**: `series_index/<id>` = name is publicly readable; members' apps fill it in (`publish()`, from `mine()` and again when `#series` finds one missing). `#series` lists every series: **Open** for the user's own, **Ask to join** for the rest, which writes `series/<id>/requests/<uid>`; signed out, it asks for sign-in first and sends the request after the reload (`mm-join` in sessionStorage). An admin can **Add** (`accept()`) or **Decline** on `#series`; the count shows as a badge by the series name.
- **Roles** (`_onRoles()`, `watchRoles()`; enforced by the rules): several **admins** (`series/<id>/admins/<uid>`) add and remove people, choose admins, editors and the cashier, and can delete the series. One **cashier** (email in `funds/settings/cashier`) writes the funds; admins only choose who it is. The creator is the first admin (series from before roles: made admin when they next open it). The UI keeps at least one admin (`_isLastAdmin()`). The app admin (`AuthManager.isAdmin()`) counts as admin everywhere and gets **Join** instead of **Ask to join**. Roles are changed in the **Manage** sheet (`#modal-member`). Mark UI with `.admin-only` (series admins) or `.app-admin-only`.
- **GitHub sync by role** (`_syncByRole()`): one token covers the whole data repo and anyone can create a series, so the app admin turns sync on per series (Settings → Series that sync), which copies the token to `series_pat/<id>` and sets `series/<id>/sync`. That series' admins and **editors** ("Can save sessions") then connect by themselves, and disconnect when the role goes. Only the app admin keeps a token in localStorage; saving a new one updates every copy.
- **Members**: an admin can add a person by Google email or remove one, on `#series` (tap the series name in the header). Adding writes an invite that `claimInvites()` turns into a membership at that person's next sign-in, or live if they have the app open. Being removed (`watchRemoved()`) reloads them into another of their series, or as a guest. Anyone in a series can create another.
- **Switching** (`_switchSeries()`) stores `mm-series:<uid>` and reloads the page; an active live session is backgrounded first.
- **Separation is by design, not strict**: funds and members are protected by Firebase rules (`firebase-access-rules.json`, the full rule set: publish it in the console after editing), but history files are in the public data repo (live rooms are for members only).
- **Device storage**: per-series keys go through `scoped(key)` (`key:<seriesId>`, `session-sync.js`): sessions cache, draft, pending edits/deletes, `mm-bg-sessions`. `setSeriesScope()` must run before a store is created. The first series adopts the old unscoped keys.
- **Funds** (`series/<id>/funds`): `FundsLive.save()` writes only the changed houses/payments. Funds need no GitHub access.

## Browse modes: All / Listen / Watch

Browse has a segmented switch (`_setBrowseMode()`, kept in the hash as `#browse/listen` / `#browse/watch`; the Browse nav links follow the last mode). All is the plain list, with small media icons on each row (`_mediaIconsHTML()`). Listen lists bhajans with recordings: kind chips with counts (`_renderListenChips()`), a ▶ on each row and **Play all**, which play through the results in the app-level **mini-player** (`#mini-player`, `_initMiniPlayer()` / `_playBrowseQueue()`), docked above the bottom nav so playback survives navigation. Watch is a grid of video thumbnails; a tap plays the video in place (`_openWatch()`): the card gives way to a full-width player row with the bhajan's other videos as chips, **Lyrics & details** (the detail sheet, carrying on from the same moment) and an **Autoplay** switch (`mm-watch-autoplay`, on by default) that shows a 5-second "Up next" and plays through the results, turning the page if needed. One iframe serves the whole run — CSS `order` moves it between cards, the next video is loaded over the embed's postMessage API (`enablejsapi=1`, no YouTube script), so iOS doesn't need a new tap. Media kinds are defined once in `MEDIA_KINDS` (Swami's Voice, Prasanthi, Sai Rhythms, Karaoke, Bhajan Tutor, Instrumental, Video) and also make up the filter sheet's **Media** chips (hidden `#filter-media`, comma-separated, matches any). Only one thing plays at a time across the app: a capture-phase `play` listener pauses every other `<audio>`. `body.has-mini-player` sets `--mini-offset` so the fixed toast / install prompt / playing pill sit above the player.

## Deity system

Deity is a first-class field. Every bhajan has a `deity` string (can be comma-separated for multi-deity, e.g. `"Sai, Rama, Narayana"`). Session entries denormalize it as `bhajan_deity`.

22 deity values in catalog: Allah, Anjaneya, Ayyappa, Buddha, Devi, Ganesha, Gayathri, Guru, Hari, Jehovah, Jesus, Krishna, Narasimha, Narayana, Patriotic, Rama, Sai, Sarva Dharma, Shiva, Subrahmanya, Surya, Vittala.

**`_deitySlug(deity)`** (browse.js) — maps deity string → CSS slug (`ganesha`, `shiva`, `vishnu`, `devi`, `rama`, `krishna`, `hanuman`, `murugan`, `ayyappa`, `other`). First match wins, by substring, so a multi-deity string takes one colour.

**Deity CSS**: `.deity-pill.deity-<slug>` gives color-coded pills. Dark-mode overrides exist. Search `css/style.css` for `.deity-ganesha` to find the light and dark definitions, and the `.deity-fill-*` bar colours.

**Ganesha first-bhajan convention**: If no Ganesha bhajan is in the session yet, a dashed placeholder shows at position 1. Enforced in `_sessionBhajansHTML()` and the add-bhajan flow.

## Key rendering methods

| Method | What it renders |
|---|---|
| `_sessionBhajansHTML(bhajans, phase, editing)` | Bhajan list in the **live session** view |
| `_entryHTML(e, i, { mode, num, editing })` | One bhajan of a session, live or saved |
| `_sessionHomeHTML()` | My Sessions section: draft card + host/observer bg-session cards |
| `_renderSessionDetail(id)` | Completed session detail (timeline of bhajans) |
| `_sessionCardHTML(session)` | Session cards on dashboard and history list |
| `_renderSingers()` | Singers directory with per-singer stats |
| `_renderBrowse()` / `_applyBrowseFilters()` | Browse/search view: filters, the three modes, paging |
| `_renderLiveSession(el)` | Whole live session view; runs again on every Firebase update |
| `_openBhajanModal(id)` | Bhajan detail sheet |
| `_renderDashboard()` | Stats and insights |
| `_renderFunds()` | Funds: weekly grid and transactions |

## Firebase

Project: `melody-miracle`, region: `asia-southeast1`.
DB paths: `melody-miracle/series/<id>/{meta,members,admins,editors,sync,invited,requests,funds}`, `melody-miracle/series_pat/<id>`, `melody-miracle/series_index/<id>`, `.../memberships/<uid>/<seriesId>`, `.../invites/<emailKey>/<seriesId>` (layout: `js/series.js`), `melody-miracle/series/<id>/rooms/<roomCode>/{state,host,observers}` (live sessions, members only; `roomPath()` in live.js), `melody-miracle/users/<uid>/profile`, `.../favourites/<bhajanId>`, `.../playlist`, `melody-miracle/config/github_pat` (app admin only).

The config is in `js/firebase.js`; every other module gets the database from its `getDb()`. The SDK (10.12.0) is imported from `www.gstatic.com`, so the app doesn't start where that host is blocked: stub those URLs to test there. Only `auth.js` signs anyone in (Google popup).

## Pitch vocabulary

24 options defined in `PITCH_OPTIONS` (`js/app/shared.js`): two series (Pancham / Madhyam), each with `{ combined, indian, western, series }`.

## How to add a bhajan

Edit a Markdown file in `bhajans/`, with a checkout of `melody-miracle-data` next to this one (or `MELODY_DATA` set to it), then run **both**, in this order, and commit in both repositories (`git pull` both first: the app commits to the data repository too):

```
python scripts/build-bhajans.py     # markdown → the catalog
python scripts/add-pitch-scale.py   # split pitches, scale
```

The first alone drops `*_pitch_indian`, `*_pitch_western` and `scale` from every bhajan. The fetch and transliterate scripts update both the markdown and the catalog themselves, so they need no rebuild. The catalog is written one bhajan per line, by `save_catalog()` (`scripts/catalog.py`) and by the app (`catalogText()`, store.js): keep the two the same.

**In-app edits** (New / Edit Bhajan → `GitHubStore.commitBhajans()`) change `data/bhajans.json` only, never the markdown. A rebuild keeps bhajans that have no markdown file (13 now) and, for the rest, the fields listed in the bhajan's `edited` (added by `applyBhajanEdits()`), and prints them. The other scripts keep them too (`app_edits()` / `put_back()`, `scripts/catalog.py`; a new script that writes the catalog must as well), so an edited `videos` field no longer gets new channel videos. `build-bhajans.py --markdown <id> …` goes back to the markdown for those bhajans.

An edit goes through `BhajanStore.recordLocalEdit()`, which queues it in `mm-bhajan-overrides` with the bhajan as it was before (`base`), and `App._uploadBhajans()`, which uploads whatever is queued: after each edit, on connecting to GitHub, when back online or back in the app. `commitBhajans()` fetches the newest catalog and merges only the edited bhajans into it (`mergeBhajan()`, store.js: per field; tags, recordings and videos per item; ours wins the same field, with a notice), and starts over if someone else commits in between. Never upload this device's own copy of the catalog. A new bhajan whose id was taken meanwhile gets `-2`.

**Catalog freshness**: the catalog is kept in the Cache API (`melody-miracle-data`, with its commit in `x-mm-sha`), and `BhajanStore.load()` starts from that copy. `refreshFromRepo()` checks the newest commit on GitHub (at start, then on return to the app, at most every 2 minutes) and downloads the 1.6 MB only if the catalog changed. Where GitHub's API doesn't answer, it takes `main` as it is, once per visit. `mm-bhajan-overrides` lays a device's own edits over it: queued ones until uploaded, others until the catalog catches up or 3 days pass.

## Native-script lyrics

`python scripts/transliterate-lyrics.py` adds a `## Lyrics (<Script>)` section (Devanagari, Tamil, Telugu, Gurmukhi, …) to every Indic-language bhajan and merges `lyrics_native` / `lyrics_script` into `data/bhajans.json` (only those two fields — it doesn't rebuild the catalog). It works word by word from reviewed dictionaries in `scripts/translit/<code>.tsv`; unknown words are fetched from Google Input Tools and appended (`--offline` skips fetching). Fix a bad transliteration by editing the `.tsv` and re-running. English lines and IAST-diacritic stotrams are handled specially; a song in one Indic language plus English counts as that language. The bhajan detail view shows a Roman / native switch on the lyrics card (`_lyricsHTML()`, choice kept in `mm-lyrics-script`).

## YouTube videos

`python scripts/fetch-youtube.py` lists the @SriSathyaSaiBhajans channel (needs `yt-dlp`, or `--from <listing>` for a saved `yt-dlp -J --flat-playlist` dump / `id<TAB>title` TSV), matches video titles to bhajans with a spelling-tolerant key (strict first, then loose: word-final "a" dropped plus a near-spelling fallback; same-titled bhajans that tie all get the video), and writes a `## Video` section to each matched bhajan's markdown plus a `videos: [{id, title}]` field in `data/bhajans.json`. Most of the channel's ~2 900 full videos are compilations ("Vol - 12", festival offerings) and never match one bhajan. About 1 000 of them list their bhajans as chapters ("3:19 - Title" lines in the description): `--crawl` fetches those into `.youtube/chapters/` (gitignored, resumable) and links each chapter that names a bhajan as `{id, title, start, end}`, which the app plays as just that stretch (`&start=&end=` on the embed, a time badge on the thumbnail). A bhajan lists its own videos first, then compilations (newest first). Shorts are left out. Unmatched titles land in `.youtube-unmatched.tsv`; pin them via `MANUAL`, or block a wrong match via `SKIP`, in the script. The detail view shows a **Watch** card (`_videoHTML()` / `_bindVideoPlayer()`) — thumbnail first, `youtube-nocookie.com` embed loaded on tap.

`python scripts/fetch-youtube-lyrics.py` then reads the descriptions of each bhajan's own videos (cached in `.youtube/descriptions/`) and, where one has a "Lyrics:" section, takes the bhajan's **title, lyrics and meaning** from the video over the Sai Rhythms text (the id stays, so sessions and links keep working). It skips a video shared by same-titled bhajans and lyrics that share too few words with the current ones (listed as "doubtful"; mark them in `SAME` / `SKIP`). Such bhajans carry a `> **Lyrics:** [Sri Sathya Sai Bhajans](video)` note. Source order for title / lyrics / meaning: YouTube channel → Media Centre (Prasanthi) → Sai Rhythms. Re-run `transliterate-lyrics.py` afterwards.

## Media Centre recordings

`python scripts/fetch-mediacentre.py crawl` walks sssmediacentre.org's Listen sitemap and fetches (1 req/s, cached and resumable in `.mediacentre/`) the posts whose URL looks like a catalog title; `… write` matches them to bhajans (shared matcher: `scripts/bhajan_match.py`) and writes a `## Media Centre` section — `- **Prasanthi Mandir** (18 Oct 2005 · Students): [▶ Listen](mp3) · [Source](post)` lines that `build-bhajans.py` reads as `audio_tracks` with a `source` link. Kinds: Swami's Voice (`golden`, incl. bhajans He sang in discourses), Prasanthi Mandir (`mandir`: dated Mandir recordings, live sessions from 2024 on, students' albums), Album (`album`: devotees' albums), Instrumental, Karaoke and Bhajan Tutor (`tutorial`). Karaoke tracks and Bhajan Tutor lessons that Sai Rhythms also links (radiosai's copy of the same file, matched on the post's `file_name`) are kept here and their `## Audio` lines removed, since Sai Rhythms took them from the Media Centre. It also fills deity / raga / beat / tempo / pitch where a bhajan has none (never overwriting), and replaces the Sai Rhythms lyrics (the few posts that have them) and meaning with the Media Centre's, unless the bhajan takes them from YouTube — noted in the section. The player shows Swami's Voice / Prasanthi / Sai Rhythms as sources (in that order; the Sai Rhythms tab also holds albums and hand-added audio) and links each Media Centre recording to its post. sssbpt.org's MP3s are http-only (its https certificate is broken), so they can't play in the app and aren't used.

## Persistence flow

1. Local draft → `localStorage` (key: `bm-draft-session:<seriesId>`)
2. Completed sessions → `localStorage` cache (key: `bm-sessions-v2:<seriesId>`) + `data/series/<slug>.json` committed to GitHub via `GitHubStore` (requires a PAT stored in localStorage)
   - Every `save()` records the session's pre-edit copy in `bm-pending-sessions` until a commit succeeds (`session-sync.js`); on load or a 409 the edits are merged onto the GitHub copy (per field and per bhajan entry, local wins a tie). Backfills pass `{ migration: true }` so they don't count as edits.
   - Deletions made while synced wait in `bm-pending-deletes` until a commit succeeds. `bm-synced-ids` lists every id the device has seen on GitHub: a cached session that was seen there but is gone now was deleted elsewhere, so it is dropped rather than re-uploaded (unless it has unsent edits). Never re-`save()` sessions missing after a load — that resurrects them. Without sync, a session that is on GitHub can't be deleted (`isShared()`): it would come back with the next load.
   - Edits in the detail view are saved `{ local: true }` and uploaded by **Done**, **↑ Save** or leaving the page (`syncPending()`); any left over upload on the next load.
3. Live sync → Firebase Realtime DB (host writes, observers read)

## Other features worth knowing

- **Search** (`BhajanStore`, store.js): titles, deity, raga, lyrics and so on are indexed by a phonetic key (`_phon`) so spelling variants of a transliterated word match; `_FIELDS` sets each field's weight. Use it rather than writing another matcher. The Python scripts have their own (`bhajan_match.py`).
- **Adding to a session** (`_insertWithSequencing()`): Ganesha bhajans go first, the rest by tempo, slow to fast; unknown tempo goes last. Order is free after that: drag the handle, or focus it and press ↑ or ↓ (`_bindReorder()`, reorder.js, for live and saved sessions). Screen readers are told through `#sr-status`.
- **The Add Bhajan sheet** (`_openAddBhajanModal(bhajan, sessionId)`) adds to the live session, or to the saved session whose id it is given (`_mabSessionId`). A saved one has no blocks: no singer, a duplicate or a second Ganesha bhajan are all fine there.
- **Closing Aarati** (`AARTI_ID`, `_isAutoAarti()`): added as the last entry when play starts and removed before saving. Only the automatic copy is removed; one added on purpose stays.
- **Playlist** (Listen): one per person. Signed in: `users/<uid>/playlist` (`PlaylistStore`); signed out: this tab only (`mm-playlist` in sessionStorage), carried over at sign-in.
- **Funds** (`_funds*` in `js/app/funds*.js`, and `js/funds-live.js`): each house owes a weekly amount (`_fundsRateFor(week)`: `rates` holds amounts by starting week once it has been changed, else `rate`; use `_fundsCost(weeks)`, never weeks × rate); weeks are keyed by their Saturday, and past weeks count only if a session was held. A payment lists the weeks it covers. `_fundsNormalize()` fills in and moves weeks using the session history on this device, for display only: `_fundsSave()` stores them as they were (`_fundsMoved`). Members submit receipts to `funds/pending`; approving one records the payment (id `r_<receipt id>`) and removes the receipt in one write. The rules check every field of a receipt: a new field, or a longer one, needs the rules changed (and published) first.
- **Singer name**: asked for once after sign-in (`#modal-onboarding`), stored in `users/<uid>/profile`; skipping is remembered (`mm-name-skipped:<uid>`). It links an account to its history, by exact name.
- **No sync** (`_warnNoPat()`): warns before a write that will stay on this device. Only **Continue** goes on; ✕, Escape and a tap outside cancel.
- **Modals**: `_openModal()` / `_closeModal()` on `.modal-overlay` elements in `index.html`; confirmations through `_confirm()`. `_setupDialogs()` watches every overlay's `hidden` class and handles the rest: dialog role, focus in and back, `inert` on what is behind, and Escape, which clicks the modal's `.modal-close`. So every modal needs a `.modal-title` and a `.modal-close` that cancels.
- **Keyboard**: use a real `<button>` or `<a>`. Where a row can't be one, add `KEY_BUTTON` (`role="button" tabindex="0"`; `role="link"` if it navigates): Enter and Space then click it. A row with links or buttons inside gets it on its title, not on the row.
- **Toast** (`_toast(msg, type, { label, run })`): the optional action adds a button and stays 8 seconds. Removing a bhajan offers **Undo** this way (`_toastRemoved()`, `_putBack()`), in a live session and in a saved one.
- **New version**: the page reloads by itself when a new service worker takes over (end of `index.html`), but waits while `_busy()`: a modal open, a field focused, a live session or edit mode on screen, or something playing.
- **Labels**: every `.form-label` has a `for`; above a group of controls it is a `<div>` that the `role="group"` names with `aria-labelledby`. The unit tests check this, and that CSS variables are defined.
- **Colours**: for text use `--saffron-text`, `--gold-text`, `--red-text`, `--green-text`; under white text use `--saffron-fill` / `--gold-fill`. Plain `--saffron` and `--gold` are too light for either (borders, bars and icons only). All reach 4.5:1 in both themes.
- **Tap targets**: about 44px. Small-looking controls get an invisible `::after` (the "Tap targets" list in `style.css`): add new ones there.
- **Escaping**: views are built as HTML strings. Pass every value through `escHtml()`, ids and attributes included, above all anything from Firebase.
- **Analytics**: `index.html` loads Google Analytics (gtag).

## Browser storage

`localStorage`, per series (through `scoped()`, so `<key>:<seriesId>`): `bm-sessions-v2`, `bm-draft-session`, `bm-pending-sessions`, `bm-pending-deletes`, `bm-synced-ids`, `mm-bg-sessions`. Per user: `mm-series:<uid>`, `mm-my-series:<uid>`, `mm-name-skipped:<uid>`. Per device: `bm-github-pat`, `bm-sync-meta`, `mm-bhajan-overrides`, `mm-theme`, `mm-lyrics-script`, `mm-watch-autoplay`, `mm-install-dismissed`.
`sessionStorage`: `mm-notice`, `mm-join`, `mm-signed-in` (just signed in: show the welcome), `mm-playlist`, `mm-playlist-owner`.

## Checking a change

```
npm install             # once
npm test                # version, lint, unit and browser tests (about 2 minutes)
npm run test:emulator   # rules and live sessions on Firebase's emulator (needs Java)
```

Run part of it with `node --test --test-name-pattern="undo" tests/browser/`. GitHub Actions (`.github/workflows/checks.yml`) runs everything on pull requests and on `main`, except for commits that only change text (`bhajans/`, `*.md`).

- `tests/unit`: search, catalog and session merging, statistics, versions, and the Python scripts keeping app edits (needs `python3`).
- `tests/browser`: the app in Chromium at phone size, with a stand-in for Firebase (`firebase-stub.js`) and small made-up data (`tests/fixtures`). `app.mjs` has the helpers: `open()`, `goTo()`, `host()`, `dbSet()`. `layout.test.mjs` goes through every screen for contrast, tap targets and overflow: add new screens to its `tour()`.
- `tests/emulator`: `firebase-access-rules.json` and `js/live.js` with several people at once.

Playwright is pinned to the version whose browser is preinstalled in Claude's cloud sessions.

Not covered: real phones, Google sign-in, writing to the real GitHub, video playback. To look at the app, serve the folder (`python3 -m http.server`), and block service workers, or a cached copy may be what you see.

## Session management — key rules and constraints

### Session identity
`id` and `roomCode` are both set to `_roomCode(date)` → `<seriesId>-YYYY-MM-DD`. The series id is `seriesId(name)`: `name.toLowerCase().replace(/[^a-z0-9]/g,'')`. Same series + same date always produces the same ID; creating a duplicate is blocked with a redirect to the existing session.

Check for an existing session with `sessions.onDate(date)`, not only by id: most of the first series' history has older ids (`weekendbhaja-YYYY-MM-DD`, `s_…`). Nor do id and date always agree: **Start** sets `date` to today and dates can be edited, but the id never changes. Read `date` for the date; never parse it from the id.

### Multiple sessions per series
- **Same series, same date**: blocked, both when creating one and when changing a session's date (`onDate()`).
- **Same series, different dates**: fully allowed — no limit. Each session gets its own Firebase node and its own row in the series' file.

### Session form date constraints
- Default: today's date.
- **Setup/live sessions** (`isBackdated = false`): future dates are allowed — the setup phase is specifically designed for preparing upcoming sessions in advance (e.g. next Sunday's bhajan). No `max` constraint is set on the date input.
- **Backdated sessions**: any past date is valid (opens directly in edit mode; saved as `status: 'completed'` immediately).

### Single active session per browser
`this.liveState` and `this.live` are singletons — only one session can be actively hosted at a time. Starting a new session while one is active automatically backgrounds the running session (with a confirmation prompt) before opening the new session form.

### Background sessions
`_bgSessions` (localStorage key `mm-bg-sessions:<seriesId>`) is an array of `{roomCode, label, series, date, isHost, snapshot?}`. Several can be backgrounded at once; each series has its own list. They appear in the Session view's **My Sessions** section. Capped at 10 entries (oldest dropped on overflow). Sessions whose `date` is more than 2 days old (or have no date) are auto-expired and their Firebase nodes cleaned up (`_cleanupExpiredBgSessions()`). The Open Sessions list (Session view) covers yesterday through +6 days, so a backgrounded session stays discoverable by observers within that window.

**Entry fields:**
- `roomCode` — Firebase node key, used as the session identifier.
- `label` — display name.
- `series`, `date` — metadata; `date` is always set (falls back to today when not known).
- `isHost` — `true` if this device hosted the session; `false` for observer bookmarks.
- `snapshot` — copy of `liveState` at the moment of backgrounding; used to seed the UI on Resume before Firebase replies.

**Observer bookmarks**: When an observer makes a live edit (`_applyLiveEdit()`), `_saveObserverBookmark()` records a `{isHost: false}` entry in `_bgSessions`. This lets observers rejoin their sessions from My Sessions without having hosted them.

**Host vs observer on discard**: `_discardBgSession()` only calls `LiveSession.cleanupOrphan()` when `entry.isHost !== false`. Observers use `_leaveBgSession()` instead, which removes the entry without touching Firebase.

**Badge**: `_updateBgBadge()` keeps the bottom-nav Session tab count badge in sync. Called automatically by `_saveBgSessions()` and once on app init.

### Session lifecycle
| Phase | `status` (stored) | `phase` (Firebase) | Stored to sessions? |
|---|---|---|---|
| Newly created (live) | `'live'` | `'setup'` | Draft only |
| Playing | `'live'` | `'playing'` | Draft only |
| Ended normally | `'completed'` | `'ended'` | Yes — `sessions.save()` |
| Backdated at creation | `'completed'` | — | Yes — `sessions.save()` |
| Discarded | _(deleted)_ | _(Firebase cleaned)_ | Never |

The series' file and localStorage cache only ever receive `status: 'completed'` sessions. A session in the draft (`bm-draft-session`) has `status: 'live'` and is not yet in the permanent store.

### Host vs observer
- **Host**: set by calling `live.host()`. Has exclusive control over Start/End/Discard/Background buttons and wake-lock. Writes all state changes to Firebase.
- **Observer** ("participant" everywhere in the interface): set by calling `live.join()`. Can add bhajans (setup phase only) and edit pitch/singers in edit mode. Can take over (`_claimHost()`, after a confirmation): `rooms/<code>/host` `{ id, uid, name }` names the one host, and a host that sees another id there becomes a participant and is told (`_onHostLost()`). Resuming a session someone else has taken over also joins as a participant. When the session is ended or discarded elsewhere, `_onEndedElsewhere()` closes the screen: a device that has hosted it (`live.hosted`) saves it if it has GitHub sync, or after a discard keeps a draft. Appears in My Sessions under a "Participant" badge with **Rejoin** and **Leave** buttons.
- `end()` and `leave()` stop listening before they write, so an `ended` or missing room always means someone else did it. Keep that order.
- Both use one `LiveSession` made by `_newLive()`. `updateState(newState)` writes only what changed since the state last received, in a transaction that merges it into the room (`mergeLiveState()`), so simultaneous edits are kept; for the same field the last one wins. Build `newState` from the current `this.liveState`, not from a copy taken before an `await`.
- A room that can't be opened (offline) leaves this device its host: edits wait in `_pending` and the draft, and `host()` tries again once connected.
- The device keeps one draft. `_parkDraft(code)` moves another session's to My Sessions before it is replaced; clear it with `_clearDraft(code)`, which leaves another session's alone.
- After an `await` (a confirmation above all), check that `this.live` is still the same and still the host.
- A redraw waits while an entry is being edited or dragged (`_liveBusy()`).
- Resuming checks the room first (`_canReopen()`): one that is gone isn't opened again without asking.
- **Start** sets `date` to today, unless today already has another session (`_startDate()`).
- Firebase rules do not enforce host/observer roles at the transport layer — gating is UI-only.

### My Sessions card variants
Three visually distinct card types in `_sessionHomeHTML()`:
1. **Draft (not started)** — shows "Draft — not started" eyebrow, left accent bar via `.own-session-draft-card`. Buttons: Resume, Discard.
2. **Host backgrounded** — shows "Host" badge, normal card. Buttons: Resume, Discard.
3. **Observer bookmark** — shows "Participant" badge, left accent via `.own-session-observer-card`. Buttons: Rejoin, Leave.

### Confirm dialog
`_confirm(title, body, confirmLabel, { danger })` — styled `Promise<boolean>` dialog using `#modal-confirm`. Replaces all native `window.confirm()` calls. The cancel button, close (✕), and overlay backdrop all resolve `false`; OK resolves `true`. Danger variant uses `btn-danger` on the confirm button.

### Two series slugs (intentional)
`seriesId(name)` (series.js) strips all non-alphanumeric characters (`"Thursday Satsang"` → `thursdaysatsang`): the Firebase key and **room code** prefix. `seriesPath(series)` (store.js) keeps word breaks as hyphens: the **GitHub file** `data/series/thursday-satsang.json`. Never derive one from the other. Ids are unique (the rules refuse to overwrite one), so paths are too. Admins can rename a series (`renameSeries()`): only `meta/name` and `series_index` change. The id stays, and `meta/file` keeps the original name for `seriesPath()`, so don't derive either from the current name.
