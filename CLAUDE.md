# Working on Meds Tracker

A family's record of a child's medicine, in daily use. Read `docs/SPEC.md` before changing anything.

## Never
- Never write to the live Firebase project, by any tool, unless the owner has asked for that exact step in this session and a fresh backup exists. Reading is fine. If unsure which project is active, stop and ask.
- Never write, replace or delete the whole history in one operation.
- Never commit backups, exports, real doses, names, email addresses, user IDs or passwords. This repo is public.
- Never merge a pull request. The owner merges. Merging to `main` publishes the live app.
- Never change the live `index.html` except in a go-live pull request.

## Always
- Work on a branch and open one pull request per step in the spec.
- Keep stored data readable by the previous version. If you can't, stop and explain before building.
- Run the automated tests, and say plainly what was and wasn't tested.
- Use made-up data in tests, screenshots and pull requests.
- Escape anything a person typed before showing it.
- When a decision changes behaviour, update the spec and docs/DECISIONS.md in the same pull request as the code. No pull requests for documents alone.
- Write pull requests in plain English: what changes for the two people using it, what to check on an iPhone, and how to undo it.

## If something is unclear
Don't guess about dose limits, history or logins. Ask. Changes to the look need a mockup the owner has approved.
