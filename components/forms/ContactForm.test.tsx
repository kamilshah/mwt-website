import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ContactForm, { CONTACT_ENDPOINT } from './ContactForm';
import { type ContactValues, validateContact } from '@/lib/contact/validate';

// Synthetic test values only (no real person). The address is assembled at runtime.
const VISITOR_EMAIL = ['visitor', 'example.org'].join('@');
const VALID: ContactValues = {
  title: 'Dr',
  name: 'A Visitor',
  email: VISITOR_EMAIL,
  subject: 'Gift Aid',
  message: 'A question about Gift Aid.',
  verify: '28',
};

function fill(values: Partial<ContactValues>) {
  const labels: Record<keyof ContactValues, string | RegExp> = {
    title: 'Title (optional)',
    name: 'Name',
    email: 'Email address',
    subject: 'Subject',
    message: 'Message',
    verify: /twenty five plus three/i,
  };
  for (const [key, value] of Object.entries(values) as [keyof ContactValues, string][]) {
    fireEvent.change(screen.getByLabelText(labels[key]), { target: { value } });
  }
}

const ok = () => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }));

describe('validateContact (REQ-CORE-INFO-001)', () => {
  it('accepts valid input', () => {
    expect(validateContact(VALID)).toEqual({});
  });

  it('requires name, a valid email, a message and the right answer, and a listed title', () => {
    const errors = validateContact({ ...VALID, title: 'Lord', name: ' ', email: 'not-an-email', message: 'short', verify: '27' });
    expect(Object.keys(errors).sort()).toEqual(['email', 'message', 'name', 'title', 'verify']);
  });

  it('asks people not to send phone numbers or postcodes', () => {
    const phoneLike = ['07000', '000000'].join(' ');
    expect(validateContact({ ...VALID, message: `Call me on ${phoneLike} please` }).message).toMatch(/phone numbers/);
    const postcodeLike = ['AB1', '2CD'].join(' ');
    expect(validateContact({ ...VALID, message: `I live near ${postcodeLike} thanks` }).message).toMatch(/postcodes/);
  });

  it('never repeats what the visitor typed in an error message', () => {
    const errors = validateContact({ ...VALID, name: 'x'.repeat(101), email: 'bad-address-value' });
    expect(JSON.stringify(errors)).not.toContain('bad-address-value');
    expect(JSON.stringify(errors)).not.toContain('xxxx');
  });
});

describe('ContactForm', () => {
  it('shows accessible errors and sends nothing when input is invalid', () => {
    const post = vi.fn(ok);
    render(<ContactForm post={post} />);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('There is a problem');
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Enter your name.');
  });

  it('posts valid input to the internal endpoint and confirms, without storing or logging anything', async () => {
    const post = vi.fn(ok);
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const log = vi.spyOn(console, 'log');
    render(<ContactForm post={post} />);
    fill(VALID);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Your message has been sent'));
    expect(post).toHaveBeenCalledTimes(1);
    const [url, init] = post.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(CONTACT_ENDPOINT);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual(VALID);
    expect(setItem).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Name')).toHaveValue('');
  });

  it('shows server-side field errors', async () => {
    const post = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify({ ok: false, errors: { email: 'Enter an email address in the correct format, with an @ and a domain.' } }), { status: 422 })),
    );
    render(<ContactForm post={post} />);
    fill(VALID);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('correct format'));
  });

  it('offers the public email address if sending fails', async () => {
    const post = vi.fn(() => Promise.resolve(new Response('{}', { status: 502 })));
    render(<ContactForm post={post} />);
    fill(VALID);
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('could not send your message'));
    expect(screen.getByRole('link', { name: 'info@mercywelfaretrust.com' })).toHaveAttribute('href', 'mailto:info@mercywelfaretrust.com');
  });

  it('does not ask for a phone number, address or postcode', () => {
    render(<ContactForm />);
    for (const label of [/phone/i, /^address/i, /street/i, /city/i, /post ?code/i]) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  });
});
