# MeshJob privacy policy

Effective 2026-12-13.

MeshJob has no server, account, telemetry or advertising. On first open it shows a data disclosure and waits for **Agree and continue**; Claude and mail access each ask separately.

## What MeshJob stores

Everything below stays in this Chrome profile, using IndexedDB and Chrome extension storage:

- **Profile and answers** you enter: name, contact details, address, links, education, work history, skills, work authorization and sponsorship answers, and, only if you fill them in, equal-employment answers such as gender, race or ethnicity, veteran status and disability.
- **Documents** you upload, such as resumes and cover letters, and the text read from them.
- **Jobs and applications**: preferences, collected postings, tracked applications, the answers used on them and, for email tracking, the subject and a short excerpt.
- **Credentials**: your Anthropic API key and, if you set them, a preset sign-up email and password for employer sites. Chrome stores these without additional encryption, so anyone with access to your Chrome profile can read them. They are not included in backups.

When you open the Side Panel or ask MeshJob to fill a form, it reads the job page and its form fields on this device. OAuth access tokens are kept in Chrome session storage. Your local records and credentials are accessible to you in your browser. MeshJob’s maintainers have no access to them. MeshJob does not sell personal information.

## When MeshJob contacts other services

- **Discovery and applications.** MeshJob reads public employer careers sites and applicant tracking systems, the Hacker News hiring thread, and user-added GitHub lists or RSS feeds. When you ask MeshJob to fill an application, it enters the selected profile details, answers and files on the intended job site. MeshJob stops at review and you decide whether to submit.
- **Claude.** With your consent and your own Anthropic API key, MeshJob sends requests directly to Anthropic. Depending on the feature, a request can include target titles and posting URLs, job descriptions, relevant profile facts and resume text, or application form labels, types and eligible profile field names. Email assistance can send selected recruiting subjects, sender details, text excerpts and information about possible Tracker matches. Answer suggestions use field names and types. Your saved form values are filled locally. The resume PDF itself is only uploaded to a job site when you select it for an application.
- **Gmail and Outlook.** With your consent and your own OAuth client, MeshJob signs in through Google or Microsoft and uses the Gmail API or Microsoft Graph to identify the connected account and read mail received after connecting. Access is read-only. MeshJob classifies messages locally and stores limited tracking details such as the subject and a relevant excerpt. If you enable Claude, selected recruiting excerpts may be sent as described above. If you choose to revoke Gmail access when disconnecting, MeshJob calls Google’s token revocation endpoint.

MeshJob's use of information will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements. Data is used only to find jobs, fill applications and track them; it is never sold, used for advertising or credit decisions, or read by MeshJob's maintainers.

The use of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements.

## Control and deletion

Clear the API key in **Settings → Claude** to stop Claude requests, or disconnect in **Settings → Email** to stop mailbox checks. Use **Settings → Data → Clear all** to delete local records and stored credentials, or uninstall the extension to remove its browser storage. Backup ZIPs you download remain where you saved them until you delete them.

For privacy questions, open a GitHub issue. Keep personal data and credentials out of public posts. [MeshJob issues](https://github.com/htang7415/MeshJob/issues)
