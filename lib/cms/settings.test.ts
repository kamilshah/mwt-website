// cspell:words ffynnon
// W-1 acceptance: site settings are tenant data for any charity, checked strictly (specs/06 §9, T-061).
import { describe, expect, it } from 'vitest';
import { ffynnonSettings, riversideSettings } from './fixtures.test-data.ts';
import { checkSiteSettings } from './index.ts';

const paths = (input: unknown) => {
  const r = checkSiteSettings(input);
  return r.ok ? [] : r.issues.map((i) => i.path);
};

describe('checkSiteSettings', () => {
  it('accepts two differently shaped charities', () => {
    expect(checkSiteSettings(riversideSettings)).toEqual({ ok: true, value: riversideSettings });
    expect(checkSiteSettings(ffynnonSettings).ok).toBe(true);
  });

  it('refuses non-objects and reports every missing field', () => {
    expect(paths(null)).toEqual(['']);
    expect(paths([])).toEqual(['']);
    expect(paths({})).toEqual(['name', 'locale', 'registrations', 'navigation', 'footer', 'labels', 'seo']);
  });

  it('refuses unknown fields, including a charity id: the tenant comes from the server, never the content', () => {
    expect(paths({ ...riversideSettings, charityId: 'other' })).toEqual(['charityId']);
    expect(paths({ ...riversideSettings, theme: {} })).toEqual(['theme']);
  });

  it('refuses unsafe links, HTML and malformed values', () => {
    const bad = {
      ...riversideSettings,
      name: '<b>Trust</b>',
      locale: 'english',
      contactEmail: 'not-an-email',
      registrations: [{ regulator: 'X', number: '12;drop' }],
      navigation: [{ label: 'Bad', href: 'javascript:alert(1)' }, { label: 'Group', children: [] }, { label: 'Proto', href: '//evil.example' }],
      logo: { mediaId: '../etc', alt: 'Logo' },
      labels: { mainNav: '', menu: 'Menu', skipToContent: ' Skip' },
    };
    expect(paths(bad)).toEqual([
      'name', 'locale', 'registrations[0].regulator', 'registrations[0].number', 'contactEmail', 'logo.mediaId', 'logo.alt',
      'navigation[0].href', 'navigation[1].children', 'navigation[2].href', 'labels.mainNav', 'labels.skipToContent',
    ]);
  });

  it('enforces list limits and the title template', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ label: `Item ${i}`, href: `/p${i}/` }));
    expect(paths({ ...riversideSettings, navigation: many })).toEqual(['navigation']);
    expect(paths({ ...riversideSettings, navigation: [] })).toEqual(['navigation']);
    expect(paths({ ...riversideSettings, seo: { ...riversideSettings.seo, titleTemplate: 'No placeholder' } })).toEqual(['seo.titleTemplate']);
    expect(paths({ ...riversideSettings, seo: { ...riversideSettings.seo, titleTemplate: '%s %s' } })).toEqual(['seo.titleTemplate']);
    expect(paths({ ...riversideSettings, seo: { ...riversideSettings.seo, defaultDescription: 'Too short' } })).toEqual(['seo.defaultDescription']);
    expect(paths({ ...riversideSettings, footer: { groups: [{ heading: 'H', links: [] }], legal: ['x'] } })).toEqual(['footer.groups[0].links', 'footer.legal[0]']);
    expect(paths({ ...riversideSettings, footer: 'none', labels: null, seo: 1 })).toEqual(['footer', 'labels', 'seo']);
  });

  it('refuses control characters', () => {
    expect(paths({ ...riversideSettings, tagline: 'Line\u0007bell' })).toEqual(['tagline']);
    expect(paths({ ...riversideSettings, footer: { groups: [], legal: ['Tab\tand\nnewline are fine'] } })).toEqual([]);
  });
});
