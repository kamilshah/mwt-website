import { SITE_DOMAIN, SITE_NAME, SITE_URL } from '@/lib/site';

/** Trial site only (NEXT_PUBLIC_SITE_ENV=test at build, specs/11 §5.2): says it is a test version. */
export const IS_TEST_SITE = process.env.NEXT_PUBLIC_SITE_ENV === 'test';

export default function TestSiteBanner() {
  if (!IS_TEST_SITE) return null;
  return (
    <aside className="test-site-banner" aria-label="Test site notice">
      <strong>Test version.</strong> This is a trial copy of the {SITE_NAME} website. Please don’t make real donations
      here. The live website is <a href={SITE_URL}>{SITE_DOMAIN}</a>.
    </aside>
  );
}
