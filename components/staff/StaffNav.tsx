/* eslint-disable @next/next/no-html-link-for-pages -- a full page load lets the browser warn about unsaved changes, which next/link doesn't. */
// At the top of every staff page (T-136). Cloudflare Access answers the sign-out address on any site it protects: it ends
// the sign-in, then asks for a new one.
export default function StaffNav() {
  return (
    <nav aria-label="Staff" className="staff-nav">
      <a href="/staff/">Staff home</a>
      <a href="/cdn-cgi/access/logout" className="button button--ghost">
        Sign out
      </a>
    </nav>
  );
}
