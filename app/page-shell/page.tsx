// The empty layout a page-maker page is placed into (T-128, lib/staff/publicPage.ts). On its own it says nothing.
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/seo/metadata';
import { SHELL } from '@/lib/staff/shell';

export const metadata: Metadata = {
  ...pageMetadata(SHELL),
  robots: { index: false, follow: false },
};

export default function PageShell() {
  // The server replaces this element's contents. React leaves them alone when the page loads.
  return (
    <main id="main" className="site-main">
      <div suppressHydrationWarning dangerouslySetInnerHTML={{ __html: '' }} id="page-maker-slot" />
    </main>
  );
}
