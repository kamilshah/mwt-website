// Charity configuration (T-070, docs/TENANT-CONFIG.md): the identity and public details that make this site one
// charity's website, kept as data (content/charity.json) instead of in components. checkCharityConfig reports
// every problem with its path; loadCharityConfig throws on any, so a bad edit fails the build.
// Relative imports only: functions and Node tests load this through lib/site.ts (specs/01).
// Field names follow the charity platform's site settings (lib/cms/settings.ts) where they overlap, so the
// configuration can move to the platform later (T-060).
// cspell:words subtags
import { Checker, join, type Issue, type Result } from '../cms/check.ts';

export type CharityConfig = {
  readonly name: string;
  readonly tagline?: string;
  /**
   * The site's language: a language code with an optional region, e.g. "en", "en-GB" or "cy-GB". This is a
   * subset of BCP 47: script and variant subtags ("zh-Hant-TW") and numeric regions ("es-419") aren't supported.
   */
  readonly locale: string;
  /** How the charity states its registration, e.g. { label: "UK Registered Charity", number: "…" }. */
  readonly registrations: readonly { readonly label: string; readonly number: string }[];
  readonly website: {
    /** Canonical origin: https, no path and no trailing slash. */
    readonly url: string;
    /** The domain as shown to people, e.g. in the footer: the url's host name, optionally without "www.". */
    readonly displayDomain: string;
    /** Page title pattern; %s is the page title. */
    readonly titleTemplate: string;
    readonly defaultDescription: string;
  };
  readonly contact: { readonly email: string };
  readonly logo: { readonly path: string; readonly width: number; readonly height: number; readonly alt: string };
  /** Present only if the charity publishes bank details for transfers and standing orders. */
  readonly bankTransfer?: { readonly accountName: string; readonly bank: string; readonly sortCode: string; readonly accountNumber: string };
  readonly funds: {
    /** Funds listed as ways to give rather than as projects, by slug. Each must name a fund in content/funds.json:
     * checkFundReferences enforces this when the fund catalogue loads, so the build stops on a wrong slug. */
    readonly donationCategorySlugs: readonly string[];
  };
  /**
   * Colours of the charity's emails (T-085), as six-digit hex values. Optional here; lib/site.ts requires it
   * because this website sends email. Email clients don't support CSS variables, so the values are repeated
   * from the design tokens (a test keeps them equal to app/globals.css).
   */
  readonly emailTheme?: EmailTheme;
};

export const EMAIL_THEME_KEYS = ['primary', 'accent', 'text', 'mutedText', 'surface', 'surfaceTint', 'onPrimary'] as const;
export type EmailTheme = { readonly [K in (typeof EMAIL_THEME_KEYS)[number]]: string };

/** Language code (2-3 lower-case letters) with an optional region (2 upper-case letters). */
const LOCALE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const ORIGIN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const EMAIL = /^[^\s@<>]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const REG_NUMBER = /^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/;
const LOGO_PATH = /^\/images\/[a-z0-9][a-z0-9-]*\.(png|jpe?g|webp|svg)$/;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX_COLOUR = /^#[0-9a-f]{6}$/;

const positiveInt = (c: Checker, v: unknown, path: string) => {
  if (!Number.isInteger(v) || (v as number) <= 0) c.add(path, 'must be a whole number above 0');
};
const pattern = (c: Checker, v: unknown, path: string, re: RegExp, message: string) => {
  if (typeof v !== 'string' || !re.test(v)) c.add(path, message);
};

