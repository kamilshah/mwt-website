import data from '@/content/funds.json';
import { DONATION_CATEGORY_SLUGS } from '@/lib/site';

export type Fund = {
  name: string;
  slug: string;
  legacySlugs?: string[];
  /** Set by the Treasurer; null means [TBD]. */
  code: string | null;
  /** null means [TBD] (Treasurer/scholarly sign-off). */
  zakatEligible: boolean | null;
  amountRule: string | null;
  dailyRateGbp?: number;
  availability: 'ongoing' | 'seasonal';
  summary: string | null;
  /** Optional photo (no identifiable people unless a consent reference exists; specs/06 §5). */
  image?: {
    src: string;
    alt: string;
    source: string;
    /** CSS object-position, e.g. "50% 25%", so the crop keeps faces in view. */
    focus?: string;
    /** Photos of people need a consent reference (kept in the data, never shown; constitution R6). */
    showsPeople?: boolean;
    consentRef?: string;
  };
  /**
   * Optional photos of work this fund has paid for, with a caption (same rules as image). Photos showing people
   * need `showsPeople: true` and a `consentRef` (kept with the data, never shown on the site; constitution R6).
   */
  gallery?: {
    src: string;
    alt: string;
    caption: string;
    source: string;
    /** CSS object-position for the 4:3 tile, e.g. "50% 20%" to keep a face in view. */
    focus?: string;
    /** false = kept for later use (with a person's confirmation) but not shown. */
    published?: boolean;
    showsPeople?: boolean;
    consentRef?: string;
  }[];
  nisab?: {
    silverGrams: number;
    goldGrams: number;
    approxGbp: number;
    silverGbpPerGram: number;
    asOf: string;
    note: string;
  };
};

export const FUNDS: readonly Fund[] = data.funds as Fund[];

export function getFund(slug: string): Fund | undefined {
  return FUNDS.find((f) => f.slug === slug);
}

export function fundPath(slug: string): string {
  return `/product/${slug}/`;
}

/** Funds shown as "Our projects" (the old site's Projects category: every fund except Zakat and Sadaqah). */
export const PROJECT_FUNDS: readonly Fund[] = FUNDS.filter(
  (f) => !(DONATION_CATEGORY_SLUGS as readonly string[]).includes(f.slug),
);
