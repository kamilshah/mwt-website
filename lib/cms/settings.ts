// Ported from the charity platform's Website Module (W-1) so this site's CMS stays compatible with it (T-061).
// Site settings schema (CMS, specs/06 §9): a charity's identity, navigation,
// footer, interface labels and search defaults. Every value is tenant data; the platform supplies none of them.
// Colours (the theme) and domains are separate records.
import { Checker, join, type Result } from './check.ts';

export type Link = { readonly label: string; readonly href: string };
export type NavGroup = { readonly label: string; readonly children: readonly Link[] };
export type NavItem = Link | NavGroup;
export type Registration = { readonly regulator: string; readonly number: string };

export type SiteSettings = {
  readonly name: string;
  readonly tagline?: string;
  /** BCP 47 language tag of the site's content, e.g. "en-GB" or "cy-GB". */
  readonly locale: string;
  /** Charity registrations as the charity states them; the regulator is free text, the number is checked loosely. */
  readonly registrations: readonly Registration[];
  readonly contactEmail?: string;
  readonly logo?: { readonly mediaId: string; readonly alt: string };
  readonly navigation: readonly NavItem[];
  readonly footer: { readonly groups: readonly { readonly heading: string; readonly links: readonly Link[] }[]; readonly legal: readonly string[] };
  /** Interface text in the site's language: navigation landmark name, small-screen menu button, skip link. */
  readonly labels: { readonly mainNav: string; readonly menu: string; readonly skipToContent: string };
  readonly seo: { readonly titleTemplate: string; readonly defaultDescription: string };
};

const LOCALE = /^[a-z]{2,3}(-[A-Z]{2})?$/;
const REG_NUMBER = /^[A-Za-z0-9][A-Za-z0-9 -]{0,19}$/;
const EMAIL = /^[^\s@<>]{1,64}@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/** Checks site settings from the CMS or an import. Returns the settings, or every problem found. */
export function checkSiteSettings(input: unknown): Result<SiteSettings> {
  const c = new Checker();
  const s = c.object(input, '', ['name', 'locale', 'registrations', 'navigation', 'footer', 'labels', 'seo'], ['tagline', 'contactEmail', 'logo']);
  if (!s) return c.result(input);

  c.text(s.name, 'name', 2, 80);
  if (s.tagline !== undefined) c.text(s.tagline, 'tagline', 2, 120);
  if (typeof s.locale !== 'string' || !LOCALE.test(s.locale)) c.add('locale', 'must be a language tag such as en-GB');
  c.list(s.registrations, 'registrations', 0, 3).forEach((value, i) => {
    const path = join('registrations', i);
    const r = c.object(value, path, ['regulator', 'number']);
    if (!r) return;
    c.text(r.regulator, join(path, 'regulator'), 2, 80);
    if (typeof r.number !== 'string' || !REG_NUMBER.test(r.number)) c.add(join(path, 'number'), 'must be 1 to 20 letters, digits, spaces or hyphens');
  });
  if (s.contactEmail !== undefined && (typeof s.contactEmail !== 'string' || !EMAIL.test(s.contactEmail))) c.add('contactEmail', 'must be an email address');
  if (s.logo !== undefined) {
    const logo = c.object(s.logo, 'logo', ['mediaId', 'alt']);
    if (logo) {
      c.ref(logo.mediaId, 'logo.mediaId');
      c.text(logo.alt, 'logo.alt', 5, 150);
    }
  }

  c.list(s.navigation, 'navigation', 1, 8).forEach((value, i) => {
    const path = join('navigation', i);
    if (value && typeof value === 'object' && 'children' in value) {
      const g = c.object(value, path, ['label', 'children']);
      if (!g) return;
      c.text(g.label, join(path, 'label'), 1, 40);
      c.list(g.children, join(path, 'children'), 1, 12).forEach((child, j) => c.link(child, join(join(path, 'children'), j)));
    } else c.link(value, path);
  });

  const footer = c.object(s.footer, 'footer', ['groups', 'legal']);
  if (footer) {
    c.list(footer.groups, 'footer.groups', 0, 4).forEach((value, i) => {
      const path = join('footer.groups', i);
      const g = c.object(value, path, ['heading', 'links']);
      if (!g) return;
      c.text(g.heading, join(path, 'heading'), 1, 40);
      c.list(g.links, join(path, 'links'), 1, 10).forEach((l, j) => c.link(l, join(join(path, 'links'), j)));
    });
    c.list(footer.legal, 'footer.legal', 0, 6).forEach((line, i) => c.text(line, join('footer.legal', i), 2, 200));
  }

  const labels = c.object(s.labels, 'labels', ['mainNav', 'menu', 'skipToContent']);
  if (labels) for (const key of ['mainNav', 'menu', 'skipToContent']) c.text(labels[key], join('labels', key), 1, 40);

  const seo = c.object(s.seo, 'seo', ['titleTemplate', 'defaultDescription']);
  if (seo) {
    if (c.text(seo.titleTemplate, 'seo.titleTemplate', 2, 70) && seo.titleTemplate.split('%s').length !== 2) {
      c.add('seo.titleTemplate', 'must contain %s exactly once, where the page title goes');
    }
    c.text(seo.defaultDescription, 'seo.defaultDescription', 50, 160);
  }
  return c.result(input);
}
