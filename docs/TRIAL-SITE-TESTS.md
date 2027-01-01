# Trial site browser tests (T-116)

After every deployment to the trial site, *Deploy Trial Site* opens the site in a real browser and checks it, on a computer and a phone. The tests are in `tests/trial/`, and the job is `trial-tests` in `.github/workflows/deploy-test.yml`.

**They only read.** The job has no secrets. Any request that isn't a plain read, or that goes to another site, is stopped in the browser and fails the test, and so is any WebSocket (`tests/trial/trial-site.mjs`). A redirect to another site also fails the test, but the browser has already followed it by then. A fault report from the page (`docs/TELEMETRY.md`) is answered inside the browser and never reaches the site. Forms are left incomplete. The answer on whether PayPal is available and Cloudflare's check are replaced by stand-ins, so passing says nothing about whether PayPal or the check is set up.

**A failure stops promotion.** *Deploy Production* accepts only a successful *Deploy Trial Site* run, so a build that fails here can't go live. The trial site keeps showing it. Open the failed run to see which case failed, then fix it through a pull request. A check that fails and then passes on its automatic retry still fails the run, so that something sent only now and then is never missed. If the cause was a passing network fault, use "Re-run failed jobs".

**They test the new build.** The job waits up to three minutes for the trial address to show the build that was just deployed, and fails if it doesn't.

## What is covered
The case numbers are this suite's own, and each test's name gives its number. The UAT column gives the rows of the checklist in `specs/10-test-plan.md` §6 that they help with.

| Cases | UAT | Checked by the tests | Still for a person |
|---|---|---|---|
| 1, 2, 4 | U-01, U-02, U-04 | Every page opens; links within the site, pictures and videos work; charity number, contact address and text alternatives | Links to other sites, wording, dates, and whether each photo is right and has consent |
| 3 | U-03 | Each published guide shows the approved text in full; an unpublished guide isn't shown | Whether the approved text is right (scholar, CEO) |
| 5, 6, 7 | U-05, U-06 | Funds, amounts, "To be confirmed", the Zakat filter and the dated nisab match `content/funds.json` | Whether those values are right (Treasurer) |
| 8 to 13 | U-06, U-07 | Gift Aid estimator, Fidyah days, minimum gift, and the basket | Nothing |
| 14, 15, 16 | U-08, U-09, U-12, U-13 | Missing details are listed, Gift Aid needs a UK address, and the checkout tick boxes start as they should | Nothing |
| 17 | U-17 | Every old address in `tests/fixtures/legacy-urls.json` | Nothing |
| 18 | U-16 | Automatic accessibility checks, 200% zoom, and checkout by keyboard | Screen reader use, and the rest of the site by keyboard |
| 19 | U-14 | Nothing typed appears in an address | Whether the privacy policy matches what the site does |
| 20 | None | The "Test version" banner and the "not found" page | Nothing |

**Not covered:** sending a form or making a sandbox payment (the rest of U-08 to U-13, and `specs/10-test-plan.md` §6.1). Those checks wait for the trial's test resources (#132, #201).

## Running them by hand
- `npm run test:trial` tests the deployed trial site.
- `npm run build`, then `npm run test:trial:rehearsal`, runs the same tests on a local build shown under the trial site's address. Use it before merging a change to the tests. It contacts nothing outside your computer.

A plain build has the Gift Aid form and the spam check switched off, and the tests allow for that. To rehearse with both on, as on the trial site, build with `NEXT_PUBLIC_GIFTAID_FORM_ENABLED=true` and `NEXT_PUBLIC_TURNSTILE_SITE_KEY` set to one of Cloudflare's public test keys. Rehearse both ways when you change the form tests.

The smoke test (`docs/TRIAL-SMOKE-TEST.md`) is separate and still run by hand: it checks the server's answers, which these tests don't.
