import Image from 'next/image';
import Link from 'next/link';
import { PROJECT_FUNDS, fundPath } from '@/lib/content/catalog';
import { CHARITY_NUMBER, CONTACT_EMAIL, LOGO_PATH, SITE_URL, logoSize } from '@/lib/site';

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container site-footer__grid">
        <div className="site-footer__brand">
          <Image src={LOGO_PATH} alt="Mercy Welfare Trust logo" {...logoSize(72)} className="site-footer__logo" />
          <p className="site-footer__tagline">Serving the needy since 2011</p>
          <p>
            © {year} Mercy Welfare Trust. UK Registered Charity {CHARITY_NUMBER}
          </p>
          <p>
            <a href={SITE_URL}>mercywelfaretrust.com</a>
            {' · '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
        </div>

        <nav aria-label="Projects" className="site-footer__col">
          <h2 className="site-footer__heading">Projects</h2>
          <ul className="footer-links">
            {PROJECT_FUNDS.slice(0, 6).map((f) => (
              <li key={f.slug}>
                <Link href={fundPath(f.slug)}>{f.name}</Link>
              </li>
            ))}
            <li>
              <Link href="/our-projects/">Our projects</Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Giving" className="site-footer__col">
          <h2 className="site-footer__heading">Give</h2>
          <ul className="footer-links">
            <li>
              <Link href="/donate/">Donate</Link>
            </li>
            <li>
              <Link href="/bank-transfer/">Bank transfer</Link>
            </li>
            <li>
              <Link href="/gift-aid-form/">Gift Aid</Link>
            </li>
            <li>
              <Link href="/product/zakat/">Zakat</Link>
            </li>
            <li>
              <Link href="/product/sadaqah/">Sadaqah</Link>
            </li>
          </ul>
        </nav>

        <nav aria-label="Policies" className="site-footer__col">
          <h2 className="site-footer__heading">About</h2>
          <ul className="footer-links">
            <li>
              <Link href="/about-us/">About us</Link>
            </li>
            <li>
              <Link href="/contact-us/">Contact us</Link>
            </li>
            <li>
              <Link href="/100-donation-policy/">100% Donation Policy</Link>
            </li>
            <li>
              <Link href="/privacy-policy/">Privacy Policy</Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
