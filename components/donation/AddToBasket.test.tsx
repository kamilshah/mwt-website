import { act, fireEvent, render, screen } from '@testing-library/react';
import { BASKET_KEY, type CheckoutSettings } from '@/lib/donation/basket';
import AddToBasket from './AddToBasket';
import Checkout from './Checkout';

// T-093 (REQ-PAY-001, Basket feedback): what the donor sees after a press always matches the basket.
const FUNDS = [
  { slug: 'general-donation', name: 'General Donation', path: '/product/general-donation/' },
  { slug: 'fidya', name: 'Fidyah', path: '/product/fidya/' },
];
const SLUGS = FUNDS.map((f) => f.slug);
const TBD: CheckoutSettings = { suggestedAmountsGbp: null, minimumGiftGbp: null, processingFee: null, onlinePayment: false };

const stored = () => JSON.parse(window.localStorage.getItem(BASKET_KEY) ?? '[]');
const seed = (amountPence: number) => window.localStorage.setItem(BASKET_KEY, JSON.stringify([{ slug: 'general-donation', amountPence }]));
const show = () => render(<AddToBasket slug="general-donation" name="General Donation" knownSlugs={SLUGS} settings={TBD} />);
const field = () => screen.getByLabelText('Amount (£)');
const status = () => screen.getByRole('status');
function give(amount: string) {
  fireEvent.change(field(), { target: { value: amount } });
  fireEvent.click(screen.getByRole('button', { name: /(Add to|Update) basket/ }));
}
function changeInAnotherTab(change: () => void) {
  act(() => {
    change();
    window.dispatchEvent(new StorageEvent('storage', { key: BASKET_KEY }));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('AddToBasket confirmation (T-093)', () => {
  it('confirms a new fund with its name, amount and the link to the basket', () => {
    show();
    expect(status()).toBeEmptyDOMElement();
    give('20');
    expect(status()).toHaveTextContent('General Donation: £20.00 added to your basket.');
    expect(screen.getByRole('link', { name: 'View basket and check out' })).toHaveAttribute('href', expect.stringMatching(/^\/donate\/basket\/?$/));
  });

  it('gives both amounts when the amount changes', () => {
    seed(2000);
    show();
    give('30');
    expect(status()).toHaveTextContent('General Donation updated from £20.00 to £30.00.');
    expect(stored()).toEqual([{ slug: 'general-donation', amountPence: 3000 }]);
  });

  it('announces every press at the same amount, by adding a new element each time', () => {
    seed(2000);
    show();
    const messages = [1, 2, 3].map(() => {
      give('20');
      expect(status()).toHaveTextContent('No change: General Donation is already £20.00 in your basket.');
      return status().firstElementChild;
    });
    expect(new Set(messages).size).toBe(3);
  });

  it('brings the confirmation into view on every press, and leaves focus alone', () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show();
    const button = screen.getByRole('button', { name: 'Add to basket' });
    button.focus();
    give('20');
    give('20');
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll.mock.contexts[0]).toBe(status());
    expect(button).toHaveFocus();
  });

  it('drops the confirmation when the fund is changed or removed in another tab', () => {
    show();
    give('20');
    changeInAnotherTab(() => seed(4500));
    expect(status()).toBeEmptyDOMElement();
    expect(screen.queryByText(/£20\.00/)).toBeNull();
    expect(screen.getByText(/You have £45\.00 for General Donation in your basket/)).toBeInTheDocument();
    changeInAnotherTab(() => window.localStorage.clear());
    expect(screen.queryByText(/in your basket/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Add to basket' })).toBeInTheDocument();
  });

  it('announces an error, moves to the field and removes the earlier confirmation', () => {
    show();
    give('20');
    give('ten');
    const first = screen.getByRole('alert');
    expect(first).toHaveTextContent(/Enter an amount in pounds/);
    expect(field()).toHaveFocus();
    expect(field()).toHaveAccessibleDescription(/Enter an amount in pounds/);
    expect(screen.queryByText(/in(to)? your basket/)).toBeNull();
    expect(stored()).toEqual([{ slug: 'general-donation', amountPence: 2000 }]);
    give('ten');
    expect(screen.getByRole('alert')).not.toBe(first);
    give('20');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(status()).toHaveTextContent('No change');
  });

  it('does the same for a number of days', () => {
    render(<AddToBasket slug="fidya" name="Fidyah" dailyRateGbp={7} knownSlugs={SLUGS} settings={TBD} />);
    const days = screen.getByLabelText('Number of days (£7 per day)');
    fireEvent.change(days, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of days from 1 to 366.');
    expect(days).toHaveFocus();
    expect(stored()).toEqual([]);
  });

  it('starts with the fund’s suggested days, or with none, so no total is ever chosen for the donor (T-080)', () => {
    const { unmount } = render(<AddToBasket slug="fidya" name="Fidyah" dailyRateGbp={7} suggestedDays={30} knownSlugs={SLUGS} settings={TBD} />);
    expect(screen.getByText('Total: £210.00')).toBeInTheDocument();
    unmount();
    render(<AddToBasket slug="kaffarah" name="Kaffarah" dailyRateGbp={7} knownSlugs={[...SLUGS, 'kaffarah']} settings={TBD} />);
    const days = screen.getByLabelText('Number of days (£7 per day)');
    expect(days).toHaveValue(null);
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a whole number of days from 1 to 366.');
    expect(stored()).toEqual([]);
    fireEvent.change(days, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add to basket' }));
    expect(stored()).toEqual([{ slug: 'kaffarah', amountPence: 2100 }]);
  });

  it('uses the new amount everywhere when the browser refuses to save it over an older basket', () => {
    seed(2000);
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const page = show();
    give('30');
    expect(status()).toHaveTextContent('General Donation updated from £20.00 to £30.00.');
    expect(status()).toHaveTextContent('your browser is not saving the basket');
    expect(stored()).toEqual([{ slug: 'general-donation', amountPence: 2000 }]);
    page.unmount();

    const basket = render(<Checkout funds={FUNDS} settings={TBD} />);
    expect(screen.getByText('Donations:')).toHaveTextContent('£30.00');
    basket.unmount();

    // Once the browser saves again, the warning goes and the stored basket is the one shown.
    refuse.mockRestore();
    show();
    give('35');
    expect(status()).toHaveTextContent('General Donation updated from £30.00 to £35.00.');
    expect(status()).not.toHaveTextContent('not saving');
    expect(stored()).toEqual([{ slug: 'general-donation', amountPence: 3500 }]);
  });

  describe('when another tab saves a basket after this tab was refused', () => {
    const refusedAt30 = () => {
      seed(2000);
      const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      const page = show();
      give('30');
      expect(status()).toHaveTextContent('updated from £20.00 to £30.00.');
      refuse.mockRestore();
      return page;
    };

    it('shows the amount the other tab saved', () => {
      refusedAt30();
      changeInAnotherTab(() => seed(4500));
      expect(status()).toBeEmptyDOMElement();
      expect(screen.queryByText(/£30\.00/)).toBeNull();
      expect(screen.getByText(/You have £45\.00 for General Donation in your basket/)).toBeInTheDocument();
      give('50');
      expect(status()).toHaveTextContent('updated from £45.00 to £50.00.');
      expect(status()).not.toHaveTextContent('not saving');
    });

    it.each([
      ['removes the fund', () => window.localStorage.setItem(BASKET_KEY, '[]')],
      ['clears the browser’s storage', () => window.localStorage.clear()],
    ])('shows no amount when the other tab %s', (_what, change) => {
      refusedAt30();
      changeInAnotherTab(change);
      expect(status()).toBeEmptyDOMElement();
      expect(screen.queryByText(/in your basket/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Add to basket' })).toBeInTheDocument();
    });

    it('notices the change even when no basket was on the page at the time', () => {
      refusedAt30().unmount();
      seed(4500);
      render(<Checkout funds={FUNDS} settings={TBD} />);
      expect(screen.getByText('Donations:')).toHaveTextContent('£45.00');
    });
  });
});

describe('AddToBasket note before a press (T-094)', () => {
  const NOTE = 'You have £20.00 for General Donation in your basket. A new amount will replace it.';

  it('gives the current amount and says a new one replaces it, on the page and with the field', () => {
    seed(2000);
    show();
    expect(screen.getByText(NOTE)).toBeInTheDocument();
    expect(field()).toHaveAccessibleDescription(NOTE);
    expect(status()).toBeEmptyDOMElement();
    expect(screen.getByRole('link', { name: 'View basket and check out' })).toBeInTheDocument();
  });

  it('is not shown when the fund is not in the basket', () => {
    window.localStorage.setItem(BASKET_KEY, JSON.stringify([{ slug: 'fidya', amountPence: 2000 }]));
    show();
    expect(screen.queryByText(/will replace it/)).toBeNull();
    expect(field()).not.toHaveAccessibleDescription();
  });

  it('gives way to the confirmation after a press, and the new amount replaces the old one', () => {
    seed(2000);
    show();
    give('30');
    expect(screen.queryByText(/will replace it/)).toBeNull();
    expect(status()).toHaveTextContent('General Donation updated from £20.00 to £30.00.');
    expect(screen.getAllByRole('link', { name: 'View basket and check out' })).toHaveLength(1);
    expect(stored()).toEqual([{ slug: 'general-donation', amountPence: 3000 }]);
  });

  it('works for a number of days', () => {
    window.localStorage.setItem(BASKET_KEY, JSON.stringify([{ slug: 'fidya', amountPence: 2100 }]));
    render(<AddToBasket slug="fidya" name="Fidyah" dailyRateGbp={7} knownSlugs={SLUGS} settings={TBD} />);
    const note = 'You have £21.00 for Fidyah in your basket. A new amount will replace it.';
    expect(screen.getByText(note)).toBeInTheDocument();
    const days = screen.getByLabelText('Number of days (£7 per day)');
    expect(days).toHaveAccessibleDescription(note);
    fireEvent.change(days, { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update basket' }));
    expect(screen.queryByText(note)).toBeNull();
    expect(stored()).toEqual([{ slug: 'fidya', amountPence: 3500 }]);
  });
});
