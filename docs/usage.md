# Using MeshJob

## Side Panel and sign-up forms

The first time you open MeshJob it lists what it stores, reads and sends; choose **Agree and continue** to start.

The toolbar icon and Alt+Shift+M open the Side Panel. Alt+Shift+F opens Dashboard. The icon shows a blue dot on application pages. The Side Panel follows the active tab and shows one of four views: your queue and new jobs on other pages, a job card on postings, the autofill view on forms, or a request for access. MeshJob can read Greenhouse, Ashby, Lever, Workday, SmartRecruiters and Workable pages from installation, so job pages and forms appear without an access step; on other sites choose **Allow on this site**. For employer sign-up forms, set an email and password in **Profile → Registration**. Choose **Fill email and password** in the Side Panel, then create the account yourself. Chrome Password Manager can save the credentials.

## Autofill and tracking

1. Open the application and click the toolbar icon. MeshJob reads the form and shows how many fields and required fields it found.
2. Choose **Autofill**. MeshJob creates the Tracker entry, fills what your profile and saved answers support, waits for follow-up questions to appear, and fills again. **Needs you** lists what is left; choosing an item jumps to that field.
3. Check the company, title, **Level**, **Source** and **Resume** at the top of the panel and edit any of them inline.
4. Review the page and submit it yourself. A recognized receipt marks the application Applied; otherwise the panel asks **Submitted? Yes / No**. MeshJob then offers to save answers you typed by hand for next time.
5. On Workday, start with **Autofill** and click **Save and Continue** on the page to move between steps. MeshJob tries each new step once in that tab. Use **Fill this page** to retry. On **My Experience**, it can add work experience, education, and your personal website from Profile.

Work-eligibility and equal-employment answers in **Profile → Answers** are standard choices; MeshJob maps them to each form's wording (for example East Asian to Asian, or No to "I am not a protected veteran"). If your school is missing from a form’s list, MeshJob can select **Other** and enter the school name when the form supports it.

**Employer sponsorship** has one Profile entry, for the United States. Edit current and future requirements together. Work-authorization and sponsorship questions that name no country use your United States answers; questions about another country are left to you. MeshJob derives the answer to combined questions and keeps timing unknown when an older saved Yes has no timing. **Needs you** and **Could not fill** show what needs an answer, an available option, or a value the page will keep.

Choose your earliest full-time start date from the calendar in **Profile → Answers**. MeshJob saves the date and can match an equivalent option on an application. Reusable answers belong in Profile. Answers learned for a particular application are listed in its Tracker details. Older answers without an application match remain available from **Tracker → More actions → Previous application answers**.

**Citizenships and nationalities** keeps the complete list in one Profile entry. MeshJob uses a confirmed list to answer country-specific and multiple-nationality questions. A saved answer about one country continues to answer questions about that country before the complete list is set.

Workday's **Set screening answers** lets you save missing screening answers together and fill the page. Answers about employment history and relationships with the employer are reused at that employer. Role obligations and future work authorization questions with no sponsorship wording stay with the application. MeshJob leaves unanswered screening questions open when there is no verified answer or matching profile fact. A saved recruiting text-message preference applies when the employer offers a clear opt-in and opt-out.

On Workday's **My Experience** step, MeshJob matches entries from the same school by degree and year, fills LinkedIn and website sections from their respective Profile links, and verifies the selected resume in upload areas that accept it. Skills use exact names or recognized equivalents.

Applications record the level, where you found the job (MeshJob, the referring site, or Company site), and the resume label and version. Replacing a PDF keeps the copy an application was sent with.

**Profile → Answers → Auto-confirm standard application attestations** is off by default for new profiles. If the preference is absent on upgrade or legacy backup restore, MeshJob keeps it on for that profile. Explicit choices are preserved. When enabled, it covers standard I-9 proof-of-work-eligibility and post-government restrictions acknowledgements, future job consideration, answer accuracy, and standard applicant terms and privacy checkboxes. The toggle leaves marketing, newsletters, text messaging, and electronic signatures outside its scope. Workday agreements such as NDAs and arbitration require a matching saved answer.


