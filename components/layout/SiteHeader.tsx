import Image from 'next/image';
import Link from 'next/link';
import { LOGO_PATH, logoSize } from '@/lib/site';

const NAV = [
  { href: '/about-us/', label: 'About us' },
  { href: '/our-projects/', label: 'Our projects' },
  { href: '/donate/', label: 'Donate' },
  { href: '/gift-aid-form/', label: 'Gift Aid' },
  { href: '/contact-us/', label: 'Contact us' },
];

export default function SiteHeader() {
  return (
    <header className="site-header">
      <div className="container site-header__inner">
        <Link href="/" className="site-header__brand">
          <Image
            src={LOGO_PATH}
            alt="Mercy Welfare Trust logo"
            {...logoSize(64)}
            priority
            className="site-header__logo"
          />
          <span className="site-header__name">Mercy Welfare Trust</span>
        </Link>
        <nav aria-label="Main">
          <ul className="site-nav">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href}>{item.label}</Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
