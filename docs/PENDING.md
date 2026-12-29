# Pending items

Known issues and to-dos, most important first. Remove an item when it's done.

From the review of 29 December 2026. Its bugs are fixed; these are left.

## Interface

- **Play mode**: a toast (such as "Session started!") covers the play controls (`.playing-float-pill`).
- **Reordering**: dragging a bhajan doesn't scroll the page, so long lists are awkward. The arrow keys work.
- **Form labels**: about 27 `<label>`s in `index.html` have no `for`, so screen readers don't name their fields.
- **Updates**: the page reloads by itself when a new version arrives, even while someone fills in a form.
- **Wording**: "observer", "co-editor", "participant" and "Joined" all mean the same role.
- **Dashboard**: "Most Sung Bhajans" can't be tapped, unlike the singers. "All Time" activity shows the last 12 months only.

## Code

- `style.css` uses `--card-bg`, `--text-1`, `--bg-2` and `--warning`, which are never defined. Funds cards have no background because of it.
- An entry's singers are still read by hand in several places (use `entrySingers()`), and so are deities (`split(/[,/]/)`). The HTML of an entry is built twice, for live and for saved sessions.
- `live-session.js` and `funds.js` are long enough to split.
- The database rules trust `auth.token.email` without checking `email_verified`. Harmless while Google is the only way to sign in.
