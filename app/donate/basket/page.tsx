import Link from 'next/link';
import Checkout from '@/components/donation/Checkout';
import { FUNDS, fundPath } from '@/lib/content/catalog';
import { CHECKOUT_SETTINGS } from '@/lib/content/checkoutSettings';
import { pageMetadata } from '@/lib/seo/metadata';

// T-051 (REQ-PAY-001): the donation basket and checkout. Kept out of search results and the sitemap: it
// only shows what is in this browser's basket.
export const metadata = {
  ...pageMetadata({
    title: 'Your basket',
    description: 'Check the funds in your basket, add your details and Gift Aid, and give to Mercy Welfare Trust.',
    path: '/donate/basket',
  }),
  robots: { index: false, follow: true },
};

export default function CheckoutPage() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <nav aria-label="Breadcrumb">
          <Link href="/">Home</Link> › <Link href="/donate/">Donate</Link> › Your basket
        </nav>
        <h1>Your basket</h1>
        <Checkout funds={FUNDS.map((f) => ({ slug: f.slug, name: f.name, path: fundPath(f.slug), dailyRateGbp: f.dailyRateGbp }))} settings={CHECKOUT_SETTINGS} />
      </div>
    </main>
  );
}
