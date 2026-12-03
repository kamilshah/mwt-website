'use client';

// T-051: add one fund to the donation basket from its page. Funds with a daily rate (Fidyah) take a number of
// days; the others take an amount, with suggested amount buttons once the Treasurer has approved the figures.
import Link from 'next/link';
import { type FormEvent, useId, useState } from 'react';
import { addLine, type CheckoutSettings, formatPence, parseAmount, toPence } from '@/lib/donation/basket';
import { useBasket } from './useBasket';

type Props = {
  slug: string;
  name: string;
  dailyRateGbp?: number;
  knownSlugs: readonly string[];
  settings: CheckoutSettings;
};

export default function AddToBasket({ slug, name, dailyRateGbp, knownSlugs, settings }: Props) {
  const id = useId();
  const { lines, update, saved } = useBasket(knownSlugs);
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState('30');
  const [error, setError] = useState('');
  const [added, setAdded] = useState<number | null>(null);
  const minPence = settings.minimumGiftGbp ? toPence(settings.minimumGiftGbp) : 1;
  const suggested = settings.suggestedAmountsGbp ?? [];
  const inBasket = lines.find((l) => l.slug === slug);
  const dayCount = Number(days);
  const dayTotal = dailyRateGbp && Number.isInteger(dayCount) && dayCount >= 1 && dayCount <= 366 ? dayCount * toPence(dailyRateGbp) : null;

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    let pence: number | null;
    if (dailyRateGbp) {
      pence = dayTotal;
      if (pence === null) {
        setError('Enter a whole number of days from 1 to 366.');
        return;
      }
    } else {
      pence = parseAmount(amount, minPence);
      if (pence === null) {
        setError(`Enter an amount in pounds of at least ${formatPence(minPence)}, for example 25 or 25.50.`);
        return;
      }
    }
    setError('');
    update(addLine(lines, { slug, amountPence: pence }));
    setAdded(pence);
  }

  const errorId = `${id}-error`;
  return (
    <section className="card add-to-basket" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Give to {name}</h2>
      <form onSubmit={onSubmit} noValidate>
        {dailyRateGbp ? (
          <div className="field">
            <label htmlFor={`${id}-days`}>Number of days (£{dailyRateGbp} per day)</label>
            <input
              id={`${id}-days`}
              type="number"
              inputMode="numeric"
              min={1}
              max={366}
              step={1}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? errorId : undefined}
            />
            <p className="result" role="status" aria-live="polite">
              {dayTotal === null ? 'Enter a whole number of days from 1 to 366.' : `Total: ${formatPence(dayTotal)}`}
            </p>
          </div>
        ) : (
          <>
            {suggested.length ? (
              <div className="amount-buttons" role="group" aria-label="Suggested amounts">
                {suggested.map((gbp) => (
                  <button
                    key={gbp}
                    type="button"
                    className="amount-button"
                    aria-pressed={amount === String(gbp)}
                    onClick={() => setAmount(String(gbp))}
                  >
                    £{gbp}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="field">
              <label htmlFor={`${id}-amount`}>{suggested.length ? 'Other amount (£)' : 'Amount (£)'}</label>
              <input
                id={`${id}-amount`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? errorId : undefined}
              />
            </div>
          </>
        )}
        {error ? (
          <p id={errorId} className="field-error">
            {error}
          </p>
        ) : null}
        <button type="submit" className="button">
          {inBasket ? 'Update basket' : 'Add to basket'}
        </button>
      </form>
      <div role="status" aria-live="polite">
        {added !== null ? (
          <p>
            {name}: {formatPence(added)} is in your basket. <Link href="/donate/basket/">View basket and check out</Link>
            {saved ? null : ' (your browser is not saving the basket, so it will be lost if you close this page)'}
          </p>
        ) : inBasket ? (
          <p>
            {name}: {formatPence(inBasket.amountPence)} is in your basket. <Link href="/donate/basket/">View basket and check out</Link>
          </p>
        ) : null}
      </div>
      <p className="note">
        Prefer to give monthly? Set up a <Link href="/bank-transfer/">standing order</Link>.
      </p>
    </section>
  );
}
