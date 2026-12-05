import Image from 'next/image';
import Link from 'next/link';
import { PROJECT_FUNDS, fundPath, getFund } from '@/lib/content/catalog';
import {
  CHARITY_LABEL,
  CHARITY_NUMBER,
  CONTACT_EMAIL,
  DONATION_CATEGORY_SLUGS,
  LOGO_ALT,
  LOGO_PATH,
  SITE_DOMAIN,
  SITE_NAME,
  SITE_TAGLINE,
  SITE_URL,
  logoSize,
} from '@/lib/site';

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container site-footer__grid">
        <div className="site-footer__brand">
          <Image src={LOGO_PATH} alt={LOGO_ALT} {...logoSize(72)} className="site-footer__logo" />
          {SITE_TAGLINE ? <p className="site-footer__tagline">{SITE_TAGLINE}</p> : null}
          <p>
            © {year} {SITE_NAME}. {CHARITY_LABEL} {CHARITY_NUMBER}
          </p>
          <p>
            <a href={SITE_URL}>{SITE_DOMAIN}</a>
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
            {DONATION_CATEGORY_SLUGS.map((slug) => {
              const fund = getFund(slug);
              return fund ? (
                <li key={slug}>
                  <Link href={fundPath(slug)}>{fund.name}</Link>
                </li>
              ) : null;
            })}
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