## Sources and freshness

MeshJob focuses on U.S. tech roles, including software, AI and machine learning, data, research science, quant, infrastructure and security, IT, product and program management, UX, technical writing, solutions engineering, and hardware engineering.

MeshJob bundles public employer boards across supported platforms, the Hacker News hiring thread and user-added GitHub lists or RSS feeds. The dashboard shows counts, not the bundled employer names. MeshJob asks once to **Allow job sites**, which lets it read public job pages without listing employers in its permissions.

- **H-1B history**. When you require sponsorship and a posting does not say, an employer with USCIS H-1B petition approvals in the bundled two-fiscal-year dataset can show **Sponsored H-1B before** and rank first among equal scores. The job details show the approval count. The data ships with the extension (built by `scripts/build-h1b.mjs` from the USCIS H-1B Employer Data Hub). Past approvals do not guarantee sponsorship for a particular job. Employers can sponsor without a record in the bundled data.
- **Official sources**. Public employer boards supply postings. Discover uses the local index for every query and filter change. Jobs across experience levels are collected independently of your display preferences. Discover requires U.S. location evidence, and jobs known to be outside the United States are skipped during collection.
- **Priority employers**. MeshJob checks recent U.S. listings from a small set of large employers every 30 minutes while Chrome is running and search is Active. It verifies individual postings before adding them and uses the employer's application link. MeshJob asks once, with an **Allow job sites** banner on Discover, for Chrome access to check them.
- **Official job import**. In **Discover → More actions → Import official job**, paste a supported employer’s individual job URL. The side panel can prefill this form when the job page is open. MeshJob verifies eligible U.S. postings directly on the employer's site and links to the official posting. If verification is unavailable, save the link manually in Tracker. Import works without email or an AI account.
- **Startups**. A public monthly hiring thread supplies a few hundred startups, most hiring through Ashby, Greenhouse or Lever.
- **Employer directory**. MeshJob starts with bundled, known employer sources. The directory checks additional boards in bounded batches and starts monitoring those that list recent openings. Pausing in **Settings → Job search** stops automatic checks.
- **Other platforms, read by Claude**. Claude can read a few eligible postings per run from sites without a MeshJob reader, including some Oracle, iCIMS, BambooHR, UltiPro, and employer careers pages. **Match new jobs** controls automatic scoring after the read. User-added leads on employers' own careers sites require verification before display.

Public Careers pages are supported when they expose readable JobPosting data. Ashby boards whose posting API is off are read from their public board page. Workday monitoring follows each site's robots.txt and stops if it disallows checks. A board that stays gone (404) for a day is checked weekly and stops counting as needing attention.

While Chrome is running and search is Active, boards with a match in the last 14 days can be checked as often as every 10 minutes. Automatically added non-priority boards wait at least 30 minutes. Quiet non-priority boards are checked at most hourly on Greenhouse, Ashby and Lever (unchanged boards can return a lightweight response) and at most every six hours on other board platforms, including Workday, SmartRecruiters and Workable. Priority boards and feeds follow their own intervals.

At most four boards are checked at once, two of them on Workday. Workday reads only its newest pages between complete reads, which come at most hourly. Large Workday and SmartRecruiters boards (over 600 and 500 postings) are read from the newest posting back to the collection window plus a day. In one 48-hour verification run, CVS Health’s Workday board had 17,922 postings and took 47 requests instead of about 900. Closure is picked up on the next successful complete check that covers the posting. The employer's own board decides whether a job is open, even when a list still carries it. Supported postings that lack an authoritative board check can be checked individually, including jobs from lists or search and saved or applied jobs.

