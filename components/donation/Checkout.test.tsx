import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { SAMPLE_POSTCODE } from '../../tests/helpers/privacy-samples.mjs';
import { BASKET_KEY, type CheckoutSettings } from '@/lib/donation/basket';
import { DECLARATION } from '@/lib/giftaid/declaration';
import AddToBasket from './AddToBasket';
import Checkout from './Checkout';

// T-051 (REQ-PAY-001). Synthetic donor values only; the postcode is assembled at runtime.
const DONOR_EMAIL = ['donor', 'example.org'].join('@');
const FUNDS = [
  { slug: 'zakat', name: 'Zakat', path: '/product/zakat/' },
  { slug: 'fidya', name: 'Fidyah', path: '/product/fidya/' },
];
const SLUGS = FUNDS.map((f) => f.slug);
const TBD: CheckoutSettings = { suggestedAmountsGbp: null, minimumGiftGbp: null, processingFee: null, onlinePayment: false };

const stored = () => JSON.parse(window.localStorage.getItem(BASKET_KEY) ?? '[]');
const seed = (lines: unknown) => window.localStorage.setItem(BASKET_KEY, JSON.stringify(lines));

afterEach(() => window.localStorage.clear());

function fillDetails({ postcode = SAMPLE_POSTCODE } = {}) {
  const values: Record<string, string> = {
    'First name': 'Aisha',
    Surname: 'Khan',
    'Email address (for your receipt)': DONOR_EMAIL,
    'House name or number': 'Rose Cottage',
    Street: 'Example Lane',
    'Town or city': 'Example Town',
  };
  for (const [label, value] of Object.entries(values)) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  if (postcode) fireEvent.change(screen.getByLabelText('Postcode'), { target: { value: postcode } });
}

