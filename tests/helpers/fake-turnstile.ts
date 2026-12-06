import { waitFor } from '@testing-library/react';

/**
 * Stand-in for Cloudflare's Turnstile script in component tests (T-045, T-076).
 *
 * The real widget hands its token over asynchronously: the form loads the script, renders the widget and only
 * later gets the callback. A fixed sleep before submitting raced that chain and failed on busy CI runners (#123),
 * so tests wait for the token itself with `tokenIssued()`.
 */
export function installFakeTurnstile({ token = true }: { token?: boolean } = {}) {
  let issued = false;
  window.turnstile = {
    render: (_el, opts) => {
      if (token)
        setTimeout(() => {
          (opts.callback as (t: string) => void)('token-abc');
          issued = true;
        }, 0);
      return 'w1';
    },
    reset: vi.fn(),
    remove: vi.fn(),
  };
  /** Resolves once the form has received the token (state updates flushed by `waitFor`). */
  const tokenIssued = () => waitFor(() => expect(issued).toBe(true));
  return { tokenIssued };
}
