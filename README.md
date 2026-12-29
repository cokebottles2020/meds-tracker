# Meds Tracker

A small web app two parents use to log a child's medicine and see when the next dose is allowed.

**This repo is public. Never add real doses, names, email addresses, passwords, backups or exports.**

## Addresses

| | Address | Database |
|---|---|---|
| Live app | https://cokebottles2020.github.io/meds-tracker/ | Live. In daily use |
| Test address | https://cokebottles2020.github.io/meds-tracker/test/ | Separate test one. Made-up doses only |

Both need a login. Tap the initials, top right, for the version number.

The test address has a dark TEST label across the top. It keeps its own data on the phone, so the two never mix, even on the same iPhone. It has its own logins, separate from the live app. Only accounts on its members list, kept in the Firebase console, can see or change anything.

The test page's **Restore** reads a file and shows a summary on the phone. Nothing from the file is sent unless you press Restore, so a real backup can be checked there and cancelled. Never restore one there.

Merging a pull request into `main` publishes both addresses, usually within a few minutes.

## What's here

| | |
|---|---|
| `index.html` | The live app. Changed only in a go-live pull request |
| `sw.js` | Keeps the live page on the phone, so it opens with no signal |
| `test/index.html` | The version being worked on |
| `test/sw.js` | The same, for the test page |
| `docs/SPEC.md` | What version 2 does, and the order of work |
| `docs/DECISIONS.md` | What was decided, when and why |
| `docs/design-lab.html` | The approved mockup |
| `tests/` | Automated tests |
| `database.rules.json` | Who can read and write the database. Publish it to the live project only as part of the go-live checklist in the spec |
| `CLAUDE.md` | Rules for working in this repo |

## Automated tests

They run on every pull request, and the result shows at the bottom of the pull request page. They open the real live and test pages as pretend iPhones, with a pretend database and pretend logins that exist only while they run. Every real database and login is blocked.

To run them on a computer, install Node 22 and Java 21 or later, then:

```
npm ci
npx playwright install chromium
npm test
```

They use Chrome's engine at iPhone size, not Safari, so each pull request also lists what to check by hand on an iPhone.

## Undoing a change

Open the merged pull request on GitHub, press **Revert**, and merge the new pull request it makes. This puts the app back, not any doses. For go-live, follow "To go back" in the [checklist](docs/SPEC.md#go-live-checklist-release-1) instead, because the order matters.
