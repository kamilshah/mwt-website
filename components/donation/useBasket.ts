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

/**
 * The basket the browser refused to save (some private windows, or storage is full); null when everything is saved.
 * It replaces whatever is still stored, so every page shows the donor's latest amounts until the tab is closed or reloaded.
 */
let unsaved: string | null = null;

/** The basket as text ('' when empty); the server snapshot is null, meaning "not read yet". */
function snapshot(): string {
  if (unsaved !== null) return unsaved;
  try {
    return store()?.getItem(BASKET_KEY) ?? '';
  } catch {
    return '';
  }
}

const isSaved = () => unsaved === null;

export function useBasket(knownSlugs: readonly string[]) {
  const key = knownSlugs.join(',');
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const saved = useSyncExternalStore(subscribe, isSaved, () => true);
  const lines = useMemo(
    () => (raw ? loadBasket({ getItem: () => raw, setItem: () => {} }, new Set(key.split(','))) : []),
    [raw, key],
  );

  const update = useCallback((next: BasketLine[]) => {
    unsaved = saveBasket(store(), next) ? null : JSON.stringify(next);
    window.dispatchEvent(new Event(BASKET_EVENT));
  }, []);

  return { lines, ready: raw !== null, saved, update };
}
