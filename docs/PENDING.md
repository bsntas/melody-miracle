# Pending items

Open items from the app review of December 2026, most important first. Remove an item when it's done.

## To do by hand

- [ ] Delete the unused `melody-miracle/sessions` data in the Firebase console.
- [ ] Check that Google is the only sign-in method enabled in Firebase Authentication.
- [ ] Try one live session with two phones (edit at the same time, then **Claim host**), and one bhajan edit (it should appear on GitHub).

## Security

- [ ] Narrow what the shared GitHub token can reach. Preferred: move history and catalog to a separate data repo. **Needs a decision.**
- [ ] Validate `funds/pending` entries in the Firebase rules.

## UI/UX

- [ ] Keyboard: bhajans in a session can only be reordered by dragging.

## Technical debt

- [ ] Split up `app.js` (~8,100 lines, one class): funds, browse and player, live sessions.
- [ ] Add tests and CI, and automate the version bumps.
- [ ] Share the statistics code between `SessionStore` and `GitHubStore`, and the Firebase config between its five files.
- [ ] Shrink the catalog download (10 MB, 1.7 MB compressed).
- [ ] Remove unused code: `js/live-mock.js`, `data/series.json`, `data/sessions.json`, `_nowSingingHTML`, `_openBackdatedEntry`, `_moveBhajanEntry`, old CSS, debug logs.
- [ ] `_openDetailAddBhajan()` borrows the live-session state to reuse the Add Bhajan sheet.
