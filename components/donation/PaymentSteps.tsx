'use client';

// T-104 (#196): what the donor sees after the form: the server's totals with PayPal's buttons, "we're checking", and
// "paid". Each heading takes the focus when its step begins, so keyboard and screen-reader users land on it.
import Link from 'next/link';
import { type ReactNode, useEffect, useRef } from 'react';
import { formatPence } from '@/lib/donation/basket';
import type { OrderTotals, PlacedOrder } from '@/lib/donation/checkoutClient';
import { CONTACT_EMAIL } from '@/lib/site';
import PayPalButtons from './PayPalButtons';
import type { Notice, NoticeKind } from './useDonation';
import type { PayPalState } from './usePayPalScript';

export const ContactLink = () => <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

/** The reference the charity can find this donation by (T-125): the receipt, PayPal and the donations Sheet hold it too. */
const DonationReference = ({ workRef }: { workRef: string }) => (
  <p>
    Your donation reference is <strong>{workRef}</strong>. Please quote it if you contact us about this donation.
  </p>
);

const BANK = (
  <>
    give by <Link href="/bank-transfer/">bank transfer or standing order</Link>
  </>
);

const NOTICES: Record<NoticeKind, ReactNode> = {
  'verify-again': 'The verification check expired or did not work. Nothing has been charged. Please complete it again, then press “Continue to payment”.',
  unavailable: (
    <>
      We could not start your payment just now. Nothing has been charged. Please wait a minute and press “Continue to payment” again, or {BANK}. For help, email{' '}
      <ContactLink />.
    </>
  ),
  resumed:
    'This is the donation you started earlier, with the details you gave then. Nothing has been charged yet. You can pay below, or change your basket or details.',
  renew: 'We could not start that payment. Nothing has been charged. Your basket and details are still here: please press “Continue to payment” to try again.',
  basket: 'There is a problem with your basket. Nothing has been charged. Please check each amount, then try again.',
  cancelled: 'You cancelled the payment. Nothing has been charged and your basket is still here. You can pay below when you are ready.',
  'paypal-problem': <>PayPal had a problem. Nothing has been charged. Please try again below, or {BANK}.</>,
  declined: <>PayPal did not accept the payment. Nothing has been charged. Your basket is still here: you can try again with another card or account, or {BANK}.</>,
  'not-completed': 'The payment was not completed. Nothing has been charged. Your basket is still here if you would like to try again.',
  'not-found': (
    <>
      We could not find your payment. Before you try again, please check your PayPal account or bank statement, or email <ContactLink />.
    </>
  ),
};

/** One message about the payment. It takes the focus when it appears. */
export function PaymentNotice({ notice }: { notice: Notice | null }) {
  const box = useFocus<HTMLDivElement>(notice);
  return notice ? (
    <div ref={box} tabIndex={-1} className="note checkout__notice" data-notice={notice.kind}>
      <p>{NOTICES[notice.kind]}</p>
      {notice.kind === 'not-found' && notice.workRef ? <DonationReference workRef={notice.workRef} /> : null}
    </div>
  ) : null;
}

function useFocus<T extends HTMLElement>(when: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (when) ref.current?.focus();
  }, [when]);
  return ref;
}

function Totals({ totals }: { totals: OrderTotals }) {
  return (
    <dl className="checkout__summary">
        {totals.lines.map((l) => (
          <div key={l.slug}>
            <dt>{l.name}</dt>
            <dd>{formatPence(l.amountPence)}</dd>
          </div>
        ))}
        {totals.contributionPence > 0 ? (
          <div>
            <dt>Your contribution to processing costs</dt>
            <dd>{formatPence(totals.contributionPence)}</dd>
          </div>
        ) : null}
        <div className="checkout__summary-total">
          <dt>Total</dt>
          <dd>{formatPence(totals.totalPence)}</dd>
        </div>
    </dl>
  );
}

type ReviewProps = { order: PlacedOrder; paypal: PayPalState; notice: Notice | null; onApprove: () => void; onCancel: () => void; onError: () => void; onBack: () => void };

export function OrderReview({ order, paypal, notice, onApprove, onCancel, onError, onBack }: ReviewProps) {
  const heading = useFocus<HTMLHeadingElement>(order.workRef);
  return (
    <section className="card checkout" aria-labelledby="review-heading">
      <h2 id="review-heading" ref={heading} tabIndex={-1}>
        Check and pay
      </h2>
      <Totals totals={order.totals} />
      <PaymentNotice notice={notice} />
      {paypal === 'ready' ? (
        <PayPalButtons orderId={order.orderId} workRef={order.workRef} onApprove={onApprove} onCancel={onCancel} onError={onError} />
      ) : (
        <p role="status">{paypal === 'failed' ? <PayPalFailed /> : 'Loading PayPal…'}</p>
      )}
      <p>
        <button type="button" className="basket__remove" onClick={onBack}>
          Change my basket or details
        </button>
      </p>
    </section>
  );
}

export function PayPalFailed() {
  return (
    <>
      We can’t reach PayPal at the moment, so you can’t pay online. Nothing has been charged. You can try again later, or give now
      by <Link href="/bank-transfer/">bank transfer or standing order</Link>, using each fund’s name as the reference. For help, email{' '}
      <ContactLink />.
    </>
  );
}

export function PaymentChecking({ workRef, asking, onAsk }: { workRef: string; asking: boolean; onAsk: () => void }) {
  const heading = useFocus<HTMLHeadingElement>(true);
  return (
    <section className="card checkout" aria-labelledby="checking-heading">
      <h2 id="checking-heading" ref={heading} tabIndex={-1}>
        We’re checking your payment
      </h2>
      <p>
        <strong>Please don’t pay again.</strong> PayPal is confirming your donation. This can take a few minutes. You can close this page
        and come back to it later in this browser.
      </p>
      <p role="status">{asking ? 'Checking with PayPal…' : 'We don’t have an answer yet.'}</p>
      {asking ? null : (
        <p>
          <button type="button" className="button" onClick={onAsk}>
            Check again
          </button>
        </p>
      )}
      <DonationReference workRef={workRef} />
      <p className="note">
        For help, email <ContactLink />.
      </p>
    </section>
  );
}

export function PaymentPaid({ workRef, order }: { workRef: string; order: PlacedOrder | null }) {
  const heading = useFocus<HTMLHeadingElement>(true);
  return (
    <section className="card checkout" aria-labelledby="paid-heading">
      <h2 id="paid-heading" ref={heading} tabIndex={-1}>
        Thank you. Your donation has been paid.
      </h2>
      {order ? <Totals totals={order.totals} /> : null}
      <DonationReference workRef={workRef} />
      <p>We will email your receipt to you. If it doesn’t arrive, email <ContactLink />.</p>
      <p>
        <Link href="/donate/">Back to our funds</Link>
      </p>
    </section>
  );
}
