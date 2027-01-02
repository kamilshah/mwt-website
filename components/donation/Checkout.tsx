'use client';

// T-051: the basket and checkout form (REQ-PAY-001). Name, email and home address are required from every donor
// (owner, 2026-12-02) for receipts and, unless they opt out, updates and appeals by post. While online payment is off, the
// form checks the details and explains how to give today, and sends nothing. While it is on (T-104, #196), the details
// go to the site's own order endpoint, and the next step shows the server's total, then sends the donor to PayPal's page (T-134).
// Personal details stay in this component's memory: never in browser storage or a URL.
import Link from 'next/link';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import TurnstileWidget, { TURNSTILE_SITE_KEY } from '@/components/forms/TurnstileWidget';
import {
  type BasketLine,
  type CheckoutSettings,
  formatPence,
  giftAidPence,
  parseAmount,
  removeLine,
  toPence,
  totalPence,
} from '@/lib/donation/basket';
import { DECLARATION, DECLARATION_NOTES, RETENTION_NOTE } from '@/lib/giftaid/declaration';
import { GIFT_AID_TITLES } from '@/lib/giftaid/validate';
import { type DonorErrors, type DonorField, type DonorValues, EMPTY_DONOR, normaliseDonor, normalisePhone, phoneError, UK, validateDonor } from '@/lib/donation/donor';
import { SITE_NAME } from '@/lib/site';
import { ContactLink, OrderReview, PayPalFailed, PaymentChecking, PaymentNotice, PaymentPaid } from './PaymentSteps';
import { useBasket } from './useBasket';
import { ASK_AFTER_MS, useDonation } from './useDonation';
import { usePayPalReady } from './usePayPalReady';

type FundRef = { slug: string; name: string; path: string; dailyRateGbp?: number };
type Field = { key: keyof DonorValues; label: string; autoComplete: string; type?: string };
type Errors = DonorErrors & { basket?: string };
const DETAIL_FIELDS: Field[] = [
  { key: 'firstName', label: 'First name', autoComplete: 'given-name' },
  { key: 'surname', label: 'Surname', autoComplete: 'family-name' },
  { key: 'email', label: 'Email address (for your receipt)', autoComplete: 'email', type: 'email' },
];
const ADDRESS_FIELDS: Field[] = [
  { key: 'houseNameOrNumber', label: 'House name or number', autoComplete: 'address-line1' },
  { key: 'street', label: 'Street', autoComplete: 'address-line2' },
  { key: 'town', label: 'Town or city', autoComplete: 'address-level2' },
];

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const copy = { ...record };
  delete copy[key];
  return copy;
}

/** What is wrong with one fund's amount, or null. The server checks the same (lib/donation/pricing.ts). */
function amountProblem(pence: number | null, minPence: number, dailyRateGbp?: number): string | null {
  // A fund priced by the day has no minimum gift, but must be whole days.
  const ratePence = dailyRateGbp ? toPence(dailyRateGbp) : null;
  if (ratePence) {
    const whole = pence !== null && pence >= ratePence && pence % ratePence === 0 && pence <= ratePence * 366;
    return whole ? null : `Enter an amount for whole days at ${formatPence(ratePence)} per day, from 1 to 366 days.`;
  }
  return pence !== null && pence >= minPence ? null : `Enter an amount of at least ${formatPence(minPence)}.`;
}

