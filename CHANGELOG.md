# Changelog

## Unreleased

- Read sources with HTTP validators unconditionally at least every six hours during normal checks so stale 304 responses cannot keep new postings hidden.
- Keep scanning the employer directory as coverage grows, with up to 40 new sources per day.
- Show matching Meta, Apple, Bloomberg, and Cursor jobs from public lists as unverified leads. Remove Apple's automatic lead check and its Coverage permission prompt.
- Keep checking career indexes when an individual posting is unreadable.
- Check quiet bundled boards as often as every two hours and keep hourly checks for Greenhouse, Ashby, and Lever.
- A confirmation email that names a different Job ID or requisition no longer marks a same-title Discover job Applied.
- Workday skills: options with a kind-of-thing descriptor such as `PyTorch (Deep Learning Framework)` or `Pandas (Python Package)` match again, and `LLM` picks `LLM (LLMs)` over `Large Language Models (LLMs)`.
- The fresh-build e2e test no longer fails when a live board posts a job with the fixture's title.

## 0.0.3

- Track applications submitted on employers' own application systems (Amazon, Google, Apple and others): a confirmation email naming one Discover job by its ID or full title and company marks it Applied in Tracker, and Amazon's portal success page does too.
- Send Jobright, SimplifyJobs and SpeedyApply list leads to the employer's official posting: Claude looks up postings for up to 6 recent leads per search round, MeshJob reads and scores them, and Discover hides the list row it replaces.
- Score jobs confirmed only by their own posting page (Google, Amazon, Microsoft, Netflix and other list leads) instead of leaving them on "Scoring…".
- Autofill SmartRecruiters oneclick and Workable applications end to end: experience and education entries, dates, locations, phone, resume, profile links, and screening, sponsorship, gender and race questions.
- Match saved answers by meaning across companies and ATSs, update equivalent answers instead of duplicating them, and add an offline Answers audit.
- Workday: recognize relatives and conflict-of-interest prompts, combined age and work authorization questions, stricter skill and degree matching, and distinct year-based requisitions such as `REQ2024-01`.
- Keep punctuation that matters in choices such as `C++`, `C#` and `.NET`.
- MeshJob is distributed on GitHub only; Chrome Web Store steps and the store build are removed.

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
