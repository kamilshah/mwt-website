import Link from 'next/link';
import { pageMetadata } from '@/lib/seo/metadata';
import { CHARITY_NUMBER, CONTACT_EMAIL } from '@/lib/site';

export const metadata = pageMetadata({
  title: '100% Donation Policy',
  description: 'Mercy Welfare Trust delivers 100% of your donation to the cause you choose, with no deductions.',
  path: '/100-donation-policy',
});

export default function DonationPolicyPage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <h1>100% Donation Policy</h1>
        <p>
          Mercy Welfare Trust (UK Registered Charity No. {CHARITY_NUMBER}) delivers 100% of your donation to the cause you
          choose, with no deductions.
        </p>
        <p>
          Our low administration costs are met from our general fund and from Gift Aid reclaimed from HMRC.
        </p>
        <p>If a campaign raises more than it needs, we reserve the right to use the excess where it is most needed.</p>
        <p>
          Questions? Email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
        <p>
          <Link href="/donate/">Donate</Link> · <Link href="/gift-aid-form/">Gift Aid</Link> · <Link href="/privacy-policy/">Privacy Policy</Link>
        </p>
      </div>
    </main>
  );
}
