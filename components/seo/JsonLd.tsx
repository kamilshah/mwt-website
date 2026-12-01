import { canonicalUrl } from '@/lib/seo/metadata';
import { CHARITY_NUMBER, CONTACT_EMAIL, LOGO_URL, SITE_NAME, SITE_URL } from '@/lib/site';

/** Serialises JSON-LD safely for a <script> tag: every "<" is replaced with the JSON escape backslash-u003c. */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

/** NGO/Organization structured data: charity no., url, email and logo only. No address of any kind. */
export function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'NGO',
    name: SITE_NAME,
    url: SITE_URL,
    email: CONTACT_EMAIL,
    logo: LOGO_URL,
    identifier: {
      '@type': 'PropertyValue',
      propertyID: 'UK Registered Charity Number',
      value: CHARITY_NUMBER,
    },
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: canonicalUrl(item.path),
    })),
  };
}

export default function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }} />;
}
