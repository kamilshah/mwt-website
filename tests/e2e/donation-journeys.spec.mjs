import { expect, test } from '@playwright/test';
import { DONOR } from '../helpers/donation-fixtures.mjs';
import { HOUR, MIN } from '../helpers/donation-world.mjs';
import { SITE, startJourney } from './donation-journey.mjs';

// T-106 (#198, REQ-PAY-001, T-052 to T-055): whole donations, from the basket to the receipt. Each one ends with
// `expectSettled`: at most one charge, one set of rows, one declaration and one receipt, and nothing left in the store.

/** The owner, in the donations Sheet's recovery menu. */
function asOwner(w) {
  w.script.props.RECOVERY_OWNER = ['owner', 'example.org'].join('@');
  w.script.user.email = w.script.props.RECOVERY_OWNER;
  return (action) => JSON.parse(JSON.stringify(w.script.context.recoveryAct_(action)));
}

test.describe('payment', () => {
  test('several funds, with Gift Aid and the 2% contribution', async ({ page }) => {
    const j = await startJourney(page);
    await j.addFund('/product/fidya/', /^Number of days/, '10');
    await j.addFund('/product/sadaqah/', 'Amount (£)', '25');
    await j.fillForm({ giftAid: true });
    await expect(page.getByLabel(/^Add 2% to my donation/)).toBeChecked();
    await j.toReview();
    const summary = page.locator('.checkout__summary');
    for (const text of ['Fidyah', '£70.00', 'Sadaqah', '£25.00', 'processing costs', '£1.90', '£96.90']) await expect(summary).toContainText(text);
    expect(j.charges()).toEqual([]);
    await j.atPayPal('approve');
    await j.expectPaid();
    await expect(page.getByRole('link', { name: /^Basket \(/ })).toHaveCount(0);
    expect(j.charges()[0].amountPence).toBe(9690);

    await j.work(2);
    await j.expectSettled({ lines: 2, giftAid: true });
    const [declaration] = j.w.declarations();
    const rows = j.w.donationRows();
    expect(rows.map((r) => [r['Amount (£)'], r['Gift Aid declaration'], r['Days']])).toEqual(
      expect.arrayContaining([[70, declaration.Reference, 10], [25, declaration.Reference, '']]),
    );
    expect(j.w.emails().map((e) => e.to)).toEqual([DONOR.email, DONOR.email]);
  });

  test('without Gift Aid or the contribution', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await page.getByLabel(/^Add 2% to my donation/).uncheck();
    await j.pay();
    await j.expectPaid();
    expect(j.charges()[0].amountPence).toBe(2500);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
    expect(j.w.donationRows()[0]['Donor fee contribution (£)']).toBe(0);
  });

  test('cancelled in PayPal: the basket is kept, and paying afterwards uses the same order', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await j.toReview();
    await j.atPayPal('cancel');
    await expect(j.notice('cancelled')).toBeFocused();
    expect(j.charges()).toEqual([]);
    await expect(page.getByRole('link', { name: 'Basket (1)' })).toBeVisible();
    await j.atPayPal('approve');
    await j.expectPaid();
    expect(j.orders().length).toBe(1);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('declined: nothing is charged, and the donor can try again', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    j.w.pp.state.capture = 'decline';
    await j.pay();
    await expect(j.notice('declined')).toBeFocused();
    await expect(page.getByLabel('First name')).toHaveValue(''); // never kept in the browser
    await expect(page.getByRole('link', { name: 'Basket (1)' })).toBeVisible();
    expect(j.w.declarations()).toEqual([]);

    j.w.pp.state.capture = 'complete';
    await j.fillForm({ giftAid: true });
    await j.pay();
    await j.expectPaid();
    expect(j.workRefs.size).toBe(2);
    await j.work(2);
    await j.expectSettled({ lines: 1, unpaid: 1, giftAid: true });
  });

  test('unknown outcome that later proves paid', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    j.w.pp.state.capture = 'timeout-after-capture';
    j.down = (url) => /paypal\.com\/v2\/checkout\/orders\/\w+$/.test(url); // PayPal can't be asked about it either
    await j.pay();
    await expect(j.heading('We’re checking your payment')).toBeVisible();
    await expect(page.getByText('Please don’t pay again.')).toBeVisible();
    expect(j.w.donationRows()).toEqual([]);

    j.down = () => false;
    await j.expectPaid();
    expect(j.w.pp.captureCalls().length).toBe(1);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('unknown outcome that later proves unpaid', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    j.w.pp.state.capture = 'timeout-before-capture';
    await j.pay();
    await expect(j.heading('We’re checking your payment')).toBeVisible();
    j.w.pp.state.capture = 'decline';
    await expect(j.notice('declined')).toBeVisible({ timeout: 15_000 });
    await j.work(2);
    await j.expectSettled({ unpaid: 1 });
  });
});

