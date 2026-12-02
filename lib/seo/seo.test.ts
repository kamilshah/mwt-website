import robots from '@/app/robots';
import sitemap from '@/app/sitemap';
import { organizationJsonLd, serializeJsonLd } from '@/components/seo/JsonLd';
import { FUNDS } from '@/lib/content/catalog';
import { listPages } from '@/lib/content/pages';
import { STATIC_ROUTES } from '@/lib/seo/routes';
import { canonicalUrl, pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';

describe('SEO', () => {
  it('builds canonical URLs on https://mercywelfaretrust.com with a trailing slash', () => {
    expect(canonicalUrl('/')).toBe('https://mercywelfaretrust.com/');
    expect(canonicalUrl('/donate')).toBe('https://mercywelfaretrust.com/donate/');
    expect(canonicalUrl('/product/fidya/')).toBe('https://mercywelfaretrust.com/product/fidya/');
  });

  it('gives each route an explicit canonical and Open Graph data with the local logo', () => {
    const m = pageMetadata({ title: 'Gift Aid', description: 'd', path: '/gift-aid-form' });
    expect(m.alternates?.canonical).toBe('https://mercywelfaretrust.com/gift-aid-form/');
    const og = m.openGraph as { url: string; images: { url: string }[] };
    expect(og.url).toBe('https://mercywelfaretrust.com/gift-aid-form/');
    expect(og.images[0].url).toBe('/images/mwt-logo.png');
  });

  it('lists every public route and every fund page in the sitemap', () => {
    const urls = sitemap().map((e) => e.url);
    expect(urls).toContain('https://mercywelfaretrust.com/');
    expect(urls).toContain('https://mercywelfaretrust.com/donate/');
    for (const f of FUNDS) expect(urls).toContain(`https://mercywelfaretrust.com/product/${f.slug}/`);
    expect(urls).toHaveLength(STATIC_ROUTES.length + FUNDS.length + listPages().length);
    expect(urls).toContain('https://mercywelfaretrust.com/bank-transfer/');
    expect(urls).toContain('https://mercywelfaretrust.com/our-projects/');
    for (const p of listPages()) expect(urls).toContain(`https://mercywelfaretrust.com/${p.slug}/`);
    for (const u of urls) expect(u).toMatch(/^https:\/\/mercywelfaretrust\.com\/(.*\/)?$/);
  });

  it('allows crawling and points robots.txt at the sitemap', () => {
    const r = robots();
    expect(r.rules).toEqual({ userAgent: '*', allow: '/' });
    expect(r.sitemap).toBe('https://mercywelfaretrust.com/sitemap.xml');
  });

  it('describes the NGO with charity no., url, email and logo, and no address', () => {
    const org = organizationJsonLd();
    expect(org).toMatchObject({
      '@type': 'NGO',
      url: 'https://mercywelfaretrust.com',
      email: CONTACT_EMAIL,
      logo: 'https://mercywelfaretrust.com/images/mwt-logo.png',
      identifier: { value: '1147907' },
    });
    expect(JSON.stringify(org)).not.toMatch(/address|postalCode|streetAddress|telephone/i);
  });

  it('escapes "<" as \\u003c in JSON-LD', () => {
    const out = serializeJsonLd({ name: '</script><b>' });
    expect(out).not.toContain('<');
    expect(out).toContain('\\u003c/script>');
  });
});
