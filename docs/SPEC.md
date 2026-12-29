# Meds Tracker 2: specification

Status: approved 27 December 2026, with the owner's decisions built in.

Two parents log a child's medicine on their iPhones. The app shows what was given, when, and when the next dose is allowed. Version 1 has been in daily use since April 2026. Version 2 adds logins, safer storage, three themes, full editing and backups.

**Where things are**
- `index.html`: the live app. Merging to `main` publishes it.
- `docs/design-lab.html`: the approved mockup, using made-up doses. Where this spec and the mockup differ on **looks**, follow the mockup. Where they differ on **behaviour**, follow this spec.
- `docs/DECISIONS.md`: what was decided, when and why.
- `CLAUDE.md`: the rules for working in this repo.

## 1. Principles

1. **History is never lost.** This outranks every other requirement.
2. **Logging stays quick.** Open the app, tap a medicine, tap Log. Two taps, with the last amount filled in.
3. **Editing may take extra taps.** It must not add clutter to the home screen.
4. **The history list stays compact.** One line per dose.
5. **The app never blocks logging.** It warns, then lets a parent record what really happened.
6. **Simple to run.** One HTML file plus the small offline file, no framework, no build step, free hosting.

Not included: more than one child, more than two users, Apple or Google login, notifications, working out how much medicine to give.

## 2. Protecting the history

These rules apply to this version and every later one.

- Each dose is its own record. No code may write the whole list at once.
- Deleting a dose hides it. It stays in the database and can be put back.
- The database rules refuse permanent deletion and refuse writes to the whole list, so an app bug cannot wipe the history.
- Changes to the stored format only add to it. If one cannot, stop, explain why, and plan a migration that the owner approves first.
- The version 1 data at `/medtracker` is never edited or deleted. It stays as a fallback.
- Take a fresh backup before each go-live.
- Doses link to a medicine by ID, so renaming, recolouring or hiding a medicine never changes a past dose.

## 3. Stored data

Version 2 lives beside version 1 in the same Realtime Database.

```
/v2/meta/schema            2
/v2/members/{uid}          { active }
/v2/profiles/{uid}         { firstName, surname }
/v2/restoring/{uid}        when this person started a restore. Removed when it ends
/v2/medicines/{medId}      { name, emoji, colour, description, amounts[], max24h, gapHours,
                             order, pinned, hidden, updatedAt, updatedBy }
/v2/doses/{doseId}         { medId, at, amount, note, by, createdAt, updatedAt, updatedBy,
                             deletedAt, source }
```

| Field | Meaning |
|---|---|
| `at` | When the dose was given: milliseconds, UTC. Shown in the phone's own time zone |
| `amount`, `note` | Text, kept separate. `amount` may be blank |
| `by` | The user who logged it, or `"imported"` for version 1 doses |
| `createdAt` | When it was logged. For version 1 doses it is the same as `at`, unless version 1 marked the dose as backdated. Then it is the time held in the dose's ID, so it still shows as backdated |
| `colour` | One hex colour per medicine. Themes adjust how strongly it is shown, never the stored value. See section 7 |
| `max24h`, `gapHours` | A number, or blank for no limit. Either can be set without the other |
| `deletedAt` | Blank unless the dose has been deleted |
| `source` | `"v1"` for imported doses, otherwise blank |

Blank fields are left out of the record. New doses use the same style of ID as version 1. Built-in medicines keep their IDs: `calpol`, `nurofen`, `antibiotics`, `salbutamol`. Their starting values are in the app, and a record with the same ID in the database replaces them.

Until the dose card in step 5, the single "Note" box is saved in `note` and `amount` is left out.

### Database rules

Keep these in `database.rules.json`. The two user IDs are added in the Firebase console and never committed.

