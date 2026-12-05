# Changelog

## Unreleased

- Fill and save missing experience and education entries on SmartRecruiters oneclick applications, including dates and current status. Commit City, Office location, and exact or custom history suggestions, and replace semicolons with commas in experience descriptions. Fill phone country code and email confirmation on the same form.

## 0.0.2

- Recognize Workday skill names with parenthetical abbreviations or descriptions, preserve spelling in searches, and search the skills picker once per automatic step fill.
- Match Workday degree abbreviations and unique degree levels, and try up to three search terms for a saved school.
- Treat options with the same text after punctuation and case normalization (a school listed several times) as one choice.
- Keep Workday requisitions such as `REQ-2024-01` and `REQ-2024-02` separate in Discover and Tracker while preserving matches for applied jobs in older records.
- Show the stored filename for an external resume in the Side Panel instead of "No resume".
- Rerun the conservative board-name company repair once for profiles that already ran the 1.5.8 repair, so raw board names such as `affirm` become the linked employer name; typed names are never replaced.
- Remove six unused discovery, benchmarking, and verification scripts.

## 0.0.1

- Discover recent U.S. tech jobs from public employer boards and job lists.
- Autofill applications in the Side Panel and stop at Review so you can submit yourself.
- Track applications, stages, and follow-ups in Tracker with optional read-only Gmail or Outlook sync.
- See application outcomes and breakdowns by source, level, and resume in Stats.
- Export and restore local ZIP backups of your records, settings, and documents.
- Optionally connect Claude for job matching, web search, and answer suggestions.

Restarts version numbering from 1.5.8. An install of 1.x does not see 0.0.1 as newer: update once by hand (Settings → Data → Download backup, replace the folder's files, Reload); data is kept.
