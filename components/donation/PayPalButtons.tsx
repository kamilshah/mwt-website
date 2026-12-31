'use client';

// T-104 (#196): PayPal's own buttons for one order the server has already made. PayPal gets the order's id and nothing
// else from this page. Its script is loaded by usePayPalScript.
import { useEffect, useRef } from 'react';
import { report } from '@/lib/telemetry/browser';
import { describePayPalError } from '@/lib/telemetry/events';

type Buttons = { render: (el: HTMLElement) => Promise<void>; close?: () => Promise<void> };
type Options = { createOrder: () => Promise<string>; onApprove: () => Promise<void>; onCancel: () => void; onError: (error?: unknown) => void };
type PayPalGlobal = { Buttons?: (options: Options) => Buttons };

/** `workRef` is only for the trial site's telemetry (T-120). PayPal isn't given it here. */
type Props = { orderId: string; workRef: string; onApprove: () => void; onCancel: () => void; onError: () => void };

export default function PayPalButtons({ orderId, workRef, ...handlers }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    let gone = false;
    // Set once the donor approves: a later problem inside PayPal's script must not say that nothing was charged.
    let approved = false;
    const problem = (error?: unknown) => {
      // Reported even after approval, when the donor isn't told: the cause still matters.
      if (!gone) report('paypal-error', { ...describePayPalError(error), workRef });
      if (!gone && !approved) latest.current.onError();
    };
    const make = (window as { paypal?: PayPalGlobal }).paypal?.Buttons;
    if (!box.current || !make) {
      problem('no buttons');
      return;
    }
    const buttons = make({
      createOrder: async () => {
        report('paypal-opened', { workRef });
        return orderId;
      },
      onApprove: async () => {
        if (approved) return;
        approved = true;
        report('paypal-approved', { workRef });
        latest.current.onApprove();
      },
      onCancel: () => {
        if (gone || approved) return;
        report('paypal-cancelled', { workRef });
        latest.current.onCancel();
      },
      onError: problem,
    });
    // An element of its own, so removing it always takes these buttons away.
    const holder = document.createElement('div');
    box.current.append(holder);
    buttons.render(holder).catch(problem);
    return () => {
      gone = true;
      void buttons.close?.().catch(() => undefined);
      holder.remove();
    };
  }, [orderId, workRef]);

  return <div ref={box} className="checkout__paypal" role="group" aria-label="Pay with PayPal or a card" />;
}
