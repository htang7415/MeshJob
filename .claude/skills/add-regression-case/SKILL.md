---
name: add-regression-case
description: Turn a real-world MeshJob bug (misclassified email, wrong job title/company, applied job showing in Discover, autofill miss) into an anonymized regression case, then fix it.
---

# Add a regression case

Every real bug goes into a fixed set before it is fixed. Batch all bugs from one report together.

## Pick the set
| Bug | Set |
|---|---|
| Email classified wrong (receipt vs rejection, interview, OA, offer, marketing) | `test/fixtures/recruiting-mail.mjs` (rule examples) or `test/fixtures/mail.mjs` (full messages) |
| Job title/company captured wrong | `test/fixtures/career-pages.mjs` |
| Applied/tracked job still in Discover, wrong Tracker link | `test/tracked-jobs-regression.test.mjs` |
| Autofill field missed or wrong | `test/fixtures/ats-autofill.mjs` or a saved form snapshot (see `autofill-fix-loop`) |

## Steps
1. Anonymize: replace names, emails, phone numbers, IDs and links with fake values. Keep the exact wording and HTML structure that triggered the bug. Keep company and job titles only if they are public postings.
2. Add the case with the expected result. Email: also add the nearest confusable case (e.g. "application received" that mentions possible rejection) so the fix cannot overcorrect.
3. Run the set and confirm the new case fails for the reported reason.
4. Fix with the smallest rule change. Prefer rules over AI; AI only for cases rules cannot decide.
5. Run the whole set (`npm test`), not just the new case. 0 errors.
6. If stored user data was already wrong, add or extend a one-time repair (`src/application-repair.js`) and test it keeps manual edits.
7. Add a line under `## Unreleased` in `CHANGELOG.md` and commit.
