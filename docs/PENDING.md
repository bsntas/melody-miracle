# Pending items

Known issues and to-dos, most important first. Remove an item when it's done.

Left from the review of 29 December 2026.

- The HTML of a bhajan entry is built twice: for a live session (`_sessionBhajansHTML()`) and a saved one (`_renderSessionDetail()`).
- `live-session.js` and `funds.js` are long enough to split.
- The database rules trust `auth.token.email` without checking `email_verified`. Harmless while Google is the only way to sign in; add the check before allowing another.
