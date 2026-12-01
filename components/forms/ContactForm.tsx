'use client';

import { type FormEvent, useState } from 'react';
import { CONTACT_EMAIL } from '@/lib/site';

const SUBJECTS = ['General enquiry', 'Donations and receipts', 'Gift Aid', 'Volunteering'];

/** Builds a mailto: link. Nothing is stored, logged or sent by the website itself. */
export function buildMailto(subject: string, message: string): string {
  const params = new URLSearchParams({ subject, body: message });
  return `mailto:${CONTACT_EMAIL}?${params.toString().replace(/\+/g, '%20')}`;
}

export default function ContactForm({ navigate = (url: string) => window.location.assign(url) }: { navigate?: (url: string) => void }) {
  const [subject, setSubject] = useState(SUBJECTS[0]);
  const [message, setMessage] = useState('');

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    navigate(buildMailto(subject, message));
  }

  return (
    <form onSubmit={onSubmit} className="card" aria-describedby="contact-privacy">
      <div className="field">
        <label htmlFor="contact-subject">Subject</label>
        <select id="contact-subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
          {SUBJECTS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="contact-message">Message</label>
        <textarea id="contact-message" rows={6} required value={message} onChange={(e) => setMessage(e.target.value)} />
      </div>
      <p id="contact-privacy">
        This opens your own email app with your message addressed to {CONTACT_EMAIL}. This website does not store, log or
        send anything you type. Please do not include bank or card details.
      </p>
      <button type="submit" className="button">
        Open in my email app
      </button>
      <p>
        If your email app does not open, use this <a href={buildMailto(subject, message)}>email link</a>.
      </p>
    </form>
  );
}
