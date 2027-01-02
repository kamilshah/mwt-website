import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { BASKET_KEY, type CheckoutSettings } from '@/lib/donation/basket';
import {
  APPROVED_FOR_MS,
  APPROVED_KEY,
  OPEN_ORDER_FOR_MS,
  OPEN_ORDER_KEY,
  approvedPayment,
  completePayment,
  forgetApproved,
  forgetOpenOrder,
  markLeft,
  openOrder,
  placeOrder,
  rememberApproved,
  rememberOpenOrder,
} from '@/lib/donation/checkoutClient';
import * as pageLoad from '@/lib/donation/pageLoad';
import * as telemetry from '@/lib/telemetry/browser';
import { DECLARATION } from '@/lib/giftaid/declaration';
import { FORM_POSTCODE } from '../../tests/helpers/privacy-samples.mjs';
import { installFakeTurnstile } from '../../tests/helpers/fake-turnstile';
import { ASK_AFTER_MS } from './useDonation';

// T-104 (#196, REQ-PAY-001): paying on the basket page, with the site's endpoints and PayPal's page mocked (T-134).
// Donor values are plain tokens, and the postcode isn't a real one.
vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', 'site-key-test');
const { default: Checkout } = await import('./Checkout');

const DONOR_EMAIL = ['donor', 'example.org'].join('@');
const FUNDS = [
  { slug: 'zakat', name: 'Zakat', path: '/product/zakat/' },
  { slug: 'fidya', name: 'Fidyah', path: '/product/fidya/', dailyRateGbp: 7 },
];
const SETTINGS: CheckoutSettings = { suggestedAmountsGbp: null, minimumGiftGbp: 7, onlinePayment: true, donorContributionPercent: 2 };
const WORK_REF = 'DW-0123456789abcdef';
// The server's own figures, unlike anything the browser could have worked out.
const TOTALS = { currency: 'GBP', lines: [{ slug: 'zakat', name: 'Zakat (server)', amountPence: 4001 }], donationPence: 4001, contributionPence: 83, contributionPercent: 2, totalPence: 4084 };
const APPROVE_URL = 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER1';
const PLACED = { ok: true, workRef: WORK_REF, orderId: 'ORDER1', approveUrl: APPROVE_URL, totals: TOTALS };

type Reply = [number, unknown] | 'lost' | 'never';
let orderReplies: Reply[] = [];
let captureReplies: Reply[] = [];
let sent: { url: string; body: Record<string, unknown> }[] = [];
/** The addresses the page left for. */
let left: string[] = [];

const orders = () => sent.filter((r) => r.url === '/api/donate/order');
const captures = () => sent.filter((r) => r.url === '/api/donate/capture');
const seed = (lines: unknown) => window.localStorage.setItem(BASKET_KEY, JSON.stringify(lines));
const basket = () => JSON.parse(window.localStorage.getItem(BASKET_KEY) ?? '[]');
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  orderReplies = [[200, PLACED]];
  captureReplies = [[200, { ok: true, status: 'captured', workRef: WORK_REF }]];
  sent = [];
  left = [];
  vi.spyOn(pageLoad, 'goTo').mockImplementation((url) => void left.push(url));
  vi.spyOn(pageLoad, 'reloadPage').mockImplementation(() => undefined);
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/donate/config') return Promise.resolve(new Response(JSON.stringify({ ok: true, clientId: 'client-SYNTHETIC' })));
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      const queue = url === '/api/donate/order' ? orderReplies : captureReplies;
      const reply = queue.length > 1 ? queue.shift()! : queue[0];
      if (reply === 'lost') return Promise.reject(new TypeError('offline'));
      if (reply === 'never') return new Promise(() => undefined);
      return Promise.resolve(new Response(JSON.stringify(reply[1]), { status: reply[0] }));
    }),
  );
  installFakeTurnstile();
  // Like the real check, a reset gives a new token.
  const { render: draw } = window.turnstile!;
  let again = () => undefined as void;
  window.turnstile!.render = (el, opts) => {
    again = () => void setTimeout(() => (opts.callback as (t: string) => void)('token-abc'), 0);
    return draw(el, opts);
  };
  window.turnstile!.reset = vi.fn(() => again());
  seed([{ slug: 'zakat', amountPence: 4000 }]);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  window.turnstile = undefined;
});

