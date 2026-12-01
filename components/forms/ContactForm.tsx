'use client';

import { type FormEvent, useState } from 'react';
import { CONTACT_EMAIL } from '@/lib/site';

export const TITLES = ['', 'Mr', 'Mrs', 'Miss', 'Ms', 'Dr'];
export const SUBJECTS = ['General enquiry', 'Donations and receipts', 'Gift Aid', 'Volunteering'];

/** Simple human check (the old site used a sum). It runs only in the browser. */
export const VERIFY_QUESTION = 'What is twenty five plus three?';
const VERIFY_ANSWER = 28;

export type ContactValues = {
  title: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  verify: string;
};

export type ContactErrors = Partial<Record<keyof ContactValues, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Phone numbers and postcodes are not wanted: a message that looks like it contains one is flagged.
const PHONE_RE = /(?:\+?\d[\s-]?){10,}/;
const POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;

export function validateContact(v: ContactValues): ContactErrors {
  const errors: ContactErrors = {};
  if (!v.name.trim()) errors.name = 'Enter your name.';
  else if (v.name.trim().length > 100) errors.name = 'Name must be 100 characters or fewer.';
  if (!EMAIL_RE.test(v.email.trim())) errors.email = 'Enter an email address in the correct format, with an @ and a domain.';
  if (!SUBJECTS.includes(v.subject)) errors.subject = 'Choose a subject.';
  const message = v.message.trim();
  if (message.length < 10) errors.message = 'Enter a message of at least 10 characters.';
  else if (message.length > 2000) errors.message = 'Message must be 2,000 characters or fewer.';
  else if (PHONE_RE.test(message) || POSTCODE_RE.test(message))
    errors.message = 'Please remove phone numbers, addresses and postcodes. We will reply by email.';
  if (Number(v.verify.trim()) !== VERIFY_ANSWER) errors.verify = 'Enter the answer as a number.';
  return errors;
}

/** Builds the mailto: link. The details go only into the visitor's own email app. */
export function buildMailto(v: Pick<ContactValues, 'title' | 'name' | 'email' | 'subject' | 'message'>): string {
  const from = [v.title, v.name.trim()].filter(Boolean).join(' ');
  const body = `${v.message.trim()}\n\nFrom: ${from}\nReply to: ${v.email.trim()}`;
  const params = new URLSearchParams({ subject: v.subject, body });
  return `mailto:${CONTACT_EMAIL}?${params.toString().replace(/\+/g, '%20')}`;
}

const EMPTY: ContactValues = { title: '', name: '', email: '', subject: SUBJECTS[0], message: '', verify: '' };

export default function ContactForm({ navigate = (url: string) => window.location.assign(url) }: { navigate?: (url: string) => void }) {
  const [values, setValues] = useState<ContactValues>(EMPTY);
  const [errors, setErrors] = useState<ContactErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [mailto, setMailto] = useState<string | null>(null);

  const set = (key: keyof ContactValues) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [key]: e.target.value }));

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const found = validateContact(values);
    setErrors(found);
    setSubmitted(true);
    if (Object.keys(found).length === 0) {
      const url = buildMailto(values);
      setMailto(url);
      navigate(url);
    } else {
      setMailto(null);
    }
  }

  const errorList = Object.entries(errors) as [keyof ContactValues, string][];
  const describe = (key: keyof ContactValues) => (errors[key] ? `contact-${key}-error` : undefined);
  const fieldError = (key: keyof ContactValues) =>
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

      <p id="contact-privacy">
        When you press the button, your own email app opens with your message addressed to {CONTACT_EMAIL}. This website does
        not store, log or send anything you type. Please do not include phone numbers, addresses, or bank or card details.
      </p>
      <button type="submit" className="button">
        Open in my email app
      </button>
      {mailto ? (
        <p role="status" className="note">
          Your email app should now open. If it did not, use this <a href={mailto}>email link</a>.
        </p>
      ) : null}
    </form>
  );
}
