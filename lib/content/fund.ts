// Fund types and URL helper, safe for browser code (the donation catalogue). Loading lives in catalog.ts (server).

/**
 * One fund: the Treasurer-owned data in content/funds.json (name, code, Zakat eligibility, amounts, rates, nisab)
 * merged with the editor-owned content in content/funds/<slug>.md (summary, photo, gallery; specs/06).
 */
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
  /** The number of days filled in at first on a daily-rate fund's page. Without it the donor starts with an empty box. */
  suggestedDays?: number;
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
    /** A "## " heading in the fund's description: the photo sits left of that section instead of in the gallery. */
    section?: string;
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

/** Front-matter keys an editor may change in content/funds/<slug>.md (text and photos only; owner, 2026-12-02). */
export const EDITOR_FUND_FIELDS = ['summary', 'image', 'gallery', 'source'] as const;

export function fundPath(slug: string): string {
  return `/product/${slug}/`;
}
