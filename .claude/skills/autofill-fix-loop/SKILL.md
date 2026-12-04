---
name: autofill-fix-loop
description: Improve MeshJob autofill on an ATS (Workday, Greenhouse, Lever, Ashby, ...): capture forms, fix offline on snapshots, then confirm on live forms without submitting.
---

# Autofill fix loop

Goal is the full flow: every step filled up to the Review page, never submitted. Collect all misses in one run before fixing.

## 1. Capture (live, once)
- Workday session dir: any scratch directory outside the repository (`<dir>`).
- New session: `node scripts/workday-session.mjs open --dir <dir>`; the user signs in and leaves each tab on its application.
- Run the flow in a terminal the user keeps open (on macOS, prefix `caffeinate -i`):
  `node scripts/workday-session.mjs flow --loop --dir <dir>`
  It saves drafts with Save and Continue, stops at Review, keeps per-host budgets and 10 s spacing, stops on 429. Log: `<dir>/flow-loop.log`; snapshots: `<dir>/snapshots`.
- Other ATSs: `scripts/live-autofill.mjs` / `scripts/live-forms.mjs` (writes blocked, fill only). Sites returning 403 or needing login use snapshots only.
- The Workday budget is shared with every other Workday request. Do not run this while a Workday slow queue runs.

## 2. Fix offline
- Replay: `node scripts/live-autofill.mjs --snapshots <dir>/snapshots`. List every missed or wrong field per step.
- Fix the full list in one change. Add each miss to `test/fixtures/ats-autofill.mjs` or a Workday fixture (`test/fixtures/workday-*.mjs`).
- Re-run the replay and `npm test` until all snapshots pass.

## 3. Confirm live
- `npm run build`, then `node scripts/workday-session.mjs update --dir <dir>` to load the build into the running session (use `reopen` only to recover; it may sign out).
- Run the flow once more. Report per ATS: steps reached, fields filled / total, what remains for the user and why.

Rules: background browsers only; never click submit; do not bypass rate limits; evidence stays in the scratch directory, never in the repository.
