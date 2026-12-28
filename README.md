# Meds Tracker

A small web app two parents use to log a child's medicine and see when the next dose is allowed.

**This repo is public. Never add real doses, names, email addresses, passwords, backups or exports.**

## Addresses

| | Address | Database |
|---|---|---|
| Live app | https://cokebottles2020.github.io/meds-tracker/ | Live. In daily use |
| Test address | https://cokebottles2020.github.io/meds-tracker/test/ | Separate test one. Made-up doses only |

The test address has a dark TEST label across the top. It keeps its own data on the phone, so the two never mix, even on the same iPhone. Until step 2 of the spec adds logins, anyone who finds the test address can read and change the test doses.

Merging a pull request into `main` publishes both addresses, usually within a few minutes.

## What's here

| | |
|---|---|
| `index.html` | The live app. Changed only in a go-live pull request |
| `test/index.html` | The version being worked on |
| `docs/SPEC.md` | What version 2 does, and the order of work |
| `docs/DECISIONS.md` | What was decided, when and why |
| `docs/design-lab.html` | The approved mockup |
| `tests/` | Automated tests |
| `database.rules.json` | Who can read and write the **test** database. Never publish it to the live project |
| `CLAUDE.md` | Rules for working in this repo |

## Automated tests

They run on every pull request, and the result shows at the bottom of the pull request page. They open the real test page as pretend iPhones, with a pretend database that exists only while they run. Every real database is blocked.

To run them on a computer, install Node 22 and Java 21 or later, then:

```
npm ci
npx playwright install chromium
npm test
```

They use Chrome's engine at iPhone size, not Safari, so each pull request also lists what to check by hand on an iPhone.

## Undoing a change

Open the merged pull request on GitHub, press **Revert**, and merge the new pull request it makes. This puts the app back, not any doses.
