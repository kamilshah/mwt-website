'use client';

// The basket in this browser (fund slugs and amounts only), kept in step across tabs and components.
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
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

/** Used only when the browser refuses storage (some private windows): the basket lasts until the page closes. */
let memory = '';

/** The stored text ('' when empty); the server snapshot is null, meaning "not read yet". */
function snapshot(): string {
  try {
    return store()?.getItem(BASKET_KEY) ?? memory;
  } catch {
    return memory;
  }
}

export function useBasket(knownSlugs: readonly string[]) {
  const key = knownSlugs.join(',');
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const [saved, setSaved] = useState(true);
  const lines = useMemo(
    () => (raw ? loadBasket({ getItem: () => raw, setItem: () => {} }, new Set(key.split(','))) : []),
    [raw, key],
  );

  const update = useCallback((next: BasketLine[]) => {
    const ok = saveBasket(store(), next);
    memory = ok ? '' : JSON.stringify(next);
    setSaved(ok);
    window.dispatchEvent(new Event(BASKET_EVENT));
  }, []);

  return { lines, ready: raw !== null, saved, update };
}
