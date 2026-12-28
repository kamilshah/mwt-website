import type { Metadata } from 'next';
import Link from 'next/link';

// Without its own metadata this page inherits the home page's canonical, og:url and "index, follow" from the root
// layout (#203). It has no address of its own, so it has no canonical; Next.js adds the one "noindex" tag itself.
export const metadata: Metadata = {
  title: 'Page not found',
  description: 'The page you were looking for has moved or no longer exists.',
  alternates: { canonical: null },
  openGraph: null,
  robots: null,
};

export default function NotFound() {
  return (
    <main id="main" className="site-main">
      <div className="container">
        <h1>Page not found</h1>
        <p>
          The page you were looking for has moved or no longer exists. Try our <Link href="/donate/">funds</Link> or the{' '}
          <Link href="/">home page</Link>.
        </p>
      </div>
    </main>
  );
}
