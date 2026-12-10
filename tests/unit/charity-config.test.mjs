// T-070: the charity's identity is tenant data (content/charity.json), loaded the way the Pages Functions load it
// (Node, relative imports), and no shared component hard-codes it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import charity from '../../content/charity.json' with { type: 'json' };
import funds from '../../content/funds.json' with { type: 'json' };
import * as site from '../../lib/site.ts';

const root = process.cwd();

describe('charity configuration (T-070)', () => {
  it('loads through lib/site.ts with the values the pages used before T-070', () => {
    assert.equal(site.SITE_NAME, charity.name);
    assert.equal(site.SITE_URL, charity.website.url);
    assert.equal(site.CONTACT_EMAIL, charity.contact.email);
    assert.equal(site.CHARITY_NUMBER, charity.registrations[0].number);
    assert.equal(site.LOGO_URL, `${charity.website.url}${charity.logo.path}`);
    assert.deepEqual(site.logoSize(56), { width: Math.round((charity.logo.width / charity.logo.height) * 56), height: 56 });
    assert.deepEqual(site.BANK_DETAILS, charity.bankTransfer);
    assert.deepEqual(site.DONATION_CATEGORY_SLUGS, charity.funds.donationCategorySlugs);
    assert.equal(site.LOCALE, charity.locale);
    assert.equal(site.OG_LOCALE, charity.locale.replace('-', '_'));
    assert.equal(site.OG_LOCALE, 'en_GB'); // what the Open Graph tags said before T-070
  });

  it('points at a logo file that exists', () => {
    assert.ok(existsSync(path.join(root, 'public', charity.logo.path)), charity.logo.path);
  });

  it('lists only funds that exist, so fund pages and footer links stay valid', () => {
    const slugs = new Set(funds.funds.map((f) => f.slug));
    for (const slug of charity.funds.donationCategorySlugs) assert.ok(slugs.has(slug), `${slug} is not in content/funds.json`);
  });

  it("keeps the charity's name, number, domain and tagline out of shared components", () => {
    const shared = [
      'app/layout.tsx', 'app/product/[slug]/page.tsx', 'lib/seo/metadata.ts', 'lib/site.ts', 'lib/tenant/config.ts',
      'components/donation/Checkout.tsx', 'components/seo/JsonLd.tsx',
      ...readdirSync(path.join(root, 'components/layout')).filter((f) => f.endsWith('.tsx') && !f.includes('.test')).map((f) => `components/layout/${f}`),
    ];
    const literals = [charity.name, charity.registrations[0].number, charity.website.displayDomain, charity.tagline];
    for (const file of shared) {
      const text = readFileSync(path.join(root, file), 'utf8');
      for (const literal of literals) assert.ok(!text.includes(literal), `${file} hard-codes "${literal}"`);
    }
  });

  it('gives emails the same colours as the design tokens in app/globals.css (T-085)', () => {
    assert.deepEqual(site.EMAIL_THEME, charity.emailTheme);
    const css = readFileSync(path.join(root, 'app/globals.css'), 'utf8');
    const token = (name) => new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`).exec(css)?.[1];
    const tokens = {
      primary: 'color-primary',
      accent: 'color-accent',
      text: 'color-text',
      mutedText: 'color-text-muted',
      surface: 'color-surface',
      surfaceTint: 'color-surface-tint',
      onPrimary: 'color-on-primary',
    };
    assert.deepEqual(Object.keys(tokens).sort(), Object.keys(charity.emailTheme).sort());
    for (const [key, name] of Object.entries(tokens)) assert.equal(charity.emailTheme[key], token(name), `emailTheme.${key} should equal --${name}`);
  });

  it('derives the Open Graph locale from the configured locale instead of hard-coding it', () => {
    const ogLocale = charity.locale.replace('-', '_');
    for (const file of ['app/layout.tsx', 'lib/seo/metadata.ts']) {
      const text = readFileSync(path.join(root, file), 'utf8');
      assert.ok(!text.includes(`'${ogLocale}'`) && !text.includes(`"${ogLocale}"`), `${file} hard-codes the Open Graph locale`);
      assert.match(text, /locale: OG_LOCALE/, `${file} should use OG_LOCALE`);
    }
  });
});
