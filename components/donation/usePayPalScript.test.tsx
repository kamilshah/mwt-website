import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { CheckoutSettings } from '@/lib/donation/basket';
import * as pageLoad from '@/lib/donation/pageLoad';
import { PAYPAL_SDK_URL, SCRIPT_TIMEOUT_MS } from '@/lib/donation/paypalScript';
import Checkout from './Checkout';
import { useBasket } from './useBasket';

// T-105 (#197, REQ-PAY-001): PayPal's script loads only while online payment is on, and the donor is told when it can't.
// jsdom never fetches the script; the tests fire its load and error events.
const FUNDS = [{ slug: 'zakat', name: 'Zakat', path: '/product/zakat/' }];
const settings = (onlinePayment: boolean): CheckoutSettings => ({ suggestedAmountsGbp: null, minimumGiftGbp: null, onlinePayment });
const scripts = () => [...document.querySelectorAll<HTMLScriptElement>(`script[src^="${PAYPAL_SDK_URL}"]`)];
const FALLBACK = /We can’t reach PayPal at the moment/;

const fetchMock = vi.fn();
const answer = (status: number, body: unknown) => fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(pageLoad, 'loadedHere').mockReturnValue(true);
  vi.spyOn(pageLoad, 'reloadPage').mockImplementation(() => undefined);
  answer(200, { ok: true, clientId: 'client-SYNTHETIC' });
});

afterEach(() => {
  scripts().forEach((s) => s.remove());
  delete (window as { paypal?: unknown }).paypal;
  fetchMock.mockReset();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PayPal’s script on the basket page (T-105)', () => {
  it('while online payment is off: asks for nothing, loads nothing and never reloads the page', async () => {
    vi.mocked(pageLoad.loadedHere).mockReturnValue(false);
    const { unmount } = render(<Checkout funds={FUNDS} settings={settings(false)} />);
    await act(async () => undefined);
    unmount();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(scripts()).toHaveLength(0);
    expect(pageLoad.reloadPage).not.toHaveBeenCalled();
  });

  it('while it is on: loads PayPal’s script once, with the client ID the server gave', async () => {
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    await waitFor(() => expect(scripts()).toHaveLength(1));
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(['/api/donate/config']);
    const url = new URL(scripts()[0].src);
    expect(Object.fromEntries(url.searchParams)).toEqual({ 'client-id': 'client-SYNTHETIC', currency: 'GBP', intent: 'capture', components: 'buttons' });
    (window as { paypal?: unknown }).paypal = {};
    await act(async () => void scripts()[0].dispatchEvent(new Event('load')));
    expect(screen.queryByText(FALLBACK)).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue to payment' })).toBeInTheDocument();
  });

  it.each(['error', 'load without PayPal'])('script problem (%s): says so and offers bank transfer instead of the payment button', async (kind) => {
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    await waitFor(() => expect(scripts()).toHaveLength(1));
    await act(async () => void scripts()[0].dispatchEvent(new Event(kind === 'error' ? 'error' : 'load')));
    const message = await screen.findByText(FALLBACK);
    expect(message.closest('[role="status"]')).not.toBeNull();
    expect(message).toHaveTextContent('Nothing has been charged');
    expect(message.querySelector('a[href^="/bank-transfer"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Continue to payment' })).toBeNull();
  });

  it('a basket the browser refused to save is kept: no reload, and bank transfer is offered (T-109)', async () => {
    vi.mocked(pageLoad.loadedHere).mockReturnValue(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const basket = renderHook(() => useBasket(['zakat']));
    act(() => basket.result.current.update([{ slug: 'zakat', amountPence: 3000 }]));
    expect(basket.result.current.saved).toBe(false);
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    expect(await screen.findByText(FALLBACK)).toBeInTheDocument();
    expect(screen.getByLabelText('Amount for Zakat in pounds')).toHaveValue('30.00');
    expect(pageLoad.reloadPage).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    vi.mocked(Storage.prototype.setItem).mockRestore();
    act(() => basket.result.current.update([]));
  });

  it('gives up on a script that never answers', async () => {
    vi.useFakeTimers();
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
    expect(scripts()).toHaveLength(1);
    await act(async () => void (await vi.advanceTimersByTimeAsync(SCRIPT_TIMEOUT_MS)));
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
  });

  it('the time limit covers the client ID and the script together', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(new Response(JSON.stringify({ clientId: 'client-SYNTHETIC' }))), SCRIPT_TIMEOUT_MS - 1000)));
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    await act(async () => void (await vi.advanceTimersByTimeAsync(SCRIPT_TIMEOUT_MS - 1000)));
    expect(scripts()).toHaveLength(1);
    expect(screen.queryByText(FALLBACK)).toBeNull();
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    expect(screen.getByText(FALLBACK)).toBeInTheDocument();
  });

  it.each([
    ['refuses', () => answer(503, { ok: false })],
    ['gives no client ID', () => answer(200, { ok: true })],
    ['can’t be reached', () => fetchMock.mockRejectedValue(new TypeError('offline'))],
  ])('when the site’s own server %s: no PayPal request, and the same message', async (_, set) => {
    set();
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    expect(await screen.findByText(FALLBACK)).toBeInTheDocument();
    expect(scripts()).toHaveLength(0);
  });

  it('reached from another page: reloads itself first, so its own security policy applies', async () => {
    vi.mocked(pageLoad.loadedHere).mockReturnValue(false);
    render(<Checkout funds={FUNDS} settings={settings(true)} />);
    await act(async () => undefined);
    expect(pageLoad.reloadPage).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('leaving for another page: that page is loaded afresh, without PayPal', async () => {
    const path = vi.spyOn(pageLoad, 'currentPath').mockReturnValue('/donate/basket');
    const { unmount } = render(<Checkout funds={FUNDS} settings={settings(true)} />);
    path.mockReturnValue('/about-us');
    unmount();
    await act(async () => undefined);
    expect(pageLoad.reloadPage).toHaveBeenCalledTimes(1);
    expect(scripts()).toHaveLength(0);
  });
});