/** Checks a charity configuration. Returns it, or every problem found. */
export function checkCharityConfig(input: unknown): Result<CharityConfig> {
  const c = new Checker();
  const s = c.object(input, '', ['name', 'locale', 'registrations', 'website', 'contact', 'logo', 'funds'], ['_source', 'tagline', 'bankTransfer', 'emailTheme']);
  if (!s) return c.result(input);

  c.text(s.name, 'name', 2, 80);
  if (s.tagline !== undefined) c.text(s.tagline, 'tagline', 2, 120);
  pattern(c, s.locale, 'locale', LOCALE, 'must be a language code with an optional region, such as en or en-GB');
  c.list(s.registrations, 'registrations', 0, 3).forEach((value, i) => {
    const path = join('registrations', i);
    const r = c.object(value, path, ['label', 'number']);
    if (!r) return;
    c.text(r.label, join(path, 'label'), 2, 80);
    pattern(c, r.number, join(path, 'number'), REG_NUMBER, 'must be 1 to 20 letters, digits, spaces or hyphens');
  });

  const w = c.object(s.website, 'website', ['url', 'displayDomain', 'titleTemplate', 'defaultDescription']);
  if (w) {
    pattern(c, w.url, 'website.url', ORIGIN, 'must be an https origin with no path or trailing slash');
    pattern(c, w.displayDomain, 'website.displayDomain', DOMAIN, 'must be a domain such as example.org');
    if (typeof w.url === 'string' && ORIGIN.test(w.url) && typeof w.displayDomain === 'string' && DOMAIN.test(w.displayDomain)) {
      const host = w.url.slice('https://'.length);
      if (w.displayDomain !== host && `www.${w.displayDomain}` !== host) {
        c.add('website.displayDomain', `must be the website's host name (${host})${host.startsWith('www.') ? ' or the same without www.' : ''}`);
      }
    }
    if (c.text(w.titleTemplate, 'website.titleTemplate', 2, 70) && w.titleTemplate.split('%s').length !== 2) {
      c.add('website.titleTemplate', 'must contain %s exactly once, where the page title goes');
    }
    c.text(w.defaultDescription, 'website.defaultDescription', 50, 160);
  }

  const contact = c.object(s.contact, 'contact', ['email']);
  if (contact) pattern(c, contact.email, 'contact.email', EMAIL, 'must be an email address');

  const logo = c.object(s.logo, 'logo', ['path', 'width', 'height', 'alt']);
  if (logo) {
    pattern(c, logo.path, 'logo.path', LOGO_PATH, 'must be a file under /images/ (png, jpg, webp or svg)');
    positiveInt(c, logo.width, 'logo.width');
    positiveInt(c, logo.height, 'logo.height');
    c.text(logo.alt, 'logo.alt', 5, 150);
  }

  if (s.bankTransfer !== undefined) {
    const b = c.object(s.bankTransfer, 'bankTransfer', ['accountName', 'bank', 'sortCode', 'accountNumber']);
    if (b) {
      c.text(b.accountName, 'bankTransfer.accountName', 2, 80);
      c.text(b.bank, 'bankTransfer.bank', 2, 80);
      pattern(c, b.sortCode, 'bankTransfer.sortCode', /^\d{2}-\d{2}-\d{2}$/, 'must be a UK sort code such as 00-00-00');
      pattern(c, b.accountNumber, 'bankTransfer.accountNumber', /^\d{8}$/, 'must be an 8-digit UK account number');
    }
  }

  const funds = c.object(s.funds, 'funds', ['donationCategorySlugs']);
  if (funds) {
    const slugs = c.list(funds.donationCategorySlugs, 'funds.donationCategorySlugs', 0, 20);
    slugs.forEach((slug, i) => pattern(c, slug, join('funds.donationCategorySlugs', i), SLUG, 'must be a fund slug'));
    if (new Set(slugs).size !== slugs.length) c.add('funds.donationCategorySlugs', 'must not repeat a fund');
  }

  if (s.emailTheme !== undefined) {
    const t = c.object(s.emailTheme, 'emailTheme', [...EMAIL_THEME_KEYS]);
    if (t) for (const key of EMAIL_THEME_KEYS) pattern(c, t[key], join('emailTheme', key), HEX_COLOUR, 'must be a six-digit lower-case hex colour such as #14532d');
  }
  return c.result(input);
}

/**
 * Problems with the configuration's references to funds: each donation-category slug must name a fund that exists.
 * Kept separate from checkCharityConfig because the fund list is other data (content/funds.json).
 */
export function checkFundReferences(config: Pick<CharityConfig, 'funds'>, fundSlugs: readonly string[]): Issue[] {
  const known = new Set(fundSlugs);
  return config.funds.donationCategorySlugs.flatMap((slug, i) =>
    known.has(slug) ? [] : [{ path: join('funds.donationCategorySlugs', i), message: `"${slug}" is not a fund in content/funds.json` }],
  );
}

/**
 * The checked configuration; throws with every problem listed, so the build stops on a bad value.
 * It doesn't check that fund slugs exist: lib/site.ts calls this, and the Pages Functions and Node tests load
 * lib/site.ts, so checking funds here would tie the identity to the fund catalogue and bundle fund data into the
 * functions. The fund catalogue (lib/content/catalog.ts) runs checkFundReferences when it loads instead, which
 * stops the build in the same way (docs/TENANT-CONFIG.md §3).
 */
export function loadCharityConfig(input: unknown): CharityConfig {
  const result = checkCharityConfig(input);
  if (result.ok) return result.value;
  throw new Error(`Invalid charity configuration (content/charity.json):\n${result.issues.map((i) => `  ${i.path || '(root)'}: ${i.message}`).join('\n')}`);
}
