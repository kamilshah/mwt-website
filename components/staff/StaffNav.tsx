/* eslint-disable @next/next/no-html-link-for-pages -- a full page load lets the browser warn about unsaved changes, which next/link doesn't. */
// The staff area's two tools (T-128, T-129).
export default function StaffNav({ here }: { here: 'pages' | 'ads' }) {
  return (
    <nav aria-label="Staff tools" className="staff-nav">
      <a href="/staff/" aria-current={here === 'pages' ? 'page' : undefined}>
        Website pages
      </a>
      <a href="/staff/ads/" aria-current={here === 'ads' ? 'page' : undefined}>
        Google ads
      </a>
    </nav>
  );
}
