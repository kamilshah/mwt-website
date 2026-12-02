# Security policy

This repository holds the code for the Mercy Welfare Trust website (UK Registered Charity No. 1147907),
<https://mercywelfaretrust.com>. It is public. It holds no donor data, keys or passwords: those are kept in
GitHub and Cloudflare settings, never in the code.

## Reporting a problem

If you find a security problem in the website or this code, please tell us privately. Do not open a public
issue or pull request.

- Use GitHub's **Report a vulnerability** button on the repository's **Security** tab, or
- email info@mercywelfaretrust.com with "Security" in the subject.

Please include the page or file, what you found and how to reproduce it. Do not include anyone's personal
details. We will reply as soon as we can.

## Out of scope

- Do not test against the live donation, contact or Gift Aid forms with real people's details.
- No denial-of-service testing, automated scanning that sends large volumes of requests, or social engineering
  of the charity's trustees, staff or volunteers.

## For contributors

- Never commit keys, tokens, passwords, `.env` or `.dev.vars` files, donor details, UK street addresses or
  postcodes. `npm run privacy:scan` and the CI checks look for these.
- Pull requests from forks run the tests without any secrets. The AI review, preview deploy and spell check
  only run for branches in this repository (`tests/scripts/workflow-guardrails.test.mjs`).
- If a key is ever committed, treat it as leaked: revoke it and issue a new one. Deleting the commit is not
  enough.
