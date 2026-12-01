import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fidyaTotal, formatGbp, giftAidOnTop, totalWithGiftAid } from '../../lib/calculators.ts';

describe('Gift Aid estimator (25p per £1)', () => {
  it('adds 25p for every £1', () => {
    assert.equal(giftAidOnTop(1), 0.25);
    assert.equal(giftAidOnTop(20), 5);
    assert.equal(totalWithGiftAid(20), 25);
    assert.equal(totalWithGiftAid(100), 125);
  });

  it('rounds to the penny', () => {
    assert.equal(giftAidOnTop(10.01), 2.5);
    assert.equal(giftAidOnTop(0.1), 0.03);
  });

  it('rejects negative or non-numeric amounts', () => {
    assert.equal(giftAidOnTop(-1), null);
    assert.equal(giftAidOnTop(Number.NaN), null);
    assert.equal(totalWithGiftAid(Number.POSITIVE_INFINITY), null);
  });
});

describe('Fidya calculator (£7 per day)', () => {
  it('charges £7 per day and £210 for 30 days', () => {
    assert.equal(fidyaTotal(1), 7);
    assert.equal(fidyaTotal(30), 210);
    assert.equal(fidyaTotal(0), 0);
  });

  it('only accepts whole days from 0 to 366', () => {
    assert.equal(fidyaTotal(1.5), null);
    assert.equal(fidyaTotal(-1), null);
    assert.equal(fidyaTotal(367), null);
  });
});

describe('formatGbp', () => {
  it('formats pounds with pence', () => {
    assert.equal(formatGbp(25), '£25.00');
    assert.equal(formatGbp(0.25), '£0.25');
  });
});
