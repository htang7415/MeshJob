# MeshJob agent guide

MeshJob is a lightweight, local-first Chrome MV3 extension for US tech job search: find jobs, autofill applications, track them from email. Goal: make applying as easy and automatic as possible. Spec: `MeshJob_SPEC.md`. Contributor setup: `docs/development.md`.

## Principles
- US jobs and tech roles only; drop non-US jobs at ingest.
- Lightweight: smallest change that works, no over-design. Use AI only where rules clearly fail.
- Platform readers only (Greenhouse, Ashby, Lever, Workday, SmartRecruiters, Workable, ...); no per-company readers, otherwise a list-only lead.
- Never submit an application. Autofill stops at Review.
- Verify before claiming. Read only relevant code; don't repeat finished checks or add unrequested deliverables.
- English everywhere (code, comments, docs, commits). `README.zh-CN.md` is the only non-English file.

## Layout
- `src/` extension; `scripts/build.mjs` bundles to `dist/`; `scripts/` live checks and tools; `test/*.test.mjs` unit, `test/*.e2e.mjs` browser, `test/fixtures/` regression data.

## Commands
- Unit: `npm test`. Build: `npm run build`. While fixing, re-run only failing tests (`--test-name-pattern`).
- e2e: `MESHJOB_TEST_ROOT=<scratch dir> npm run test:e2e`. Set `MESHJOB_NATIVE_CHROME=1` and `MESHJOB_BROWSER=<path to Chrome>` to use an installed Chrome (see `docs/development.md`).
- Release gate: `npm run release-check` (same environment).

## Changes
1. Write acceptance criteria first. If scope is unclear, take the broader reading.
2. Collect all issues in one pass, fix offline (snapshots, fixtures), then one live round.
3. Every real-world bug becomes a case in the matching regression set below.
4. Migrations and repairs never lose data or overwrite manual edits; keep saved, applied and tracked jobs through cleanups.
5. High-risk changes (autofill, data migrations or stored-data formats, Tracker/Discover state logic) get a careful review of the key parts of the diff, not only of test results.
6. Accept on real outcomes, not just green tests: the real site's own validation shows no errors, and data saved by older versions still behaves correctly after the change.

## Regression sets (release-check, 0 errors)
- Email classification: `test/fixtures/recruiting-mail.mjs`, `test/fixtures/mail.mjs` (receipts incl. conditional wording vs rejection, interview, OA, offer, marketing).
- Job title/company extraction: `test/fixtures/career-pages.mjs` (nav h1, logos, slogans).
- Discover/Tracker dedupe: `test/tracked-jobs-regression.test.mjs` (applied jobs never in Discover).
- Submitted? placement and autofill snapshots per ATS: `test/browser.e2e.mjs`, `test/fixtures/ats-autofill.mjs`, `test/fixtures/workday-*.mjs`.
Before a release also confirm Discover and Tracker agree and email linking is correct.

## Versions
- Do not bump the version or cut a CHANGELOG release unless a maintainer asks for a new version.
- Until then, accumulate changes under `## Unreleased` in `CHANGELOG.md` and keep `MeshJob_SPEC.md` current.

## Live sites and browsers
- Fill only, never submit; fake profile data only; anonymize real emails and pages in fixtures.
- Browsers run in the background: headless by default; `MESHJOB_HEADED=1` uses a minimized window that must not take focus.
- Stop on 429, captcha or 403. Never bypass rate limits, robots.txt or bot protection; no UA spoofing.
- All Workday requests (tests, flow loop, slow board queue) share one budget.

## Storage and git
- Large output (logs, screenshots, test roots, snapshots) goes to a scratch directory outside the repository. Set `MESHJOB_STORAGE_CHECK` to a command that must succeed before the live scripts write there (optional).
- Work on a task branch; commit after tests pass. Changes to `main` go through a reviewed pull request.
