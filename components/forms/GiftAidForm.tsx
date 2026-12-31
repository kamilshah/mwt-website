'use client';

// T-042: online Gift Aid declaration form. Shown only when switched on at build time and the Turnstile
// spam check is configured (app/gift-aid-form/page.tsx). Posts to /api/gift-aid; nothing is stored in the
// browser and nothing is sent to analytics.

import Link from 'next/link';
import { type FormEvent, useCallback, useState } from 'react';
import TurnstileWidget from '@/components/forms/TurnstileWidget';
import { DECLARATION, DECLARATION_NOTES, RETENTION_NOTE } from '@/lib/giftaid/declaration';
import {
  GIFT_AID_TITLES,
  type GiftAidErrors,
  type GiftAidField,
  type GiftAidValues,
  normaliseGiftAid,
  validateGiftAid,
} from '@/lib/giftaid/validate';
import { CONTACT_EMAIL } from '@/lib/site';
import { report } from '@/lib/telemetry/browser';
import { describeError } from '@/lib/telemetry/events';

export const GIFT_AID_ENDPOINT = '/api/gift-aid';

type Status = 'idle' | 'sending' | 'sent' | 'failed' | 'verify-again';
type Post = (url: string, init: RequestInit) => Promise<Response>;
type Field = { key: keyof GiftAidValues; label: string; autoComplete: string; type?: string };

const EMPTY: GiftAidValues = { title: '', firstName: '', surname: '', houseNameOrNumber: '', street: '', town: '', postcode: '', email: '' };

const NAME_FIELDS: Field[] = [
  { key: 'firstName', label: 'First name', autoComplete: 'given-name' },
  { key: 'surname', label: 'Surname', autoComplete: 'family-name' },
];
const ADDRESS_FIELDS: Field[] = [
  { key: 'houseNameOrNumber', label: 'House name or number', autoComplete: 'address-line1' },
  { key: 'street', label: 'Street', autoComplete: 'address-line2' },
  { key: 'town', label: 'Town or city', autoComplete: 'address-level2' },
  { key: 'postcode', label: 'Postcode', autoComplete: 'postal-code' },
];

