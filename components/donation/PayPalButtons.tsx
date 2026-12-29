'use client';

// T-104 (#196): PayPal's own buttons for one order the server has already made. PayPal gets the order's id and nothing
// else from this page. Its script is loaded by usePayPalScript.
import { useEffect, useRef } from 'react';

type Buttons = { render: (el: HTMLElement) => Promise<void>; close?: () => Promise<void> };
type Options = { createOrder: () => Promise<string>; onApprove: () => Promise<void>; onCancel: () => void; onError: () => void };
type PayPalGlobal = { Buttons?: (options: Options) => Buttons };

type Props = { orderId: string; onApprove: () => void; onCancel: () => void; onError: () => void };

export default function PayPalButtons({ orderId, ...handlers }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  useEffect(() => {
    let gone = false;
    // Set once the donor approves: a later problem inside PayPal's script must not say that nothing was charged.
    let approved = false;
    const problem = () => {
      if (!gone && !approved) latest.current.onError();
    };
    const make = (window as { paypal?: PayPalGlobal }).paypal?.Buttons;
    if (!box.current || !make) {
      problem();
      return;
    }
    const buttons = make({
      createOrder: async () => orderId,
      onApprove: async () => {
        if (approved) return;
        approved = true;
        latest.current.onApprove();
      },
      onCancel: () => {
        if (!gone && !approved) latest.current.onCancel();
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
  }, [orderId]);

  return <div ref={box} className="checkout__paypal" role="group" aria-label="Pay with PayPal or a card" />;
}
