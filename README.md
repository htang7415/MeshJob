# MeshJob

English | [中文](README.zh-CN.md)

A free, local-first Chrome extension for U.S. tech job search: find jobs early, autofill applications, and track them. It never submits for you, and works with or without AI.

## Install

1. Download the ZIP from the [latest release](https://github.com/htang7415/MeshJob/releases/latest) and extract it to a folder you will keep.
2. Open `chrome://extensions` (Chrome 120+) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the extracted folder.

## Set up

1. Pin MeshJob, click its icon, and open **Dashboard** from the Side Panel.
2. In **Discover → Preferences**, set your target titles and filters.
3. In **Profile**, fill in your details, upload a resume PDF under **Documents**, and add reusable answers under **Answers**.

Standard application statements stay unchecked by default. To enable automatic confirmation, turn on **Profile → Answers → Auto-confirm standard application attestations**.

## Daily use

1. Browse **Discover** and open a job's official posting.
2. On the application form, open the Side Panel and click **Autofill**. Fix anything under **Needs you**, review the form, and submit it yourself.
3. Confirm **Submitted?** in the Side Panel. Follow progress in **Tracker**.

## Update

MeshJob's release numbering restarted at 0.0.1. The update checker on a 1.x install won't offer 0.0.1 as newer. Follow the steps below once to update by hand and keep your data.

The MeshJob folder holds only program files. Your jobs, Tracker, profile and resumes are stored in Chrome’s own storage for MeshJob, inside your Chrome profile, not in this folder. Replacing the files in the folder keeps your data. Never click **Remove** on MeshJob: that deletes all its data.

1. Back up first: **Settings → Data → Download backup ZIP**.
2. Find the folder MeshJob runs from: in `chrome://extensions`, click **Details** on MeshJob and read **Loaded from**.
3. Download the ZIP from the [latest release](https://github.com/htang7415/MeshJob/releases/latest) and extract it. This makes a new folder.
4. Open the old folder from step 2 and delete everything inside it. Keep the folder itself.
5. Copy everything inside the new folder into the old folder. `manifest.json` must sit directly in it.
6. In `chrome://extensions`, click **Reload** on MeshJob. Your jobs, Tracker and profile are still there. If anything is missing, use **Settings → Data → Import backup ZIP**.

**Settings → About → Check for updates** shows whether a new version exists.

## Optional

- **Claude:** add your own API key in **Settings → Claude → Set key** for matching, web search and answer suggestions. Anthropic bills you directly. [Details](docs/integrations.md#claude)
- **Email:** **Settings → Email → Connect email** for read-only Gmail/Outlook tracking, or paste an email via **Tracker → More actions → Add email**. [Details](docs/integrations.md#email)

## Privacy

MeshJob stores your data in Chrome and has no MeshJob account, server or telemetry. Optional integrations contact your email provider or Anthropic. [Privacy policy](PRIVACY.md)

## Move to the Chrome Web Store version

1. In your old MeshJob, open **Settings → Data → Download backup ZIP**.
2. Install MeshJob from the Chrome Web Store. <!-- CWS link -->
3. In the new MeshJob, open **Settings → Data → Import backup ZIP** and restore your backup.
4. Set your Claude key again if you use Claude.
5. If you use email, add the new redirect URI shown in **Settings → Email** to your OAuth client. Use **Authorized redirect URIs** on your Google Web application client or **Web** redirect URIs in Microsoft Entra. Then reconnect your mailbox.
6. Check your restored data before removing the old unpacked MeshJob.

## More

[Usage guide](docs/usage.md) · [Integrations](docs/integrations.md) · [Development](docs/development.md) · [MIT License](LICENSE)
