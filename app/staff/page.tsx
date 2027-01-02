// T-128: the page maker's screens. Cloudflare Access protects this address and /api/staff/*, and the server
// checks the sign-in again on every request; this page holds no content of its own.
import type { Metadata } from 'next';
import PageMaker from '@/components/staff/PageMaker';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = {
  ...pageMetadata({ title: 'Website pages', description: 'Where the charity’s website editors make and publish ordinary pages.', path: '/staff/' }),
  robots: { index: false, follow: false },
};

export default function StaffPage() {
  return (
    <main id="main" className="site-main">
      <div className="container staff">
        <PageMaker />
      </div>
    </main>
  );
}
