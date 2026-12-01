import Image from 'next/image';
import Link from 'next/link';
import { CHARITY_NUMBER, CONTACT_EMAIL, LOGO_PATH, SITE_URL, logoSize } from '@/lib/site';

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <Image
          src={LOGO_PATH}
          alt="Mercy Welfare Trust logo"
          {...logoSize(72)}
          className="site-footer__logo"
        />
        <div>
          <p>
            © {year} Mercy Welfare Trust. UK Registered Charity {CHARITY_NUMBER}
          </p>
          <p>
            <a href={SITE_URL}>mercywelfaretrust.com</a>
            {' · '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
          </p>
          <nav aria-label="Policies">
            <ul className="footer-links">
              <li>
                <Link href="/100-donation-policy/">100% Donation Policy</Link>
              </li>
              <li>
                <Link href="/gift-aid-form/">Gift Aid</Link>
              </li>
              <li>
                <Link href="/bank-transfer/">Bank transfer</Link>
              </li>
              <li>
                <Link href="/our-projects/">Our projects</Link>
              </li>
              <li>
                <Link href="/privacy-policy/">Privacy Policy</Link>
              </li>
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
