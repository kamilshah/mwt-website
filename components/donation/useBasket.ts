'use client';

// The basket in this browser (fund slugs and amounts only), kept in step across tabs and components.
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { BASKET_EVENT, BASKET_KEY, type BasketLine, loadBasket, saveBasket } from '@/lib/donation/basket';

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener(BASKET_EVENT, onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener(BASKET_EVENT, onChange);
  };
}

/** The basket saved in this browser, as text ('' when there is none or it can't be read). */
function storedText(): string {
  try {
    return store()?.getItem(BASKET_KEY) ?? '';
  } catch {
    return '';
  }
}

/**
 * The basket the browser refused to save (some private windows, or storage is full); null when everything is saved.
 * It stands in for the stored basket it was meant to replace (`over`), so every page shows the donor's latest
 * amounts until the tab is closed or reloaded. Once another tab saves a different basket, that one is the basket.
 */
let unsaved: { text: string; over: string } | null = null;

/** The basket as text ('' when empty); the server snapshot is null, meaning "not read yet". */
function snapshot(): string {
  const stored = storedText();
  // Checked on every read, not only on a storage event, which is missed while no page part uses the basket.
  if (unsaved && unsaved.over !== stored) unsaved = null;
  return unsaved ? unsaved.text : stored;
}

function isSaved(): boolean {
  snapshot();
  return unsaved === null;
}

export function useBasket(knownSlugs: readonly string[]) {
  const key = knownSlugs.join(',');
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const saved = useSyncExternalStore(subscribe, isSaved, () => true);
  const lines = useMemo(
    () => (raw ? loadBasket({ getItem: () => raw, setItem: () => {} }, new Set(key.split(','))) : []),
    [raw, key],
  );

  const update = useCallback((next: BasketLine[]) => {
    unsaved = saveBasket(store(), next) ? null : { text: JSON.stringify(next), over: storedText() };
    window.dispatchEvent(new Event(BASKET_EVENT));
  }, []);

  return { lines, ready: raw !== null, saved, update };
}
