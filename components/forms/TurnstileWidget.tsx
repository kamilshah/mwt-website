'use client';

import { useEffect, useRef, useState } from 'react';

/** Cloudflare Turnstile site key (public), inlined at build time. Empty = Turnstile switched off. */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? '';
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type Turnstile = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

function loadScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  const existing = document.querySelector<HTMLScriptElement>(`script[src="${SCRIPT_SRC}"]`);
  return new Promise((resolve, reject) => {
    const script = existing ?? Object.assign(document.createElement('script'), { src: SCRIPT_SRC, async: true, defer: true });
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => reject(new Error('turnstile-load')));
    if (!existing) document.head.appendChild(script);
  });
}

/**
 * Renders the Turnstile check and reports its token (empty string when expired or reset). `action` names the
 * form; the server rejects a token made for a different form (T-045). If the check can't load or errors, it
 * says so and offers to try again, so a visitor is never left with nothing to complete.
 */
export default function TurnstileWidget({
  onToken,
  resetSignal,
  action,
}: {
  onToken: (token: string) => void;
  resetSignal: number;
  action: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !box.current) return;
    let cancelled = false;
    loadScript()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action,
          callback: (token: string) => {
            setFailed(false);
            onToken(token);
          },
          'expired-callback': () => onToken(''),
          'error-callback': () => {
            setFailed(true);
            onToken('');
          },
        });
      })
      .catch(() => {
        if (cancelled) return;
        setFailed(true);
        onToken('');
      });
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = undefined;
    };
  }, [onToken, action, attempt]);

  useEffect(() => {
    if (resetSignal > 0 && widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, [resetSignal]);

  if (!TURNSTILE_SITE_KEY) return null;
  // role="group" makes the label valid (aria-label is not allowed on a plain div; axe: aria-prohibited-attr).
  return (
    <>
      <div ref={box} className="field" role="group" aria-label="Verification check" />
      {failed ? (
        <div role="alert" className="note">
          <p>The verification check could not load. Check your connection, then try it again.</p>
          <button
            type="button"
            className="button button--ghost"
            onClick={() => {
              setFailed(false);
              setAttempt((n) => n + 1);
            }}
          >
            Try the check again
          </button>
        </div>
      ) : null}
    </>
  );
}
