# Meds Tracker 2: specification

Status: draft for approval. Written 27 December 2026.

Two parents log a child's medicine on their iPhones. The app shows what was given, when, and when the next dose is allowed. Version 1 has been in daily use since April 2026. Version 2 adds logins, safer storage, three themes, full editing and backups.

**Where things are**
- `index.html`: the live app. Merging to `main` publishes it.
- `docs/design-lab.html`: the approved mockup, using made-up doses. Where this spec and the mockup differ on **looks**, follow the mockup. Where they differ on **behaviour**, follow this spec.
- `CLAUDE.md`: the rules for working in this repo.

## 1. Principles

1. **History is never lost.** This outranks every other requirement.
2. **Logging stays quick.** Open the app, tap a medicine, tap Log. Two taps, with the last amount filled in.
3. **Editing may take extra taps.** It must not add clutter to the home screen.
4. **The history list stays compact.** One line per dose.
5. **The app never blocks logging.** It warns, then lets a parent record what really happened.
6. **Simple to run.** One HTML file, no framework, no build step, free hosting.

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
/v2/members/{uid}          { name }
/v2/medicines/{medId}      { name, emoji, colour, slot, description, amounts[], max24h, gapHours,
                             order, pinned, hidden, updatedAt, updatedBy }
/v2/doses/{doseId}         { medId, at, amount, note, by, createdAt, updatedAt, updatedBy,
                             deletedAt, source }
```

| Field | Meaning |
|---|---|
| `at` | When the dose was given: milliseconds, UTC. Shown in the phone's own time zone |
| `amount`, `note` | Text, kept separate. `amount` may be blank |
| `by` | The user who logged it, or `"imported"` for version 1 doses |
| `colour` | A hex colour if one was picked by hand, otherwise blank to use the theme's colour for `slot` |
| `slot` | 0 to 4: which of the theme's five colours to use when `colour` is blank |
| `max24h`, `gapHours` | A number, or blank for no limit. Either can be set without the other |
| `deletedAt` | Blank unless the dose has been deleted |
| `source` | `"v1"` for imported doses, otherwise blank |

New doses use the same style of ID as version 1. Built-in medicines keep their IDs: `calpol`, `nurofen`, `antibiotics`, `salbutamol`.

### Database rules

Keep these in `database.rules.json`. The two user IDs are added in the Firebase console and never committed.

- Only signed-in users listed in `/v2/members` can read or write anything.
- Writing is allowed only on a single `/v2/doses/{id}` or `/v2/medicines/{id}`, and only if the record still exists afterwards.
- `/v2/members` and `/v2/meta` cannot be written from the app.
- Records are checked for required fields, field types and sensible lengths. `at` cannot be more than 5 minutes in the future.
- `/medtracker` is read-only, and only for members.

Automated tests must cover each rule, both allowed and refused.

### Saving and working offline

- Keep the version 1.1 approach: each change waits in an outbox on the phone until the database confirms it, and is retried safely.
- Changes left in the version 1.1 outbox (`medtracker-outbox`) are carried over when the app updates.
- Keep a copy of the latest data on the phone, so the app opens with its history and correct countdowns when there is no signal. Show "Offline, last synced 14:05".
- Show "1 waiting to save" only when a save is really held up.
- If both parents edit the same dose, the later edit wins. Edits to different doses never affect each other.
- Signing out clears the phone's copy. If changes are still waiting, warn first.
- If the data was written by a newer version of the app, ask the user to close and reopen instead of writing.

## 4. Login

- Firebase email and password, one account each. Accounts are created in the Firebase console. Turn off self sign-up.
- Stay signed in on each phone. Expect to sign in once.
- "Forgotten password" sends Firebase's reset email.
- Someone signed in but not on the members list sees "This account doesn't have access" and no data.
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
- if the maximum has been reached, the time the 24-hour count drops back below it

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
- When editing: "Logged by" the parent's name (left out for imported doses), and Delete.
- The medicine itself cannot be changed. Delete the entry and log it again.

### Changing the time
Replaces the iPhone's pop-up picker.
- Buttons: −1h, −15m, −5m, +5m. Arrows step a day back or forward.
- Or type the time in 24-hour form. The numeric keypad opens, and `1435` becomes `14:35`.
- Future times are refused with "That time is in the future".
- Must stay correct across midnight and clock changes.

### Settings
Theme, medicines, history tools, sign out, and the app version number, so both phones can be checked.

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
- First row: the theme's five colours, then a rainbow button that opens the wheel.
- Wheel: angle sets the hue, distance from the centre sets the strength. A slider sets darker or lighter. The wheel's starting lightness is the medicine's current colour, and its strongest colour is as strong as the theme's own strongest, so picks sit well beside the rest.
- The emoji tile previews the colour live.
- **A colour picked by hand stays the same in every theme.** A medicine never recoloured uses the current theme's colour for its slot.
- Text on or beside a medicine colour must stay readable: at least 4.5:1.

## 7. Themes

Each phone chooses its own theme, saved on that phone. The default is Timeline. Light or dark follows the iPhone's setting.

| | Timeline (default) | Ledger | Cards |
|---|---|---|---|
| Layout in the lab | `line` | `ledger` | `cards` |
| Medicine marks | Full tint | Stripe | Stripe |
| Font | Rosario | Aleo | DM Sans |
| Page | `#f8f7f4` | `#ffffff` | `#f8f7f4` |
| Text | `#1f2937` | `#000000` | `#1f2937` |
| Medicine colours | `#e6005c` `#ff8a00` `#0077e6` `#00a35c` `#7a2cf0` | Same as Timeline | `#D64B8A` `#E8852E` `#3B82C4` `#5BA368` `#8B5CF6` |