const DETAILS: Record<string, string> = {
  'First name': 'Token-Alpha',
  Surname: 'Token-Bravo',
  'Email address (for your receipt)': DONOR_EMAIL,
  'House name or number': 'Token-Charlie',
  Street: 'Token-Delta',
  'Town or city': 'Token-Echo',
  Postcode: FORM_POSTCODE,
};
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const button = (name = 'Continue to payment') => screen.getByRole('button', { name });

async function open() {
  const view = render(<Checkout funds={FUNDS} settings={SETTINGS} />);
  await flush();
  await flush();
  return view;
}
async function submit() {
  await flush(); // the verification check's token
  fireEvent.click(button());
  await flush();
  await flush();
}
async function toReview() {
  const view = await open();
  for (const [label, value] of Object.entries(DETAILS)) type(label, value);
  await submit();
  return view;
}
const heading = (name: string | RegExp) => screen.getByRole('heading', { name });
const leave = () => fireEvent.click(button('Continue to PayPal'));
/** PayPal's page sends the donor back to the site, which loads afresh. PayPal adds its own ids. */
async function comeBack(what: 'approved' | 'cancelled', workRef = WORK_REF) {
  cleanup();
  window.history.replaceState(null, '', `/donate/basket/?paypal=${what}&donation=${workRef}&token=ORDER1&PayerID=PAYER1`);
  return open();
}
async function approve() {
  leave();
  return comeBack('approved');
}

