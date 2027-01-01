# Setting up Apple Pay (T-133)

Donors can give with Apple Pay through the charity's PayPal account. The code is built and **switched off**. This guide is for the owner. The rules for when it may be on are in `specs/04-donation-and-payments.md` §3.

PayPal's guide: [Apple Pay](https://developer.paypal.com/docs/checkout/apm/apple-pay/). Apple's rules for charities: [Apple Pay for donations](https://developer.apple.com/apple-pay/nonprofits). Both read 2027-01-01.

## 1. Start now: approval from Apple
Apple says a charity outside the US needs these before it shows a "Donate with Apple Pay" button:
1. An Apple Developer Program membership in the charity's name. It costs 99 US dollars a year. Apple [waives the fee](https://developer.apple.com/support/fee-waiver) for some charities; its page doesn't say whether the UK is included, so ask when applying.
2. Approval through [Benevity](https://causes.benevity.org/apple-pay/apple-pay-landing/), which asks for the charity's details and the Team ID from that membership.

PayPal says a seller doesn't need an Apple developer account to go live, but its guide doesn't mention donations. **Ask PayPal before paying for anything:** "We are a UK registered charity. Can our account take donations by Apple Pay through Advanced Checkout, with order items marked as donations, and do we need Apple's own charity approval first?" Keep the answer in writing.

## 2. Sandbox test on the trial site
1. In the [PayPal developer dashboard](https://developer.paypal.com/dashboard/), choose **Sandbox**, then **Apps & Credentials**, then the app the trial site uses. Under **Features**, tick **Apple Pay** and save. If Apple Pay isn't offered, stop and ask PayPal.
2. In Cloudflare, add the variable `PAYPAL_APPLE_PAY` with the value `on` to the **trial project only**. Run *Deploy Trial Site* on `main`, because a changed setting needs a new deployment.
3. Open `https://mwt-website-test.pages.dev/.well-known/apple-developer-merchantid-domain-association`. It should download a small file of letters and numbers. "Not found" means the setting isn't on. An error 502 means the site couldn't get PayPal's file.
4. Back in PayPal, register the domain `mwt-website-test.pages.dev` for Apple Pay.
5. Make an [Apple sandbox tester](https://developer.apple.com/apple-pay/sandbox-testing/) (this needs the Apple membership from step 1), sign in to an iPhone or Mac with it, and add one of Apple's test cards to Wallet. Never use a real card on the trial site.
6. In Safari, make a donation with Gift Aid, using an approved test email address, and choose **Donate with Apple Pay**.

**It passes when:**
- the page says the donation is paid, and PayPal's sandbox shows one payment for the same total;
- the donations Sheet has the right rows, the declaration is recorded once, and the receipt arrives;
- cancelling in Apple's sheet says nothing was charged, and PayPal's own button still works afterwards;
- PayPal's button and the card button still work with Apple Pay switched on.

**Two things only this test can answer.** The site makes one order before the donor picks a way to pay. PayPal's documentation doesn't say that it accepts Apple Pay on an order first prepared for a PayPal account, or for items marked as donations. If it refuses, the donor is told that nothing was charged, and the trial site's record (`docs/TELEMETRY.md`) has a `paypal-error` event with PayPal's code. Put the code on #201.

## 3. Live
Only after live payments themselves are approved (`specs/04-donation-and-payments.md` §3) and the sandbox test has passed:
1. In PayPal, switch to **Live**, open the live app, and turn on Apple Pay. PayPal may ask for more about the charity first.
2. Set `PAYPAL_APPLE_PAY` to `on` in the **Production** project and deploy.
3. Register `mercywelfaretrust.com` in PayPal. Register the `www` address too only if donors can reach the basket there without being redirected.
4. Make one small real gift. The account that receives the money can't be the one that pays.

**Privacy policy:** Apple Pay sends PayPal the billing address on the donor's card. The policy should mention Apple Pay before it is live. The owner approves that wording.

**To switch it off,** remove `PAYPAL_APPLE_PAY` and deploy. PayPal's buttons aren't affected.
