import Image from 'next/image';
import Link from 'next/link';
import SiteNav, { type NavItem } from '@/components/layout/SiteNav';
import { PROJECT_FUNDS, fundPath } from '@/lib/content/catalog';
import { publishedGuides } from '@/lib/content/guides';
import { CHARITY_NUMBER, CONTACT_EMAIL, LOGO_PATH, logoSize } from '@/lib/site';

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
          <span>UK Registered Charity {CHARITY_NUMBER}</span>
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </div>
      </div>
      <div className="container site-header__inner">
        <Link href="/" className="site-header__brand">
          <Image src={LOGO_PATH} alt="Mercy Welfare Trust logo" {...logoSize(56)} priority className="site-header__logo" />
          <span className="site-header__name">
            Mercy Welfare Trust
            <span className="site-header__tagline">Serving the needy since 2011</span>
          </span>
        </Link>
        <SiteNav items={navItems()} donate={{ href: '/donate/', label: 'Donate' }} />
      </div>
    </header>
  );
}
