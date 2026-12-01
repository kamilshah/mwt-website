import Link from 'next/link';
import Tbd from '@/components/Tbd';
import GiftAidEstimator from '@/components/calculators/GiftAidEstimator';
import GiftAidForm from '@/components/forms/GiftAidForm';
import { pageMetadata } from '@/lib/seo/metadata';
import { CONTACT_EMAIL } from '@/lib/site';
import PageBanner from '@/components/illustrations/PageBanner';
import { PAGE_ILLUSTRATIONS } from '@/lib/illustrations';

export const metadata = pageMetadata({
  title: 'Gift Aid',
  description: 'Gift Aid adds 25p to every £1 you give to Mercy Welfare Trust if you are a UK taxpayer. Estimate your Gift Aid.',
  path: '/gift-aid-form',
});

/** T-042: the online declaration form is switched on at build time and needs the Turnstile spam check. */
const FORM_ENABLED = process.env.NEXT_PUBLIC_GIFTAID_FORM_ENABLED === 'true' && Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY);

export default function GiftAidPage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <PageBanner title="Gift Aid" illustration={PAGE_ILLUSTRATIONS['/gift-aid-form/']} />
        <p>
          If you are a UK taxpayer, Gift Aid lets Mercy Welfare Trust reclaim an extra <strong>25p for every £1</strong> you
          donate from the Income Tax and/or Capital Gains Tax you have paid. For example, £20 becomes £25.
        </p>
        <GiftAidEstimator />

        <h2>How Gift Aid works</h2>
        <ul>
          <li>A declaration can cover donations made in the 4 years before it, and all future donations until you cancel it.</li>
          <li>
            If you pay less Income Tax and/or Capital Gains Tax than the Gift Aid claimed on all your donations in a tax year,
            it is your responsibility to pay the difference.
          </li>
          <li>
            Higher or additional rate taxpayers can claim further relief through their Self Assessment tax return or by asking
            HMRC to adjust their tax code.
          </li>
          <li>
            Tell us at <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> if you want to cancel your declaration, change
            your name or home address, or no longer pay enough tax.
          </li>
          <li>We keep Gift Aid records for 4 years from your last donation.</li>
        </ul>

        <h2>Make a Gift Aid declaration</h2>
        {FORM_ENABLED ? (
          <GiftAidForm />
        ) : (
          <p className="note">
            Online Gift Aid declaration form: <Tbd>coming soon</Tbd>. Please email{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> in the meantime.
          </p>
        )}
        <p>
          See our <Link href="/privacy-policy/">Privacy Policy</Link> for how Gift Aid information is handled.
        </p>
      </div>
    </main>
  );
}
