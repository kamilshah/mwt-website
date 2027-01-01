'use client';

// T-133: Apple Pay through PayPal, for the order the server has already made. It shows only where the site's owner has
// switched it on (PAYPAL_APPLE_PAY), PayPal says the account may use it, and the browser has Apple Pay. Safari draws the
// button itself, so no script from Apple is needed. Apple's sheet gives an encrypted card and the card's billing
// address; both go straight to PayPal. The server then captures and checks the payment, as for the other buttons.
import { useEffect, useRef, useState } from 'react';
import { type ApplePayRequest, type ApplePaySessionLike, applePay } from '@/lib/donation/applePay';
import { SITE_NAME } from '@/lib/site';
import { report } from '@/lib/telemetry/browser';
import { describePayPalError } from '@/lib/telemetry/events';

type Props = { orderId: string; totalPence: number; workRef: string; onApprove: () => void; onCancel: () => void; onError: () => void };

export default function ApplePayButton({ orderId, totalPence, workRef, onApprove, onCancel, onError }: Props) {
  const [request, setRequest] = useState<ApplePayRequest | null>(null);
  const session = useRef<ApplePaySessionLike | null>(null);

  useEffect(() => {
    let gone = false;
    applePay()
      ?.paypal.config()
      .then((c) => {
        if (gone || c.isEligible !== true) return;
        setRequest({
          countryCode: c.countryCode || 'GB',
          currencyCode: 'GBP',
          merchantCapabilities: c.merchantCapabilities,
          supportedNetworks: c.supportedNetworks,
          requiredBillingContactFields: ['postalAddress'],
          total: { label: SITE_NAME, type: 'final', amount: (totalPence / 100).toFixed(2) },
        });
      })
      // The donor still has PayPal's own buttons, so they aren't told.
      .catch((error: unknown) => {
        if (!gone) report('paypal-error', { ...describePayPalError(error), workRef });
      });
    return () => {
      gone = true;
      const open = session.current;
      session.current = null;
      try {
        open?.abort();
      } catch {
        // It had already finished.
      }
    };
  }, [totalPence, workRef]);

  function pay() {
    const available = applePay();
    if (!request || !available || session.current) return;
    const { paypal, Session } = available;
    let sheet: ApplePaySessionLike;
    /** False once this sheet has ended, so that a late answer can't go on to take a payment the donor was told had stopped. */
    const current = () => session.current === sheet;
    const fail = (error: unknown, close: () => void) => {
      if (!current()) return;
      session.current = null;
      report('paypal-error', { ...describePayPalError(error), workRef });
      try {
        close();
      } catch {
        // Apple had closed it already.
      }
      onError();
    };
    try {
      // Apple allows this only straight from the donor's press, so nothing may be awaited before it.
      sheet = new Session(4, request);
    } catch (error) {
      report('paypal-error', { ...describePayPalError(error), workRef });
      onError();
      return;
    }
    session.current = sheet;
    sheet.onvalidatemerchant = async ({ validationURL }) => {
      try {
        const { merchantSession } = await paypal.validateMerchant({ validationUrl: validationURL, displayName: SITE_NAME });
        if (current()) sheet.completeMerchantValidation(merchantSession);
      } catch (error) {
        fail(error, () => sheet.abort());
      }
    };
    sheet.onpaymentauthorized = async ({ payment }) => {
      try {
        const { approveApplePayPayment } = await paypal.confirmOrder({ orderId, token: payment.token, billingContact: payment.billingContact });
        if (!current()) return;
        if (approveApplePayPayment?.status !== 'APPROVED') throw new Error('not approved');
      } catch (error) {
        fail(error, () => sheet.completePayment(Session.STATUS_FAILURE));
        return;
      }
      session.current = null;
      report('paypal-approved', { workRef });
      sheet.completePayment(Session.STATUS_SUCCESS);
      onApprove();
    };
    // Also how Apple ends a sheet that waited too long.
    sheet.oncancel = () => {
      if (!current()) return;
      session.current = null;
      report('paypal-cancelled', { workRef });
      onCancel();
    };
    report('paypal-opened', { workRef });
    try {
      sheet.begin();
    } catch (error) {
      fail(error, () => undefined);
    }
  }

  return request ? <button type="button" className="checkout__applepay" aria-label="Donate with Apple Pay" onClick={pay} /> : null;
}