test.describe('safety', () => {
  test('a double press gives one order', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await page.getByRole('button', { name: 'Continue to payment' }).dblclick();
    await expect(j.heading('Check and pay')).toBeVisible();
    // Going back and sending the same answers again is still the same donation.
    await j.press('Change my basket or details');
    await j.toReview();
    expect(j.orders().length).toBe(1);
    await page.getByRole('button', { name: 'Continue to PayPal' }).dblclick();
    await j.press('PayPal: approve');
    await j.expectPaid();
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('a refresh, the back button or a second tab before paying goes on with the same order', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await j.toReview();
    await page.reload();
    await expect(j.notice('resumed')).toBeVisible();
    await expect(j.heading('Check and pay')).toBeVisible();
    await page.goto(new URL('/donate/', page.url()).href);
    await page.goBack();
    await expect(j.heading('Check and pay')).toBeVisible();

    // The second tab shares this browser's storage, and offers the same order.
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('donation-open-order-v1')).order.orderId);
    const second = await page.context().newPage();
    await second.goto(page.url());
    await expect(second.getByRole('heading', { level: 2, name: 'Check and pay' })).toBeVisible();
    expect(await second.evaluate(() => JSON.parse(localStorage.getItem('donation-open-order-v1')).order.orderId)).toBe(kept);
    await second.close();

    expect([j.orders().length, j.asked.filter((a) => a.name === 'order').length]).toEqual([1, 1]);
    await j.atPayPal('approve');
    await j.expectPaid();
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('details sent again after a refresh find the order the page never heard about', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    // The server makes the order, but its answer is lost.
    await page.route('**/api/donate/order', async (route) => {
      await j.send('order', { headers: { origin: new URL(page.url()).origin, 'content-type': 'application/json' }, body: route.request().postData() });
      await route.abort();
    }, { times: 1 });
    await j.press('Continue to payment');
    await expect(j.notice('unavailable')).toBeVisible();
    await page.reload();
    await j.fillForm();
    await j.toReview();
    expect([j.orders().length, j.workRefs.size]).toEqual([1, 1]);
    await j.atPayPal('approve');
    await j.expectPaid();
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('a refresh after approval shows the outcome, and never charges again', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    j.w.pp.state.capture = 'timeout-after-capture';
    j.down = (url) => /paypal\.com\/v2\/checkout\/orders\/\w+$/.test(url);
    await j.pay();
    await expect(j.heading('We’re checking your payment')).toBeVisible();
    await page.reload();
    await expect(j.heading('We’re checking your payment')).toBeVisible();
    j.down = () => false;
    await j.expectPaid();
    await page.reload();
    await expect(page.getByText('Your basket is empty.')).toBeVisible();
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('PayPal’s notification, sent again and again, changes nothing', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    await j.pay();
    await j.expectPaid();
    for (const hours of [0, 1, 1]) {
      expect(await j.notify()).toBe(200);
      await j.work(hours);
    }
    expect(await j.notify()).toBe(200);
    await j.expectSettled({ lines: 1, giftAid: true });
  });

  test('PayPal’s notification alone settles a payment whose page was closed', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    j.w.pp.state.capture = 'timeout-after-capture';
    await j.toReview();
    await j.atPayPal('approve');
    await expect(j.heading('We’re checking your payment')).toBeVisible();
    await page.goto('about:blank');
    j.w.clock.now += 5 * MIN;
    expect(await j.notify()).toBe(200);
    await j.work(2);
    await page.goto(`${new URL('/bank-transfer/', 'http://127.0.0.1:4174')}`);
    await j.expectSettled({ lines: 1 });
  });

  test('paid on PayPal’s page and the tab closed there: PayPal’s message takes the payment, and the next visit says so', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    await j.toReview();
    await j.atPayPal('approve and stay');
    await expect(page).toHaveTitle('Approved');
    expect(j.charges()).toEqual([]);
    expect(await j.notifyApproved()).toBe(200);
    expect(await j.notifyApproved()).toBe(200);
    await page.goto(new URL('/donate/basket/', SITE).href);
    await j.expectPaid();
    expect(j.w.pp.captureCalls().length).toBe(1);
    await j.work(2);
    await j.expectSettled({ lines: 1, giftAid: true });
  });

  test('the back button on PayPal’s page: PayPal is asked, and the same order is offered again', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await j.toReview();
    await j.press('Continue to PayPal');
    await expect(page.getByRole('button', { name: 'PayPal: approve', exact: true })).toBeVisible();
    await page.goBack();
    await expect(j.notice('resumed')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue to PayPal' })).toBeEnabled();
    expect((await j.item()).payment.state).toBe('order-created');
    await j.atPayPal('approve');
    await j.expectPaid();
    await expect(page).toHaveURL(`${SITE}/donate/basket/`);
    expect([j.orders().length, page.context().pages().length]).toEqual([1, 1]);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('paid on PayPal’s page, then the back button: the payment is found, and no second order is made', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await j.toReview();
    await j.atPayPal('approve and stay');
    await expect(page).toHaveTitle('Approved');
    expect(await j.notifyApproved()).toBe(200);
    await page.goBack();
    await j.expectPaid();
    expect([j.orders().length, j.w.pp.captureCalls().length]).toEqual([1, 1]);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  for (const how of ['write', 'access'])
    test(`browser storage refused (${how}): the donor is told, and isn’t sent to PayPal`, async ({ page }) => {
      const j = await startJourney(page);
      const refuse = () =>
        page.evaluate((what) => {
          const fail = () => {
            throw new DOMException('refused', 'SecurityError');
          };
          if (what === 'access') return void Object.defineProperty(window, 'localStorage', { configurable: true, get: fail });
          Storage.prototype.setItem = fail;
        }, how);
      await j.ready();
      await refuse();
      await j.press('Continue to payment');
      await expect(j.notice('not-kept')).toBeFocused();
      expect(j.asked.filter((a) => a.name === 'order')).toEqual([]);

      // Refused only once the order is made.
      await page.reload();
      await j.fillForm();
      await j.toReview();
      await refuse();
      await j.press('Continue to PayPal');
      await expect(j.notice('not-kept')).toBeFocused();
      await expect(page).toHaveURL(`${SITE}/donate/basket/`);
      expect(j.charges()).toEqual([]);

      // A later visit, with storage working again, goes on with the same order.
      await page.reload();
      await j.atPayPal('approve');
      await j.expectPaid();
      expect(j.orders().length).toBe(1);
      await j.work(2);
      await j.expectSettled({ lines: 1 });
    });

  test('a changed total, amount, fund or currency is refused, and nothing is created', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    const line = { slug: 'sadaqah', amountPence: 2500 };
    for (const change of [{ total: 1 }, { lines: [{ ...line, price: 1 }] }, { lines: [{ ...line, amountPence: 1 }] }, { lines: [{ ...line, amountPence: -2500 }] }, { lines: [{ ...line, slug: 'no-such-fund' }] }, { lines: [] }, { currency: 'USD' }]) {
      j.tamper = (body) => ({ ...body, ...change });
      await j.press('Continue to payment');
      await expect(page.locator('[data-notice]'), JSON.stringify(change)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Continue to payment' })).toBeVisible();
    }
    expect([j.orders().length, j.workRefs.size, j.w.env.DONATION_STORE_DB.rows().length]).toEqual([0, 0, 0]);

    // What the donor is shown and pays is what the server priced.
    j.tamper = (body) => ({ ...body, lines: [{ ...line, amountPence: 3000 }] });
    await j.toReview();
    await expect(page.locator('.checkout__summary')).toContainText('£30.60');
    await j.atPayPal('approve');
    await j.expectPaid();
    expect(j.charges()[0].amountPence).toBe(3060);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('PayPal reporting another amount is never recorded as paid', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await j.toReview();
    for (const o of j.orders()) o.amountPence = 100;
    await j.atPayPal('approve');
    await expect(j.heading('We’re checking your payment')).toBeVisible();
    await j.work(2);
    expect((await j.item()).payment.state).not.toBe('captured');
    expect([j.w.donationRows().length, j.w.emails().length]).toEqual([0, 0]);
    j.expectPrivate();
  });

  test('without the verification check nothing is sent, and the server refuses it too', async ({ page }) => {
    const j = await startJourney(page);
    j.checkPasses = false;
    await j.ready();
    await j.press('Continue to payment');
    await expect(page.getByText('Please complete the verification check.')).toBeVisible();
    expect(j.asked.filter((a) => a.name === 'order')).toEqual([]);

    j.checkPasses = true;
    await page.reload();
    await j.fillForm();
    j.tamper = (body) => ({ ...body, turnstileToken: undefined });
    await j.press('Continue to payment');
    await expect(j.notice('verify-again')).toBeVisible();
    j.tamper = null;
    j.w.pp.state.turnstile = false;
    await j.press('Continue to payment');
    await expect(j.notice('verify-again')).toBeVisible();
    expect([j.orders().length, j.workRefs.size, j.w.env.DONATION_STORE_DB.rows().length]).toEqual([0, 0, 0]);
  });
});

test.describe('failure and recovery', () => {
  test('creating the order times out: pressing again finds the first order', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    j.w.pp.state.create = 'timeout-after-create';
    await j.press('Continue to payment');
    await expect(j.notice('unavailable')).toBeVisible();
    j.w.pp.state.create = 'ok';
    await j.pay();
    await j.expectPaid();
    expect(j.orders().length).toBe(1);
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('creating the order times out and the donor leaves: it is found, then closed unpaid', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    j.w.pp.state.create = 'timeout-after-create';
    await j.press('Continue to payment');
    await expect(j.notice('unavailable')).toBeVisible();
    j.w.pp.state.create = 'ok';
    await j.work(1);
    expect([(await j.item()).payment.state, j.orders().length]).toEqual(['order-created', 1]);
    await j.work(25);
    await j.expectSettled({ unpaid: 1 });
  });

  test('recording fails, then recovers: the payment stays paid', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    await j.pay();
    await j.expectPaid();
    j.down = (url, op) => /^(donation|declaration)\.(record|append|save)$/.test(op ?? '');
    await j.work();
    const { payment, recording } = await j.item();
    expect([payment.state, recording.state === 'done']).toEqual(['captured', false]);
    expect([j.w.donationRows().length, j.w.emails().length]).toEqual([0, 0]);
    // The donor asks again: still paid.
    expect(JSON.parse((await j.send('capture', { headers: { origin: 'http://127.0.0.1:4174', 'content-type': 'application/json' }, body: JSON.stringify({ workRef: [...j.workRefs][0] }) })).text).status).toBe('captured');
    j.down = () => false;
    await j.work(24);
    await j.expectSettled({ lines: 1, giftAid: true });
  });

  test('the receipt’s outcome is unknown: the owner settles it, and it isn’t sent twice', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready();
    await j.pay();
    await j.expectPaid();
    j.w.mail.next = ['lost'];
    await j.work(24);
    const { payment, recording, receipt } = await j.item();
    expect([payment.state, recording.state, receipt.state]).toEqual(['captured', 'done', 'uncertain']);
    expect(j.w.emails().length).toBe(1);
    const act = asOwner(j.w);
    expect(act({ action: 'resolve', workRef: [...j.workRefs][0], stage: 'receipt', reason: 'receipt-sent-manually' })).toEqual({ ok: true });
    await j.work(2);
    await j.expectSettled({ lines: 1 });
  });

  test('left unpaid for 24 hours: closed, without an address or a receipt', async ({ page }) => {
    const j = await startJourney(page);
    await j.ready({ giftAid: true });
    await j.toReview();
    await j.work(23);
    expect((await j.item()).payment.state).toBe('order-created');
    await j.work(2);
    expect((await j.item()).payment.state).toBe('cancelled');
    await j.expectSettled({ unpaid: 1 });

    // Coming back to it can't take a payment.
    await j.atPayPal('approve');
    await expect(j.notice('not-completed')).toBeVisible();
    expect(j.charges()).toEqual([]);
    j.w.clock.now += HOUR;
    await j.work(1);
    await j.expectSettled({ unpaid: 1 });
  });
});
