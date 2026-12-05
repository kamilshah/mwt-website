'use client';

import Link from 'next/link';
import { type FormEvent, useCallback, useState } from 'react';
import TurnstileWidget, { TURNSTILE_SITE_KEY } from '@/components/forms/TurnstileWidget';
import {
  type ContactErrors,
  type ContactField,
  type ContactValues,
  SUBJECTS,
  TITLES,
  VERIFY_QUESTION,
  validateContact,
} from '@/lib/contact/validate';
import { CONTACT_EMAIL } from '@/lib/site';

export const CONTACT_ENDPOINT = '/api/contact';

/** T-012: "Email me a copy" is offered only when switched on at build time and the spam check is on. */
const COPY_ENABLED = process.env.NEXT_PUBLIC_CONTACT_COPY_ENABLED === 'true' && Boolean(TURNSTILE_SITE_KEY);
/** T-011: set when queries are also kept in the queries Sheet, so the notice tells visitors. */
const QUERIES_STORED = process.env.NEXT_PUBLIC_QUERIES_STORED === 'true';

type Status = 'idle' | 'sending' | 'sent' | 'failed' | 'verify-again';
type Post = (url: string, init: RequestInit) => Promise<Response>;

const EMPTY: ContactValues = { title: '', name: '', email: '', subject: SUBJECTS[0], message: '', verify: '' };

export default function ContactForm({ post = (url, init) => fetch(url, init) }: { post?: Post }) {
  const [values, setValues] = useState<ContactValues>(EMPTY);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [token, setToken] = useState('');
  const [resetSignal, setResetSignal] = useState(0);
  const [needsCheck, setNeedsCheck] = useState(false);
  const [sendCopy, setSendCopy] = useState(false);
  const onToken = useCallback((t: string) => {
    setToken(t);
    if (t) setNeedsCheck(false);
  }, []);

  const set = (key: ContactField) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validateContact(values);
    setErrors(found);
    setSubmitted(true);
    if (Object.keys(found).length > 0) return;
    if (TURNSTILE_SITE_KEY && !token) {
      setNeedsCheck(true);
      return;
    }

    setStatus('sending');
    try {
      const res = await post(CONTACT_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...values,
          ...(TURNSTILE_SITE_KEY ? { turnstileToken: token } : {}),
          ...(COPY_ENABLED && sendCopy ? { sendCopy: true } : {}),
        }),
      });
      // A Turnstile token can only be used once.
      if (TURNSTILE_SITE_KEY) {
        setToken('');
        setResetSignal((n) => n + 1);
      }
      if (res.ok) {
        setStatus('sent');
        setValues(EMPTY);
        setSendCopy(false);
        setSubmitted(false);
        return;
      }
      // The server re-validates; show its (fixed-wording) field errors if any.
      const body = (await res.json().catch(() => ({}))) as { errors?: ContactErrors; code?: string };
      if (res.status === 422 && body.errors) {
        setErrors(body.errors);
        setStatus('idle');
        return;
      }
      // The server checked the Turnstile token and it had expired or been used: the widget has been reset above.
      if (res.status === 403 && body.code === 'verification') {
        setStatus('verify-again');
        return;
      }
      setStatus('failed');
    } catch {
      setStatus('failed');
    }
  }

  const errorList = Object.entries(errors) as [ContactField, string][];
  const describe = (key: ContactField) => (errors[key] ? `contact-${key}-error` : undefined);
  const fieldError = (key: ContactField) =>
    errors[key] ? (
      <p id={`contact-${key}-error`} className="field-error">
        {errors[key]}
      </p>
    ) : null;

  return (
    <form onSubmit={onSubmit} className="card" noValidate aria-describedby="contact-privacy">
      {submitted && errorList.length > 0 ? (
        <div role="alert" className="error-summary">
          <h2>There is a problem</h2>
          <ul>
            {errorList.map(([key, msg]) => (
              <li key={key}>
                <a href={`#contact-${key}`}>{msg}</a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="field">
        <label htmlFor="contact-title">Title (optional)</label>
        <select id="contact-title" value={values.title} onChange={set('title')}>
          {TITLES.map((t) => (
            <option key={t || 'none'} value={t}>
              {t || 'Choose a title'}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="contact-name">Name</label>
        <input id="contact-name" autoComplete="name" value={values.name} onChange={set('name')} aria-invalid={!!errors.name} aria-describedby={describe('name')} />
        {fieldError('name')}
      </div>
      <div className="field">
        <label htmlFor="contact-email">Email address</label>
        <input id="contact-email" type="email" autoComplete="email" value={values.email} onChange={set('email')} aria-invalid={!!errors.email} aria-describedby={describe('email')} />
        {fieldError('email')}
      </div>
      <div className="field">
        <label htmlFor="contact-subject">Subject</label>
        <select id="contact-subject" value={values.subject} onChange={set('subject')} aria-invalid={!!errors.subject} aria-describedby={describe('subject')}>
          {SUBJECTS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        {fieldError('subject')}
      </div>
      <div className="field">
        <label htmlFor="contact-message">Message</label>
        <textarea id="contact-message" rows={6} value={values.message} onChange={set('message')} aria-invalid={!!errors.message} aria-describedby={describe('message')} />
        {fieldError('message')}
      </div>
      <div className="field">
        <label htmlFor="contact-verify">{VERIFY_QUESTION}</label>
        <input id="contact-verify" inputMode="numeric" value={values.verify} onChange={set('verify')} aria-invalid={!!errors.verify} aria-describedby={describe('verify')} />
        {fieldError('verify')}
      </div>

      {COPY_ENABLED ? (
        <div className="field field--checkbox">
          <input id="contact-copy" type="checkbox" checked={sendCopy} onChange={(e) => setSendCopy(e.target.checked)} />
          <label htmlFor="contact-copy">Email me a copy of my message</label>
        </div>
      ) : null}

      <TurnstileWidget onToken={onToken} resetSignal={resetSignal} action="contact" />
      {needsCheck ? (
        <p role="alert" className="field-error">
          Please complete the verification check.
        </p>
      ) : null}

      <p id="contact-privacy">
        {QUERIES_STORED ? (
          <>
            Your message is sent securely to {CONTACT_EMAIL} and kept in our secure records for 12 months so we can follow it
            up. See our <Link href="/privacy-policy/">Privacy Policy</Link>.
          </>
        ) : (
          <>
            Your message is sent securely to {CONTACT_EMAIL} so we can reply by email. This website does not store or log what
            you type.
          </>
        )}{' '}
        Please do not include phone numbers, addresses, or bank or card details.
      </p>
      <button type="submit" className="button" disabled={status === 'sending'}>
        {status === 'sending' ? 'Sending…' : 'Send message'}
      </button>
      <div role="status" aria-live="polite">
        {status === 'sent' ? <p className="note">Thank you. Your message has been sent and we will reply by email.</p> : null}
        {status === 'verify-again' ? (
          <p className="note">The verification check expired or did not work. Please complete it again, then press the button to send.</p>
        ) : null}
        {status === 'failed' ? (
          <p className="note">
            Sorry, we could not send your message just now. Please try again later or email us at{' '}
            <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
          </p>
        ) : null}
      </div>
    </form>
  );
}
