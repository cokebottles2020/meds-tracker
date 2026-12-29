# Decisions

What was decided and why, newest first. `docs/SPEC.md` says how the app works now. This says how it got there.

When a decision changes behaviour, update the spec and this file in the same pull request as the code.

## 29 December 2026: go-live for release 1 (step 4)

**Decided by the owner**

| Decision | Why |
|---|---|
| The live page is the tested version 2 page, with only its settings, names and TEST wording changed | What goes live is what was tested |
| It keeps the phone storage name `medtracker` | Doses still waiting on a phone from version 1 are carried over |
| The live `sw.js` answers for the live page only | The phone also offers it `/test/` and `/docs/`, and showing one page as another could put a dose in the wrong database |

**Made while building, for the owner to check**

| Decision | Why |
|---|---|
| Both phones update together, and history is brought across straight afterwards | The two versions don't see each other's doses, and a phone without the history shows countdowns that are too short |
| Version 1's page is kept in `tests/version-1.txt`, with its settings blanked | The update and going-back tests need the real old page. As a text file, the website never runs it |
| The same tests run on both pages, and `tests/live-next-dose.spec.js` is removed | The full next-dose tests now cover the live page |

## 29 December 2026: version 1 history, Back up and Restore (step 3)

**Decided by the owner**

| Decision | Why |
|---|---|
| Restore reads the file and shows its summary on the phone before anything is sent | A real backup can be opened on the test page, checked and cancelled without leaving the phone |
| Password resets use Firebase's own page, not ours | Replaces the step 2 decision. The page built in step 2 is still in `test/index.html` but nothing links to it |
| The two live app faults (next dose shown too early, and 4.5 hours saved as 4) were fixed in pull request #6 | The step 2 notes below said they would wait for go-live |

**Made while building, for the owner to check**

| Decision | Why |
|---|---|
| Back up, Restore and bringing version 1 across sit behind the initials button | They need a home before Settings arrives in step 5 |
| Restoring first marks itself in the database, and only then may records show the other parent's name | Otherwise the rules would refuse the other parent's doses, or have to let anyone write in anyone's name at any time |
| Backups include both names, and a restore puts back a missing one | Without them, initials on old doses would be blank |
| Closing the share sheet without saving the safety backup stops the restore | The spec says a backup comes first |
| A version 1 dose keeps its "Backdated" label, using the time held in its ID | Version 1 kept no separate time for when a dose was logged |
| Entries that cannot be read are listed and left in version 1 | Nothing is guessed, and one bad entry does not hold up the rest |
| Hidden medicines are left off the home screen from now on | Medicines that no longer exist come across as hidden |
| A leftover version 1 delete is dropped if neither version has that dose | It would otherwise say "1 waiting to save" for ever |

## 28 December 2026: version 2 storage, logins and offline copy (step 2)

**Login** (asked for by the owner)

| Decision | Why |
|---|---|
| A real form with `username`, `current-password` and `new-password`, pasting allowed, and a show password button | This is what iPhone's Passwords app looks for |
| Replaced on 29 December: ~~the password reset page is part of our own site, not Firebase's default page~~ | The new password is saved under the website it is used on |
| Replaced on 29 December: ~~the reset page asks for the new password once, with a show button~~ | iPhone fills or suggests it, so typing it twice only adds mistakes |
| Wrong details and unknown emails get the same message | Nobody can find out who has an account |
| Use a different email for the test account | Test and live share one web address, so Passwords would treat them as the same login |

**Storage and offline** (made while building, for the owner to check)

| Decision | Why |
|---|---|
| Signing out with a dose waiting keeps it on the phone for that person, after a warning | "History is never lost" outranks every other rule. The rest of the phone's copy is still cleared |
| A small extra file, `sw.js`, keeps the page on the phone | Without it the history would be on the phone but the page could not open to show it |
| The rules refuse a change older than the one stored | A save repeated after a bad signal could otherwise bring back a dose the other phone had deleted |
| The rules refuse imported doses until step 3 | Nothing writes them yet, so there is no reason to allow them |
| Built-in medicines live in the app until one is edited | No setup step, and two phones cannot both create them |
| Names, sign out and version number sit behind an initials button | They need a home before Settings arrives in step 5. The rest of the look is unchanged |
| A delete still waiting from version 1 is held until step 3 | The dose it refers to is not in version 2 until the history is brought across |

**Fixed on the test page, and in the live app by pull request #6**

| Fault | Now |
|---|---|
| After going over the 24-hour maximum with "Log anyway", the next dose showed as allowed too early | Waits until the count is really below the maximum, as the spec says |
| A gap of 4.5 hours for an added medicine was saved as 4 | Half hours are kept |

**Fixed on the test page, still in the live app until go-live**

| Fault | Now |
|---|---|
| Deleting the only dose left it showing on the other phone | It goes from both |
| The screen redrew every 15 seconds and when data arrived, which could close the keyboard and lose part of a note | Boxes being typed in are left alone. Counts and warnings still update |

## 27 December 2026: test address and automated tests (step 1)

| Decision | Why |
|---|---|
| The test page starts as a copy of the live app, with its own database settings, phone storage name and TEST label | Later steps can change it freely without touching the live app |
| Phone storage on the test page is named `medtracker-test` | Both pages share one web address, so without this a waiting test dose could be sent to the live database |
| The test database is a separate free Firebase project in Belgium, `meds-tracker-test-eu-7k2q`, and is this repo's default project | Same region as the live one. Firebase commands run from this repo go to the test project unless told otherwise |
| The test database is open to anyone until step 2 adds logins | The current app has no login. It holds made-up doses only, and its rules refuse anything that is not a plain dose or medicine |
| The tests use the real page and Firebase's own emulator | They check what the phones will actually run, and cannot reach a real database |
| No pull requests for documents alone | Documents and behaviour stay in step |

## 27 December 2026: version 2 specification

| Question | Decision |
|---|---|
| Default theme | The current look, named Default |
| Medicine colours across themes | One colour per medicine, with a fixed strength rule per theme |
| Shared ingredients | Not included. Limits are counted per medicine, so another product containing paracetamol does **not** count towards Calpol's limit |
| Who logged a dose | First name and surname collected once, shown as initials when a dose is opened |

## 28 December 2026: two fixes to the live app, ahead of go-live (pull request #6)

| Decision | Why |
|---|---|
| The owner approved changing the live `index.html` directly, for these two fixes only | They affect when the next dose is shown as allowed, so they should not wait |
| After going over the 24-hour maximum, the countdown waits until the count is really below it | It waited for only one dose to drop out, so it could say "allowed" hours too early |
| Half-hour gaps on added medicines are kept | 4.5 was saved as 4 |