- Only signed-in users listed in `/v2/members` can read or write anything.
- Writing is allowed only on a single `/v2/doses/{id}` or `/v2/medicines/{id}`, and only if the record still exists afterwards.
- Each member can write their own `/v2/profiles/{uid}` and nobody else's. The one exception is a restore, which can put back a missing name but not change one.
- `/v2/members` and `/v2/meta` cannot be written from the app.
- Records are checked for required fields, field types and sensible lengths. `at` cannot be more than 5 minutes in the future.
- `/medtracker` is read-only, and only for members.
- `by`, `medId` and `createdAt` never change once a dose is saved. `by` and `updatedBy` must be the person signed in, except as below.
- A change older than the one stored is refused, so the later edit wins whatever order they arrive in.
- Imported doses must have both `by: "imported"` and `source: "v1"`. `updatedBy` is the person who brought them across.
- To put records back exactly as they were, a restore first marks itself in `/v2/restoring/{uid}`. While that mark is there, and for an hour at most, that person may add records showing someone else in `by` and `updatedBy`. Every other rule still applies.

Automated tests must cover each rule, both allowed and refused.

### Saving and working offline

- Keep the version 1.1 approach: each change waits in an outbox on the phone until the database confirms it, and is retried safely.
- Changes left in the version 1.1 outbox (`medtracker-outbox`) are carried over when the app updates.
- Keep a copy of the latest data on the phone, so the app opens with its history and correct countdowns when there is no signal. Show "Offline, last synced 14:05".
- Show "1 waiting to save" only when a save is really held up.
- If both parents edit the same dose, the later edit wins. Edits to different doses never affect each other.
- Signing out clears the phone's copy. If changes are still waiting, warn first. Signing out anyway keeps them on the phone, hidden, and they are saved when the same person signs in there again. They are never sent under someone else's name.
- A change the database refuses is kept, explained, and does not hold up the others.
- A small file beside the page, `sw.js`, keeps the page and Firebase's files on the phone so the app opens with no signal. With a signal, the newest page is always fetched first.
- The live page and the test page each have their own `sw.js`, with their own copies. The live one sits above the test page and the mockup, so it answers for the live page only.
- If the data was written by a newer version of the app, ask the user to close and reopen instead of writing.

## 4. Login

- Firebase email and password, one account each. Accounts are created in the Firebase console. Turn off self sign-up.
- Stay signed in on each phone. Expect to sign in once.
- After the first sign-in, ask for first name and surname. Both are required and can be changed in Settings.
- Show the person's **initials**, such as "JB". If two members have the same initials, show first names instead. Work the initials out from the stored names, so a correction applies to past doses too.
- Names stay in the database, never in the repo.
- Someone signed in but not on the members list sees "This account doesn't have access" and no data.
- If a login ends by itself, for example after a password reset, the phone asks for it again and keeps any waiting doses.
- A round button with the person's initials, top right, opens their name, back up, restore, bringing version 1 across, sign out and the version number. Step 5 moves these into Settings.

**iPhone's Passwords app**
- Sign-in is a real form: email is `autocomplete="username"` and password is `current-password`. Both have visible labels. Pasting always works, and a button shows or hides the password.
- Forms, here and everywhere else in the app, are never redrawn while someone is filling them in, because that would wipe what was typed or AutoFilled.
- First name and surname use `given-name` and `family-name`.

**Forgotten password**
- Firebase sends the email. Its link opens Firebase's own page, not ours. Leave the reset link in the Firebase console at its standard setting.
- Firebase's page is at a different web address, so iPhone may save the new password under that address. Go back to the app, sign in with the new password, and let iPhone update the saved one.
- The link works once. If it has been used or has expired, ask for another from the app.
- The app never reveals whether an email address has an account.

**Test and live logins share one web address**, so the Passwords app lists them under the same website. Use a different email address for the test account, or saving one password will replace the other.

- Apple login can be added with the iOS app without changing any stored data.

## 5. Dose limits and countdowns

The app tracks timing only. It never suggests how much to give.

