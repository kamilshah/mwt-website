'use client';

import { useState } from 'react';
import { formatGbp, giftAidOnTop, totalWithGiftAid } from '@/lib/calculators';

export default function GiftAidEstimator() {
  const [amount, setAmount] = useState('20');
  const value = Number(amount);
  const extra = amount.trim() === '' ? null : giftAidOnTop(value);
  const total = amount.trim() === '' ? null : totalWithGiftAid(value);
  return (
    <section className="card" aria-labelledby="gift-aid-estimator-heading">
      <h2 id="gift-aid-estimator-heading">Gift Aid estimator</h2>
      <div className="field">
        <label htmlFor="gift-aid-amount">Your donation (£)</label>
        <input id="gift-aid-amount" type="number" inputMode="decimal" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <p role="status" aria-live="polite" className="result">
        {extra === null || total === null
          ? 'Enter an amount of £0 or more.'
          : `Gift Aid adds ${formatGbp(extra)}, so your gift is worth ${formatGbp(total)}.`}
      </p>
      <p>This is an estimate. Gift Aid can only be claimed if you are a UK taxpayer and have paid enough tax.</p>
    </section>
  );
}
