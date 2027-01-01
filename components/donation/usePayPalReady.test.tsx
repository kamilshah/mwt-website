import { act, render, renderHook, screen } from '@testing-library/react';
import type { CheckoutSettings } from '@/lib/donation/basket';
import Checkout from './Checkout';
import { usePayPalReady } from './usePayPalReady';

// T-105 (#197, REQ-PAY-001), T-133: the page asks its own server whether PayPal is available, only while online payment is on,
// and the donor is told when it isn't. PayPal's script is never added to the page.
const FUNDS = [{ slug: 'zakat', name: 'Zakat', path: '/product/zakat/' }];
const settings = (onlinePayment: boolean): CheckoutSettings => ({ suggestedAmountsGbp: null, minimumGiftGbp: null, onlinePayment });
const FALLBACK = /We can’t reach PayPal at the moment/;
const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockResolvedValue(new Response('{"ok":true}'));
});
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

async function open(onlinePayment: boolean) {
  render(<Checkout funds={FUNDS} settings={settings(onlinePayment)} />);
  await act(async () => undefined);
  expect(document.querySelector('script[src*="paypal"]')).toBeNull();
}

describe('whether PayPal is available (T-105, T-133)', () => {
  it('while online payment is off: asks for nothing', async () => {
    await open(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('while it is on and set up: offers payment', async () => {
    await open(true);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/donate/config']);
    expect(screen.queryByText(FALLBACK)).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue to payment' })).toBeInTheDocument();
  });

  it.each([
    ['not set up', () => fetchMock.mockResolvedValue(new Response('{}', { status: 503 }))],
    ['no answer', () => fetchMock.mockRejectedValue(new TypeError('offline'))],
  ])('%s: says so and offers bank transfer instead of the payment button', async (_, arrange) => {
    arrange();
    await open(true);
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
    expect(screen.getByText(FALLBACK).querySelector('a')).toHaveAttribute('href', expect.stringContaining('/bank-transfer'));
    expect(screen.queryByRole('button', { name: 'Continue to payment' })).toBeNull();
  });

  it('leaving the page stops the question', () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    const { unmount } = renderHook(() => usePayPalReady(true));
    const { signal } = fetchMock.mock.calls[0][1] as { signal: AbortSignal };
    unmount();
    expect(signal.aborted).toBe(true);
  });
});