export default function Checkout({ funds, settings }: { funds: FundRef[]; settings: CheckoutSettings }) {
  const { lines, ready, update } = useBasket(funds.map((f) => f.slug));
  const [values, setValues] = useState<DonorValues>(EMPTY_DONOR);
  const [overseas, setOverseas] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [noPost, setNoPost] = useState(false);
  const [giftAid, setGiftAid] = useState(false);
  const [declaration, setDeclaration] = useState(false);
  const [phone, setPhone] = useState('');
  // Owner's decision (2026-12-06, #131): ticked by default, one tap to untick.
  const [contribution, setContribution] = useState(true);
  const [token, setToken] = useState('');
  const [resetSignal, setResetSignal] = useState(0);
  const [needsCheck, setNeedsCheck] = useState(false);
  const onToken = useCallback((t: string) => {
    setToken(t);
    if (t) setNeedsCheck(false);
  }, []);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [checked, setChecked] = useState(false);
  const online = settings.onlinePayment;
  const paypal = usePayPalReady(online);
  const slugs = useMemo(() => funds.map((f) => f.slug), [funds]);
  const { step, notice, sending, ...donation } = useDonation({ online, funds: slugs, onPaid: () => update([]), onDetails: setErrors });

  // Problems are listed at the top of a long form, and the form comes back after another step: take the reader there.
  const summary = useRef<HTMLDivElement>(null);
  const basketHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (Object.keys(errors).length) summary.current?.focus();
  }, [errors]);
  const lastStep = useRef(step.name);
  useEffect(() => {
    if (step.name === 'form' && lastStep.current !== 'form' && !notice) basketHeading.current?.focus();
    lastStep.current = step.name;
  }, [step.name, notice]);

  const fundsBySlug = new Map(funds.map((f) => [f.slug, f]));
  const minPence = settings.minimumGiftGbp ? toPence(settings.minimumGiftGbp) : 1;
  const basketTotal = totalPence(lines);

  const set = (key: keyof DonorValues) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [key]: e.target.value }));
    setChecked(false);
  };

  function changeAmount(line: BasketLine, text: string) {
    setEdits((e) => ({ ...e, [line.slug]: text }));
    const pence = parseAmount(text);
    const problem = amountProblem(pence, minPence, fundsBySlug.get(line.slug)?.dailyRateGbp);
    if (problem || pence === null) {
      setLineErrors((e) => ({ ...e, [line.slug]: problem ?? '' }));
      return;
    }
    setLineErrors((e) => without(e, line.slug));
    update(lines.map((l) => (l.slug === line.slug ? { ...l, amountPence: pence } : l)));
  }

  function remove(slug: string) {
    setEdits((e) => without(e, slug));
    setLineErrors((e) => without(e, slug));
    update(removeLine(lines, slug));
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    const donor = normaliseDonor(values);
    const found: Errors = validateDonor(donor, { giftAid, declared: declaration });
    const badPhone = phoneError(normalisePhone(phone));
    if (badPhone) found.phone = badPhone;
    // A basket saved before the minimum gift or a daily rate changed can hold an amount that is refused today.
    const stale = Object.fromEntries(
      lines.flatMap((l) => {
        const problem = amountProblem(l.amountPence, minPence, fundsBySlug.get(l.slug)?.dailyRateGbp);
        return problem ? [[l.slug, problem]] : [];
      }),
    );
    const badLines = { ...stale, ...lineErrors };
    setLineErrors(badLines);
    if (!lines.length) found.basket = 'Your basket is empty. Add a fund before you check out.';
    else if (Object.keys(badLines).length) found.basket = 'Check the amounts in your basket.';
    setErrors(found);
    const good = Object.keys(found).length === 0;
    setChecked(good);
    if (!good || !online) return;
    if (TURNSTILE_SITE_KEY && !token) {
      setNeedsCheck(true);
      return;
    }
    const answers = { lines, contribution, donor: { ...donor, phone: normalisePhone(phone) }, giftAid, declaration: giftAid && declaration, emailUpdates: marketing, noPost };
    void donation.start(answers, token).then(() => {
      // A verification token can only be used once.
      setToken('');
      setResetSignal((n) => n + 1);
    });
  }

  if (!ready) return <p>Loading your basket…</p>;

  if (step.name === 'review')
    return (
      <OrderReview
        order={step.order}
        paypal={paypal}
        notice={notice}
        leaving={donation.leaving}
        onPay={() => donation.pay(step.order)}
        onBack={donation.backToForm}
      />
    );
  if (step.name === 'checking') return <PaymentChecking workRef={step.workRef} unsure={step.unsure} asking={step.tries < ASK_AFTER_MS.length} onAsk={() => donation.askNow(step.workRef, step.order, step.unsure)} />;
  if (step.name === 'paid') return <PaymentPaid workRef={step.workRef} order={step.order} />;

  const errorList = Object.entries(errors) as [DonorField | 'basket', string][];
  const describe = (key: DonorField) => (errors[key] ? `checkout-${key}-error` : undefined);
  const fieldError = (key: DonorField) =>
    errors[key] ? (
      <p id={`checkout-${key}-error`} className="field-error">
        {errors[key]}
      </p>
    ) : null;
  const input = (f: Field) => (
    <div className="field" key={f.key}>
      <label htmlFor={`checkout-${f.key}`}>{f.label}</label>
      <input
        id={`checkout-${f.key}`}
        type={f.type ?? 'text'}
        autoComplete={f.autoComplete}
        value={values[f.key]}
        onChange={set(f.key)}
        aria-invalid={!!errors[f.key]}
        aria-describedby={describe(f.key)}
      />
      {fieldError(f.key)}
    </div>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="checkout">
      {errorList.length > 0 ? (
        <div role="alert" className="error-summary" ref={summary} tabIndex={-1}>
          <h2>There is a problem</h2>
          <ul>
            {errorList.map(([key, msg]) => (
              <li key={key}>
                <a href={key === 'basket' ? '#basket-heading' : `#checkout-${key}`}>{msg}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <section className="card" aria-labelledby="basket-heading">
        <h2 id="basket-heading" ref={basketHeading} tabIndex={-1}>Your donations</h2>
        {lines.length ? (
          <>
            <ul className="basket">
              {lines.map((line) => {
                const fund = fundsBySlug.get(line.slug);
                const inputId = `basket-${line.slug}`;
                return (
                  <li key={line.slug} className="basket__line">
                    <label htmlFor={inputId} className="basket__fund">
                      <Link href={fund?.path ?? '/donate/'}>{fund?.name ?? line.slug}</Link>
                    </label>
                    <span className="basket__amount">
                      <span aria-hidden="true">£</span>
                      <input
                        id={inputId}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={`Amount for ${fund?.name ?? line.slug} in pounds`}
                        value={edits[line.slug] ?? (line.amountPence / 100).toFixed(2)}
                        onChange={(e) => changeAmount(line, e.target.value)}
                        aria-invalid={!!lineErrors[line.slug]}
                        aria-describedby={lineErrors[line.slug] ? `${inputId}-error` : undefined}
                      />
                    </span>
                    <button
                      type="button"
                      className="basket__remove"
                      aria-label={`Remove ${fund?.name ?? line.slug}`}
                      onClick={() => remove(line.slug)}
                    >
                      Remove
                    </button>
                    {lineErrors[line.slug] ? (
                      <p id={`${inputId}-error`} className="field-error basket__error">
                        {lineErrors[line.slug]}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            <p className="basket__total">
              Donations: <strong>{formatPence(basketTotal)}</strong>
            </p>
          </>
        ) : (
          <p>Your basket is empty.</p>
        )}
        <p>
          <Link href="/donate/">Add another fund</Link> · Prefer to give monthly? Set up a{' '}
          <Link href="/bank-transfer/">standing order</Link>.
        </p>
      </section>

      <fieldset className="card">
        <legend>Your details</legend>
        <p className="note">
          We need your name, email and home address for your receipt and our donation records. We may also send you updates
          and appeals by post, unless you tick the box below.
        </p>
        <div className="field">
          <label htmlFor="checkout-title">Title (optional)</label>
          <select id="checkout-title" autoComplete="honorific-prefix" value={values.title} onChange={set('title')} aria-describedby={describe('title')}>
            {GIFT_AID_TITLES.map((t) => (
              <option key={t || 'none'} value={t}>
                {t || 'Choose a title'}
              </option>
            ))}
          </select>
          {fieldError('title')}
        </div>
        {DETAIL_FIELDS.map(input)}
        <div className="field">
          <label htmlFor="checkout-phone">Phone number (optional)</label>
          <input
            id="checkout-phone"
            type="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setChecked(false);
            }}
            aria-invalid={!!errors.phone}
            aria-describedby={describe('phone')}
          />
          {fieldError('phone')}
        </div>
        <fieldset className="checkout__address">
          <legend>Your home address</legend>
          <div className="field">
            <label htmlFor="checkout-country-choice">Country</label>
            <select
              id="checkout-country-choice"
              autoComplete="country-name"
              value={overseas ? 'other' : 'uk'}
              onChange={(e) => {
                const other = e.target.value === 'other';
                setOverseas(other);
                setValues((v) => ({ ...v, country: other ? '' : UK }));
                setChecked(false);
              }}
            >
              <option value="uk">{UK}</option>
              <option value="other">Another country</option>
            </select>
          </div>
          {overseas ? input({ key: 'country', label: 'Country name', autoComplete: 'country-name' }) : null}
          {ADDRESS_FIELDS.map(input)}
          {input({ key: 'postcode', label: overseas ? 'Postal code (if you have one)' : 'Postcode', autoComplete: 'postal-code' })}
        </fieldset>
        <div className="field field--checkbox">
          <input id="checkout-marketing" type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
          <label htmlFor="checkout-marketing">Send me updates about {SITE_NAME}’s work by email</label>
        </div>
        <div className="field field--checkbox">
          <input id="checkout-no-post" type="checkbox" checked={noPost} onChange={(e) => setNoPost(e.target.checked)} />
          <label htmlFor="checkout-no-post">Please don’t send me updates or appeals by post</label>
        </div>
      </fieldset>

      <fieldset className="card">
        <legend>Gift Aid</legend>
        <div className="field field--checkbox">
          <input id="checkout-giftaid" type="checkbox" checked={giftAid} onChange={(e) => setGiftAid(e.target.checked)} />
          <label htmlFor="checkout-giftaid">
            Boost my donation by 25% with Gift Aid{basketTotal ? ` (adds ${formatPence(giftAidPence(basketTotal))} at no cost to me)` : ''}
          </label>
        </div>
        {giftAid ? (
          <div id="checkout-giftaid-details">
            <p className="note">HMRC matches your declaration to your tax record using the UK home address above.</p>
            <div className="field field--checkbox">
              <input
                id="checkout-declaration"
                type="checkbox"
                checked={declaration}
                onChange={(e) => setDeclaration(e.target.checked)}
                aria-invalid={!!errors.declaration}
                aria-describedby={describe('declaration')}
              />
              <label htmlFor="checkout-declaration">{DECLARATION}</label>
            </div>
            {fieldError('declaration')}
            <p className="note">
              {DECLARATION_NOTES} {RETENTION_NOTE}
            </p>
          </div>
        ) : null}
      </fieldset>

      <section className="card checkout__pay" aria-labelledby="pay-heading">
        <h2 id="pay-heading">Payment</h2>
        {online && settings.donorContributionPercent ? (
          <div className="field field--checkbox">
            <input id="checkout-contribution" type="checkbox" checked={contribution} onChange={(e) => setContribution(e.target.checked)} />
            <label htmlFor="checkout-contribution">
              Add {settings.donorContributionPercent}% to my donation as a contribution to processing costs
            </label>
          </div>
        ) : null}
        {online ? (
          <p>You will see your total on the next step, before you pay.</p>
        ) : (
          <p className="checkout__total">
            Total to pay: <strong>{formatPence(basketTotal)}</strong>
          </p>
        )}
        <PaymentNotice notice={notice} />
        {online && paypal !== 'failed' ? <TurnstileWidget onToken={onToken} resetSignal={resetSignal} action="donate" /> : null}
        {needsCheck ? (
          <p role="alert" className="field-error">
            Please complete the verification check.
          </p>
        ) : null}
        {paypal === 'failed' ? null : (
          <button type="submit" className="button button--large" aria-disabled={sending}>
            {sending ? 'Please wait…' : 'Continue to payment'}
          </button>
        )}
        <div role="status" aria-live="polite">
          {sending ? <p className="note">Preparing your payment…</p> : null}
          {paypal === 'failed' ? (
            <p className="note">
              <PayPalFailed />
            </p>
          ) : null}
          {checked && !online ? (
            <p className="note">
              Thank you. Online payment is not switched on yet, so nothing has been sent or charged. You can give now by{' '}
              <Link href="/bank-transfer/">bank transfer or standing order</Link>, using each fund’s name as the reference. For
              help, email <ContactLink />.
            </p>
          ) : null}
        </div>
        <p className="note">
          Your details are used for your receipt, our donation records, post about our work (unless you opt out) and, if you
          add it, your Gift Aid declaration. We keep them for 4 years from your last donation. See our{' '}
          <Link href="/privacy-policy/">Privacy Policy</Link> and <Link href="/100-donation-policy/">100% Donation Policy</Link>.
        </p>
      </section>
    </form>
  );
}
