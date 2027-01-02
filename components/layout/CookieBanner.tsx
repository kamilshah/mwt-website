'use client';

// T-126 (#182, REQ-ANALYTICS-001): asks before any analytics cookie is set, and loads Google Analytics only after
// "Accept". Shows and loads nothing while analytics is switched off (content/analytics.json) or away from the live domain.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Choice } from '@/lib/analytics/choice';
import { donationStep, pageView, startAnalytics, stopAnalytics } from '@/lib/analytics/google';
import { type Status, choose, connectSteps, currentId, isSettingsOpen, status, subscribe } from '@/lib/analytics/store';

const NOW: Record<Choice, string> = {
  accepted: 'You have accepted analytics cookies.',
  declined: 'You have rejected analytics cookies.',
};

export default function CookieBanner() {
  // The static HTML has no banner (server snapshots); the browser adds it after hydration if it is needed.
  const current = useSyncExternalStore<Status>(subscribe, status, () => 'off');
  const reopened = useSyncExternalStore(subscribe, isSettingsOpen, () => false);
  const pathname = usePathname();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const id = currentId();
    if (!id) return;
    if (current === 'accepted') {
      startAnalytics(id);
      pageView();
      connectSteps(donationStep);
    } else {
      connectSteps(null);
      stopAnalytics(id);
    }
  }, [current, pathname]);

  // Opened from the footer: take the keyboard and screen reader there. The first time, the page isn't interrupted.
  useEffect(() => {
    if (reopened) heading.current?.focus();
  }, [reopened]);

  function onChoose(choice: Choice) {
    const id = currentId();
    const wasLoaded = choice === 'declined' && id !== null && stopAnalytics(id);
    choose(choice);
    // Google's tag can't be unloaded from a page, so after "Reject" the page starts again without it.
    if (wasLoaded) window.location.reload();
    else if (reopened) document.getElementById('cookie-settings')?.focus();
  }

  if (current === 'off' || (current !== 'ask' && !reopened)) return null;
  return (
    <section className="cookie-banner" aria-labelledby="cookie-banner-heading">
      <div className="container">
        <h2 id="cookie-banner-heading" ref={heading} tabIndex={-1}>
          Analytics cookies
        </h2>
        <p>
          With your permission, we use Google Analytics cookies to see how people use this website, so that we can improve
          it. They stay off unless you accept. See our <Link href="/privacy-policy/">Privacy Policy</Link>.
          {current === 'ask' ? null : ` ${NOW[current]}`}
        </p>
        <div className="button-row">
          <button type="button" className="button" onClick={() => onChoose('accepted')}>
            Accept analytics
          </button>
          <button type="button" className="button" onClick={() => onChoose('declined')}>
            Reject analytics
          </button>
        </div>
      </div>
    </section>
  );
}
