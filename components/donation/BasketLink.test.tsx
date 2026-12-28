import { act, render, renderHook, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { BASKET_KEY, type BasketLine } from '@/lib/donation/basket';
import BasketLink from './BasketLink';
import { useBasket } from './useBasket';

let path = '/';
vi.mock('next/navigation', () => ({ usePathname: () => path }));

// T-095 (REQ-PAY-001, Basket feedback): the header link shows how many funds are in the basket.
const SLUGS = ['general-donation', 'fidya'];
const GENERAL = { slug: 'general-donation', amountPence: 2000 };
const FIDYAH = { slug: 'fidya', amountPence: 2100 };
const save = (lines: unknown) => window.localStorage.setItem(BASKET_KEY, JSON.stringify(lines));
const link = () => screen.queryByRole('link');

/** Changes the basket as a fund page or the basket page does. */
function update(lines: BasketLine[]) {
  const { result, unmount } = renderHook(() => useBasket(SLUGS));
  act(() => result.current.update(lines));
  unmount();
}

afterEach(() => {
  vi.restoreAllMocks();
  update([]);
  window.localStorage.clear();
  path = '/';
});

describe('BasketLink (T-095)', () => {
  it('counts funds, not pounds, in its name and links to the basket', () => {
    save([GENERAL, FIDYAH]);
    render(<BasketLink knownSlugs={SLUGS} />);
    expect(link()).toHaveAccessibleName('Basket (2)');
    expect(link()).toHaveAttribute('href', expect.stringMatching(/^\/donate\/basket\/?$/));
    expect(link()).not.toHaveAttribute('aria-current');
  });

  it('marks itself as the current page on the basket page', () => {
    path = '/donate/basket/';
    save([GENERAL]);
    render(<BasketLink knownSlugs={SLUGS} />);
    expect(link()).toHaveAttribute('aria-current', 'page');
  });

  it('is not shown for an empty basket or one holding only unknown funds', () => {
    const { unmount } = render(<BasketLink knownSlugs={SLUGS} />);
    expect(link()).toBeNull();
    unmount();
    save([{ slug: 'not-a-fund', amountPence: 2000 }]);
    render(<BasketLink knownSlugs={SLUGS} />);
    expect(link()).toBeNull();
  });

  it('renders nothing on the server, even with a basket in the browser', () => {
    save([GENERAL]);
    expect(renderToString(<BasketLink knownSlugs={SLUGS} />)).toBe('');
  });

  it('follows every change made on the page', () => {
    render(<BasketLink knownSlugs={SLUGS} />);
    update([GENERAL]);
    expect(link()).toHaveAccessibleName('Basket (1)');
    update([GENERAL, FIDYAH]);
    expect(link()).toHaveAccessibleName('Basket (2)');
    update([{ ...GENERAL, amountPence: 5000 }, FIDYAH]);
    expect(link()).toHaveAccessibleName('Basket (2)');
    update([FIDYAH]);
    expect(link()).toHaveAccessibleName('Basket (1)');
    update([]);
    expect(link()).toBeNull();
  });

  it('follows a change saved in another tab', () => {
    render(<BasketLink knownSlugs={SLUGS} />);
    for (const [lines, name] of [[[GENERAL, FIDYAH], 'Basket (2)'], [[], null]] as const) {
      act(() => {
        save(lines);
        window.dispatchEvent(new StorageEvent('storage', { key: BASKET_KEY }));
      });
      if (name) expect(link()).toHaveAccessibleName(name);
      else expect(link()).toBeNull();
    }
  });

  it('still counts a basket the browser refuses to save', () => {
    const refuse = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    const { unmount } = render(<BasketLink knownSlugs={SLUGS} />);
    update([GENERAL]);
    expect(refuse).toHaveBeenCalled();
    expect(link()).toHaveAccessibleName('Basket (1)');
    unmount();
    render(<BasketLink knownSlugs={SLUGS} />); // another page of the site, same visit
    expect(link()).toHaveAccessibleName('Basket (1)');
  });
});