export default function GiftAidForm({ post = (url, init) => fetch(url, init) }: { post?: Post }) {
  const [values, setValues] = useState<GiftAidValues>(EMPTY);
  const [declaration, setDeclaration] = useState(false);
  const [errors, setErrors] = useState<GiftAidErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [result, setResult] = useState<{ reference: string; confirmationSent: boolean } | null>(null);
  const [token, setToken] = useState('');
  const [resetSignal, setResetSignal] = useState(0);
  const [needsCheck, setNeedsCheck] = useState(false);
  const onToken = useCallback((t: string) => {
    setToken(t);
    if (t) setNeedsCheck(false);
  }, []);

  const set = (key: keyof GiftAidValues) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validateGiftAid(normaliseGiftAid(values), declaration);
    setErrors(found);
    setSubmitted(true);
    if (Object.keys(found).length > 0) return;
    if (!token) {
      setNeedsCheck(true);
      return;
    }
    setStatus('sending');
    try {
      const res = await post(GIFT_AID_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, declaration: true, turnstileToken: token }),
      });
      // A Turnstile token can only be used once.
      setToken('');
      setResetSignal((n) => n + 1);
      const body = (await res.json().catch(() => ({}))) as { reference?: string; confirmationSent?: boolean; errors?: GiftAidErrors; code?: string };
      if (res.ok && body.reference) {
        setResult({ reference: body.reference, confirmationSent: body.confirmationSent === true });
        setStatus('sent');
        setValues(EMPTY);
        setDeclaration(false);
        setSubmitted(false);
        return;
      }
      if (res.status === 422 && body.errors) {
        setErrors(body.errors);
        setSubmitted(true);
        setStatus('idle');
        return;
      }
      // The server checked the Turnstile token and it had expired or been used: the widget has been reset above.
      if (res.status === 403 && body.code === 'verification') {
        setStatus('verify-again');
        return;
      }
      setStatus('failed');
    } catch (error) {
      report('form-unreachable', { code: describeError(error).code }); // trial site only (T-120)
      setStatus('failed');
    }
  }

  if (status === 'sent' && result) {
    return (
      <div className="card" role="status" aria-live="polite">
        <h2>Thank you</h2>
        <p>
          Your Gift Aid declaration has been saved. Your reference is <strong>{result.reference}</strong>.
        </p>
        <p>
          {result.confirmationSent
            ? 'We have emailed you a confirmation with the declaration and your details. Please check them.'
            : `We could not send your confirmation email just now. Please email ${CONTACT_EMAIL} with your reference if you would like a copy.`}
        </p>
      </div>
    );
  }

  const errorList = Object.entries(errors) as [GiftAidField, string][];
  const describe = (key: GiftAidField) => (errors[key] ? `giftaid-${key}-error` : undefined);
  const fieldError = (key: GiftAidField) =>
    errors[key] ? (
      <p id={`giftaid-${key}-error`} className="field-error">
        {errors[key]}
      </p>
    ) : null;
  const input = (f: Field) => (
    <div className="field" key={f.key}>
      <label htmlFor={`giftaid-${f.key}`}>{f.label}</label>
      <input
        id={`giftaid-${f.key}`}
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
    <form onSubmit={onSubmit} className="card" noValidate aria-describedby="giftaid-privacy">
      {submitted && errorList.length > 0 ? (
        <div role="alert" className="error-summary">
          <h2>There is a problem</h2>
          <ul>
            {errorList.map(([key, msg]) => (
              <li key={key}>
                <a href={`#giftaid-${key}`}>{msg}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <fieldset>
        <legend>Your name</legend>
        <div className="field">
          <label htmlFor="giftaid-title">Title (optional)</label>
          <select id="giftaid-title" autoComplete="honorific-prefix" value={values.title} onChange={set('title')} aria-describedby={describe('title')}>
            {GIFT_AID_TITLES.map((t) => (
              <option key={t || 'none'} value={t}>
                {t || 'Choose a title'}
              </option>
            ))}
          </select>
          {fieldError('title')}
        </div>
        {NAME_FIELDS.map(input)}
      </fieldset>

      <fieldset>
        <legend>Your home address</legend>
        <p className="note">HMRC needs your home address to match your declaration to your tax record. UK addresses only.</p>
        {ADDRESS_FIELDS.map(input)}
      </fieldset>

      {input({ key: 'email', label: 'Email address (for your confirmation)', autoComplete: 'email', type: 'email' })}

      <fieldset>
        <legend>Declaration</legend>
        <div className="field field--checkbox">
          <input
            id="giftaid-declaration"
            type="checkbox"
            checked={declaration}
            onChange={(e) => setDeclaration(e.target.checked)}
            aria-invalid={!!errors.declaration}
            aria-describedby={describe('declaration')}
          />
          <label htmlFor="giftaid-declaration">{DECLARATION}</label>
        </div>
        {fieldError('declaration')}
        <p>{DECLARATION_NOTES}</p>
      </fieldset>

      <TurnstileWidget onToken={onToken} resetSignal={resetSignal} action="gift-aid" />
      {needsCheck ? (
        <p role="alert" className="field-error">
          Please complete the verification check.
        </p>
      ) : null}

      <p id="giftaid-privacy">
        Your declaration is sent securely and kept in our private Gift Aid records so we can claim Gift Aid from HMRC. We email a
        confirmation to you and to our Gift Aid team. {RETENTION_NOTE} See our <Link href="/privacy-policy/">Privacy Policy</Link>.
      </p>
      <button type="submit" className="button" disabled={status === 'sending'}>
        {status === 'sending' ? 'Sending…' : 'Make my Gift Aid declaration'}
      </button>
      <div role="status" aria-live="polite">
        {status === 'verify-again' ? (
          <p className="note">The verification check expired or did not work. Please complete it again, then press the button to send.</p>
        ) : null}
        {status === 'failed' ? (
          <p className="note">
            Sorry, we could not save your declaration just now. Please try again later or email us at{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        ) : null}
      </div>
    </form>
  );
}
