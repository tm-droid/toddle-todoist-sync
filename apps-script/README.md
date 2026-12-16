# Toddle Sync

Your Toddle assignments, in the to-do app you already use. Works with
**Todoist**, **Google Tasks** and **Notion**.

It's a Google Sheet with a small script inside. You make your own copy, paste
two things, and it checks Toddle every few hours from then on, even when your
laptop is closed.

## What it does

- Adds every upcoming assignment, with its due date and a link back to Toddle.
- If a teacher moves a due date, your task moves too.
- Once you tick something off or delete it, it stays that way. It never adds it back.
- Each class gets its own section (or project, or list), named whatever you like.
- Tests and quizzes can go to the top.
- Leaves out past-due work, "do not submit" items and any class you skip.

## Setting it up (about 5 minutes)

1. Make a copy of the Toddle Sync sheet (File → Make a copy).
2. In the copy, open **Toddle Sync → Set up…**. Google asks you to allow the
   script the first time; it's your own copy, running in your own account.
3. **Toddle link.** On a computer, open Toddle → Calendar → Subscribe →
   Others → Class assignments → copy the link. Paste it and press *Check it*.
4. **Your app.**
   - Todoist: Settings → Integrations → Developer → copy the API token.
   - Google Tasks: nothing to paste.
   - Notion: make an integration at notion.so/profile/integrations, copy its
     secret, then add the integration to your homework database
     (••• → Connections).
5. **Your classes.** Open the Classes tab and rename them. Set *High* for the
   ones you want nearer the top, tick *Skip* for any you don't want.
6. Press **Preview** to see what it would add, then **Start syncing**.

## Good to know

- Toddle only refreshes this calendar link about once a day, so a brand-new
  assignment can take up to a day to appear. That's Toddle's side, not the sheet.
- Your token is kept in your own Google account's script storage, not in the
  sheet, so sharing the sheet doesn't share it.
- Nothing goes to anyone else. There's no server; the code is all in the sheet
  (Extensions → Apps Script) if you want to read it.
- To undo: **Toddle Sync → Remove everything it added**. It deletes the tasks
  it made that you haven't finished and stops syncing.

## For whoever maintains this

The files here are the Apps Script project (`appsscript.json` turns on the
Tasks service). Copy them into the sheet's Apps Script editor, or use
[clasp](https://github.com/google/clasp) with the sheet's script id.

Tests run in Node with fakes of the Google services and the apps:

```bash
node --test apps-script/test/run.js
```

`test/check-real-feed.js` reads a real feed from `TODDLE_ICS_URL` and prints
counts only.
