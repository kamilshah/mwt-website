import Link from 'next/link';
import Tbd from '@/components/Tbd';
import FundCatalog from '@/components/donation/FundCatalog';
import { FUNDS } from '@/lib/content/catalog';
import { publishedGuides } from '@/lib/content/guides';
import { pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';
import PageBanner from '@/components/illustrations/PageBanner';
import { PAGE_ILLUSTRATIONS } from '@/lib/illustrations';

export const metadata = pageMetadata({
  title: 'Donate',
  description: `Choose from Mercy Welfare Trust’s ${FUNDS.length} funds, including Zakat, Sadaqah, Fidyah, Lillah and the Ramadan 2027 appeal.`,
  path: '/donate',
});

export default function DonatePage() {
  const guides = publishedGuides();
  return (
    <main id="main" className="site-main">
      <div className="container">
        <PageBanner title="Donate" illustration={PAGE_ILLUSTRATIONS['/donate/']} />
        <p>
          100% of your donation goes to the cause you choose. Read our{' '}
          <Link href="/100-donation-policy/">100% Donation Policy</Link>.
        </p>
        <p className="note">
          Choose a fund to add it to <Link href="/donate/basket/">your basket</Link>. Online payment: <Tbd>coming soon</Tbd>. You can give now by{' '}
          <Link href="/bank-transfer/">bank transfer or standing order</Link>. For help with giving, email{' '}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
        {guides.length ? (
          <nav aria-label="Giving guides">
            <h2>Giving guides</h2>
            <ul>
              {guides.map((g) => (
                <li key={g.path}>
                  <Link href={g.path}>{g.title}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <FundCatalog funds={FUNDS} />
      </div>
    </main>
  );
}
