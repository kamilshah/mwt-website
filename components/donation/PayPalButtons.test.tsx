import { act, render } from '@testing-library/react';
import { resetReports } from '@/lib/telemetry/browser';
import PayPalButtons from './PayPalButtons';

// T-120: what the trial site is told about a payment in PayPal's window. PayPal's script is a stand-in.
const WORK_REF = 'DW-0123456789abcdef';
type Options = { createOrder: () => Promise<string>; onApprove: () => Promise<void>; onCancel: () => void; onError: (error?: unknown) => void };
let paypal: Options;
let sent: Record<string, unknown>[];

function show(host = 'mwt-website-test.pages.dev') {
  vi.stubGlobal('location', { hostname: host, origin: `https://${host}`, pathname: '/donate/basket/' });
  const seen = { onApprove: vi.fn(), onCancel: vi.fn(), onError: vi.fn() };
  return { seen, ...render(<PayPalButtons orderId="ORDER1" workRef={WORK_REF} {...seen} />) };
}

beforeEach(() => {
  resetReports();
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(null, { status: 204 }))));
  (window as { paypal?: unknown }).paypal = { Buttons: (o: Options) => ((paypal = o), { render: async () => undefined, close: async () => undefined }) };
});
afterEach(() => {
  delete (window as { paypal?: unknown }).paypal;
  vi.unstubAllGlobals();
});

describe('telemetry for PayPal’s window (T-120)', () => {
  const step = (event: string) => ({ event, page: '/donate/basket/', workRef: WORK_REF });

  it('reports the window opening, an error’s codes and a cancelled payment', async () => {
    const { seen } = show();
    expect(await paypal.createOrder()).toBe('ORDER1');
    act(() => paypal.onError(new Error('{"details":[{"issue":"PAYEE_ACCOUNT_RESTRICTED"}],"debug_id":"f1234567890ab"}')));
    act(() => paypal.onCancel());
    expect(sent).toEqual([step('paypal-opened'), { ...step('paypal-error'), code: 'PAYEE_ACCOUNT_RESTRICTED', debugId: 'f1234567890ab' }, step('paypal-cancelled')]);
    expect([seen.onError.mock.calls.length, seen.onCancel.mock.calls.length]).toEqual([1, 1]);
  });

  it('reports a fault after approval, though the donor is not told that nothing was charged', async () => {
    const { seen } = show();
    await act(() => paypal.onApprove());
    act(() => paypal.onError(new Error('Detected popup close')));
    expect(sent).toEqual([step('paypal-approved'), { ...step('paypal-error'), code: 'window-closed' }]);
    expect(seen.onError).not.toHaveBeenCalled();
  });

  it('reports nothing once the buttons are gone, or on the live domain', async () => {
    show().unmount();
    act(() => paypal.onError(new Error('destroyed')));
    show('mercywelfaretrust.com');
    await paypal.createOrder();
    act(() => paypal.onError(new Error('x')));
    expect(sent).toEqual([]);
  });
});
