# CMS setup: decisions and Cloudflare steps

**Status: the CMS described below (T-063 to T-067) is paused (owner decision Q-8, 5 December 2026; [charity-platform gap assessment §7.1](https://github.com/kamilshah/charity-platform/blob/main/docs/architecture/PLATFORM-GAP-ASSESSMENT.md)).** **Don't create the R2 bucket, D1 databases or Cloudflare Access application below.** The separate CMS infrastructure for MWT (T-063 to T-067) is paused. Except for ordinary pages made in the new page maker once it is switched on, MWT keeps editing through pull requests, with AI drafts and human approval (`specs/11`, Q-8 note below the task list). This page is kept as history and for the platform's Website Module.

**Update, 1 January 2027:** a smaller page maker (T-128) is decided (`specs/constitution.md` §5). It uses Claude, not Gemini, and a website editor may publish an ordinary page made in it without a second person or the CEO's approval of that page. Protected content, such as religious guidance, keeps its reviewer. Nothing on the rest of this page applies to it: its setup is in `docs/PAGE-MAKER-SETUP.md`.

The decisions below were made earlier the same day. Q-8 supersedes the approval of the Cloudflare resources; the AI provider, licence and roles decisions still stand for the paused CMS. For the page maker, the 1 January 2027 update above replaces the AI provider and who publishes ordinary pages.

## 1. Decisions (owner, 2026-12-05)

| Question | Decision | Notes |
|---|---|---|
| Cloudflare resources | **Approved:** R2 for published snapshots, D1 for drafts and revisions, Cloudflare Access for editor sign-in | All within the free allowances for this site's size [verify against current Cloudflare pricing when creating] |
| AI provider | **Gemini**, behind one adapter that matches the charity platform's AI gateway | MWT pays the usage. AI writes drafts only, and never publishes or touches protected pages |
| Licence | **Apache-2.0 is proposed** to MWT, so the platform can reuse this site's code | **Not added yet:** MWT must agree first. The repository has no `LICENSE` file until then |
| Roles | **The CEO publishes and also approves protected religious guidance** | The CEO's account holds both roles, `publisher` and `faith-reviewer`, so a separate reviewer can be added later without code changes |

**Consequence of the roles decision:** AI-assisted revisions need an approver who neither requested the AI text nor last edited it. With the CEO as the only approver, **the CEO should not request AI drafts**: an editor requests them and the CEO approves them. Adding a second publisher later removes this limit.

## 2. Separate test and production resources

Content written on the test site must never appear on the live site, so each resource comes in two copies.

| Resource | Test (and PR previews) | Production | Binding name in the Pages project |
|---|---|---|---|
| R2 bucket | `mwt-cms-test` | `mwt-cms-production` | `CMS_SNAPSHOTS` |
| D1 database | `mwt-cms-test` | `mwt-cms-production` | `CMS_DB` |
| AI key (secret) | Its own key | Its own key | `CMS_AI_KEY` |

The names are proposals; tell the developer if you choose others. Bindings are set per Pages project and environment:
- `mwt-website-preview` and `mwt-website-test` get the test resources;
- `mwt-website` (production) gets the production ones.

## 3. Steps (Cloudflare dashboard, MWT's account)

1. **R2:** go to **R2 Object Storage**, then **Create bucket**. Create both buckets. Snapshots hold only published, public page content and no personal data, so the default location is acceptable.
2. **D1:** go to **Storage & Databases**, then **D1**, then **Create database**. Create both databases, with a Western Europe location hint. Tables are created later by migrations in the T-064 pull request; don't create any by hand.
3. **Bindings:** in each Pages project, open **Settings**, then **Bindings**. Add the R2 bucket as `CMS_SNAPSHOTS` and the D1 database as `CMS_DB`, using the right copy for each project (§2).
4. **Cloudflare Access** (Zero Trust):
   - **Sign-in method:** add Google as a login method for MWT's Google Workspace accounts.
   - **Application:** create a self-hosted application covering the editor address, `/cms/` on the test and production hostnames (the address is a proposal, built in T-065).
   - **Policy:** allow only named editor accounts.
   - **Previews:** for `*.pages.dev` previews, use the Pages project's "Enable access policy" setting.

   Access is free for a small team [verify the current user limit].
5. **AI key:**
   - create a Gemini API key in a Google project billed to MWT, separate from the key the repository's CI tooling uses, so each can be revoked on its own;
   - add it as an **encrypted** variable `CMS_AI_KEY` in each Pages project;
   - set a monthly budget alert on that Google project [verify the available spending controls];
   - check that the plan used doesn't let the provider use prompts to improve its models, because drafts may contain unpublished text [verify against the Gemini API terms for the chosen tier].
6. **Tell the developer** which names were used. Never paste keys into a pull request, issue or chat.

## 4. What the developer does next

- **T-062:** rendering components. These need none of the resources above.
- **T-063:** the page-serving function, once R2 is bound.
- **T-064:** the D1 migrations and editor API, once D1 and Access are set up.
- **T-067:** AI assist, once `CMS_AI_KEY` is set.
- **Licence:** added only after MWT confirms Apache-2.0.
