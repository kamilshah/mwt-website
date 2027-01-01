// T-106 (#198): one donor's journey in a real browser. The page, the donation endpoints, the scheduled run, both Apps
// Scripts and the encrypted store are the real code. Only what lies outside is stood in for: PayPal, Cloudflare's
// verification check, Gmail, and the Google and Cloudflare platforms. Synthetic data only; nothing leaves this computer.
import { expect } from '@playwright/test';
import { handleCapture } from '../../functions/api/donate/capture.ts';
import { handleConfig } from '../../functions/api/donate/config.ts';
import { defaultOrderDeps, handleOrder } from '../../functions/api/donate/order.ts';
import { handleWebhook } from '../../functions/api/donate/webhook.ts';
import { DONOR } from '../helpers/donation-fixtures.mjs';
import { HOUR, MIN, world } from '../helpers/donation-world.mjs';
import { captureLogs } from '../helpers/fake-paypal.mjs';

export const SITE = 'http://127.0.0.1:4174';
export const PERSONAL = [DONOR.firstName, DONOR.surname, DONOR.email, DONOR.phone, DONOR.houseNameOrNumber, DONOR.street, DONOR.town, DONOR.postcode];

// PayPal's own page (T-134): it sends the donor back to the address the order gave, with PayPal's ids added.
const paypalPage = ({ id, body }) => {
  const { return_url, cancel_url } = body.payment_source.paypal.experience_context;
  return `<!doctype html><title>PayPal stand-in</title>
<button onclick="fetch('/approve?id=${id}').then(() => location.assign('${return_url}&token=${id}&PayerID=SYNTHETIC'))">PayPal: approve</button>
<button onclick="fetch('/approve?id=${id}').then(() => document.title = 'Approved')">PayPal: approve and stay</button>
<button onclick="location.assign('${cancel_url}&token=${id}')">PayPal: cancel</button>`;
};
// Cloudflare's check: passes at once with a new token, unless \`checkPasses\` is off.
const CHECK_SCRIPT = `(() => { let n = 0; const widgets = []; const pass = (o) => setTimeout(() => o.callback('TOKEN-' + ++n), 0);
  window.turnstile = { render: (el, o) => { el.textContent = 'Checked: ' + o.action; widgets.push(o); pass(o); return String(widgets.length - 1); }, reset: (id) => pass(widgets[id]), remove: () => {} }; })();`;

