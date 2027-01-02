'use client';

// T-104 (#196): the steps of one online donation, from the form to PayPal's outcome. The rules it keeps:
// - one request at a time, and one submission id for each set of answers, so a double press gives one order;
// - an order nobody has paid yet is remembered with its submission id, so a refresh, the back button or a second tab goes
//   on with that order instead of making another;
// - an approved payment is remembered (its opaque reference only) before it is completed, so a refresh, a closed tab
//   or a second tab asks for its outcome instead of offering another payment;
// - the donor pays on PayPal's page in this tab and comes back (T-134). One who is back without PayPal saying how it ended (the
//   back button, a closed tab) may have paid, so PayPal is asked before the order is offered again;
// - so nobody is sent to PayPal unless this browser has kept the order: without it, a donor who had paid would be offered the form;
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
  markLeft,
  openOrder,
  placeOrder,
  rememberApproved,
  rememberOpenOrder,
  sameBasket,
} from '@/lib/donation/checkoutClient';
import type { DonorErrors } from '@/lib/donation/donor';
import { addressQuery, clearAddressQuery, goTo, reloadPage } from '@/lib/donation/pageLoad';
import { type PayPalReturn, readReturn } from '@/lib/donation/paypalReturn';
import { report } from '@/lib/telemetry/browser';

/** Why the donor is back at the form, or still at the PayPal step. */
export type NoticeKind = 'verify-again' | 'unavailable' | 'renew' | 'basket' | 'cancelled' | 'declined' | 'not-completed' | 'not-found' | 'resumed' | 'not-kept';
/** A new object each time, so the same message twice is announced twice. `workRef`: the payment it is about, once asked about. */
export type Notice = { kind: NoticeKind; workRef?: string };

export type Step =
  | { name: 'form' }
  | { name: 'review'; order: PlacedOrder }
  /** tries: questions asked so far. The page asks by itself until its waits run out; then the donor can ask. */
  /** unsure: the donor may not have approved it, so "not approved" means the same order is offered again. */
  | { name: 'checking'; workRef: string; order: PlacedOrder | null; tries: number; unsure?: true }
  | { name: 'paid'; workRef: string; order: PlacedOrder | null };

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
function begin(online: boolean, funds: readonly string[], back: PayPalReturn | null): { step: Step; notice: Notice | null; submission: Submission } {
  const form = { step: { name: 'form' } as Step, notice: null, submission: NO_SUBMISSION };
  if (typeof window === 'undefined') return form;
  const saved = openOrder(storage(), Date.now());
  const workRef = back?.what === 'approved' ? back.workRef : approvedPayment(storage(), Date.now());
  if (workRef) return { ...form, step: { name: 'checking', workRef, order: saved?.order?.workRef === workRef ? saved.order : null, tries: 0 } };
  const open = online ? saved : null;
  const notice: Notice | null = back ? { kind: 'cancelled' } : null;
  if (!open?.order) return { ...form, notice };
  const submission = { answers: '', id: open.submissionId };
  if (open.left && back?.workRef !== open.order.workRef) return { step: { name: 'checking', workRef: open.order.workRef, order: open.order, tries: 0, unsure: true }, notice: null, submission };
  if (!sameBasket(open.lines, loadBasket(storage(), new Set(funds)))) return { ...form, notice };
  return { step: { name: 'review', order: open.order }, notice: notice ?? { kind: 'resumed' }, submission };
}

type Options = { online: boolean; funds: readonly string[]; onPaid: () => void; onDetails: (errors: DonorErrors) => void };

