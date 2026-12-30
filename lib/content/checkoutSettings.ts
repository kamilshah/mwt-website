// Treasurer-owned checkout settings (content/checkout.json), typed for the components.
import raw from '@/content/checkout.json';
import type { CheckoutSettings } from '@/lib/donation/basket';

export const CHECKOUT_SETTINGS: CheckoutSettings = {
  suggestedAmountsGbp: raw.suggestedAmountsGbp as number[] | null,
  minimumGiftGbp: raw.minimumGiftGbp as number | null,
  onlinePayment: raw.onlinePayment === true,
  donorContributionPercent: typeof raw.donorContributionPercent === 'number' ? raw.donorContributionPercent : null,
};