describe('placing the order (T-104)', () => {
  it('sends slugs, amounts, details and choices, never a price or total, and shows the server’s totals', async () => {
    await open();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    expect(screen.queryByText(/Total to pay/)).toBeNull();
    const contribution = screen.getByLabelText('Add 2% to my donation as a contribution to processing costs');
    expect(contribution).toBeChecked();
    fireEvent.click(screen.getByLabelText(/Boost my donation/));
    fireEvent.click(screen.getByLabelText(DECLARATION));
    await submit();

    expect(orders()).toHaveLength(1);
    const { submissionId, ...body } = orders()[0].body;
    expect(submissionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(body).toEqual({
      lines: [{ slug: 'zakat', amountPence: 4000 }],
      contribution: true,
      donor: {
        title: '', firstName: 'Token-Alpha', surname: 'Token-Bravo', email: DONOR_EMAIL, phone: '', houseNameOrNumber: 'Token-Charlie',
        street: 'Token-Delta', town: 'Token-Echo', postcode: FORM_POSTCODE, country: 'United Kingdom',
      },
      giftAid: true,
      declaration: true,
      emailUpdates: false,
      noPost: false,
      turnstileToken: 'token-abc',
    });
    expect(heading('Check and pay')).toHaveFocus();
    const rows = screen.getAllByRole('term').map((t) => `${t.textContent}: ${t.nextSibling?.textContent}`);
    expect(rows).toEqual(['Zakat (server): £40.01', 'Your contribution to processing costs: £0.83', 'Total: £40.84']);
    expect(document.body.textContent).not.toMatch(/fee/i);
    leave();
    fireEvent.click(button('Taking you to PayPal…'));
    expect(left).toEqual([APPROVE_URL]);
    expect(button('Taking you to PayPal…')).toHaveAttribute('aria-disabled', 'true');
  });

  it('without the contribution: says so to the server and shows no line for it', async () => {
    orderReplies = [[200, { ...PLACED, totals: { ...TOTALS, contributionPence: 0, totalPence: 4001 } }]];
    await open();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    fireEvent.click(screen.getByLabelText(/contribution to processing costs/));
    await submit();
    expect(orders()[0].body.contribution).toBe(false);
    expect(screen.queryByText('Your contribution to processing costs')).toBeNull();
  });

  it('a phone number is optional: blank is fine, a bad one is tied to its field, a good one is sent', async () => {
    await open();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    const phone = screen.getByLabelText('Phone number (optional)');
    fireEvent.change(phone, { target: { value: 'TOKEN' } });
    await submit();
    expect(orders()).toHaveLength(0);
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone).toHaveAccessibleDescription('Enter a phone number in the correct format, or leave it blank.');
    expect(screen.getByRole('alert')).toHaveFocus();
    const digits = '0'.repeat(9);
    fireEvent.change(phone, { target: { value: digits } });
    await submit();
    expect((orders()[0].body.donor as { phone: string }).phone).toBe(digits);
  });

  it('a double press sends one request, and the button says to wait', async () => {
    orderReplies = ['never'];
    await toReview();
    expect(screen.getByText('Preparing your payment…').closest('[role="status"]')).not.toBeNull();
    const busy = button('Please wait…');
    expect(busy).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(busy);
    fireEvent.submit(busy.closest('form')!);
    await flush();
    expect(orders()).toHaveLength(1);
  });

  it('two presses in the same instant, before the page has redrawn, still send one request', async () => {
    orderReplies = ['never'];
    await open();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    const form = button().closest('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(orders()).toHaveLength(1);
  });

  it('a lost answer: nothing charged, and pressing again sends the same submission; a changed answer sends a new one', async () => {
    orderReplies = ['lost'];
    await toReview();
    const notice = screen.getByText(/We could not start your payment/).closest('div')!;
    expect(notice).toHaveTextContent('Nothing has been charged');
    expect(notice).toHaveFocus();
    await submit();
    type('Surname', 'Token-Foxtrot');
    await submit();
    const ids = orders().map((o) => o.body.submissionId);
    expect(ids[1]).toBe(ids[0]);
    expect(ids[2]).not.toBe(ids[0]);
    expect(window.turnstile!.reset).toHaveBeenCalled();
  });

  it.each([
    ['PayPal hasn’t confirmed the order', [202, { ok: false, code: 'order-unknown', workRef: WORK_REF }], /We could not start your payment/, true],
    ['the site isn’t ready', [503, { ok: false, code: 'unavailable' }], /We could not start your payment/, true],
    ['an unreadable success', [200, { ok: true, workRef: 'free text', orderId: 'ORDER1', totals: TOTALS }], /We could not start your payment/, true],
    ['an address that isn’t PayPal’s', [200, { ...PLACED, approveUrl: 'https://www.paypal.com.example.org/checkoutnow?token=ORDER1' }], /We could not start your payment/, true],
    ['a success without totals', [200, { ...PLACED, totals: {} }], /We could not start your payment/, true],
    ['the check expired', [403, { ok: false, code: 'verification' }], /The verification check expired/, true],
    ['PayPal refused the order', [502, { ok: false, code: 'unavailable' }], /We could not start that payment/, false],
    ['details changed', [409, { ok: false, code: 'changed' }], /We could not start that payment/, false],
    ['the order is too old', [409, { ok: false, code: 'expired' }], /We could not start that payment/, false],
    ['the basket is refused', [422, { ok: false, code: 'below-minimum' }], /There is a problem with your basket/, true],
  ] as [string, Reply, RegExp, boolean][])('%s: a plain message, the form kept, and the right submission next time', async (_, reply, message, same) => {
    orderReplies = [reply];
    await toReview();
    expect(screen.getByText(message)).toHaveTextContent('Nothing has been charged');
    expect(screen.getByLabelText('First name')).toHaveValue('Token-Alpha');
    expect(basket()).toHaveLength(1);
    await submit();
    const ids = orders().map((o) => o.body.submissionId);
    expect(ids).toHaveLength(2);
    expect(ids[1] === ids[0]).toBe(same);
    expect(left).toEqual([]);
  });

  it('details the server refuses are shown on their fields', async () => {
    orderReplies = [[422, { ok: false, code: 'donor', errors: { surname: 'Enter your surname.' } }]];
    await toReview();
    expect(screen.getByLabelText('Surname')).toHaveAccessibleDescription('Enter your surname.');
    expect(within(screen.getByRole('alert')).getByRole('link', { name: 'Enter your surname.' })).toHaveAttribute('href', '#checkout-surname');
  });

  it('asks for the verification check before sending anything', async () => {
    installFakeTurnstile({ token: false });
    await toReview();
    expect(screen.getByRole('alert')).toHaveTextContent('Please complete the verification check.');
    expect(orders()).toHaveLength(0);
  });

  it('a saved amount that is refused today is caught before anything is sent', async () => {
    seed([{ slug: 'zakat', amountPence: 699 }, { slug: 'fidya', amountPence: 1000 }]);
    await toReview();
    expect(orders()).toHaveLength(0);
    expect(screen.getByLabelText('Amount for Zakat in pounds')).toHaveAccessibleDescription('Enter an amount of at least £7.00.');
    expect(screen.getByLabelText('Amount for Fidyah in pounds')).toHaveAccessibleDescription(/whole days at £7\.00/);
    type('Amount for Zakat in pounds', '7');
    type('Amount for Fidyah in pounds', '14');
    await submit();
    expect(orders()).toHaveLength(1);
  });
});

describe('paying (T-104)', () => {
  it('paid: completes the approved payment once, says thank you, and only then clears the basket', async () => {
    captureReplies = ['never'];
    await toReview();
    expect(window.localStorage.getItem(APPROVED_KEY)).toBeNull();
    await approve();
    expect(window.location.search).toBe('');
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF }]);
    expect(heading('We’re checking your payment')).toHaveFocus();
    expect(screen.getByText('Please don’t pay again.')).toBeInTheDocument();
    expect(screen.getByText(WORK_REF).closest('p')).toHaveTextContent(`Your donation reference is ${WORK_REF}.`);
    expect(basket()).toHaveLength(1);
    expect(JSON.parse(window.localStorage.getItem(APPROVED_KEY)!)).toEqual({ workRef: WORK_REF, at: expect.any(Number) });
  });

  it('paid straight away: focus on the thank-you, the totals, and no claim that the receipt was sent', async () => {
    await toReview();
    await approve();
    expect(heading('Thank you. Your donation has been paid.')).toHaveFocus();
    expect(screen.getByText('£40.84')).toBeInTheDocument();
    expect(screen.getByText(WORK_REF)).toBeInTheDocument();
    expect(screen.getByText(/We will email your receipt/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/receipt (has been|was) sent|have sent/i);
    expect(basket()).toEqual([]);
    expect(window.localStorage.getItem(APPROVED_KEY)).toBeNull();
  });

  it('cancelled: the basket and the same order are kept, and it is announced each time', async () => {
    await toReview();
    for (let i = 0; i < 2; i++) {
      leave();
      await comeBack('cancelled');
      expect(screen.getByText(/You cancelled the payment/).closest('div')).toHaveFocus();
      expect(window.location.search).toBe('');
    }
    expect(basket()).toHaveLength(1);
    expect(captures()).toHaveLength(0);
    expect(orders()).toHaveLength(1);
    await approve();
    expect(left).toEqual([APPROVE_URL, APPROVE_URL, APPROVE_URL]);
    expect(heading(/^Thank you/)).toBeInTheDocument();
  });

  it('back in another browser, which knows nothing about the order: the outcome is still found', async () => {
    window.localStorage.clear();
    await comeBack('approved');
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF }]);
    expect(heading(/^Thank you/)).toBeInTheDocument();
  });

  it('the trial site’s telemetry hears each step, with the work reference only (T-120)', async () => {
    const report = vi.spyOn(telemetry, 'report');
    await toReview();
    leave();
    await comeBack('cancelled');
    await approve();
    expect(report.mock.calls).toEqual(['opened', 'cancelled', 'opened', 'approved'].map((step) => [`paypal-${step}`, { workRef: WORK_REF }]));
  });

  it('an address PayPal wasn’t given is ignored', async () => {
    for (const query of ['?paypal=approved', '?paypal=approved&donation=free+text', `?paypal=paid&donation=${WORK_REF}`]) {
      window.history.replaceState(null, '', query);
      const { unmount } = await open();
      expect(button()).toBeInTheDocument();
      unmount();
    }
    expect(captures()).toHaveLength(0);
  });

  it('the page shown again as it was left, by the back button, starts afresh', async () => {
    const reload = vi.mocked(pageLoad.reloadPage);
    await toReview();
    const show = (persisted: boolean) => act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted })));
    show(true);
    leave();
    show(false);
    expect(reload).not.toHaveBeenCalled();
    show(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it.each([
    [402, 'declined', /PayPal did not accept the payment\. Nothing has been charged/],
    [409, 'not-approved', /The payment was not completed\. Nothing has been charged/],
    [409, 'closed', /The payment was not completed\. Nothing has been charged/],
    [404, 'not-found', /Before you try again, please check your PayPal account/],
  ])('%s %s: says so at the form with the basket kept, and the next try is a new submission', async (status, code, message) => {
    captureReplies = [[status, { ok: false, code }]];
    await toReview();
    await approve();
    expect(screen.getByText(message).closest('div')).toHaveFocus();
    expect(screen.queryAllByText(WORK_REF)).toHaveLength(code === 'not-found' ? 1 : 0);
    expect(basket()).toHaveLength(1);
    expect(window.localStorage.getItem(APPROVED_KEY)).toBeNull();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    await submit();
    expect(orders()[1].body.submissionId).not.toBe(orders()[0].body.submissionId);
  });

  it.each([
    ['pending', [202, { ok: false, code: 'pending' }]],
    ['not verified', [502, { ok: false, code: 'not-verified' }]],
    ['unavailable', [503, { ok: false, code: 'unavailable' }]],
    ['a lost connection', 'lost'],
    ['another page’s 404', [404, {}]],
    ['a success it can’t read', [200, {}]],
  ] as [string, Reply][])('an unclear outcome (%s) is never called unpaid: it asks again, less and less often, then lets the donor ask', async (_, reply) => {
    captureReplies = [reply];
    await toReview();
    await approve();
    for (const [i, ms] of ASK_AFTER_MS.slice(1).entries()) {
      expect(captures()).toHaveLength(i + 1);
      expect(screen.getByText('Checking with PayPal…')).toHaveAttribute('role', 'status');
      expect(screen.queryByRole('button')).toBeNull();
      await wait(ms);
    }
    expect(captures()).toHaveLength(ASK_AFTER_MS.length);
    await wait(10 * 60_000);
    expect(captures()).toHaveLength(ASK_AFTER_MS.length);
    expect(document.body.textContent).not.toMatch(/Nothing has been charged/);
    expect(basket()).toHaveLength(1);
    captureReplies = [[200, { ok: true, status: 'captured' }]];
    fireEvent.click(button('Check again'));
    await flush();
    expect(heading(/^Thank you/)).toBeInTheDocument();
  });

  it('going back keeps the details, and unchanged details give the same order', async () => {
    await toReview();
    fireEvent.click(button('Change my basket or details'));
    expect(heading('Your donations')).toHaveFocus();
    expect(screen.getByLabelText('Surname')).toHaveValue('Token-Bravo');
    await flush();
    await submit();
    expect(orders()[1].body.submissionId).toBe(orders()[0].body.submissionId);
    expect(heading('Check and pay')).toBeInTheDocument();
  });

  it('a payment the server says has already started is looked up, not started again', async () => {
    orderReplies = [[409, { ok: false, code: 'already-started', workRef: WORK_REF }]];
    await toReview();
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF }]);
    expect(heading(/^Thank you/)).toBeInTheDocument();
  });
});

