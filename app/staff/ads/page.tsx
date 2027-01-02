// T-129: the staff ads page's screens. Cloudflare Access protects this address and /api/staff/*, and the server checks the
// sign-in again on every request; this page holds no ads of its own. Google sends an approver back here after they sign in.
import type { Metadata } from 'next';
import AdsMaker from '@/components/staff/AdsMaker';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = {
  ...pageMetadata({ title: 'Google ads', description: 'Where the charity’s staff write Google ads, and approvers upload them.', path: '/staff/ads/' }),
  robots: { index: false, follow: false },
};

export default function StaffAdsPage() {
  return (
    <main id="main" className="site-main">
      <div className="container staff">
        <AdsMaker />
      </div>
    </main>
  );
}