Discover distinguishes verified posting dates from estimated freshness, such as when a job was absent from the previous complete check. The **New** badge uses a verified date within the last 24 hours and appears in longer posting windows. Evidence that dates a posting can come from Greenhouse `first_published`, Lever `createdAt`, Ashby `publishedAt`, SmartRecruiters `releasedDate`, Workday and Workable age labels, or an earlier observation by MeshJob. The first complete check establishes a baseline. Postings with recent date evidence can appear, and the full backlog is never marked new. Same-role relistings are treated as reposts. Search by employer or title to find eligible verified openings whose posting date is unknown. [Greenhouse](https://docs.greenhouse.io/job-board.html), [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api), [Lever](https://github.com/lever/postings-api)


## Data and privacy details

MeshJob has no telemetry. Source requests go to the origins you grant. Autofill reads and writes form controls on the active HTTPS tab after you authorize an action. The standard attestation toggle controls some acknowledgements and checkboxes, including standard applicant terms and privacy. Review the filled form and submit it yourself. PDFs are parsed locally, and only selected files are uploaded to the intended form. MeshJob makes read-only requests to Gmail or Microsoft Graph for recruiting mail. It keeps minimal tracking evidence, such as the subject and a relevant excerpt. Chrome notifications can show recruiting subject lines. [Claude request data](integrations.md#what-claude-receives)

Permissions used by default cover the toolbar and Side Panel, the supported job application sites and Hacker News and user-added GitHub lists, the active tab and scripted form access, local storage, scheduled checks, notifications, and URL rules that highlight the toolbar icon on application pages. Specific site origins and Chrome Identity are requested when needed. Chrome stores the Claude key and the preset registration password in local plaintext accessible to trusted extension contexts; neither is included in backups. Use Chrome Password Manager for unique passwords per site. Credentials and raw mailbox data are excluded from backups.

Tracker exports UTF-8 CSV and can import a CSV with column mapping. MeshJob escapes formula-like cells and cells starting with an apostrophe by adding an apostrophe. Enable **Decode escaped cells** on import only for MeshJob CSVs. The ZIP backup retains checksummed records, answers, preferences and PDF blobs. Choose **Settings → Data → Restore** and a ZIP to verify it automatically. Confirm the record-count summary once. Replace is the default and downloads a backup of current user data before restoring; Merge is under **Advanced**. A profile without user data restores in replace mode without mode choices. Search returns to its previous Active, Paused or Finished status, including after an error. Restored sources require a new enablement choice. Exports contain personal information. Backups include user-added sources, profile, preferences, applications/history, answers, jobs and resumes/PDFs; built-in sources, separate runtime/cache/usage/directory stores, API keys and the email connection are excluded. Some source and job metadata needed for compatibility is retained. Reconnect email and configure keys after moving installations. Uninstalling deletes all data, so back up regularly. **Clear all** requires typing DELETE plus either a backup exported in this dashboard session or **Delete without a backup**; it deletes and recreates the database, removes credentials, and restarts MeshJob with search Finished. If another page blocks deletion, close the other dashboards/panel and follow the visible error; a pending reset is not reported as complete.

## Legacy installations

The Chrome Web Store updates MeshJob automatically. An older unpacked installation may have a different extension ID and separate local data.

1. Open each old copy that contains data and choose **Settings → Data → Back up** (or **Profile → Local data → Download backup ZIP** in earlier versions). Save each backup separately.
2. Once the store listing is available, install MeshJob from the Chrome Web Store. In the store copy, choose **Settings → Data → Restore** and choose the backup whose profile and preferences you want to keep. Verification starts automatically; confirm the summary to restore.
3. Restore other backups using **Advanced → Merge new records** if needed. Verify Tracker, Profile and documents before removing any old copy; uninstalling deletes that copy’s local data.

Restored sources start disabled. Re-enable the sources you want and reconnect optional integrations in the new copy. [Chrome extension IDs](https://developer.chrome.com/docs/extensions/reference/manifest/key)
