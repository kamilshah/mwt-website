// T-126 (#182): whether analytics is available here, and what the visitor has chosen. The banner, the footer button and
// the loader all read this, so they can't disagree.
import settings from '@/content/analytics.json';
import { SITE_DOMAIN } from '@/lib/site';
import { type Choice, CHOICE_KEY, type DonationStep, MEASUREMENT_ID, readChoice, writeChoice } from './choice';

/** off: no analytics on this address, so nothing is asked. ask: no choice yet. */
export type Status = 'off' | 'ask' | Choice;

type Settings = { enabled: boolean; measurementId: string | null };

/** The measurement ID if analytics may be offered at this address, otherwise null. Never on a trial or preview address. */
export function analyticsId({ enabled, measurementId }: Settings, hostname: string): string | null {
  if (enabled !== true || typeof measurementId !== 'string' || !MEASUREMENT_ID.test(measurementId)) return null;
  return hostname.toLowerCase() === SITE_DOMAIN ? measurementId : null;
}

/** The website editors' own screens (T-128) are never measured. */
export const isStaffPage = (path: string) => /^\/staff(\/|$)/.test(path);

/** Decided from the address at run time: the build tested on the trial site is the one promoted (specs/09 §2). */
export const currentId = () =>
  isStaffPage(window.location.pathname) ? null : analyticsId(settings as Settings, window.location.hostname);

const CHANGED = 'mwt-analytics-changed';
/** The choice on this page when the browser refuses to save it. It is asked for again on the next page load. */
let unsaved: Choice | null = null;
let settingsOpen = false;

export function status(): Status {
  if (!currentId()) return 'off';
  let text: string | null = null;
  try {
    text = window.localStorage.getItem(CHOICE_KEY);
  } catch {
    // Storage is blocked.
  }
  return unsaved ?? readChoice(text, Date.now()) ?? 'ask';
}

export const isSettingsOpen = () => settingsOpen;

const changed = () => window.dispatchEvent(new Event(CHANGED));

export function openSettings(): void {
  settingsOpen = true;
  changed();
}

export function choose(choice: Choice): void {
  try {
    window.localStorage.setItem(CHOICE_KEY, writeChoice(choice, Date.now()));
    unsaved = null;
  } catch {
    unsaved = choice;
    try {
      // An older choice must not come back on the next page.
      window.localStorage.removeItem(CHOICE_KEY);
    } catch {
      // Storage is blocked, so nothing was saved.
    }
  }
  settingsOpen = false;
  changed();
}

/** Also hears a choice made in another tab. */
export function subscribe(onChange: () => void): () => void {
  window.addEventListener('storage', onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(CHANGED, onChange);
  };
}

let send: ((step: DonationStep) => void) | null = null;
let waiting: DonationStep[] = [];

/**
 * A step of the donation journey. Never throws: measuring must not get in the donor's way. Google's code is loaded
 * separately, so a step from a visitor who has already accepted waits for it; otherwise it is dropped, and never kept.
 */
export function recordStep(step: DonationStep): void {
  if (send) send(step);
  else if (status() === 'accepted') waiting.push(step);
}

/** Where steps go once Analytics is running on this page, or null when it stops. */
export function connectSteps(to: typeof send): void {
  send = to;
  if (to) waiting.forEach(to);
  waiting = [];
}
