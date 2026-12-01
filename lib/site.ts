export const SITE_URL = 'https://mercywelfaretrust.com';
export const SITE_NAME = 'Mercy Welfare Trust';
export const CONTACT_EMAIL = 'info@mercywelfaretrust.com';
export const CHARITY_NUMBER = '1147907';
/** Local copy of the charity logo (originally the WordPress upload MWT-1.png). */
export const LOGO_PATH = '/images/mwt-logo.png';
export const LOGO_URL = `${SITE_URL}${LOGO_PATH}`;
export const LOGO_WIDTH = 1290;
export const LOGO_HEIGHT = 953;
/** Logo display size at a given height, keeping the 1290 x 953 aspect ratio (for next/image srcset). */
export function logoSize(height: number): { width: number; height: number } {
  return { width: Math.round((LOGO_WIDTH / LOGO_HEIGHT) * height), height };
}

/**
 * Bank transfer / standing order details, as published on the previous website (specs/00 and 01).
 * Publishing them was approved by the owner on 2026-12-01 (constitution decision log).
 */
export const BANK_DETAILS = {
  accountName: 'Mercy Welfare Trust',
  bank: 'Santander UK Plc',
  sortCode: '09-01-28',
  accountNumber: '94984715',
} as const;

/** Funds in the old site's "Donation" category; every other fund was listed under "Our Projects". */
export const DONATION_CATEGORY_SLUGS = ['zakat', 'sadaqah'] as const;
