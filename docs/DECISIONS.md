# Decisions

What was decided and why, newest first. `docs/SPEC.md` says how the app works now. This says how it got there.

When a decision changes behaviour, update the spec and this file in the same pull request as the code.

## 28 December 2026: version 2 storage, logins and offline copy (step 2)

**Login** (asked for by the owner)

| Decision | Why |
|---|---|
| A real form with `username`, `current-password` and `new-password`, pasting allowed, and a show password button | This is what iPhone's Passwords app looks for |
| The password reset page is part of our own site, not Firebase's default page | The new password is saved under the website it is used on |
| The reset page asks for the new password once, with a show button | iPhone fills or suggests it, so typing it twice only adds mistakes |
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

**Fixed on the test page, still in the live app until go-live**

| Fault | Now |
|---|---|
| After going over the 24-hour maximum with "Log anyway", the next dose showed as allowed too early | Waits until the count is really below the maximum, as the spec says |
| A gap of 4.5 hours for an added medicine was saved as 4 | Half hours are kept |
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

## 28 December 2026: two fixes to the live app, ahead of go-live

| Decision | Why |
|---|---|
| The owner approved changing the live `index.html` directly, for these two fixes only | They affect when the next dose is shown as allowed, so they should not wait |
| After going over the 24-hour maximum, the countdown waits until the count is really below it | It waited for only one dose to drop out, so it could say "allowed" hours too early |
| Half-hour gaps on added medicines are kept | 4.5 was saved as 4 |