describe('AddToBasket', () => {
  it('adds a typed amount, then updates the same fund instead of adding it twice', () => {
    render(<AddToBasket slug="zakat" name="Zakat" knownSlugs={SLUGS} settings={TBD} />);
    expect(screen.queryByRole('group', { name: 'Suggested amounts' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Amount (£)'), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(stored()).toEqual([{ slug: 'zakat', amountPence: 4000 }]);
    expect(screen.getByRole('status')).toHaveTextContent('Zakat: £40.00 added to your basket.');
    fireEvent.change(screen.getByLabelText('Amount (£)'), { target: { value: '55.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update basket' }));
    expect(stored()).toEqual([{ slug: 'zakat', amountPence: 5550 }]);
  });

  it('rejects an invalid amount with a message tied to the field', () => {
    render(<AddToBasket slug="zakat" name="Zakat" knownSlugs={SLUGS} settings={TBD} />);
    fireEvent.change(screen.getByLabelText('Amount (£)'), { target: { value: 'ten' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(screen.getByLabelText('Amount (£)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Enter an amount in pounds/)).toBeInTheDocument();
    expect(stored()).toEqual([]);
  });

  it('works out a daily-rate fund from the number of days', () => {
    render(<AddToBasket slug="fidya" name="Fidyah" dailyRateGbp={7} knownSlugs={SLUGS} settings={TBD} />);
    fireEvent.change(screen.getByLabelText('Number of days (£7 per day)'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(stored()).toEqual([{ slug: 'fidya', amountPence: 21000 }]);
  });

  it('shows suggested amount buttons only once the Treasurer has set them', () => {
    render(<AddToBasket slug="zakat" name="Zakat" knownSlugs={SLUGS} settings={{ ...TBD, suggestedAmountsGbp: [10, 25] }} />);
    fireEvent.click(screen.getByRole('button', { name: '£25' }));
    expect(screen.getByRole('button', { name: '£25' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(stored()).toEqual([{ slug: 'zakat', amountPence: 2500 }]);
  });
});

describe('Checkout', () => {
  it('lists the basket, lets the donor change or remove a fund, and totals it', () => {
    seed([
      { slug: 'zakat', amountPence: 4000 },
      { slug: 'fidya', amountPence: 21000 },
    ]);
    render(<Checkout funds={FUNDS} settings={TBD} />);
    expect(screen.getByText('Donations:')).toHaveTextContent('£250.00');
    fireEvent.change(screen.getByLabelText('Amount for Zakat in pounds'), { target: { value: '50' } });
    expect(stored()).toEqual([
      { slug: 'zakat', amountPence: 5000 },
      { slug: 'fidya', amountPence: 21000 },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Fidyah' }));
    expect(stored()).toEqual([{ slug: 'zakat', amountPence: 5000 }]);
    expect(screen.getByText(/Total to pay/)).toHaveTextContent('£50.00');
  });

  it('requires name, email and home address from every donor, never stores them, and explains that payment is not switched on yet', () => {
    seed([{ slug: 'zakat', amountPence: 4000 }]);
    render(<Checkout funds={FUNDS} settings={TBD} />);
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    const alert = screen.getByRole('alert');
    for (const message of ['Enter your first name.', 'Enter your surname.', 'Enter your house name or number.', 'Enter your street.', 'Enter your town or city.'])
      expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(/Enter an email address/);
    expect(alert).toHaveTextContent(/Enter a UK postcode/);
    expect(alert).not.toHaveTextContent(/Gift Aid declaration/);
    // The optional title is part of the donor's details, not the Gift Aid box.
    const details = screen.getByRole('group', { name: 'Your details' });
    expect(within(details).getByLabelText('Title (optional)')).toHaveValue('');
    expect(screen.getAllByLabelText('Title (optional)')).toHaveLength(1);
    fillDetails();
    expect(screen.getByLabelText(/Send me updates/)).not.toBeChecked();
    expect(screen.getByLabelText('Please don’t send me updates or appeals by post')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/Online payment is not switched on yet/)).toBeInTheDocument();
    const everything = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage });
    for (const personal of ['Aisha', DONOR_EMAIL, 'Rose Cottage', SAMPLE_POSTCODE]) expect(everything).not.toContain(personal);
  });

  it('takes an overseas address with its own postal code, but Gift Aid then asks for a UK address', () => {
    seed([{ slug: 'zakat', amountPence: 4000 }]);
    render(<Checkout funds={FUNDS} settings={TBD} />);
    fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'other' } });
    fillDetails({ postcode: '' });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your country.');
    fireEvent.change(screen.getByLabelText('Country name'), { target: { value: 'Ireland' } });
    fireEvent.change(screen.getByLabelText('Postal code (if you have one)'), { target: { value: 'D02 XY45' } });
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Boost my donation/));
    fireEvent.click(screen.getByLabelText(DECLARATION));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Gift Aid needs a UK home address.');
  });

  it('Gift Aid shows the extra 25% and asks for the declaration, using the address above', () => {
    seed([{ slug: 'zakat', amountPence: 4000 }]);
    render(<Checkout funds={FUNDS} settings={TBD} />);
    expect(screen.getByLabelText('Postcode')).toBeInTheDocument();
    expect(screen.queryByLabelText(DECLARATION)).toBeNull();
    fireEvent.click(screen.getByLabelText(/Boost my donation by 25% with Gift Aid \(adds £10\.00/));
    expect(screen.getByLabelText(DECLARATION)).not.toBeChecked();
    expect(screen.getAllByLabelText('Postcode')).toHaveLength(1);
    expect(screen.getAllByLabelText('Title (optional)')).toHaveLength(1);
    fillDetails();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Tick the box to make your Gift Aid declaration.');
    fireEvent.click(screen.getByLabelText(DECLARATION));
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(window.localStorage.getItem(BASKET_KEY)).not.toContain(SAMPLE_POSTCODE);
  });

  it('the fee box is ticked by default with the fee and total shown, and appears only once a rate is set', () => {
    seed([{ slug: 'zakat', amountPence: 2000 }]);
    const { unmount } = render(<Checkout funds={FUNDS} settings={TBD} />);
    expect(screen.queryByLabelText(/processing fee/)).toBeNull();
    unmount();
    render(<Checkout funds={FUNDS} settings={{ ...TBD, processingFee: { percent: 2.9, fixedGbp: 0.3 } }} />);
    const box = screen.getByLabelText(/to cover the payment processing fee/);
    expect(box).toBeChecked();
    expect(screen.getByText(/Total to pay/)).toHaveTextContent(/donations £20\.00 \+ processing fee £0\.\d\d/);
    fireEvent.click(box);
    expect(screen.getByText(/Total to pay/)).toHaveTextContent(/^Total to pay: £20\.00$/);
  });

  it('refuses to continue with an empty basket', () => {
    render(<Checkout funds={FUNDS} settings={TBD} />);
    expect(screen.getByText('Your basket is empty.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Your basket is empty.');
  });

  it('follows changes made in another tab', () => {
    render(<Checkout funds={FUNDS} settings={TBD} />);
    act(() => {
      seed([{ slug: 'zakat', amountPence: 1500 }]);
      window.dispatchEvent(new StorageEvent('storage', { key: BASKET_KEY }));
    });
    expect(screen.getByText('Donations:')).toHaveTextContent('£15.00');
  });
});
