// T-136: where staff arrive after signing in. Cloudflare Access protects this address and /api/staff/*, and the server
// checks the sign-in again on every request.
import type { Metadata } from 'next';
import StaffHome from '@/components/staff/StaffHome';
import { pageMetadata } from '@/lib/seo/metadata';

export const metadata: Metadata = {
  ...pageMetadata({ title: 'Staff home', description: 'Where the charity’s staff find their website tools.', path: '/staff/' }),
  robots: { index: false, follow: false },
};

export default function StaffPage() {
  return <StaffHome />;
}