/** Starts a journey: the browser's requests go to the real endpoints, which use the stand-ins behind them. */
export async function startJourney(page) {
  const w = world();
  const j = { w, page, workRefs: new Set(), checkPasses: true, asked: [], outside: [], tamper: null, down: () => false, logs: [] };
  const env = { ...w.env };
  delete env.DONATION_RUN_SECRET; // checkout never needs it
  const settings = { ...defaultOrderDeps().settings, onlinePayment: true };
  /** The network as the endpoints see it. \`down(url, op)\` says which requests get no answer. */
  j.fetch = async (url, init) => {
    const op = /^\{/.test(init?.body ?? '') ? JSON.parse(init.body).record?.op : undefined;
    if (j.down(url, op)) throw new Error('synthetic: no answer');
    return w.fetch(url, init);
  };
  const deps = { fetch: j.fetch, now: () => w.clock.now, onlinePayment: true, settings };
  const handlers = {
    order: (request) => handleOrder(request, env, deps),
    capture: (request) => handleCapture(request, env, deps),
    webhook: (request) => handleWebhook(request, env, deps),
    config: () => handleConfig(env, true),
  };

  /** One request to an endpoint, as Cloudflare would pass it on. Time moves on 5 seconds each time. */
  j.send = async (name, { method = 'POST', headers = {}, body } = {}) => {
    w.clock.now += 5_000;
    const { result, lines } = await captureLogs(async () => handlers[name](new Request(`${SITE}/api/donate/${name}`, { method, headers, body })));
    j.logs.push(...lines);
    const answer = { status: result.status, text: await result.text() };
    const { workRef } = JSON.parse(answer.text);
    if (workRef) j.workRefs.add(workRef);
    return answer;
  };

  await page.route(/./, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === SITE) {
      const name = /^\/api\/donate\/(\w+)$/.exec(url.pathname)?.[1];
      if (!name) return route.continue();
      let body = request.postData() ?? undefined;
      if (j.tamper && name === 'order') body = JSON.stringify(j.tamper(JSON.parse(body)));
      j.asked.push({ name, body });
      const { origin, 'content-type': type } = await request.allHeaders();
      const answer = await j.send(name, { method: request.method(), headers: { ...(origin && { origin }), ...(type && { 'content-type': type }) }, body });
      return route.fulfill({ status: answer.status, contentType: 'application/json', body: answer.text });
    }
    j.outside.push(request.url());
    if (url.href.startsWith('https://www.sandbox.paypal.com/checkoutnow?')) return route.fulfill({ contentType: 'text/html', body: paypalPage(w.pp.orders.get(url.searchParams.get('token'))) });
    if (url.href.startsWith('https://www.sandbox.paypal.com/approve?')) {
      w.pp.approve(url.searchParams.get('id'));
      return route.fulfill({ body: '' });
    }
    if (url.href.startsWith('https://challenges.cloudflare.com/turnstile/v0/api.js'))
      return route.fulfill({ contentType: 'application/javascript', body: j.checkPasses ? CHECK_SCRIPT : CHECK_SCRIPT.replace("o.callback('TOKEN-' + ++n)", 'undefined') });
    return route.abort();
  });

  j.heading = (name) => page.getByRole('heading', { level: 2, name });
  j.notice = (kind) => page.locator(`[data-notice="${kind}"]`);
  j.press = (name) => page.getByRole('button', { name, exact: true }).click();
  j.orders = () => [...w.pp.orders.values()];
  j.charges = () => j.orders().filter((o) => o.capture?.status === 'COMPLETED');
  j.item = (workRef = [...j.workRefs].at(-1)) => w.ledger.get(workRef);

  j.addFund = async (path, label, value) => {
    await page.goto(`${SITE}${path}`);
    await page.getByLabel(label).fill(value);
    await page.getByRole('button', { name: 'Add to basket' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'added to your basket' })).toBeVisible();
  };
  j.fillForm = async ({ giftAid = false } = {}) => {
    await page.goto(`${SITE}/donate/basket/`);
    await page.getByLabel('Title (optional)').selectOption(DONOR.title);
    for (const [label, key] of [['First name', 'firstName'], ['Surname', 'surname'], ['Email address (for your receipt)', 'email'], ['Phone number (optional)', 'phone'], ['House name or number', 'houseNameOrNumber'], ['Street', 'street'], ['Town or city', 'town'], ['Postcode', 'postcode']])
      await page.getByLabel(label, { exact: true }).fill(DONOR[key]);
    if (!giftAid) return;
    await page.getByLabel(/Boost my donation by 25% with Gift Aid/).check();
    await page.getByRole('checkbox', { name: /I want to Gift Aid my donation/ }).check();
  };
  /** One £25 gift, with the form filled in and ready to send. */
  j.ready = async (options) => {
    await j.addFund('/product/sadaqah/', 'Amount (£)', '25');
    await j.fillForm(options);
  };
  j.toReview = async () => {
    await j.press('Continue to payment');
    await expect(j.heading('Check and pay')).toBeVisible();
  };
  /** From "Check and pay" to PayPal's page, in the same tab, and what the donor does there. */
  j.atPayPal = async (action) => {
    await j.press('Continue to PayPal');
    await j.press(`PayPal: ${action}`);
  };
  j.pay = async () => {
    await j.toReview();
    await j.atPayPal('approve');
  };
  j.expectPaid = async () => {
    await expect(j.heading('Thank you. Your donation has been paid.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/^Your donation reference is DW-[0-9a-f]{16}\./)).toBeVisible();
  };

  const tell = async (event_type, resource) => {
    const signed = Object.fromEntries(['auth-algo', 'cert-url', 'transmission-id', 'transmission-sig', 'transmission-time'].map((h) => [`paypal-${h}`, 'SYNTHETIC']));
    return (await j.send('webhook', { headers: { 'content-type': 'application/json', ...signed }, body: JSON.stringify({ event_type, resource }) })).status;
  };
  /** PayPal's own message that it took the payment. */
  j.notify = async () => {
    const [order] = j.charges();
    return tell('PAYMENT.CAPTURE.COMPLETED', { id: order.capture.id, custom_id: order.workRef, supplementary_data: { related_ids: { order_id: order.id } } });
  };
  /** PayPal's own message that the donor approved the payment. */
  j.notifyApproved = async () => {
    const [order] = j.orders();
    return tell('CHECKOUT.ORDER.APPROVED', { id: order.id, purchase_units: [{ custom_id: order.workRef }] });
  };
  /** The scheduled run, for `hours` (0: only what is due now). Every 4 minutes, because old work is tried in a 5-minute slot each hour. */
  j.work = async (hours = 0) => {
    const go = async () => {
      for (let i = 0; i < 20; i++) if (!(await w.run({ fetchOver: j.fetch, deps: { onlinePayment: true } })).more) return;
      throw new Error('the run never finished');
    };
    w.clock.now += 5 * MIN;
    await go();
    for (const end = w.clock.now + hours * HOUR; w.clock.now < end; ) {
      w.clock.now += 4 * MIN;
      await go();
    }
  };

  /**
   * What must hold at the end of every settled journey, however it went: at most one charge, one set of rows, one
   * declaration and one receipt, and no details left in the store. `lines` paid fund lines (0: nothing was paid), and
   * `unpaid` checkouts that came to nothing. Each of those leaves one row, without an address.
   */
  j.expectSettled = async ({ lines = 0, unpaid = 0, giftAid = false, receipts = lines ? 1 : 0 }) => {
    expect(j.charges().length, 'charges').toBe(lines ? 1 : 0);
    const items = await Promise.all([...j.workRefs].map((ref) => w.ledger.get(ref)));
    expect(items.filter((i) => i.payment.state === 'captured').length, 'paid').toBe(lines ? 1 : 0);
    const rows = w.donationRows();
    const failed = rows.filter((r) => r['Payment status'] !== 'Completed');
    expect([rows.length - failed.length, failed.length], 'paid rows, and unpaid ones').toEqual([lines, unpaid]);
    expect(new Set(rows.map((r) => r['Record key'])).size, 'each row is there once').toBe(rows.length);
    for (const r of failed) for (const gone of ['House name or number', 'Street', 'Town or city', 'Postcode']) expect(r[gone], gone).toBe('');
    expect(w.gaRows().length, 'rows in the Gift Aid Sheet').toBe(lines);
    expect(w.declarations().length, 'declarations').toBe(giftAid ? 1 : 0);
    const subjects = w.emails().map((e) => e.subject);
    expect(subjects.filter((s) => /donation receipt/.test(s)).length, 'receipts').toBe(receipts);
    expect(subjects.length, 'emails').toBe(receipts + (giftAid ? 1 : 0));
    expect(env.DONATION_STORE_DB.rows().filter((r) => r.status !== 'removed').length, 'details left in the store').toBe(0);
    j.expectPrivate();
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, window.location.href]));
    for (const value of PERSONAL) expect(kept).not.toContain(value);
  };
  /** The donor's details never reach a log, PayPal, the ledger or an address. */
  j.expectPrivate = () => {
    const seen = JSON.stringify([j.logs, w.logs, w.pp.calls.map((c) => [c.url, c.body]), w.script.sheets.Workflow.data, j.outside]);
    for (const value of PERSONAL) expect(seen).not.toContain(value);
  };
  return j;
}