Shared by all three:
- Light: cards `#ffffff`, main `#c23c7a`, selected `#fbdfec`
- Dark: page `#0f1114`, cards `#1e2124`, text `#ebeff4`, main `#fe83b4`, selected `#513744`
- Small corners (7px), tighter lines (36px rows), plain header

Other colours, such as lines, muted text and warnings, are worked out by `derive()` in the lab. Fonts come from Google Fonts with system fallbacks, and the app must work if they fail to load.

## 8. Backup, restore and export

**Back up**
- Saves everything, including hidden medicines and deleted doses, as one dated JSON file.
- On iPhone use the share sheet, so it can go to Files. Otherwise download it.
- Settings shows the date of the last backup made on that phone.

**Restore**
- Choose a file, see a summary (how many doses, the date range, how many are new), then confirm.
- Adds what is missing. It never removes anything. If a dose differs, the most recently changed one is kept.
- Accepts version 2 backups and version 1 exports from the Firebase console.
- Makes a backup of the current data first.

**Recently deleted**
- Lists deleted doses, each with Put back.

**Export for GP**
- Choose dates and medicines. Produces a PDF table and a CSV: date, time, medicine, amount, note.
- Leaves out deleted doses and who logged each one.

## 9. Bringing the version 1 history across

Runs inside the app once a member has signed in.

1. Reads `/medtracker` and shows what it found: number of doses, date range, medicines.
2. Copies each dose to `/v2/doses` under its existing ID. The old note goes into `note` unchanged. Nothing is guessed or tidied.
3. Checks every dose afterwards: ID, medicine, time and note, not just the total. Any mismatch stops with a clear message.
4. Can be run again safely. It adds only doses not already brought across, so late entries from an old copy of the app are picked up and edits are not overwritten.

Doses for a medicine that no longer exists are still brought across, and a hidden medicine is created for them.

## 10. Testing

- **Test database:** a separate free Firebase project. Development and tests never use the live one.
- **Test address:** `/meds-tracker/test/`, using the test database, with a clear TEST label. Phone storage must be kept separate from the live app's, because both share one web address.
- **Automated tests**, run on every pull request:
  - next-dose and warning rules, including midnight, clock changes and backdated doses
  - two phones: logging together, offline, closed while offline, signal lost mid-save
  - moving the history, using a made-up export with odd entries and at least 1,000 doses
  - backup then restore gives back exactly the same data
  - the database rules
- **By hand on an iPhone**, opened from the home screen: emoji keyboard, colour wheel, time entry, share sheet, sign-in after closing the app.
- Test data is always made up. This repo is public.

## 11. Order of work

Each step is one pull request. Steps 1 to 6 change only the test address, never the live `index.html`.

**Release 1: secure storage, current look**
1. Test address, automated tests, `README.md`.
2. Version 2 storage, database rules, login, offline copy.
3. Bring the history across. Back up and Restore.
4. **Go live**, see below.

**Release 2: new look and editing**
5. Three themes, new home screen, dose card and time control, editing doses, Undo, Recently deleted.
6. Medicine editor, reordering, pin and hide. Export for GP.
7. Go live.

**Later:** the iOS app, using the same database, with next-dose alerts, widgets and Apple login.

### Go-live checklist, release 1
1. Both parents have used the test version for a few days.
2. Fresh backup from the Firebase console, opened and checked.
3. In the live project: turn on email login, create the two accounts, add both to `/v2/members`.
4. Publish the version 2 rules.
5. Merge. Both phones close and reopen the app, sign in, and show the same version number.
6. Bring the history across and check the counts.
7. Each parent logs a test dose, sees it on the other phone, and deletes it.
8. Publish the complete rules, including `/medtracker`. Check version 2 still works on both phones.

**To go back:** restore the previous `index.html` and rules. Doses logged since go-live are in `/v2` and must be copied over by hand, so decide quickly.

## 12. Done means

- [ ] Every version 1 dose is present, with the same time, medicine and note.
- [ ] Logging a repeat dose takes two taps.
- [ ] Nobody without a login can read or change anything.
- [ ] No test can make the app lose or duplicate a dose.
- [ ] At least as many history lines fit on screen as in version 1.
- [ ] A backup restores to an empty test database exactly.

## 13. To decide

1. **Shared ingredients.** Another paracetamol product is not counted with Calpol today. Option: a "Counts with" setting, so two medicines share one limit. Suggested for step 6.
2. **Names.** What each parent is shown as under "Logged by".
