# Changelog

## Unreleased

- Track applications submitted on employers' own application systems (Amazon, Google, Apple and others). A confirmation email that names exactly one job in Discover by its job ID, or by its full title and company, now creates that job's Tracker entry as Applied and removes it from Discover; it used to be set aside when another application at the same employer was already submitted. Amazon's portal success page (account.amazon.jobs) also marks the job Applied.
- Treat Jobright, SimplifyJobs and SpeedyApply as sources only: send list leads to the employer's official posting. Each search round asks Claude to find official postings for up to 6 recent Jobright leads (was 3), now including list-lead employers such as Capgemini, Akamai, Two Sigma and Infosys. A found posting is read on the employer site and scored, Apply opens it, and Discover hides the Jobright row it resolves. List rows that already link an employer page at these employers are read for their description and scored. Employer legal names ("Wayfair LLC") match the listed name.
- Score jobs confirmed only by their own posting page (Google and Amazon career indexes, Microsoft, Netflix and other list or search leads). They used to stay on "Scoring…" because the score queue looked for a job board they do not have; now their stored description is scored within about 10 minutes.
- Fill and save missing experience and education entries on Workable applications, including masked dates and current roles, without duplicating saved entries. Name the field when Workable fails to keep a value. Attach the selected resume and fill the optional summary from the profile.
- Fill profile links with parenthetical URL hints and use the combined U.S. sponsorship answer when Workable asks whether a candidate needs work authorization.
- Update saved Workday relatives and relationship answers when the prompt uses a variant of the hiring employer’s name.
- Recognize Workday's conflict-of-interest prompt about relatives or significant relationships. Match saved former-employee and relatives answers to the employer named in the question.
- Restore autofill for combined age-18 and US work authorization questions and screening questions that request details only after a Yes.
- Match saved race subgroups to broader ATS choices, recognize more screening paraphrases, and clear duplicate answers when a user saves or confirms sponsorship.
- Reuse verified answers for common screening questions, update existing answers when saving equivalent wording in the same scope, and add an offline Answers audit.
- Autofill common U.S. work authorization and sponsorship questions, including SmartRecruiters prompts with an extra question mark after a visa example.
- Fill and save missing experience and education entries on SmartRecruiters oneclick applications, including dates and current status. Commit City, Office location, and exact or custom history suggestions, and replace semicolons with commas in experience descriptions. Fill phone country code and email confirmation, and attach the selected PDF in the required Resume section while leaving the resume parser untouched. Read the full labels on Preliminary questions and use saved answers to select screening, gender, and race or ethnicity options.
- MeshJob is distributed on GitHub only: remove the Chrome Web Store install and migration steps, the store build (`npm run build:store`), its permission notes and the store-only About text.
- Preserve meaningful punctuation in autofill choices such as `C++`, `C#` and `.NET`. Workday school lookups still recognize punctuation variants of the same campus.
- Match Workday skill suffixes only when they are known descriptors or verified abbreviations and aliases. End searches when there are no results or the option count settles. Allow one automatic retry if the first attempt never started a search.
- Fill a generic Workday degree level only when a complete list offers a single match at that level. Match named degrees that include a field of study.
- Keep year-based Workday requisitions such as `REQ2024-01` and `REQ2024-02` distinct while preserving matches for applied jobs with older keys.

## 0.0.2

- Recognize Workday skill names with parenthetical abbreviations or descriptions, preserve spelling in searches, and search the skills picker once per automatic step fill.
- Match Workday degree abbreviations and unique degree levels, and try up to three search terms for a saved school.
- Treat options with the same text after punctuation and case normalization (a school listed several times) as one choice.
- Keep Workday requisitions such as `REQ-2024-01` and `REQ-2024-02` separate in Discover and Tracker while preserving matches for applied jobs in older records.
- Show the stored filename for an external resume in the Side Panel instead of "No resume".
- Rerun the board-slug company repair once for profiles that already ran the 1.5.8 repair. Only names identical to the board slug are replaced with the linked employer name.
- Remove six unused discovery, benchmarking, and verification scripts.

## 0.0.1

- Discover recent U.S. tech jobs from public employer boards and job lists.
- Autofill applications in the Side Panel and stop at Review so you can submit yourself.
- Track applications, stages, and follow-ups in Tracker with optional read-only Gmail or Outlook sync.
- See application outcomes and breakdowns by source, level, and resume in Stats.
- Export and restore local ZIP backups of your records, settings, and documents.
- Optionally connect Claude for job matching, web search, and answer suggestions.

Restarts version numbering from 1.5.8. An install of 1.x does not see 0.0.1 as newer: update once by hand (Settings → Data → Download backup, replace the folder's files, Reload); data is kept.
