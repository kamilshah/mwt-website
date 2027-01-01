// T-133: the parts of Apple Pay that the basket page uses: the browser's own ApplePaySession, and the Apple Pay part of
// PayPal's script (developer.paypal.com/v5/apple-pay/integrate, read 2027-01-01). Nothing here is specific to one charity.

export type ApplePayRequest = {
  countryCode: string;
  currencyCode: string;
  merchantCapabilities: string[];
  supportedNetworks: string[];
  requiredBillingContactFields: string[];
  total: { label: string; type: 'final'; amount: string };
};
/** Passed from Apple to PayPal unread. */
type Opaque = unknown;
export type ApplePaySessionLike = {
  onvalidatemerchant: ((event: { validationURL: string }) => void) | null;
  onpaymentauthorized: ((event: { payment: { token: Opaque; billingContact?: Opaque } }) => void) | null;
  oncancel: (() => void) | null;
  begin(): void;
  abort(): void;
  completeMerchantValidation(merchantSession: Opaque): void;
  completePayment(status: number): void;
};
type SessionClass = { new (version: number, request: ApplePayRequest): ApplePaySessionLike; canMakePayments(): boolean; STATUS_SUCCESS: number; STATUS_FAILURE: number };
type PayPalApplePay = {
  config(): Promise<{ isEligible?: boolean; countryCode?: string; merchantCapabilities: string[]; supportedNetworks: string[] }>;
  validateMerchant(options: { validationUrl: string; displayName: string }): Promise<{ merchantSession: Opaque }>;
  confirmOrder(options: { orderId: string; token: Opaque; billingContact?: Opaque }): Promise<{ approveApplePayPayment?: { status?: string } }>;
};
type Page = { ApplePaySession?: SessionClass; paypal?: { Applepay?: () => PayPalApplePay } };

/** Apple's own class, in a browser and on a device that can use it. */
function deviceSession(): SessionClass | null {
  try {
    const Session = (window as Page).ApplePaySession;
    return Session?.canMakePayments() ? Session : null;
  } catch {
    return null; // Apple refuses on a page that isn't secure
  }
}

/** Whether PayPal's script should be asked for its Apple Pay part. */
export const deviceHasApplePay = (): boolean => deviceSession() !== null;

/** Both halves, or null when either is missing. */
export function applePay(): { Session: SessionClass; paypal: PayPalApplePay } | null {
  const Session = deviceSession();
  const make = (window as Page).paypal?.Applepay;
  return Session && make ? { Session, paypal: make() } : null;
}
