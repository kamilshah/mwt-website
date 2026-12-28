import Image from 'next/image';
import Link from 'next/link';
import BasketLink from '@/components/donation/BasketLink';
import SiteNav, { type NavItem } from '@/components/layout/SiteNav';
import { FUNDS, PROJECT_FUNDS, fundPath } from '@/lib/content/catalog';
import { publishedGuides } from '@/lib/content/guides';
import { CHARITY_LABEL, CHARITY_NUMBER, CONTACT_EMAIL, LOGO_ALT, LOGO_PATH, SITE_NAME, SITE_TAGLINE, logoSize } from '@/lib/site';

function navItems(): NavItem[] {
  const guides = publishedGuides();
  return [
    { href: '/about-us/', label: 'About us' },
    {
      label: 'Projects',
      links: PROJECT_FUNDS.map((f) => ({ href: fundPath(f.slug), label: f.name })),
      all: { href: '/our-projects/', label: 'All projects' },
    },
    ...(guides.length
      ? [{ label: 'Giving guides', links: guides.map((g) => ({ href: g.path, label: g.title })), all: { href: '/donate/', label: 'All funds' } }]
      : []),
    { href: '/gift-aid-form/', label: 'Gift Aid' },
    { href: '/contact-us/', label: 'Contact us' },
  ];
}

export default function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__bar">
        <div className="container site-header__bar-inner">
          <span>{CHARITY_LABEL} {CHARITY_NUMBER}</span>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </div>
      </div>
      <div className="container site-header__inner">
        <Link href="/" className="site-header__brand">
          <Image src={LOGO_PATH} alt={LOGO_ALT} {...logoSize(56)} priority className="site-header__logo" />
          <span className="site-header__name">
            {SITE_NAME}
            {SITE_TAGLINE ? <span className="site-header__tagline">{SITE_TAGLINE}</span> : null}
          </span>
        </Link>
        <SiteNav items={navItems()} donate={{ href: '/donate/', label: 'Donate' }} />
      </div>
      <BasketLink knownSlugs={FUNDS.map((f) => f.slug)} />
    </header>
  );
}
