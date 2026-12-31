'use client';

import { useSyncExternalStore } from 'react';
import { type Status, openSettings, status, subscribe } from '@/lib/analytics/store';

/** T-125: reopens the cookie choice from any page. Not shown where there is nothing to choose. */
export default function CookieSettingsButton() {
  const current = useSyncExternalStore<Status>(subscribe, status, () => 'off');
  if (current === 'off') return null;
  return (
    <li>
      <button type="button" id="cookie-settings" className="footer-button" onClick={openSettings}>
        Cookie settings
      </button>
    </li>
  );
}