| Medicine | Most in 24 hours | Least gap | Source |
|---|---|---|---|
| Calpol (paracetamol) | 4 doses | 4 hours | [NHS: paracetamol for children](https://www.nhs.uk/medicines/paracetamol-for-children/) |
| Nurofen (ibuprofen) | 3 doses | 6 hours | [NHS: ibuprofen for children](https://www.nhs.uk/medicines/ibuprofen-for-children/how-and-when-to-give-ibuprofen-for-children/) |

These are starting values and can be edited. Limits differ for some babies, and a label or clinician's advice comes first. The limits section of the medicine editor says: "Check the label, or ask a pharmacist or doctor."

**Next dose time** is the later of:
- the last dose plus the gap
- if the maximum has been reached, the time the 24-hour count drops back below it. If it has been passed, that means waiting for more than one dose to drop out

If neither applies, show "No wait". A 24-hour period means the 24 hours before a given moment, not a calendar day. A dose given exactly 24 hours earlier no longer counts.

**Warnings when logging or editing** use the time entered, not the current time, and look both ways:
- "Less than 4h from the 13:20 dose" if any other dose of that medicine is within the gap, before or after.
- "This makes 5 doses in 24 hours" if any 24-hour period containing this dose would go over the maximum.

With a warning showing, the button reads "Log anyway". Deleted doses are ignored. When editing, the dose's own old time is ignored.

**Slim bar** on the medicine tile:
- With a maximum: fills with doses used in the last 24 hours, in the medicine's colour, red at the maximum. The count is always shown as text too.
- With only a gap: fills as the wait passes, full when the next dose is allowed.
- With no limits: no bar.

## 6. Screens

### Home
- Top line: "Meds", sync status, settings button.
- Medicine tiles: pinned first, then in the chosen order. Hidden ones are left out. Each shows emoji, name, time since the last dose, count, bar and next time.
- History grouped by day: time, medicine, amount and note on one line. Long notes are cut with "…".
- Show the most recent 200 doses, with "Show older" at the end.
- After logging, editing or deleting, a bar offers **Undo** until the next action.

### Dose card
A floating card over a blurred background, used to log and to edit.
- Quick amounts as buttons, plus a box for any other amount. Pre-filled with the last amount used for that medicine.
- Time shows "Now" until changed.
- Note, optional.
- When editing: "Logged by" with the person's initials (left out for imported doses), and Delete. Initials appear only here, not in the history list.
- The medicine itself cannot be changed. Delete the entry and log it again.

### Changing the time
Replaces the iPhone's pop-up picker.
- Buttons: −1h, −15m, −5m, +5m. Arrows step a day back or forward.
- Or type the time in 24-hour form. The numeric keypad opens, and `1435` becomes `14:35`.
- Future times are refused with "That time is in the future".
- Must stay correct across midnight and clock changes.

### Settings
In this order:
1. **Medicines**, with Add medicine.
2. **Theme**: three small previews side by side, named Default, Timeline and Ledger. Each preview is drawn in that theme's own layout and colours, and follows light or dark. No font names or colour swatches.
3. **Light, Dark or System**, directly below the themes. System follows the iPhone.
4. **History**: back up, restore, recently deleted, export for GP.
5. Your name, sign out, and the app version number, so both phones can be checked.

### Medicine editor
Opened by tapping a medicine's name in Settings, or Add medicine.

| Field | Behaviour |
|---|---|
| Name | Required |
| Emoji | See below |
| Colour | See below |
| Description | Optional, such as "120mg/5ml" |
| Quick amounts | Separated by commas |
| Limits and countdown | Off, or a maximum in 24 hours, a gap in hours, or both. Half hours allowed |
| Pin to top, Hide | Pinning a medicine unhides it. Hiding one unpins it |

Medicines are reordered in Settings by dragging, with up and down buttons as well. A medicine with doses cannot be deleted, only hidden.

**Emoji: any emoji, from the phone's own keyboard**
- Tapping the emoji opens the keyboard. A web page cannot make iPhone open directly on the emoji page, so the hint reads "Tap the emoji, then use your emoji keyboard".
- Keep the last emoji entered and replace the old one. Letters are refused with a short message.
- Must accept flags, skin tones, joined emoji such as families, and keycaps. Store it exactly as typed.

**Colour: any colour, from a wheel that suits the theme**
- First row: the five standard colours, then a rainbow button that opens the wheel.
- Wheel: angle sets the hue, distance from the centre sets the strength. A slider sets darker or lighter.
- The swatches, wheel and live preview all show the colour as it will look in the current theme. What is stored is the colour before the theme's rule is applied.
- A new medicine starts with the first standard colour not already in use.
- Text on or beside a medicine colour must stay readable: at least 4.5:1.

## 7. Themes

Each phone chooses its own theme, saved on that phone. A new phone starts on Default, with System for light and dark.

| | Default | Timeline | Ledger |
|---|---|---|---|
| Layout in the lab | `cards` | `line` | `ledger` |
| Medicine marks | Stripe | Full tint | Stripe |
| Font | DM Sans | Rosario | Aleo |
| Page | `#f8f7f4` | `#f8f7f4` | `#ffffff` |
| Text | `#1f2937` | `#1f2937` | `#000000` |
| Colour strength | 1.0 | 1.3 | 1.3 |

Shared by all three:
- Light: cards `#ffffff`, main `#c23c7a`, selected `#fbdfec`
- Dark: page `#0f1114`, cards `#1e2124`, text `#ebeff4`, main `#fe83b4`, selected `#513744`
- Small corners (7px), tighter lines (36px rows), plain header

**Medicine colours: one colour, one rule**
- Each medicine has one stored colour. A theme changes only how strong it looks.
- Rule: in OKLCH, multiply the strength (chroma) by the theme's number. Keep hue and lightness the same. If a screen can't show the result, reduce the strength until it can. See `vivid()` in the lab.
- It applies to every medicine colour, standard or picked by hand, so a medicine is recognisably the same colour in every theme.
- Setting all three numbers to 1.0 makes colours identical everywhere, with no other change.
- The five standard colours: `#D64B8A` `#E8852E` `#3B82C4` `#5BA368` `#8B5CF6`

Other colours, such as lines, muted text and warnings, are worked out by `derive()` in the lab. Fonts come from Google Fonts with system fallbacks, and the app must work if they fail to load.

## 8. Backup, restore and export

**Back up**
- Saves everything, including hidden medicines and deleted doses, as one dated JSON file.
- On iPhone use the share sheet, so it can go to Files. Otherwise download it.
- Settings shows the date of the last backup made on that phone.

**Restore**
- Choose a file, see a summary (how many doses, the date range, how many for each medicine, how many are new), then confirm.
- The file is read on the phone. Until Restore is pressed, nothing from it is sent anywhere or stored on the phone, and Cancel forgets it. This works with no signal, so a file can be checked in Airplane Mode.
- Adds what is missing. It never removes anything. If a dose differs, the most recently changed one is kept.
- Accepts version 2 backups and version 1 exports from the Firebase console.
- Makes a backup of the current data first. If that isn't saved, nothing is restored. If there is nothing to back up, this is skipped.
- Checks every dose in the file against the app afterwards.
- Needs a signal. If it is interrupted, run it again.

**Recently deleted**
- Lists deleted doses, each with Put back.

**Export for GP**
- Choose dates and medicines. Produces a PDF table and a CSV: date, time, medicine, amount, note.
- Leaves out deleted doses and who logged each one.

## 9. Bringing the version 1 history across

Runs inside the app once a member has signed in.

1. Reads `/medtracker` and shows what it found: number of doses, date range, medicines.
2. Copies each dose to `/v2/doses` under its existing ID. The old note goes into `note` unchanged. Nothing is guessed or tidied.
3. Checks every dose afterwards: ID, medicine, time and note, not just the total. Any mismatch is listed with a clear message, and it does not say it has finished.
4. Can be run again safely. It adds only doses not already brought across, so late entries from an old copy of the app are picked up and edits are not overwritten.

Doses for a medicine that no longer exists are still brought across, and a hidden medicine is created for them, named by its ID as version 1 did.

Entries that cannot be read, such as one with no valid time, are listed and left in version 1. They do not stop the rest. Exact repeats are counted once. A limit version 2 cannot hold is listed, not changed to another number.

A dose deleted in version 1 after it was brought across is not deleted in version 2.

## 10. Testing

- **Test database:** a separate free Firebase project, `meds-tracker-test-eu-7k2q`. Development and tests never use the live one. It has its own accounts and members list, separate from the live ones.
- **Test address:** `/meds-tracker/test/`, using the test database, with a clear TEST label. Phone storage must be kept separate from the live app's, because both share one web address.
- **Automated tests**, run on every pull request, on both the test page and the live page:
  - next-dose and warning rules, including midnight, clock changes and backdated doses
  - two phones: logging together, offline, closed while offline, signal lost mid-save
  - moving the history, using a made-up export with odd entries and at least 1,000 doses
  - backup then restore gives back exactly the same data
  - the database rules
  - signing in, names, password reset, signing out with a dose waiting, and an account that isn't a member
  - opening each page with the website unreachable, and that neither is ever shown in place of the other
  - updating from version 1 with a dose waiting or an old copy still open, and going back
- **By hand on an iPhone**, opened from the home screen: emoji keyboard, colour wheel, time entry, share sheet, sign-in after closing the app.
- Test data is always made up. This repo is public.

## 11. Order of work

Each step is one pull request. Only steps 4 and 7 change the live `index.html`. The others change only the test address.

**Release 1: secure storage, current look**
1. Test address, automated tests, `README.md`.
2. Version 2 storage, database rules, login, offline copy.
3. Bring the history across. Back up and Restore.
4. **Go live**, see below.

**Release 2: new look and editing**
5. Three themes with light, dark and system, new home screen, dose card and time control, editing doses, Undo, Recently deleted.
6. Medicine editor, reordering, pin and hide. Export for GP.
7. Go live.

**Later:** the iOS app, using the same database, with next-dose alerts, widgets and Apple login.

### Go-live checklist, release 1

The owner does the steps in the Firebase console, from private notes. Allow half an hour with both phones together, when no dose is due. **Until step 6 is finished, a phone on the new version does not show earlier doses, so its countdowns can't be relied on.** Go by the last dose you both remember, or an old copy.

| Step | Do | To go back from here |
|---|---|---|
| 1 | Both parents have used the test version for a few days. | Nothing has changed. |
| 2 | Export a fresh backup of the whole database from the Firebase console. Check it on the test page: Restore, choose the file, look at the numbers, then **Cancel**. Save a private copy of the current rules. | Nothing has changed. |
| 3 | In the live project: turn on email login, turn off self sign-up, leave the password reset link at its standard setting, create the two accounts, add both to `/v2/members`, and set `/v2/meta/schema` to 2. Add these one at a time, and never import a file. Each parent enters their own password. | Leave it. Version 1 doesn't use any of it. |
| 4 | Publish the version 2 rules, and check the live app as the notes say. | Put back the rules saved in step 2. |
| 5 | Merge, and wait a few minutes. Both phones: swipe the app closed, open it, and sign in. Tap the initials: both must say **Version 2.0**. If a phone still shows the old app, wait and open it again. | Finish anything "waiting to save", then tap **Back up**. Revert the pull request, merge that, and close and reopen both phones. Version 1 opens with its own history. Doses logged in version 2 stay in `/v2` and must be typed into version 1 by hand. |
| 6 | With both phones on 2.0, on one phone tap the initials, then **Bring version 1 history across**. Check the counts against step 2. If the other phone says "waiting to save", run it there too. | As step 5. Version 1's own history is never changed, and the copies can stay in `/v2`. |
| 7 | Each parent logs a test dose, sees it on the other phone, and deletes it. | As step 5. |
| 8 | Publish the complete rules, `database.rules.json`, including `/medtracker`. Check version 2 still saves on both phones. Run **Bring version 1 history across** once more: it should say there was nothing new to add. | Put the previous rules back **first**, and then as step 5. |

**An old copy left open.** The two versions don't see each other's doses, so update both phones together. If a dose is logged on an old copy, it isn't lost: close that copy, reopen it, sign in, and run step 6 again.

**Decide quickly about going back.** The longer version 2 is used, the more has to be typed in by hand. Going back and later returning to version 2 loses nothing: doses still waiting on a phone are kept, and step 6 can be run again.

## 12. Done means

- [ ] Every version 1 dose is present, with the same time, medicine and note.
- [ ] Logging a repeat dose takes two taps.
- [ ] Nobody without a login can read or change anything.
- [ ] No test can make the app lose or duplicate a dose.
- [ ] At least as many history lines fit on screen as in version 1.
- [ ] A backup restores to an empty test database exactly.

## 13. Decisions made

| Question | Decision |
|---|---|
| Default theme | The current look, named Default |
| Medicine colours across themes | One colour per medicine, with a fixed strength rule per theme |
| Shared ingredients | Not included. Limits are counted per medicine, so another product containing paracetamol does **not** count towards Calpol's limit |
| Who logged a dose | First name and surname collected once, shown as initials when a dose is opened |
| Password reset | On Firebase's own page, not ours |
| Signing out with doses waiting | Warn, then keep them on the phone for that person's next sign-in |
