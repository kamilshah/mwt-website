# Trial site browser tests (T-116)

After every deployment to the trial site, *Deploy Trial Site* opens the site in a real browser and checks it, on a computer and a phone. The tests are in `tests/trial/`, and the job is `trial-tests` in `.github/workflows/deploy-test.yml`.

**They only read.** The job has no secrets. Any request that isn't a plain read, or that goes to another site, is stopped in the browser and fails the test (`tests/trial/trial-site.mjs`). Forms are left incomplete. PayPal's script and Cloudflare's check are replaced by empty stand-ins, so passing says nothing about whether PayPal or the check is set up.

**A failure stops promotion.** *Deploy Production* accepts only a successful *Deploy Trial Site* run, so a build that fails here can't go live. The trial site keeps showing it. Open the failed run to see which case failed, then fix it through a pull request. If the cause was a passing network fault, use "Re-run failed jobs".

**They test the new build.** The job waits up to three minutes for the trial address to show the build that was just deployed, and fails if it doesn't.

## What is covered
The numbers are those of the trial test case list.

| Cases | Checked by the tests | Still for a person |
|---|---|---|
| 1, 2, 4 | Every page opens; links, pictures and videos work; charity number, contact address and text alternatives | Wording, dates, and whether each photo is right and has consent |
| 3 | Each published guide shows the approved text in full; an unpublished guide isn't shown | Whether the approved text is right (scholar, CEO) |
| 5, 6, 7 | Funds, amounts, "To be confirmed", the Zakat filter and the dated nisab match `content/funds.json` | Whether those values are right (Treasurer) |
| 8 to 13 | Gift Aid estimator, Fidyah days, minimum gift, and the basket | Nothing |
| 14, 15, 16 | Missing details are listed, Gift Aid needs a UK address, and the checkout tick boxes start as they should | Nothing |
| 17 | Every old address in `tests/fixtures/legacy-urls.json` | Nothing |
| 18 | Automatic accessibility checks, 200% zoom, and checkout by keyboard | Screen reader use, and the rest of the site by keyboard |
| 19 | Nothing typed appears in an address | Whether the privacy policy matches what the site does |
| 20 | The "Test version" banner and the "not found" page | Nothing |

**Not covered:** cases 21 to 45. They send forms or make sandbox payments, and wait for the trial's test resources (#132, #201).

## Running them by hand
- `npm run test:trial` tests the deployed trial site.
- `npm run build`, then `npm run test:trial:rehearsal`, runs the same tests on a local build shown under the trial site's address. Use it before merging a change to the tests. It contacts nothing outside your computer.

The smoke test (`docs/TRIAL-SMOKE-TEST.md`) is separate and still run by hand: it checks the server's answers, which these tests don't.
