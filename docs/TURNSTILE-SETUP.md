# Turnstile spam protection: setup (T-045)

**Status:** the code is built (2026-12-05). It is **not active** until the owner creates the widget and sets the keys (§3). Until then both forms refuse submissions ("temporarily unavailable"); nothing is processed without the check.

## 1. What is protected, and how

| Form | Endpoint | Turnstile `action` | Without a valid check |
|---|---|---|---|
| Contact form (`/contact-us/`) | `functions/api/contact.ts` | `contact` | Refused, and nothing is emailed or saved |
| Gift Aid declaration (`/gift-aid-form/`) | `functions/api/gift-aid.ts` | `gift-aid` | Refused, and nothing is saved or emailed |

These are the only public endpoints that accept submissions. The editor sign-in (`/api/auth`, `/api/callback`) is a GitHub sign-in, not a form. The checkout sends nothing while online payment is off.

**The widget in the browser proves nothing by itself.** For every submission, the function sends the token to Cloudflare's siteverify API (`lib/contact/turnstile.ts`) **before** reading or processing anything else:

| Cloudflare's answer | Response to the visitor | What the function logs (no personal data) |
|---|---|---|
| Accepted, for this form's action | Carries on | Nothing extra |
| No token, invalid, expired (tokens last 300 seconds), already used, or made for the other form | **403**, "The verification check expired or did not work. Please complete it again and resend." The widget resets so the visitor can retry | `rejected: verification (<code>)`, e.g. `timeout-or-duplicate` or `wrong-action` |
| Cloudflare unreachable or failing (retried once with the same idempotency key) | **503**, "temporarily unavailable, please try again later" | `unavailable: verification (unreachable)`, `(http-5xx)` or `(internal-error)` |
| Secret key missing or wrong | **503**, same message | `not configured: verification` or `unavailable: verification (invalid-input-secret)` |

- **No detail reaches visitors:** they never see Cloudflare's error codes or anything internal.
- **No personal data is sent to Cloudflare:** the visitor's IP address isn't included (it is optional).
- **Nothing sensitive is logged:** the token and secret are never logged.
- **If the widget can't load:** the form says so and offers **Try the check again** (`components/forms/TurnstileWidget.tsx`).

Source for Cloudflare's behaviour: <https://developers.cloudflare.com/turnstile/get-started/server-side-validation/> and <https://developers.cloudflare.com/turnstile/troubleshooting/testing/> (read 2026-12-05).

## 2. Keys and where they live

| Name | Where | Kind | Who can see it |
|---|---|---|---|
| `TURNSTILE_SITE_KEY` | GitHub → Settings → Secrets and variables → Actions → **Variables** | Public site key, built into the pages as `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | Anyone (it's in the page) |
| `TURNSTILE_SECRET_KEY` | Cloudflare → Workers & Pages → project → Settings → Variables and Secrets → **Production**, as an encrypted secret | Secret key, read only by the functions | Nobody can read it back |

**Rule:** the real secret key is set **only** in the Production environment of `mwt-website`, and of `mwt-website-test` (the trial site). **PR previews never get it.** Their Preview environment has no `TURNSTILE_SECRET_KEY`, so their forms answer "temporarily unavailable", and no preview can use production credentials.

## 3. Owner actions (not done; need Cloudflare and GitHub access)

1. **Create the widget:** Cloudflare dashboard → **Turnstile** → **Add widget**. Name it "MWT website forms". Hostnames: `mercywelfaretrust.com`, `www.mercywelfaretrust.com` and `mwt-website-test.pages.dev`. Widget mode: **Managed**.
2. **Set the site key:** copy it into the GitHub **variable** `TURNSTILE_SITE_KEY`.
3. **Set the secret key:** copy it into `TURNSTILE_SECRET_KEY` as an **encrypted secret** in the **Production** environment of both Pages projects. Never paste it anywhere else: not in chat, an issue or a file.
4. **Rebuild:** pages pick up the site key at build time, so redeploy the test site.
5. **Check, on the test site only:**
   - the contact form shows the check and sends;
   - an old token is refused: submit, then submit the same page again without redoing the check, and you get "expired";
   - with the check blocked (for example by an ad blocker), the form says the check couldn't load.
6. **Rotate if exposed:** Turnstile → widget → **Rotate secret key**, then update `TURNSTILE_SECRET_KEY` (specs/09 §7).

## 4. Testing without production keys

- **Automated tests:** they fake Cloudflare's answers.
  - `tests/unit/turnstile.test.mjs`: accepted; missing, invalid, expired, reused and wrong-form tokens; unreachable, retry and misconfigured.
  - `tests/unit/contact-handler.test.mjs` and `tests/unit/giftaid.test.mjs`: each outcome at the endpoints; nothing is processed and no personal data is logged.
  - `components/forms/*.turnstile*.test.tsx` and `components/forms/GiftAidForm.test.tsx`: the browser side, covering action names, the load-failure message with retry, and the "expired" message.
- **Local manual testing** (`wrangler pages dev`): use Cloudflare's **public test keys**, never the real ones. Build with site key `1x00000000000000000000AA` (always passes) and put secret `1x0000000000000000000000000000000AA` in `.dev.vars`, which git ignores. Other test keys:
  - site key `2x00000000000000000000AB`: always fails;
  - secret `2x0000000000000000000000000000000AA`: always fails;
  - secret `3x0000000000000000000000000000000AA`: "already used".

  Test keys only accept Cloudflare's dummy token, and real keys reject it, so the two can't be mixed up.