export function useDonation({ online, funds, onPaid, onDetails }: Options) {
  const [back] = useState(() => readReturn(addressQuery()));
  const [first] = useState(() => begin(online, funds, back));
  const [step, setStep] = useState<Step>(first.step);
  const [notice, setNotice] = useState<Notice | null>(first.notice);
  const [sending, setSending] = useState(false);
  const [leaving, setLeaving] = useState(false);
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

  // Back from PayPal's page: remember what it said, and take its references out of the address at once.
  useEffect(() => {
    if (!back) return;
    if (back.what === 'approved') rememberApproved(storage(), back.workRef, Date.now());
    else markLeft(storage(), back.workRef, false, Date.now());
    report(back.what === 'approved' ? 'paypal-approved' : 'paypal-cancelled', { workRef: back.workRef });
    clearAddressQuery();
  }, [back]);

  // The back button may show this page as it was left, without running it again: start afresh.
  useEffect(() => {
    if (!leaving) return;
    const shown = (e: PageTransitionEvent) => {
      if (e.persisted) reloadPage();
    };
    window.addEventListener('pageshow', shown);
    return () => window.removeEventListener('pageshow', shown);
  }, [leaving]);

  // While checking: ask, and ask again after a longer wait each time. Also runs for a payment approved before a refresh.
  useEffect(() => {
    if (step.name !== 'checking' || step.tries >= ASK_AFTER_MS.length) return;
    let stopped = false;
    const timer = setTimeout(async () => {
      const result = await completePayment(step.workRef, step.unsure);
      if (stopped) return;
      if (result === 'checking' && step.tries === ASK_AFTER_MS.length - 1) report('capture-unclear', { workRef: step.workRef });
      if (result === 'checking') return setStep({ ...step, tries: step.tries + 1 });
      if (result === 'not-approved' && step.unsure) {
        markLeft(storage(), step.workRef, false, Date.now());
        const unpaid = begin(online, funds, null);
        submission.current = unpaid.submission;
        setNotice(unpaid.notice ?? { kind: 'not-completed' });
        return setStep(unpaid.step);
      }
      forgetApproved(storage());
      // Unless another tab has gone on to a different donation.
      const open = openOrder(storage(), Date.now());
      if (!open?.order || open.order.workRef === step.workRef) forgetOpenOrder(storage());
      submission.current = NO_SUBMISSION;
      if (result === 'paid') {
        donationStep('donation_paid');
        paid.current();
        return setStep({ name: 'paid', workRef: step.workRef, order: step.order });
      }
      setNotice({ kind: result === 'not-approved' ? 'not-completed' : result, workRef: step.workRef });
      setStep({ name: 'form' });
    }, ASK_AFTER_MS[step.tries]);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [step, online, funds]);

  const check = (workRef: string, order: PlacedOrder | null, unsure?: true) => {
    setNotice(null);
    setStep({ name: 'checking', workRef, order, tries: 0, unsure });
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
      if (open.order && open.left) return check(open.order.workRef, open.order, true);
      if (open.order && sameBasket(open.lines, payload.lines)) {
        setNotice({ kind: 'resumed' });
        return setStep({ name: 'review', order: open.order });
      }
    }

    const answers = JSON.stringify(payload);
    const { answers: before, id: known } = submission.current;
    // An id from before a refresh is used again: the server gives back its order, or refuses changed details.
    const id = known && (!before || before === answers) ? known : crypto.randomUUID();
    submission.current = { answers, id };
    // Remembered before it is sent, because the server may make the order and this page never hear of it.
    const record = { submissionId: id, at: open?.submissionId === id ? open.at : Date.now(), lines: payload.lines, order: null };
    if (!rememberOpenOrder(storage(), record)) return setNotice({ kind: 'not-kept' });
    inFlight.current = true;
    setSending(true);
    setNotice(null);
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
    leaving,
    /** Goes to PayPal's page in this tab. */
    pay: (order: PlacedOrder) => {
      if (leaving) return;
      // Another tab may have paid it, or be paying it.
      const waiting = approvedPayment(storage(), Date.now());
      if (waiting) return check(waiting, null);
      if (openOrder(storage(), Date.now())?.left) return check(order.workRef, order, true);
      const noted = markLeft(storage(), order.workRef, true, Date.now());
      if (noted === 'refused') return setNotice({ kind: 'not-kept' });
      // Settled, replaced or out of date since this page showed it: another tab may have paid it.
      if (noted === 'gone') return check(order.workRef, order, true);
      setNotice(null);
      setLeaving(true);
      report('paypal-opened', { workRef: order.workRef });
      goTo(order.approveUrl);
    },
    askNow: check,
    backToForm: () => {
      setNotice(null);
      setStep({ name: 'form' });
    },
  };
}