describe('after a refresh, a closed tab or in a second tab (T-104)', () => {
  it('recovers the outcome from the reference alone, and offers no form meanwhile', async () => {
    captureReplies = [[202, { ok: false, code: 'pending' }]];
    await toReview();
    (await approve()).unmount();
    const before = captures().length;
    captureReplies = [[202, { ok: false }], [200, { ok: true, status: 'captured' }]];
    await open();
    expect(heading('We’re checking your payment')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Continue to payment' })).toBeNull();
    expect(captures().slice(before).map((c) => c.body)).toEqual([{ workRef: WORK_REF }]);
    await wait(ASK_AFTER_MS[1]);
    expect(heading(/^Thank you/)).toBeInTheDocument();
    expect(screen.getByText(WORK_REF)).toBeInTheDocument();
    expect(basket()).toEqual([]);
    expect(orders()).toHaveLength(1);
  });

  it('works even if online payment has been switched off since', async () => {
    rememberApproved(window.localStorage, WORK_REF, Date.now());
    render(<Checkout funds={FUNDS} settings={{ ...SETTINGS, onlinePayment: false }} />);
    await flush();
    expect(heading(/^Thank you/)).toBeInTheDocument();
  });

  it('a second tab with the form open asks for the outcome instead of placing another order', async () => {
    await open();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    rememberApproved(window.localStorage, WORK_REF, Date.now());
    await submit();
    expect(orders()).toHaveLength(0);
    expect(captures()).toHaveLength(1);
  });

  const resumed = () => screen.getByText(/This is the donation you started earlier/).closest('[data-notice]');
  const fill = () => {
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
  };

  it('a refresh before approval goes on with the same order, and paying it is one order and one capture', async () => {
    const { unmount } = await toReview();
    unmount();
    await open();
    expect(heading('Check and pay')).toBeInTheDocument();
    expect(resumed()).toHaveTextContent('Nothing has been charged yet');
    expect(screen.getByText('£40.84')).toBeInTheDocument();
    expect(orders()).toHaveLength(1);
    await approve();
    expect(heading(/^Thank you/)).toBeInTheDocument();
    expect(orders()).toHaveLength(1);
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF }]);
    expect(window.localStorage.getItem(OPEN_ORDER_KEY)).toBeNull();
  });

  it('left for PayPal and back with no word from it: PayPal is asked first; not approved means the same order is offered', async () => {
    await toReview();
    leave();
    cleanup();
    captureReplies = [[409, { ok: false, code: 'not-approved' }]];
    await open();
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF, lookFirst: true }]);
    expect(heading('Check and pay')).toBeInTheDocument();
    expect(resumed()).not.toBeNull();
    expect([orders().length, window.localStorage.getItem(APPROVED_KEY)]).toEqual([1, null]);
    // Asked once: a refresh now offers it straight away.
    cleanup();
    await open();
    expect(captures()).toHaveLength(1);
    await approve();
    expect(left).toHaveLength(2);
  });

  it('left for PayPal, paid, and the tab closed before coming back: the next visit says it is paid, even with another basket', async () => {
    await toReview();
    leave();
    cleanup();
    seed([{ slug: 'fidya', amountPence: 700 }]);
    captureReplies = ['lost', [200, { ok: true, status: 'captured' }]];
    await open();
    expect(screen.getByText(/We’re asking PayPal whether your donation was paid/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/Nothing has been charged/);
    await wait(ASK_AFTER_MS[1]);
    expect(heading(/^Thank you/)).toBeInTheDocument();
    expect(orders()).toHaveLength(1);
  });

  it('a browser that won’t keep the order: nothing is sent, and the donor is told (T-134)', async () => {
    await open();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    await submit();
    expect(screen.getByText(/isn’t letting this site save your place/)).toBeInTheDocument();
    expect(orders()).toEqual([]);
    refuse.mockRestore();
    await submit();
    expect(heading('Check and pay')).toBeInTheDocument();
    expect(orders()).toHaveLength(1);
  });

  it.each(['writing', 'silently', 'reading'])('storage lost once the order is made (%s): the donor is never sent to PayPal (T-134)', async (how) => {
    await toReview();
    const refuse =
      how === 'reading'
        ? vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
            throw new Error('refused');
          })
        : vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            if (how === 'writing') throw new Error('refused');
          });
    leave();
    await flush();
    expect(screen.getByText(/isn’t letting this site save your place/)).toBeInTheDocument();
    expect(left).toEqual([]);
    refuse.mockRestore();
    leave();
    expect(left).toEqual([APPROVE_URL]);
    expect(orders()).toHaveLength(1);
  });

  it('an order another tab has settled since: PayPal is asked, and the donor isn’t sent to pay it again (T-134)', async () => {
    await toReview();
    forgetOpenOrder(window.localStorage);
    leave();
    await flush();
    expect(left).toEqual([]);
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF, lookFirst: true }]);
    expect(heading(/^Thank you/)).toBeInTheDocument();
  });

  it('a second tab never sends the donor to PayPal while the first is there: PayPal is asked first', async () => {
    await toReview();
    rememberOpenOrder(window.localStorage, { ...openOrder(window.localStorage, Date.now())!, left: true });
    leave();
    await flush();
    expect(left).toEqual([]);
    expect(captures().map((c) => c.body)).toEqual([{ workRef: WORK_REF, lookFirst: true }]);
  });

  it('a second tab opened before approval shows the same order', async () => {
    await toReview();
    await open();
    expect(screen.getAllByRole('heading', { name: 'Check and pay' })).toHaveLength(2);
    expect(orders()).toHaveLength(1);
  });

  it('a second tab with the form already open shows that order instead of placing another', async () => {
    const second = await open();
    fill();
    // The first tab's order, made meanwhile.
    rememberOpenOrder(window.localStorage, { submissionId: crypto.randomUUID(), at: Date.now(), lines: [{ slug: 'zakat', amountPence: 4000 }], order: { workRef: WORK_REF, orderId: 'ORDER1', approveUrl: APPROVE_URL, totals: TOTALS } });
    await submit();
    expect(orders()).toHaveLength(0);
    expect(heading('Check and pay')).toBeInTheDocument();
    expect(resumed()).not.toBeNull();
    second.unmount();
  });

  it('a refresh while the order is being made sends the same submission again', async () => {
    orderReplies = ['never', [200, PLACED]];
    const { unmount } = await toReview();
    unmount();
    await open();
    fill();
    await submit();
    expect(orders()).toHaveLength(2);
    expect(orders()[1].body.submissionId).toBe(orders()[0].body.submissionId);
    expect(heading('Check and pay')).toBeInTheDocument();
  });

  it('leaving the page before the answer arrives still keeps the order for the next visit', async () => {
    let answer: (r: Response) => void = () => undefined;
    vi.mocked(fetch).mockImplementation(((url: string, init?: RequestInit) => {
      if (url === '/api/donate/config') return Promise.resolve(new Response(JSON.stringify({ ok: true, clientId: 'client-SYNTHETIC' })));
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Promise<Response>((resolve) => (answer = resolve));
    }) as typeof fetch);
    const { unmount } = await toReview();
    unmount();
    await act(async () => answer(new Response(JSON.stringify(PLACED))));
    await flush();
    await open();
    expect(heading('Check and pay')).toBeInTheDocument();
    expect(orders()).toHaveLength(1);
  });

  it('after a refresh, going back and sending the details again uses the same submission; the server decides', async () => {
    const { unmount } = await toReview();
    unmount();
    orderReplies = [[409, { ok: false, code: 'changed' }], [200, PLACED]];
    await open();
    fireEvent.click(button('Change my basket or details'));
    fill();
    await submit();
    expect(orders()[1].body.submissionId).toBe(orders()[0].body.submissionId);
    // Changed details: the server refused, so the next press is a new donation.
    expect(screen.getByText(/We could not start that payment/)).toBeInTheDocument();
    expect(window.localStorage.getItem(OPEN_ORDER_KEY)).toBeNull();
    await submit();
    expect(orders()[2].body.submissionId).not.toBe(orders()[0].body.submissionId);
  });

  it('a basket changed since is a different donation: the form is shown', async () => {
    const { unmount } = await toReview();
    unmount();
    seed([{ slug: 'zakat', amountPence: 4000 }, { slug: 'fidya', amountPence: 700 }]);
    await open();
    expect(button()).toBeInTheDocument();
    fill();
    await submit();
    expect(orders()).toHaveLength(2);
    expect((orders()[1].body.lines as unknown[]).length).toBe(2);
  });

  it('an unpaid order is not offered once online payment is off, or after PayPal has stopped accepting it', async () => {
    const { unmount } = await toReview();
    unmount();
    const off = render(<Checkout funds={FUNDS} settings={{ ...SETTINGS, onlinePayment: false }} />);
    await flush();
    expect(screen.queryByRole('heading', { name: 'Check and pay' })).toBeNull();
    off.unmount();
    vi.setSystemTime(Date.now() + OPEN_ORDER_FOR_MS);
    await open();
    fill();
    await submit();
    expect(orders()[1].body.submissionId).not.toBe(orders()[0].body.submissionId);
  });

  it('nothing about the donor is kept in the browser at any step', async () => {
    const personal = Object.values(DETAILS);
    const clean = () => {
      const kept = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage }) + window.location.href + document.cookie;
      for (const p of personal) expect(kept).not.toContain(p);
    };
    captureReplies = ['never'];
    const { unmount } = await toReview();
    clean();
    expect(Object.keys(window.localStorage).sort()).toEqual([OPEN_ORDER_KEY, BASKET_KEY]);
    const kept = JSON.parse(window.localStorage.getItem(OPEN_ORDER_KEY)!) as Record<string, unknown>;
    expect(Object.keys(kept).sort()).toEqual(['at', 'lines', 'order', 'submissionId']);
    leave();
    clean();
    unmount();
    const back = await comeBack('approved');
    clean();
    back.unmount();
    clean();
  });
});

