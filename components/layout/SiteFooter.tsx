import { CHARITY_NUMBER, CONTACT_EMAIL, SITE_URL } from '@/lib/site';

export default function SiteFooter() {
  const year = new Date().getFullYear();
  return (
    <footer className="site-footer">
      <div className="container">
        <p>
          © {year} Mercy Welfare Trust. UK Registered Charity {CHARITY_NUMBER}
        </p>
        <p>
          <a href={SITE_URL}>mercywelfaretrust.com</a>
          {' · '}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </p>
      </div>
    </footer>
  );
}
