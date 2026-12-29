'use client';

// T-104 (#196): the steps of one online donation, from the form to PayPal's outcome. The rules it keeps:
// - one request at a time, and one submission id for each set of answers, so a double press gives one order;
// - an approved payment is remembered (its opaque reference only) before it is completed, so a refresh, a closed tab
//   or a second tab asks for its outcome instead of offering another payment;
// - an unclear outcome is always "checking".
import { useEffect, useRef, useState } from 'react';
import { type CheckoutPayload, type PlacedOrder, approvedPayment, completePayment, forgetApproved, placeOrder, rememberApproved } from '@/lib/donation/checkoutClient';
import type { DonorErrors } from '@/lib/donation/donor';

/** Why the donor is back at the form, or still at the PayPal step. */
export type NoticeKind = 'verify-again' | 'unavailable' | 'renew' | 'basket' | 'cancelled' | 'paypal-problem' | 'declined' | 'not-completed' | 'not-found';
/** A new object each time, so the same message twice is announced twice. */
export type Notice = { kind: NoticeKind };

export type Step =
  | { name: 'form' }
  | { name: 'review'; order: PlacedOrder }
  /** tries: questions asked so far. The page asks by itself until its waits run out; then the donor can ask. */
  | { name: 'checking'; workRef: string; order: PlacedOrder | null; tries: number }
  | { name: 'paid'; order: PlacedOrder | null };

/** The wait before each question about one payment. The server settles anything longer without this page. */
export const ASK_AFTER_MS = [0, 2_000, 4_000, 8_000, 15_000, 30_000, 60_000];

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function firstStep(): Step {
  const workRef = typeof window === 'undefined' ? null : approvedPayment(storage(), Date.now());
  return workRef ? { name: 'checking', workRef, order: null, tries: 0 } : { name: 'form' };
}

export function useDonation({ onPaid, onDetails }: { onPaid: () => void; onDetails: (errors: DonorErrors) => void }) {
  const [step, setStep] = useState<Step>(firstStep);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const submission = useRef({ answers: '', id: '' });
  const mounted = useRef(true);
  const paid = useRef(onPaid);
  useEffect(() => {
    paid.current = onPaid;
  }, [onPaid]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // While checking: ask, and ask again after a longer wait each time. Also runs for a payment approved before a refresh.
  useEffect(() => {
    if (step.name !== 'checking' || step.tries >= ASK_AFTER_MS.length) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      const result = await completePayment(step.workRef);
      if (stopped) return;
      if (result === 'checking') return setStep({ ...step, tries: step.tries + 1 });
      forgetApproved(storage());
      submission.current = { answers: '', id: '' };
      if (result === 'paid') {
        paid.current();
        return setStep({ name: 'paid', order: step.order });
      }
      setNotice({ kind: result });
      setStep({ name: 'form' });
    }, ASK_AFTER_MS[step.tries]);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [step]);

  const check = (workRef: string, order: PlacedOrder | null) => {
    setNotice(null);
    setStep({ name: 'checking', workRef, order, tries: 0 });
  };

  /** Sends the form. `token` is the verification check's, used once. Resolves when the server has answered. */
  async function start(payload: CheckoutPayload, token: string): Promise<void> {
    if (inFlight.current) return;
    // Another tab may have an approved payment waiting for its outcome.
    const waiting = approvedPayment(storage(), Date.now());
    if (waiting) return check(waiting, null);

    inFlight.current = true;
    setSending(true);
    setNotice(null);
    const answers = JSON.stringify(payload);
    if (submission.current.answers !== answers) submission.current = { answers, id: crypto.randomUUID() };
    const result = await placeOrder(submission.current.id, payload, token);
    inFlight.current = false;
    if (!mounted.current) return;
    setSending(false);
    switch (result.outcome) {
      case 'placed':
        return setStep({ name: 'review', order: result.order });
      case 'started':
        return check(result.workRef, null);
      case 'details':
        return onDetails(result.errors);
      case 'renew':
        submission.current = { answers: '', id: '' };
        return setNotice({ kind: 'renew' });
      default:
        return setNotice({ kind: result.outcome });
    }
  }

  return {
    step,
    notice,
    sending,
    start,
    /** The donor approved the payment in PayPal. */
    approved: (order: PlacedOrder) => {
      rememberApproved(storage(), order.workRef, Date.now());
      check(order.workRef, order);
    },
    cancelled: () => setNotice({ kind: 'cancelled' }),
    paypalProblem: () => setNotice({ kind: 'paypal-problem' }),
    askNow: (workRef: string, order: PlacedOrder | null) => check(workRef, order),
    backToForm: () => {
      setNotice(null);
      setStep({ name: 'form' });
    },
  };
}