describe('while online payment is off', () => {
  it('sends nothing, and shows no contribution, verification check or payment step', async () => {
    render(<Checkout funds={FUNDS} settings={{ ...SETTINGS, onlinePayment: false }} />);
    await flush();
    for (const [label, value] of Object.entries(DETAILS)) type(label, value);
    expect(screen.queryByLabelText(/contribution/)).toBeNull();
    expect(screen.queryByRole('group', { name: 'Verification check' })).toBeNull();
    expect(screen.getByText(/Total to pay/)).toHaveTextContent('£40.00');
    await submit();
    expect(screen.getByText(/Online payment is not switched on yet/)).toBeInTheDocument();
    expect(sent).toEqual([]);
  });
});

describe('the saved reference (checkoutClient)', () => {
  it('lasts a day, and anything else in its place is ignored', () => {
    const store = window.localStorage;
    rememberApproved(store, WORK_REF, 1000);
    expect(approvedPayment(store, 1000)).toBe(WORK_REF);
    expect(approvedPayment(store, 1000 + APPROVED_FOR_MS - 1)).toBe(WORK_REF);
    expect(approvedPayment(store, 1000 + APPROVED_FOR_MS)).toBeNull();
    expect(approvedPayment(store, 999)).toBeNull();
    for (const bad of ['', 'x', '[]', 'null', '{"workRef":"free text","at":1000}', `{"workRef":"${WORK_REF}"}`]) {
      store.setItem(APPROVED_KEY, bad);
      expect(approvedPayment(store, 1000)).toBeNull();
    }
  });

  it('a browser that refuses storage is never an error, and says it kept nothing', () => {
    const refuses = () => {
      throw new Error('refused');
    };
    for (const store of [null, { getItem: refuses, setItem: refuses, removeItem: refuses }]) {
      rememberApproved(store, WORK_REF, 1);
      forgetApproved(store);
      expect(approvedPayment(store, 1)).toBeNull();
      expect(rememberOpenOrder(store, { submissionId: crypto.randomUUID(), at: 1, lines: [], order: null })).toBe(false);
      expect(markLeft(store, WORK_REF, true, 1)).toBe('refused');
      forgetOpenOrder(store);
      expect(openOrder(store, 1)).toBeNull();
    }
  });

  it('an unpaid order lasts 6 hours, and anything else in its place is ignored', () => {
    const store = window.localStorage;
    const good = { submissionId: crypto.randomUUID(), at: 1000, lines: [{ slug: 'zakat', amountPence: 4000 }], order: { workRef: WORK_REF, orderId: 'ORDER1', approveUrl: APPROVE_URL, totals: { lines: TOTALS.lines, donationPence: 4001, contributionPence: 83, totalPence: 4084 } } };
    rememberOpenOrder(store, good);
    expect(openOrder(store, 1000)).toEqual(good);
    expect(openOrder(store, 1000 + OPEN_ORDER_FOR_MS - 1)).toEqual(good);
    expect(openOrder(store, 1000 + OPEN_ORDER_FOR_MS)).toBeNull();
    expect(openOrder(store, 999)).toBeNull();
    for (const bad of ['', 'x', '[]', 'null', JSON.stringify({ ...good, submissionId: 'free text' }), JSON.stringify({ ...good, lines: [{ slug: 'zakat' }] }), JSON.stringify({ ...good, lines: 'x' })]) {
      store.setItem(OPEN_ORDER_KEY, bad);
      expect(openOrder(store, 1000)).toBeNull();
    }
    for (const order of ['x', { ...good.order, workRef: 'free text' }, { ...good.order, orderId: '<b>' }, { ...good.order, approveUrl: 'https://example.org/' }, { ...good.order, totals: {} }]) {
      store.setItem(OPEN_ORDER_KEY, JSON.stringify({ ...good, order }));
      expect(openOrder(store, 1000)).toEqual({ ...good, order: null });
    }
  });

  it('extra properties on a basket line are never sent', async () => {
    const line = { slug: 'zakat', amountPence: 700, note: 'TOKEN' };
    await placeOrder('id', { lines: [line] } as never, '');
    expect(orders()[0].body).toEqual({ lines: [{ slug: 'zakat', amountPence: 700 }], submissionId: 'id' });
    captureReplies = [[200, { ok: false, status: 'captured' }]];
    expect(await completePayment(WORK_REF)).toBe('checking');
    await waitFor(() => expect(captures()).toHaveLength(1));
  });
});
