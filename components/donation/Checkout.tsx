'use client';

// T-051: the basket and checkout form (REQ-PAY-001). Name, email and home address are required from every donor
// (owner, 2026-12-02) for receipts and, unless they opt out, updates and appeals by post. Payment is not built yet (T-052): the form checks the
// details and then explains how to give today. Personal details stay in this component's memory only:
// they are never written to browser storage, put in a URL or sent anywhere by this page.
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import {
  type BasketLine,
  type CheckoutSettings,
  coverFeePence,
  formatPence,
  giftAidPence,
  parseAmount,
  removeLine,
  toPence,
  totalPence,
} from '@/lib/donation/basket';
import { DECLARATION, DECLARATION_NOTES, RETENTION_NOTE } from '@/lib/giftaid/declaration';
import { GIFT_AID_TITLES } from '@/lib/giftaid/validate';
import { type DonorErrors, type DonorField, type DonorValues, EMPTY_DONOR, normaliseDonor, UK, validateDonor } from '@/lib/donation/donor';
import { CONTACT_EMAIL, SITE_NAME } from '@/lib/site';
import { useBasket } from './useBasket';
import { usePayPalScript } from './usePayPalScript';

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

export default function Checkout({ funds, settings }: { funds: FundRef[]; settings: CheckoutSettings }) {
  const { lines, ready, update } = useBasket(funds.map((f) => f.slug));
  const [values, setValues] = useState<DonorValues>(EMPTY_DONOR);
  const [overseas, setOverseas] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [noPost, setNoPost] = useState(false);
  const [giftAid, setGiftAid] = useState(false);
  const [declaration, setDeclaration] = useState(false);
  // Owner's decision (2026-12-02): ticked by default, with the fee and total always shown by the button.
  const [coverFee, setCoverFee] = useState(true);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Errors>({});
  const [checked, setChecked] = useState(false);
  const paypal = usePayPalScript(settings.onlinePayment);

  const fundsBySlug = new Map(funds.map((f) => [f.slug, f]));
  const minPence = settings.minimumGiftGbp ? toPence(settings.minimumGiftGbp) : 1;
  const donation = totalPence(lines);
  const fee = coverFeePence(donation, settings.processingFee);
  const total = donation + (coverFee && fee ? fee : 0);

  const set = (key: keyof DonorValues) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [key]: e.target.value }));
    setChecked(false);
  };

  function changeAmount(line: BasketLine, text: string) {
    setEdits((e) => ({ ...e, [line.slug]: text }));
    // A fund priced by the day has no minimum gift, but must be whole days: the server checks the same (lib/donation/pricing.ts).
    const dailyRate = fundsBySlug.get(line.slug)?.dailyRateGbp;
    const ratePence = dailyRate ? toPence(dailyRate) : null;
    const pence = parseAmount(text, ratePence ?? minPence);
    if (pence === null || (ratePence && (pence % ratePence !== 0 || pence > ratePence * 366))) {
      const message = ratePence
        ? `Enter an amount for whole days at ${formatPence(ratePence)} per day, from 1 to 366 days.`
        : `Enter an amount of at least ${formatPence(minPence)}.`;
      setLineErrors((e) => ({ ...e, [line.slug]: message }));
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
    const found: Errors = validateDonor(normaliseDonor(values), { giftAid, declared: declaration });
    if (!lines.length) found.basket = 'Your basket is empty. Add a fund before you check out.';
    else if (Object.keys(lineErrors).length) found.basket = 'Check the amounts in your basket.';
    setErrors(found);
    setChecked(Object.keys(found).length === 0);
  }

  if (!ready) return <p>Loading your basket…</p>;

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
        <div role="alert" className="error-summary">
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
        <h2 id="basket-heading">Your donations</h2>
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
              Donations: <strong>{formatPence(donation)}</strong>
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
            Boost my donation by 25% with Gift Aid{donation ? ` (adds ${formatPence(giftAidPence(donation))} at no cost to me)` : ''}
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
        {fee ? (
          <div className="field field--checkbox">
            <input id="checkout-fee" type="checkbox" checked={coverFee} onChange={(e) => setCoverFee(e.target.checked)} />
            <label htmlFor="checkout-fee">
              Add {formatPence(fee)} to cover the payment processing fee, so the charity receives your full donation
            </label>
          </div>
        ) : null}
        <p className="checkout__total">
          Total to pay: <strong>{formatPence(total)}</strong>
          {fee && coverFee ? ` (donations ${formatPence(donation)} + processing fee ${formatPence(fee)})` : ''}
        </p>
        {paypal === 'failed' ? null : (
          <button type="submit" className="button button--large">
            Continue to payment
          </button>
        )}
        <div role="status" aria-live="polite">
          {paypal === 'failed' ? (
            <p className="note">
              We can’t reach PayPal at the moment, so you can’t pay online. Nothing has been charged. You can try again later, or
              give now by <Link href="/bank-transfer/">bank transfer or standing order</Link>, using each fund’s name as the
              reference. For help, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
            </p>
          ) : null}
          {checked && !settings.onlinePayment ? (
            <p className="note">
              Thank you. Online payment is not switched on yet, so nothing has been sent or charged. You can give now by{' '}
              <Link href="/bank-transfer/">bank transfer or standing order</Link>, using each fund’s name as the reference. For
              help, email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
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
