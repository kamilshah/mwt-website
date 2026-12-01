import Link from 'next/link';
import Tbd from '@/components/Tbd';
import FundCatalog from '@/components/donation/FundCatalog';
import { FUNDS } from '@/lib/content/catalog';
import { pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Donate',
  description: 'Choose from Mercy Welfare Trust’s 12 funds, including Zakat, Sadaqah, Fidya, Lillah and the Ramadan 2027 appeal.',
  path: '/donate',
});

export default function DonatePage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <h1>Donate</h1>
        <p>
          100% of your donation goes to the cause you choose. Read our{' '}
          <Link href="/100-donation-policy/">100% Donation Policy</Link>.
        </p>
        <p className="note">
          Online checkout: <Tbd>coming soon</Tbd>. For help with giving, email{' '}
          <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
        <FundCatalog funds={FUNDS} />
      </div>
    </main>
  );
}
