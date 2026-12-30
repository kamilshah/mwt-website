# Trial site smoke test (T-071)

`npm run smoke:trial` checks the deployed trial site, not a local build. Run it after a trial deployment and before asking anyone to review the site.

```
npm run smoke:trial -- --host mwt-website-test.pages.dev --commit <commit ID>
```

Take the full 40-character commit ID from the *Deploy Trial Site* run you are testing. The site doesn't show its own commit, so the report records the one you give.

## What it checks
- The home, About, Donate, Contact and Privacy Policy pages and two fund pages load, have content, name their address on the live domain as canonical, and are kept out of search.
- The home page's scripts and styles load.
- An unknown address gives a 404.
- `robots.txt` and `sitemap.xml` name the live domain.
- `/api/health` answers, and says which forms are set up. A form that isn't set up is reported, not failed.
- The contact and Gift Aid endpoints refuse a request from another site and an empty form.

## What it never does
- It runs only against the trial host above. Any other host, including production and previews, is refused before anything is contacted. There is no default host.
- It sends no verification token, name, email address or other form value, so both forms refuse it before anything is saved or emailed.
- It doesn't deploy, change a setting, follow a redirect or make a payment.

## Reading the result
It prints a table and ends with exit code 0 (every check passed), 1 (a check failed) or 2 (it refused to start). Each failure says what was expected. To record a run, paste the report into the issue. It holds no secrets or visitor data.

When the custom test address in #206 is set up, add it to `TRIAL_HOST` in `scripts/trial-smoke-test.mjs` through a pull request. That address also needs its own `noindex` rule in `public/_headers`, because the current rule covers `*.pages.dev` only. The "[TEST]" subjects and the Gift Aid form's test-address limit (T-113) follow `isTestHost` in `lib/contact/environment.ts`, which must learn the new address too.
