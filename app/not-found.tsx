import Link from 'next/link';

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
