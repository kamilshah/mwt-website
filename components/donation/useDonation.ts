'use client';

// T-104 (#196): the steps of one online donation, from the form to PayPal's outcome. The rules it keeps:
// - one request at a time, and one submission id for each set of answers, so a double press gives one order;
// - an order nobody has paid yet is remembered with its submission id, so a refresh, the back button or a second tab goes
//   on with that order instead of making another;
// - an approved payment is remembered (its opaque reference only) before it is completed, so a refresh, a closed tab
//   or a second tab asks for its outcome instead of offering another payment;
// - an unclear outcome is always "checking".
import { useEffect, useRef, useState } from 'react';
import { donationStep } from '@/lib/analytics/google';
import { loadBasket } from '@/lib/donation/basket';
import {
  type CheckoutPayload,
  type PlacedOrder,
  approvedPayment,
  completePayment,
  forgetApproved,
  forgetOpenOrder,
  openOrder,
  placeOrder,
  rememberApproved,
  rememberOpenOrder,
  sameBasket,
} from '@/lib/donation/checkoutClient';
import type { DonorErrors } from '@/lib/donation/donor';
import { report } from '@/lib/telemetry/browser';

/** Why the donor is back at the form, or still at the PayPal step. */
export type NoticeKind = 'verify-again' | 'unavailable' | 'renew' | 'basket' | 'cancelled' | 'paypal-problem' | 'declined' | 'not-completed' | 'not-found' | 'resumed';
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

type Submission = { answers: string; id: string };
const NO_SUBMISSION: Submission = { answers: '', id: '' };

/** Where the page starts: a payment waiting for its outcome, an unpaid order for this same basket, or the form. */
function begin(online: boolean, funds: readonly string[]): { step: Step; notice: Notice | null; submission: Submission } {
  const form = { step: { name: 'form' } as Step, notice: null, submission: NO_SUBMISSION };
  if (typeof window === 'undefined') return form;
  const workRef = approvedPayment(storage(), Date.now());
  if (workRef) return { ...form, step: { name: 'checking', workRef, order: null, tries: 0 } };
  const open = online ? openOrder(storage(), Date.now()) : null;
  if (!open?.order || !sameBasket(open.lines, loadBasket(storage(), new Set(funds)))) return form;
  return { step: { name: 'review', order: open.order }, notice: { kind: 'resumed' }, submission: { answers: '', id: open.submissionId } };
}

type Options = { online: boolean; funds: readonly string[]; onPaid: () => void; onDetails: (errors: DonorErrors) => void };

export function useDonation({ online, funds, onPaid, onDetails }: Options) {
  const [first] = useState(() => begin(online, funds));
  const [step, setStep] = useState<Step>(first.step);
  const [notice, setNotice] = useState<Notice | null>(first.notice);
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  /** `answers` is empty for a submission sent before a refresh or by another tab: what was typed isn't known here. */
  const submission = useRef<Submission>(first.submission);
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
      if (result === 'checking' && step.tries === ASK_AFTER_MS.length - 1) report('capture-unclear', { workRef: step.workRef });
      if (result === 'checking') return setStep({ ...step, tries: step.tries + 1 });
      forgetApproved(storage());
      // Unless another tab has gone on to a different donation.
      const open = openOrder(storage(), Date.now());
      if (!open?.order || open.order.workRef === step.workRef) forgetOpenOrder(storage());
      submission.current = NO_SUBMISSION;
      if (result === 'paid') {
        donationStep('donation_paid');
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
    // So may an order nobody has paid yet, which this page doesn't know about.
    const open = openOrder(storage(), Date.now());
    if (open && open.submissionId !== submission.current.id) {
      submission.current = { answers: '', id: open.submissionId };
      if (open.order && sameBasket(open.lines, payload.lines)) {
        setNotice({ kind: 'resumed' });
        return setStep({ name: 'review', order: open.order });
      }
    }

    inFlight.current = true;
    setSending(true);
    setNotice(null);
    const answers = JSON.stringify(payload);
    const { answers: before, id: known } = submission.current;
    // An id from before a refresh is used again: the server gives back its order, or refuses changed details.
    const id = known && (!before || before === answers) ? known : crypto.randomUUID();
    submission.current = { answers, id };
    // Remembered before it is sent, because the server may make the order and this page never hear of it.
    const record = { submissionId: id, at: open?.submissionId === id ? open.at : Date.now(), lines: payload.lines, order: null };
    rememberOpenOrder(storage(), record);
    const result = await placeOrder(id, payload, token);
    inFlight.current = false;
    if (result.outcome === 'unavailable') report('order-unavailable');
    // Even if the donor has left the page meanwhile. Another tab may have moved on to a different submission.
    if (openOrder(storage(), Date.now())?.submissionId === id) {
      if (result.outcome === 'placed') rememberOpenOrder(storage(), { ...record, order: result.order });
      if (result.outcome === 'renew') forgetOpenOrder(storage());
    }
    if (!mounted.current) return;
    setSending(false);
    switch (result.outcome) {
      case 'placed':
        donationStep('checkout_review');
        return setStep({ name: 'review', order: result.order });
      case 'started':
        return check(result.workRef, null);
      case 'details':
        return onDetails(result.errors);
      case 'renew':
        submission.current = NO_SUBMISSION;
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
