import { fireEvent, render, screen } from '@testing-library/react';
import ContactForm, { buildMailto } from './ContactForm';

describe('ContactForm', () => {
  it('builds a mailto link to info@mercywelfaretrust.com', () => {
    expect(buildMailto('Gift Aid', 'Hello there')).toBe('mailto:info@mercywelfaretrust.com?subject=Gift%20Aid&body=Hello%20there');
  });

  it('opens the email app without storing or sending anything', () => {
    const navigate = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<ContactForm navigate={navigate} />);
    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open in my email app' }));
    expect(navigate).toHaveBeenCalledWith('mailto:info@mercywelfaretrust.com?subject=General%20enquiry&body=A%20question');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('does not ask for name, phone, address or postcode', () => {
    render(<ContactForm navigate={() => {}} />);
    for (const label of [/name/i, /phone/i, /address/i, /post ?code/i]) {
      expect(screen.queryByLabelText(label)).toBeNull();
    }
  });
});
