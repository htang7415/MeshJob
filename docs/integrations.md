# Optional integrations

## Claude

In **Settings → Claude**, set a personal API key and a monthly budget (default $10). **Match new jobs** scores the jobs Discover shows against your profile. Jobs with identical scoring inputs can share a result across locations. Changing filters does not invalidate cached scores. Changing relevant profile facts or the model can trigger rescoring. The best resume for each job is picked locally. **Daily web search** looks for employers hiring for your roles at your search times (10:00, 14:00, and 18:00 by default), each round focused on the next target title, with one extra round available for a manual search or new target titles. Edit the schedule under **Search times**. Scheduled rounds give your target companies priority and fill any remaining slots with default employers. Without target companies, the rounds split the default pool. MeshJob verifies supported postings through the employer’s source and can add new boards automatically. Leads outside supported readers stay hidden until Claude reads them. For ambiguous screening requirements, Claude can read relevant excerpts of the public job description. MeshJob checks the evidence against the description before applying a filter. In the Side Panel, **Suggest answers** maps remaining ordinary fields to Profile fields. Values stay local and are filled only after you select the suggestion. Requests use low effort and structured outputs where supported. Provider billing can differ from MeshJob's estimates. [Claude pricing](https://platform.claude.com/docs/en/about-claude/pricing)

### What Claude receives

When Claude is connected, the data sent to Anthropic depends on the feature.

- **Search and title suggestions** send target titles, search preferences, and any query or employer leads used in that search. Reading an unsupported posting sends its URL.
- **Matching and screening** send job description text or excerpts. Matching also sends relevant profile facts such as skills, education, and work history, and can include text extracted from the selected resume PDF. MeshJob keeps the PDF file itself local unless you select it for upload to an application.
- **Suggest answers** sends ordinary field labels and types and the names of eligible Profile fields. The saved values are looked up locally.
- **Email help** can send selected recruiting message subjects, sender details and text excerpts, and information about candidate Tracker matches, such as company, title, dates or requisition ID.

Clear the key in **Settings → Claude** to turn off Claude requests. Turning off job matching or daily search controls that feature only.

## Email

Email access is read-only, and MeshJob reads only mail received after you connect. Each user supplies their own OAuth app, so there is no shared client or shared user limit. You can use an account different from the one signed in to Chrome.

In **Settings → Email**, choose **Connect email** and pick your provider. The dialog shows provider-specific steps, direct links, and a copy button for the redirect URI. The URI depends on the extension ID of your installation. Use the URI displayed in the Chrome Web Store or ZIP version you are connecting.

### Gmail

1. Enable the **Gmail API** in your Google Cloud project.
2. In **Google Auth Platform → Get started**, enter MeshJob as the app name and your email address. Choose **External** for the audience.
3. In **Branding**, set the home page to `https://github.com/htang7415/MeshJob`, the privacy policy to `https://github.com/htang7415/MeshJob/blob/main/PRIVACY.md`, and add `github.com` as an authorized domain. Leave the logo blank. Google needs the links to enable **Publish app**. A later notice that branding is hidden can be ignored.
4. Under **Audience**, choose **Publish app**. Publishing can take a few minutes.
5. Create a **Web application** OAuth client with the redirect URI shown in MeshJob. Paste the **Client ID** into MeshJob and choose **Connect**.
6. Allow Chrome’s permission prompt and pick your account in the Google window, which may open behind the Dashboard. If Google shows **Google hasn’t verified this app**, use **Advanced → Go to MeshJob** for the app you just created. If Google shows a **View your email messages** checkbox, select it before clicking **Continue**.

### Outlook, Hotmail, and Microsoft 365

1. Register an app for **any organization and personal Microsoft accounts**. Use a **Web** redirect URI and paste the URI from MeshJob.
2. Under **Implicit grant**, enable **Access tokens** and save.
3. Paste the **Application (client) ID** into MeshJob and choose **Connect**. Allow Chrome’s permission prompt and pick your account in the Microsoft window, which may open behind the Dashboard. Work accounts may require administrator approval.

For Yahoo, iCloud, and other IMAP mailboxes, forward recruiting mail to a connected Gmail or Outlook address or use **Tracker → More actions → Add email** to paste a message or select an `.eml` file.

Email settings show the connected address, the last check, and any errors. MeshJob checks every five minutes while your job search is **Active**. Use **Check now** for an immediate check. To switch mailboxes, disconnect and connect again. [Chrome Identity](https://developer.chrome.com/docs/extensions/reference/api/identity#method-launchWebAuthFlow) · [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) · [Microsoft Graph Mail.Read](https://learn.microsoft.com/en-us/graph/permissions-reference#mailread)

### Mark routine confirmations as read

Your mail provider controls read status. Open **Settings → Email → Confirmation emails → Mark as read…** for instructions. When you set up a filter or rule, MeshJob can still use matching confirmations to update Tracker. Other messages, such as rejections, assessments, and interviews, keep their read status.

- In Gmail, search for `subject:("thank you for applying" OR "thanks for applying" OR "application received" OR "we received your application" OR "thank you for your application")`. Open **Show search options → Create filter** and choose **Mark as read**. You can also add a label, skip the Inbox, or apply the rule to existing conversations. [Gmail filters](https://support.google.com/mail/answer/6579)
- In Outlook, open **Settings → Mail → Rules**. Add the same phrases under **Subject includes** and choose **Mark as read** as the action.
