import { act, render, screen } from '@testing-library/react';
import { paypalScriptUrl } from '@/lib/donation/paypalScript';
import { resetReports } from '@/lib/telemetry/browser';
import ApplePayButton from './ApplePayButton';

// T-133 (REQ-PAY-001): Apple Pay through PayPal. Apple's sheet and PayPal's script are stand-ins.
const WORK_REF = 'DW-0123456789abcdef';
type Sheet = {
  version: number;
  request: Record<string, unknown>;
  did: unknown[];
  onvalidatemerchant: (e: { validationURL: string }) => Promise<void>;
  onpaymentauthorized: (e: { payment: { token: unknown; billingContact?: unknown } }) => Promise<void>;
  oncancel: () => void;
};
let sheets: Sheet[];
let canPay: boolean;
let sent: Record<string, unknown>[];
const paypal = { config: vi.fn(), validateMerchant: vi.fn(), confirmOrder: vi.fn() };
const CONFIG = { isEligible: true, countryCode: 'GB', merchantCapabilities: ['supports3DS'], supportedNetworks: ['visa'] };
const PAYMENT = { payment: { token: { opaque: 1 }, billingContact: { opaque: 2 } } };

class FakeSession {
  static STATUS_SUCCESS = 0;
  static STATUS_FAILURE = 1;
  static canMakePayments = () => canPay;
  did: unknown[] = [];
  constructor(public version: number, public request: Record<string, unknown>) {
    sheets.push(this as unknown as Sheet);
  }
  begin = () => this.did.push('begin');
  abort = () => this.did.push('abort');
  completeMerchantValidation = (s: unknown) => this.did.push(['validated', s]);
  completePayment = (s: number) => this.did.push(['payment', s]);
}

async function show() {
  const seen = { onApprove: vi.fn(), onCancel: vi.fn(), onError: vi.fn() };
  const view = render(<ApplePayButton orderId="ORDER1" totalPence={4084} workRef={WORK_REF} {...seen} />);
  await act(async () => undefined);
  return { seen, ...view };
}
const button = () => screen.queryByRole('button', { name: 'Donate with Apple Pay' });
const press = () => act(() => button()!.click());
const calls = (seen: Record<string, ReturnType<typeof vi.fn>>) => ['onApprove', 'onCancel', 'onError'].map((k) => seen[k].mock.calls.length);

beforeEach(() => {
  resetReports();
  sheets = [];
  sent = [];
  canPay = true;
  paypal.config.mockReset().mockResolvedValue(CONFIG);
  paypal.validateMerchant.mockReset().mockResolvedValue({ merchantSession: 'SESSION' });
  paypal.confirmOrder.mockReset().mockResolvedValue({ approveApplePayPayment: { status: 'APPROVED' } });
  vi.stubGlobal('ApplePaySession', FakeSession);
  vi.stubGlobal('paypal', { Applepay: () => paypal });
  vi.stubGlobal('location', { hostname: 'mwt-website-test.pages.dev', origin: 'https://mwt-website-test.pages.dev', pathname: '/donate/basket/' });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => (sent.push(JSON.parse(String(init.body))), new Response(null, { status: 204 }))));
});
afterEach(() => vi.unstubAllGlobals());

describe('Apple Pay (T-133)', () => {
  it.each([
    ['the browser has no Apple Pay', () => vi.stubGlobal('ApplePaySession', undefined)],
    ['the device can’t use it', () => (canPay = false)],
    ['PayPal’s script came without it', () => vi.stubGlobal('paypal', {})],
    ['PayPal says the account can’t use it', () => paypal.config.mockResolvedValue({ ...CONFIG, isEligible: false })],
    ['PayPal’s check fails', () => paypal.config.mockRejectedValue(new Error('x'))],
  ])('no button when %s', async (_, set) => {
    set();
    const { seen } = await show();
    expect(button()).toBeNull();
    expect(calls(seen)).toEqual([0, 0, 0]);
  });

  it('asks Apple for the server’s total, and has PayPal approve the order the server made', async () => {
    const { seen } = await show();
    press();
    const [sheet] = sheets;
    expect(sheet.request).toMatchObject({ countryCode: 'GB', currencyCode: 'GBP', supportedNetworks: ['visa'], requiredBillingContactFields: ['postalAddress'], total: { amount: '40.84', type: 'final' } });
    await act(() => sheet.onvalidatemerchant({ validationURL: 'https://apple.example/v' }));
    expect(paypal.validateMerchant.mock.calls[0][0].validationUrl).toBe('https://apple.example/v');
    await act(() => sheet.onpaymentauthorized(PAYMENT));
    expect(paypal.confirmOrder).toHaveBeenCalledWith({ orderId: 'ORDER1', token: { opaque: 1 }, billingContact: { opaque: 2 } });
    expect(sheet.did).toEqual(['begin', ['validated', 'SESSION'], ['payment', 0]]);
    expect(calls(seen)).toEqual([1, 0, 0]);
    expect(sent.map((r) => r.event)).toEqual(['paypal-opened', 'paypal-approved']);
    expect(JSON.stringify(sent)).not.toContain('opaque');
  });

  it.each([
    ['is refused', () => paypal.confirmOrder.mockRejectedValue(new Error('{"issue":"ITEM_CATEGORY_NOT_SUPPORTED_BY_PAYMENT_SOURCE"}')), 'ITEM_CATEGORY_NOT_SUPPORTED_BY_PAYMENT_SOURCE'],
    ['isn’t approved', () => paypal.confirmOrder.mockResolvedValue({ approveApplePayPayment: { status: 'PAYER_ACTION_REQUIRED' } }), 'Error'],
  ])('a payment that %s is a failure, never an approval, and can be tried again', async (_, set, code) => {
    set();
    const { seen } = await show();
    press();
    await act(() => sheets[0].onpaymentauthorized(PAYMENT));
    expect(sheets[0].did).toEqual(['begin', ['payment', 1]]);
    expect(calls(seen)).toEqual([0, 0, 1]);
    expect(sent.at(-1)).toMatchObject({ event: 'paypal-error', code });
    press();
    expect(sheets).toHaveLength(2);
  });

  it('closes the sheet when PayPal can’t vouch for the site', async () => {
    paypal.validateMerchant.mockRejectedValue(new Error('x'));
    const { seen } = await show();
    press();
    await act(() => sheets[0].onvalidatemerchant({ validationURL: 'https://apple.example/v' }));
    expect(sheets[0].did).toEqual(['begin', 'abort']);
    expect(calls(seen)).toEqual([0, 0, 1]);
  });

  it('a late approval after the donor cancelled, or left the page, never goes on to take the payment', async () => {
    for (const end of ['cancel', 'leave']) {
      let answer: (v: unknown) => void = () => undefined;
      paypal.confirmOrder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const { seen, unmount } = await show();
      press();
      press(); // a second press opens no second sheet
      const sheet = sheets.at(-1)!;
      const authorised = sheet.onpaymentauthorized(PAYMENT);
      if (end === 'cancel') act(() => sheet.oncancel());
      else unmount();
      answer({ approveApplePayPayment: { status: 'APPROVED' } });
      await act(() => authorised);
      expect(calls(seen)).toEqual([0, end === 'cancel' ? 1 : 0, 0]);
      unmount();
    }
    expect(sheets).toHaveLength(2);
  });

  it('asks PayPal’s script for Apple Pay only when told to', () => {
    expect(new URL(paypalScriptUrl('id', 'GBP')).searchParams.get('components')).toBe('buttons');
    expect(new URL(paypalScriptUrl('id', 'GBP', true)).searchParams.get('components')).toBe('buttons,applepay');
  });
});
