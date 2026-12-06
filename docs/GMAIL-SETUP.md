# Contact form email through Gmail (Google Workspace)

The contact form's server function (`functions/api/contact.ts`) sends each enquiry to the charity inbox through the **Gmail API**, as a Workspace mailbox. It uses an OAuth token limited to the `gmail.send` scope: it can send mail but **cannot read** the mailbox. Nothing the visitor typed is stored or logged.

Do this once, signed in as a Google Workspace admin. Never paste the secrets into chat, GitHub, a PR or an issue.

## 1. Google Cloud project and Gmail API
1. Open https://console.cloud.google.com/ and choose (or create) a project owned by the charity's Workspace organisation, for example "MWT website".
2. Go to **APIs & Services → Library**, search for **Gmail API** and click **Enable**.

## 2. OAuth consent screen
1. **APIs & Services → OAuth consent screen** (also shown as **Google Auth Platform → Branding/Audience**).
2. Choose user type **Internal**, so only accounts in your Workspace can sign in. No Google review is needed.
3. App name "MWT website"; support email: your admin address. Save.
4. Under **Data access** (scopes), add `https://www.googleapis.com/auth/gmail.send` only.

## 3. OAuth client
1. **APIs & Services → Credentials → Create credentials → OAuth client ID**.
2. Application type **Web application**, name "MWT contact form".
3. Authorised redirect URI: `https://developers.google.com/oauthplayground`
4. Create, then keep the **Client ID** and **Client secret** for step 5.

Use a new client for the website. Do not reuse any other Google credentials.

## 4. Refresh token (one-time sign-in)
1. Open https://developers.google.com/oauthplayground
2. Click the gear icon (top right), tick **Use your own OAuth credentials**, and paste the Client ID and Client secret.
3. In "Input your own scopes", enter `https://www.googleapis.com/auth/gmail.send` and click **Authorize APIs**.
4. Sign in as the **mailbox that will send** the notifications. The simplest is info@ itself.
5. Click **Exchange authorization code for tokens** and copy the **Refresh token**.
6. Close the playground. The refresh token is a secret; treat it like a password.

## 5. Cloudflare Pages settings
Cloudflare dashboard → Workers & Pages → the project → **Settings → Variables and Secrets**. Add these to the `mwt-website` project's **Production** environment only. Never add the charity's real mailbox credentials to the Preview environment, or to `mwt-website-preview` or `mwt-website-test`: those run code written in pull requests (`docs/CLOUDFLARE-CREDENTIALS.md` §4). To test on the trial site, use a separate test mailbox and OAuth client there (#132), or leave these unset and the forms say they're temporarily unavailable.

| Name | Type | Value |
|---|---|---|
| `CONTACT_TO_EMAIL` | Text | the inbox that receives enquiries (info@) |
| `CONTACT_FROM_EMAIL` | Text | the mailbox you signed in with in step 4 |
| `GMAIL_CLIENT_ID` | Secret | from step 3 |
| `GMAIL_CLIENT_SECRET` | Secret | from step 3 |
| `GMAIL_REFRESH_TOKEN` | Secret | from step 4 |

Settings apply from the next deployment.

## 6. Test
Send a message through the contact form. It should arrive in the inbox with the visitor's address as **Reply-To**, so pressing Reply answers the visitor.

If sender and recipient are the same mailbox and the message only shows under **Sent**, add a Gmail filter for the subject "Website enquiry:" (Never send to spam, Mark as important). Alternatively, send from a separate Workspace mailbox or a "send as" alias.

## Turning it off or rotating
- **Stop sending:** delete `GMAIL_REFRESH_TOKEN` in Cloudflare. The form then shows "temporarily unavailable" and suggests emailing info@.
- **Revoke access:** Google Account → Security → Third-party connections → "MWT website" → remove access. Then repeat step 4 for a new token.
- If the sending mailbox's password is reset, Google may revoke the token. Repeat step 4.
