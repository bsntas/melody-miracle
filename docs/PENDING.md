# Pending items

Open items from the app review of December 2026, most important first. Remove an item when it's done.

## To do by hand

- [ ] Publish `firebase-access-rules.json` in the Firebase console again: it now checks submitted receipts.
- [ ] Delete the unused `melody-miracle/sessions` data in the Firebase console.
- [ ] Check that Google is the only sign-in method enabled in Firebase Authentication.
- [ ] Try one live session with two phones (edit at the same time, then **Claim host**), and one bhajan edit (it should appear on GitHub).

## Security

Moving the history and catalog to `melody-miracle-data`, so the shared token can't change the app. The data was first copied on 29 December 2026. In this order:

- [ ] Make `melody-miracle-data` public.
- [ ] Copy whatever was saved in `data/` here since the first copy, then merge the app change.
- [ ] Make a new fine-grained token (only `melody-miracle-data`, Contents: Read and write) and save it in the app's Settings.
- [ ] When devices have updated: copy over anything they still saved here, delete the old token, then remove `data/` and its line in `checks.yml`.

## UI/UX

- [ ] Keyboard: bhajans in a session can only be reordered by dragging.
