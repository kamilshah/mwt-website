// T-125 (#182): the only code that talks to Google Analytics. Nothing here runs until the visitor accepts
// (lib/analytics/store.ts). What may be sent is fixed: the page's path, campaign tags from a short list, the site a
// visitor came from, and three donation steps with no details. Never a form value, amount, fund or reference.
import { CHOICE_DAYS } from './choice.ts';

/** The steps of the donation journey (specs/08 §6.1). None carries a parameter. */
export type DonationStep = 'basket_add' | 'checkout_review' | 'donation_paid';

export const MEASUREMENT_ID = /^G-[A-Z0-9]{6,14}$/;
const TAG = 'https://www.googletagmanager.com/gtag/js';
const CAMPAIGN_TAGS = ['utm_source', 'utm_medium', 'utm_campaign'];
/** No "@", so an email address in a link can't get through; and no long run of digits, so neither can a phone number. */
const SAFE_TAG = /^(?!.*\d{7})[A-Za-z0-9_. -]{1,60}$/;

type Gtag = (...args: unknown[]) => void;
type AnalyticsWindow = Window & { dataLayer?: unknown[] } & Record<`ga-disable-${string}`, boolean | undefined>;

let running: { id: string; gtag: Gtag; last: string } | null = null;

export const isRunning = () => running !== null;

/** The address as Analytics may see it: the path, and nothing from the query but safe campaign tags. */
export function cleanAddress(href: string): string {
  const url = new URL(href);
  const tags = CAMPAIGN_TAGS.flatMap((name) => {
    const value = url.searchParams.get(name);
    return value && SAFE_TAG.test(value) ? [`${name}=${encodeURIComponent(value)}`] : [];
  });
  return `${url.origin}${url.pathname}${tags.length ? `?${tags.join('&')}` : ''}`;
}

/** Only which site the visitor came from: the rest of another site's address is none of our business. */
export function cleanReferrer(referrer: string): string {
  try {
    return `${new URL(referrer).origin}/`;
  } catch {
    return '';
  }
}

/** Loads Google's tag. Call only after the visitor has accepted. */
export function startAnalytics(id: string): void {
  if (running || !MEASUREMENT_ID.test(id)) return;
  const w = window as unknown as AnalyticsWindow;
  w[`ga-disable-${id}`] = false;
  const layer = (w.dataLayer ??= []);
  // Google's tag reads the "arguments" object itself, not an array.
  const gtag: Gtag = function () {
    // eslint-disable-next-line prefer-rest-params
    layer.push(arguments);
  };
  gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
  gtag('js', new Date());
  gtag('config', id, {
    send_page_view: false,
    page_location: cleanAddress(window.location.href),
    page_referrer: cleanReferrer(document.referrer),
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    // The cookies end no later than the choice does, and a new visit doesn't extend them.
    cookie_expires: CHOICE_DAYS * 86_400,
    cookie_update: false,
  });
  running = { id, gtag, last: '' };
  const script = document.createElement('script');
  script.async = true;
  script.src = `${TAG}?id=${id}`;
  document.head.append(script);
}

/** One page view for each page, however often the page asks. */
export function pageView(): void {
  if (!running) return;
  const page_location = cleanAddress(window.location.href);
  if (page_location === running.last) return;
  const page_referrer = running.last || cleanReferrer(document.referrer);
  running.last = page_location;
  // "set" as well, so that anything Google's tag sends by itself uses the same cleaned address.
  running.gtag('set', { page_location, page_referrer });
  running.gtag('event', 'page_view', { page_location, page_referrer });
}

/** Never throws: measuring must not get in the donor's way. Does nothing unless the visitor has accepted. */
export function donationStep(step: DonationStep): void {
  running?.gtag('event', step);
}

/** Stops sending at once and removes Google's cookies. Returns whether Google's tag had been loaded on this page. */
export function stopAnalytics(id: string): boolean {
  (window as unknown as AnalyticsWindow)[`ga-disable-${id}`] = true;
  const { hostname } = window.location;
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0].trim();
    if (!/^_ga(_|$)/.test(name)) continue;
    for (const domain of ['', `; domain=${hostname}`, `; domain=.${hostname}`]) document.cookie = `${name}=; path=/; max-age=0${domain}`;
  }
  const loaded = running !== null;
  running = null;
  return loaded;
}
