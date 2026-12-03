import { describe, expect, it } from 'vitest';
import {
  addLine,
  BASKET_KEY,
  coverFeePence,
  formatPence,
  giftAidPence,
  loadBasket,
  MAX_AMOUNT_PENCE,
  parseAmount,
  removeLine,
  sanitiseBasket,
  saveBasket,
  totalPence,
} from './basket';

// T-051 (REQ-PAY-001): basket arithmetic and storage. Amounts are whole pence throughout.
const KNOWN = new Set(['zakat', 'sadaqah', 'fidya']);

function memoryStore(initial?: string) {
  const data = new Map<string, string>(initial === undefined ? [] : [[BASKET_KEY, initial]]);
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), data };
}

describe('parseAmount', () => {
  it('accepts pounds with up to two decimal places, a £ sign and thousands commas', () => {
    expect(parseAmount('25')).toBe(2500);
    expect(parseAmount(' £25.5 ')).toBe(2550);
    expect(parseAmount('1,000.05')).toBe(100005);
  });

  it('rejects blanks, negatives, zero, too many decimals, words and amounts over the typing guard', () => {
    for (const bad of ['', '-5', '0', '0.00', '1.234', 'ten', '1e3', '1000000']) expect(parseAmount(bad), bad).toBeNull();
    expect(parseAmount('999999.99')).toBe(MAX_AMOUNT_PENCE);
  });

  it('applies the minimum gift when the Treasurer sets one', () => {
    expect(parseAmount('4.99', 500)).toBeNull();
    expect(parseAmount('5', 500)).toBe(500);
  });
});

describe('basket lines', () => {
  it('keeps one line per fund: adding a fund again replaces its amount', () => {
    let lines = addLine([], { slug: 'zakat', amountPence: 1000 });
    lines = addLine(lines, { slug: 'sadaqah', amountPence: 500 });
    lines = addLine(lines, { slug: 'zakat', amountPence: 2500 });
    expect(lines).toEqual([
      { slug: 'zakat', amountPence: 2500 },
      { slug: 'sadaqah', amountPence: 500 },
    ]);
    expect(totalPence(lines)).toBe(3000);
    expect(removeLine(lines, 'zakat')).toEqual([{ slug: 'sadaqah', amountPence: 500 }]);
  });

  it('formats pence as pounds', () => {
    expect(formatPence(123456)).toBe('£1,234.56');
  });
});

describe('Gift Aid and the processing fee', () => {
  it('Gift Aid is 25% of the donations', () => {
    expect(giftAidPence(2000)).toBe(500);
    expect(giftAidPence(1001)).toBe(250);
  });

  it('offers no fee until the Treasurer sets the rate', () => {
    expect(coverFeePence(2000, null)).toBeNull();
  });

  it('adds enough that the charity still receives the full donation after a percentage plus fixed fee', () => {
    const fee = { percent: 2.9, fixedGbp: 0.3 };
    const extra = coverFeePence(2000, fee)!;
    const gross = 2000 + extra;
    const charged = Math.round(gross * 0.029 + 30);
    expect(gross - charged).toBeGreaterThanOrEqual(2000);
    expect(gross - charged).toBeLessThanOrEqual(2001);
  });

  it('refuses nonsense rates', () => {
    expect(coverFeePence(2000, { percent: 100, fixedGbp: 0 })).toBeNull();
    expect(coverFeePence(2000, { percent: -1, fixedGbp: 0 })).toBeNull();
  });
});

describe('stored basket', () => {
  it('saves fund slugs and amounts only', () => {
    const store = memoryStore();
    const extra = { slug: 'zakat', amountPence: 1000, email: 'x' } as unknown as { slug: string; amountPence: number };
    expect(saveBasket(store, [extra])).toBe(true);
    expect(JSON.parse(store.data.get(BASKET_KEY)!)).toEqual([{ slug: 'zakat', amountPence: 1000 }]);
  });

  it('treats the stored basket as untrusted: unknown funds, bad amounts and junk are dropped', () => {
    const raw = [
      { slug: 'zakat', amountPence: 1000 },
      { slug: 'not-a-fund', amountPence: 1000 },
      { slug: 'sadaqah', amountPence: 12.5 },
      { slug: 'fidya', amountPence: -1 },
      'junk',
      null,
      { slug: 'zakat', amountPence: 2000 },
    ];
    expect(sanitiseBasket(raw, KNOWN)).toEqual([{ slug: 'zakat', amountPence: 2000 }]);
    expect(sanitiseBasket({ slug: 'zakat' }, KNOWN)).toEqual([]);
    expect(loadBasket(memoryStore('{not json'), KNOWN)).toEqual([]);
  });

  it('copes with a browser that refuses storage', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(loadBasket(broken, KNOWN)).toEqual([]);
    expect(saveBasket(broken, [{ slug: 'zakat', amountPence: 1 }])).toBe(false);
    expect(saveBasket(null, [])).toBe(false);
  });
});
