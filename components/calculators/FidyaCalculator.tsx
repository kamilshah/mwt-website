'use client';

import { useState } from 'react';
import { FIDYA_GBP_PER_DAY, fidyaTotal, formatGbp } from '@/lib/calculators';

export default function FidyaCalculator() {
  const [days, setDays] = useState('30');
  const total = fidyaTotal(Number(days));
  return (
    <section className="card" aria-labelledby="fidya-calc-heading">
      <h2 id="fidya-calc-heading">Fidyah calculator</h2>
      <p>Fidyah is £{FIDYA_GBP_PER_DAY} per day.</p>
      <div className="field">
        <label htmlFor="fidya-days">Number of days</label>
        <input id="fidya-days" type="number" inputMode="numeric" min={0} max={366} step={1} value={days} onChange={(e) => setDays(e.target.value)} />
      </div>
      <p role="status" aria-live="polite" className="result">
        {total === null ? 'Enter a whole number of days from 0 to 366.' : `Total: ${formatGbp(total)}`}
      </p>
    </section>
  );
}
