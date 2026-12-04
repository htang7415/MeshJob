# MeshJob privacy policy

Effective 2026-12-04.

MeshJob has no server, account, telemetry or advertising. MeshJob stores your profile, preferences, documents, jobs, applications and email tracking records in this Chrome profile using IndexedDB and Chrome extension storage. OAuth access tokens are kept in Chrome session storage. Your local records and credentials are accessible to you in your browser. MeshJob’s maintainers have no access to them. MeshJob does not sell personal information.

## When MeshJob contacts other services

- **Discovery and applications.** MeshJob reads public employer careers sites, applicant tracking systems and public job lists, including lists on GitHub and Hacker News. When you ask MeshJob to fill an application, it enters the selected profile details, answers and files on the intended job site. MeshJob stops at review and you decide whether to submit.
- **Claude.** With your consent and your own Anthropic API key, MeshJob sends requests directly to Anthropic. Depending on the feature, a request can include search preferences, queries, employer leads and posting URLs, job descriptions, relevant profile facts and resume text, or application form labels, types and eligible profile field names. Email assistance can send selected recruiting subjects, sender details, text excerpts and information about possible Tracker matches. Answer suggestions use field names and types. Your saved form values are filled locally. The resume PDF itself is only uploaded to a job site when you select it for an application.
- **Gmail and Outlook.** With your consent and your own OAuth client, MeshJob signs in through Google or Microsoft and uses the Gmail API or Microsoft Graph to identify the connected account and read mail received after connecting. Access is read-only. MeshJob classifies messages locally and stores limited tracking details such as the subject and a relevant excerpt. If you enable Claude, selected recruiting excerpts may be sent as described above. If you choose to revoke Gmail access when disconnecting, MeshJob calls Google’s token revocation endpoint.
- **Updates.** In the GitHub ZIP version, **Check for updates** in Settings → About contacts the GitHub Releases API for the latest public version. Chrome manages updates for the Chrome Web Store version.

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## Control and deletion

Clear the API key in **Settings → Claude** to stop Claude requests, or disconnect in **Settings → Email** to stop mailbox checks. Use **Settings → Data → Clear all MeshJob data** to delete local records, or uninstall the extension to remove its browser storage. Backup ZIPs you download remain where you saved them until you delete them.

For privacy questions, open a GitHub issue. Keep personal data and credentials out of public posts. [MeshJob issues](https://github.com/htang7415/MeshJob/issues)
