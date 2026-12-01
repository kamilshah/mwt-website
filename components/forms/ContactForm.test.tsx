import { fireEvent, render, screen } from '@testing-library/react';
import ContactForm, { buildMailto, validateContact, type ContactValues } from './ContactForm';
import { CONTACT_EMAIL } from '@/lib/site';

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

describe('validateContact (REQ-CORE-INFO-001)', () => {
  it('accepts valid input', () => {
    expect(validateContact(VALID)).toEqual({});
  });

  it('requires name, a valid email, a message and the right answer', () => {
    const errors = validateContact({ ...VALID, name: ' ', email: 'not-an-email', message: 'short', verify: '27' });
    expect(Object.keys(errors).sort()).toEqual(['email', 'message', 'name', 'verify']);
  });

  it('asks people not to send phone numbers or postcodes', () => {
    const phoneLike = ['07000', '000000'].join(' ');
    expect(validateContact({ ...VALID, message: `Call me on ${phoneLike} please` }).message).toMatch(/phone numbers/);
    const postcodeLike = ['AB1', '2CD'].join(' ');
    expect(validateContact({ ...VALID, message: `I live near ${postcodeLike} thanks` }).message).toMatch(/postcodes/);
  });
});

describe('ContactForm', () => {
  it('builds a mailto link to the public address with the visitor details in the body', () => {
    const url = buildMailto(VALID);
    expect(url.startsWith(`mailto:${CONTACT_EMAIL}?subject=Gift%20Aid&body=`)).toBe(true);
    const body = new URL(url).searchParams.get('body');
    expect(body).toContain('A question about Gift Aid.');
    expect(body).toContain('From: Dr A Visitor');
    expect(body).toContain(`Reply to: ${VISITOR_EMAIL}`);
  });

  it('shows accessible errors and does not open the email app when input is invalid', () => {
    const navigate = vi.fn();
    render(<ContactForm navigate={navigate} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open in my email app' }));
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('There is a problem');
    expect(screen.getByLabelText('Name')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Enter your name.');
  });

  it('opens the email app for valid input without storing, logging or sending anything', () => {
    const navigate = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const log = vi.spyOn(console, 'log');
    render(<ContactForm navigate={navigate} />);
    fill(VALID);
    fireEvent.click(screen.getByRole('button', { name: 'Open in my email app' }));
    expect(navigate).toHaveBeenCalledWith(buildMailto(VALID));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('does not ask for a phone number, address or postcode', () => {
    render(<ContactForm navigate={() => {}} />);
    for (const label of [/phone/i, /^address/i, /street/i, /city/i, /post ?code/i]) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  });
});
