# Pending items

Known issues and to-dos, most important first. Remove an item when it's done.

Left from the review of 29 December 2026.

- The header is `position: sticky` but scrolls away with the page: `overflow-x: hidden` on `body` stops it (`clip` would let it stick). Decide which is wanted; sticking takes 56px from every screen.
- The HTML of a bhajan entry is built twice: for a live session (`_sessionBhajansHTML()`) and a saved one (`_renderSessionDetail()`).
- `live-session.js` and `funds.js` are long enough to split.
- The database rules trust `auth.token.email` without checking `email_verified`. Harmless while Google is the only way to sign in; add the check before allowing another.
