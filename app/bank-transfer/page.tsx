import Link from 'next/link';
import JsonLd, { breadcrumbJsonLd } from '@/components/seo/JsonLd';
import { pageMetadata } from '@/lib/seo/metadata';
import { BANK_DETAILS, CONTACT_EMAIL } from '@/lib/site';
import PageBanner from '@/components/illustrations/PageBanner';
import { PAGE_ILLUSTRATIONS } from '@/lib/illustrations';

export const metadata = pageMetadata({
  title: 'Bank Transfer',
  description: 'Donate to Mercy Welfare Trust by UK bank transfer or monthly standing order, and add Gift Aid to make your gift go further.',
  path: '/bank-transfer',
});

export default function BankTransferPage() {
  return (
    <main id="main" className="site-main">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Home', path: '/' },
          { name: 'Donate', path: '/donate' },
          { name: 'Bank Transfer', path: '/bank-transfer' },
        ])}
      />
      <div className="container">
        <PageBanner title="Bank Transfer" illustration={PAGE_ILLUSTRATIONS['/bank-transfer/']} />
        <p>
          If you have a UK bank account, you may wish to donate by setting up a transfer or a monthly standing order to:
        </p>
        <dl className="bank-details">
          <div>
            <dt>Account name</dt>
            <dd>{BANK_DETAILS.accountName}</dd>
          </div>
          <div>
            <dt>Bank</dt>
            <dd>{BANK_DETAILS.bank}</dd>
          </div>
          <div>
            <dt>Sort code</dt>
            <dd>{BANK_DETAILS.sortCode}</dd>
          </div>
          <div>
            <dt>Account no</dt>
            <dd>{BANK_DETAILS.accountNumber}</dd>
          </div>
          <div>
            <dt>Reference</dt>
            <dd>Please enter your project you would like to donate to</dd>
          </div>
        </dl>
        <p>
          <strong>Contact us for a receipt:</strong> email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> or use our{' '}
          <Link href="/contact-us/">contact form</Link>. See all our <Link href="/our-projects/">projects</Link>.
        </p>

        <h2>Gift Aid</h2>
        <p>Gift Aid is a simple way to make your donation go even further — at no extra cost to you.</p>
        <p>
          When you donate and choose Gift Aid, we can reclaim an additional 25p for every £1 you give from the UK government.
          This means your generosity has a bigger impact, helping us support more people, fund vital projects, and extend our
          services to those who need them most.
        </p>
        <p>For example: A £20 donation becomes £25 with Gift Aid — instantly increasing the value of your support.</p>
        <p>
          <Link href="/gift-aid-form/">Fill in a Gift Aid declaration</Link>
        </p>
      </div>
    </main>
  );
}
