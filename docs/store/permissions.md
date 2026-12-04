# Chrome Web Store permissions

MeshJob helps people find U.S. tech jobs, fill applications for review, and track their progress in one local workspace.

| Manifest entry | Justification for the store | Usage in MeshJob |
| --- | --- | --- |
| `permissions` · `activeTab` | Access the active job tab when you open MeshJob or choose an action. | Toolbar, tab validation and form actions in `src/background.js` |
| `permissions` · `scripting` | Read job pages, fill forms on request and detect application receipts. | Script injection in `src/background.js` |
| `permissions` · `storage` | Store integration credentials locally and keep OAuth access tokens in the browser session. | `chrome.storage.local` and `chrome.storage.session` in `src/background.js` and `src/mail.js` |
| `permissions` · `alarms` | Schedule job discovery, mailbox checks and other enabled background work. | `arm` and `registerSchedules` in `src/service.js` |
| `permissions` · `notifications` | Alert you to matching jobs, recruiting actions and email connection problems. | Notification handlers in `src/service.js` and `src/background.js` |
| `permissions` · `sidePanel` | Show application tools beside the current job page. | `chrome.sidePanel.open` in `src/background.js` |
| `permissions` · `declarativeContent` | Highlight the toolbar icon on supported job sites and pages with an upload form. | `highlightRules` in `src/background.js` |
| `optional_permissions` · `identity` | Sign in to Gmail or Outlook using the OAuth app you configure. | `launchWebAuthFlow` in `src/mail.js` |
| `optional_permissions` · `webNavigation` | Locate and verify embedded Greenhouse and Comeet application frames. | Frame checks in `src/background.js` |
| `optional_host_permissions` · `https://*/*` | Ask for individual HTTPS origins when you enable a source or integration, or grant access to a job tab or embedded form. | Site-specific `permit` calls in `src/dashboard.js`, `src/panel.js` and `src/profile.js`. Used for Anthropic, Gmail, Google token revocation, Microsoft Graph and additional job sites. |
| `host_permissions` · Greenhouse, Ashby, Lever, Workday Jobs, SmartRecruiters and Workable | Read supported job boards and work with their application forms. | `ATS_ORIGINS` in `src/domain.js`, source readers in `src/sources.js` and form injection in `src/background.js` |
| `host_permissions` · Workday Site (`*.myworkdaysite.com`) and Comeet (`www.comeet.com`) | Follow supported application pages as you navigate. | `ATS_ORIGINS` in `src/domain.js` and tab/frame handling in `src/background.js` and `src/panel.js` |
| `host_permissions` · `amazon.jobs`, `www.amazon.jobs` | Read Amazon postings and recognize application pages and receipts. | Amazon posting and form handling in `src/sources.js`, `src/content.js` and `src/background.js` |
| `host_permissions` · `raw.githubusercontent.com`, `hn.algolia.com` | Read public job lists to discover openings. | `LIST_ORIGINS` in `src/domain.js`, GitHub list and Hacker News readers in `src/sources.js` |
| `host_permissions` · Bundled employer careers indexes | Read public sitemaps and job listings for supported employers. | `PUBLIC_CAREER_INDEXES` in `src/default-job-boards.js`, index scheduling in `src/service.js` and reads in `src/sources.js` |
| `host_permissions` · Bundled Oracle and Jibe boards | Read public postings and details from supported employer boards on Oracle Recruiting and Jibe. | `ORACLE_BOARD_ORIGINS` and `JIBE_BOARD_ORIGINS` in `src/default-job-boards.js`, readers in `src/sources.js` |
| `host_permissions` · `www.atlassian.com` and `careers-inc.nttdata.com` | Read Atlassian’s public career listings and NTT DATA’s public job feed. | `ATLASSIAN_BOARD_ORIGINS` and `OFFICIAL_FEED_ORIGINS` in `src/default-job-boards.js`, readers in `src/sources.js` |
| `host_permissions` · `joinbytedance.com` | Read and verify public ByteDance postings linked from job lists. | `BUNDLED_LEAD_ORIGINS` in `src/priority-employers.js`, lead checks in `src/service.js` |
| `content_scripts.matches` · `/applicant/jobs/*/apply*` and `/*/applicant/jobs/*/apply*` on both Amazon Jobs hosts | Recognize when you manually submit an Amazon application so Tracker can follow the application. | Limited static match in `scripts/build.mjs`, receipt handling in `src/content.js` and `src/background.js` |

All entries are used. The built manifest expands each bundled host group into explicit HTTPS origins.
