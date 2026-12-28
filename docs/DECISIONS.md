# Decisions

What was decided and why, newest first. `docs/SPEC.md` says how the app works now. This says how it got there.

When a decision changes behaviour, update the spec and this file in the same pull request as the code.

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
