'use client';

import { useSyncExternalStore } from 'react';
import { isTestSiteHost } from './TestSiteBanner';

const noSubscription = () => () => {};

/**
 * The footer's way into the staff pages (T-136). Only on test addresses until the staff pages are set up on the live site,
 * where it would lead visitors nowhere. A plain link, because the sign-in page is at another address.
 */
export default function StaffSignIn() {
  const show = useSyncExternalStore(noSubscription, () => isTestSiteHost(window.location.hostname), () => false);
  if (!show) return null;
  return (
    <li>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- next/link would also fetch the sign-in page early. */}
      <a href="/staff/" rel="nofollow">
        Staff sign in
      </a>
    </li>
  );
}
