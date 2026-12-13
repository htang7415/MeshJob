# MeshJob

English | [中文](README.zh-CN.md)

A free, local-first Chrome extension for U.S. tech job search: find jobs early, autofill applications, and track them. It never submits for you, and works with or without AI.

## Install

MeshJob is distributed only through the Chrome Web Store (Chrome 120+). The store listing is not live yet.

## Set up

1. Pin MeshJob, click its icon, and open **Dashboard** from the Side Panel.
2. In **Discover → Preferences**, set your target titles and filters.
3. In **Profile**, fill in your details, upload a resume PDF under **Documents**, and add reusable answers under **Answers**.

Standard application statements stay unchecked by default. To enable automatic confirmation, turn on **Profile → Answers → Auto-confirm standard application attestations**.

Official discovery includes Positron (Rippling), CGI (Njoyn), FedEx and ElastixAI (Ashby). Jobright and the four SimplifyJobs/SpeedyApply lists are retired, including manually added copies. Upgrades remove only list-only jobs with no user history; saved, applied, tracked, edited, email-linked and officially confirmed jobs remain readable and included in exports and backups. Older backups use the same cleanup. Other user-added GitHub lists and RSS feeds remain supported.

## Daily use

1. Browse **Discover** and open a job's official posting.
2. On the application form, open the Side Panel and click **Autofill**. Fix anything under **Needs you**, review the form, and submit it yourself.
3. Confirm **Submitted?** in the Side Panel. Follow progress in **Tracker**.

## Updates and data migration

The Chrome Web Store updates MeshJob automatically.

When moving from an older unpacked installation to the store installation, the extension ID may differ, so local data may not transfer automatically. Export **Settings → Data → Back up** in the old copy (or **Profile → Local data** in earlier versions), then restore it with **Settings → Data → Restore** in the store copy. Verify Tracker, Profile and documents before removing the old copy. Uninstalling deletes that copy’s local data, so back up first.

## Optional

- **Claude:** add your own API key in **Settings → Claude → Set key** for matching and answer suggestions. Anthropic bills you directly. [Details](docs/integrations.md#claude)
- **Email:** **Settings → Email → Connect email** for read-only Gmail/Outlook tracking, or paste an email via **Tracker → More actions → Add email**. [Details](docs/integrations.md#email)

## Privacy

MeshJob stores your data in Chrome and has no MeshJob account, server or telemetry. Optional integrations contact your email provider or Anthropic. [Privacy policy](PRIVACY.md)

## More

[Usage guide](docs/usage.md) · [Integrations](docs/integrations.md) · [License](LICENSE)

This repository holds the documentation of MeshJob. GitHub hosts documentation, the [privacy policy](PRIVACY.md) and [issues](https://github.com/htang7415/MeshJob/issues).
