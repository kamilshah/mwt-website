'use client';

import { useSyncExternalStore } from 'react';
import { SITE_DOMAIN, SITE_NAME, SITE_URL } from '@/lib/site';

/**
 * Says "Test version" on any `*.pages.dev` address: the trial site, PR previews, and the production project before
 * its domain is switched (specs/11 §5.2). Decided in the browser from the address, not at build time, so the build
 * tested on the trial site is the same build promoted to production (specs/09 §2). The live domain never shows it.
 */
export function isTestSiteHost(hostname: string): boolean {
  return hostname.toLowerCase().endsWith('.pages.dev');
}

const noSubscription = () => () => {};

export default function TestSiteBanner() {
  // The static HTML has no banner (server snapshot false); the browser adds it after hydration on a test address.
  const show = useSyncExternalStore(noSubscription, () => isTestSiteHost(window.location.hostname), () => false);
  if (!show) return null;
  return (
    <aside className="test-site-banner" aria-label="Test site notice">
      <strong>Test version.</strong> This is a trial copy of the {SITE_NAME} website. Please don’t make real donations
      here. The live website is <a href={SITE_URL}>{SITE_DOMAIN}</a>.
    </aside>
  );
}
