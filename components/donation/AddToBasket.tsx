'use client';

// T-051: add one fund to the donation basket from its page. Funds with a daily rate (Fidyah, Kaffarah) take a number of
// days; the others take an amount, with suggested amount buttons once the Treasurer has approved the figures.
import Link from 'next/link';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { donationStep } from '@/lib/analytics/google';
import { addLine, type CheckoutSettings, formatPence, parseAmount, toPence } from '@/lib/donation/basket';
import { useBasket } from './useBasket';

type Props = {
  slug: string;
  name: string;
  dailyRateGbp?: number;
  suggestedDays?: number;
  knownSlugs: readonly string[];
  settings: CheckoutSettings;
};

/** The last press that changed or confirmed the basket. `press` counts them, so an identical message is still new. */
type LastPress = { press: number; before: number | null; pence: number };

function confirmation(name: string, { before, pence }: LastPress): string {
  if (before === null) return `${name}: ${formatPence(pence)} added to your basket.`;
  if (before === pence) return `No change: ${name} is already ${formatPence(pence)} in your basket.`;
  return `${name} updated from ${formatPence(before)} to ${formatPence(pence)}.`;
}

export default function AddToBasket({ slug, name, dailyRateGbp, suggestedDays, knownSlugs, settings }: Props) {
  const id = useId();
  const { lines, update, saved } = useBasket(knownSlugs);
  const [amount, setAmount] = useState('');
  const [days, setDays] = useState(suggestedDays ? String(suggestedDays) : '');
  const [error, setError] = useState({ press: 0, message: '' });
  const [last, setLast] = useState<LastPress | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const status = useRef<HTMLDivElement>(null);
  const presses = useRef(0);
  const minPence = settings.minimumGiftGbp ? toPence(settings.minimumGiftGbp) : 1;
  const suggested = settings.suggestedAmountsGbp ?? [];
  const inBasket = lines.find((l) => l.slug === slug);
  const dayCount = Number(days);
  const dayTotal = dailyRateGbp && Number.isInteger(dayCount) && dayCount >= 1 && dayCount <= 366 ? dayCount * toPence(dailyRateGbp) : null;

  // Changed or removed since the press (for example in another tab): the confirmation is no longer true.
  if (last && inBasket?.amountPence !== last.pence) setLast(null);

  const press = last?.press;
  useEffect(() => {
    if (press) status.current?.scrollIntoView?.({ block: 'nearest' });
  }, [press]);

  function refuse(message: string) {
    setLast(null);
    setError((e) => ({ press: e.press + 1, message }));
    field.current?.focus();
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    let pence: number | null;
    if (dailyRateGbp) {
      pence = dayTotal;
      if (pence === null) {
        refuse('Enter a whole number of days from 1 to 366.');
        return;
      }
    } else {
      pence = parseAmount(amount, minPence);
      if (pence === null) {
        refuse(`Enter an amount in pounds of at least ${formatPence(minPence)}, for example 25 or 25.50.`);
        return;
      }
    }
    setError((e) => ({ ...e, message: '' }));
    update(addLine(lines, { slug, amountPence: pence }));
    donationStep('basket_add');
    presses.current += 1;
    setLast({ press: presses.current, before: inBasket?.amountPence ?? null, pence });
  }

  const errorId = `${id}-error`;
  // T-094: what is in the basket before a press. It takes the confirmation's place, so the two never show together.
  const noteId = `${id}-note`;
  const showNote = inBasket && !last && !error.message;
  const describedBy = error.message ? errorId : showNote ? noteId : undefined;
  const checkoutLink = <Link href="/donate/basket/">View basket and check out</Link>;
  return (
    <section className="card add-to-basket" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>Give to {name}</h2>
      <form onSubmit={onSubmit} noValidate>
        {dailyRateGbp ? (
          <div className="field">
            <label htmlFor={`${id}-days`}>Number of days (£{dailyRateGbp} per day)</label>
            <input
              ref={field}
              id={`${id}-days`}
              type="number"
              inputMode="numeric"
              min={1}
              max={366}
              step={1}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-invalid={!!error.message}
              aria-describedby={describedBy}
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
                ref={field}
                id={`${id}-amount`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-invalid={!!error.message}
                aria-describedby={describedBy}
              />
            </div>
          </>
        )}
        {error.message ? (
          <p key={error.press} id={errorId} className="field-error" role="alert">
            {error.message}
          </p>
        ) : null}
        <button type="submit" className="button">
          {inBasket ? 'Update basket' : 'Add to basket'}
        </button>
      </form>
      <div ref={status} role="status" aria-live="polite" className="add-to-basket__status">
        {last ? (
          // A new element for every press, so screen readers announce it even when the words are the same.
          <p key={last.press}>
            {confirmation(name, last)} {checkoutLink}
            {saved ? null : ' (your browser is not saving the basket, so this change will be lost if you close or reload this page)'}
          </p>
        ) : null}
      </div>
      {showNote ? (
        <p>
          <span id={noteId}>
            You have {formatPence(inBasket.amountPence)} for {name} in your basket. A new amount will replace it.
          </span>{' '}
          {checkoutLink}
        </p>
      ) : null}
      <p className="note">
        Prefer to give monthly? Set up a <Link href="/bank-transfer/">standing order</Link>.
      </p>
    </section>
  );
}
