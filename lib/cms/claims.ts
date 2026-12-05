// CMS claims check (REQ-CMS-001, T-067): finds the statements in AI-written text that could be invented
// (amounts, percentages, other figures, dates, quotations and people's names) and flags each one that no
// approved fact supports. Deterministic, no AI: a person resolves every flag before the revision can be
// submitted (lib/cms/workflow.ts, T-066). It errs towards flagging: a false flag costs a click, a missed
// invented figure could mislead donors. Written for the charity platform's Website Module, to move there unchanged.

export type ClaimKind = 'money' | 'percentage' | 'number' | 'date' | 'quotation' | 'person';
export type Claim = { readonly kind: ClaimKind; readonly text: string; readonly index: number };
export type ApprovedFact = {
  readonly id: string;
  readonly text: string;
  /** After this date (YYYY-MM-DD) the fact no longer supports anything until a person re-approves it. */
  readonly reviewBy?: string;
};
export type Flag = Claim & { readonly path: string };

const MONTHS = 'January|February|March|April|May|June|July|August|September|October|November|December';
const PATTERNS: readonly [ClaimKind, RegExp][] = [
  ['quotation', /[“"]([^”"]{3,})[”"]/g],
  ['money', /[£$€]\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|m|bn|million|billion|thousand))?\b|\b\d[\d,]*(?:\.\d+)?\s?(?:pounds|pence|GBP)\b/gi],
  ['percentage', /\b\d+(?:\.\d+)?\s?(?:%|per\s?cent)/gi],
  ['date', new RegExp(`\\b(?:\\d{1,2}\\s+(?:${MONTHS})(?:\\s+\\d{4})?|(?:${MONTHS})\\s+\\d{4}|\\d{4}-\\d{2}-\\d{2}|(?:19|20)\\d{2})\\b`, 'g')],
  ['person', /\b(?:Mr|Mrs|Miss|Ms|Dr|Prof|Sir|Dame)\.?\s+[A-Z][a-z'’-]+(?:\s+[A-Z][a-z'’-]+)?/g],
  ['number', /\b\d[\d,]*(?:\.\d+)?\b/g],
];

/** Every claim in a piece of text, in order. A figure inside a longer claim (an amount, a date) is reported once. */
export function findClaims(text: string): Claim[] {
  const claims: Claim[] = [];
  const taken: [number, number][] = [];
  for (const [kind, re] of PATTERNS) {
    for (const m of text.matchAll(re)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (taken.some(([s, e]) => start < e && end > s)) continue;
      taken.push([start, end]);
      claims.push({ kind, text: m[0].trim(), index: start });
    }
  }
  return claims.sort((a, b) => a.index - b.index);
}

/** Lower-case, unified quotes and spaces, and no thousands separators, so "£1,000" matches "£1000". */
const normalise = (s: string): string =>
  s.toLowerCase().replace(/[“”]/g, '"').replace(/[’]/g, "'").replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/\s+/g, ' ').trim();

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `needle` appears in `source` as a whole token: "6" is not found inside "2026", nor "£4" inside "£40". */
const containsWhole = (source: string, needle: string): boolean => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escape(needle)}(?:$|[^\\p{L}\\p{N}])`, 'u').test(source);

/** Facts still in date on `today` (YYYY-MM-DD). */
export const currentFacts = (facts: readonly ApprovedFact[], today: string): ApprovedFact[] => facts.filter((f) => f.reviewBy === undefined || f.reviewBy >= today);

/** Claims in `text` that no current approved fact contains. */
export function unsupportedClaims(text: string, facts: readonly ApprovedFact[], today: string): Claim[] {
  const sources = currentFacts(facts, today).map((f) => normalise(f.text));
  return findClaims(text).filter((claim) => {
    const needle = normalise(claim.kind === 'quotation' ? claim.text.slice(1, -1) : claim.text);
    return !sources.some((source) => containsWhole(source, needle));
  });
}

/** Fields that hold references or settings, not prose, so they are never checked. */
const NOT_PROSE = new Set(['href', 'mediaId', 'consentRef', 'type', 'kind', 'template', 'slug', 'reviewBy', 'start', 'end', 'level']);

/** Flags for every unsupported claim in any prose field of a draft (a page, a block, or any JSON), with its path. */
export function checkClaims(draft: unknown, facts: readonly ApprovedFact[], today: string): Flag[] {
  const flags: Flag[] = [];
  const walk = (value: unknown, path: string): void => {
    if (typeof value === 'string') {
      for (const claim of unsupportedClaims(value, facts, today)) flags.push({ ...claim, path });
    } else if (Array.isArray(value)) {
      value.forEach((v, i) => walk(v, `${path}[${i}]`));
    } else if (value && typeof value === 'object') {
      for (const [key, v] of Object.entries(value)) if (!NOT_PROSE.has(key)) walk(v, path ? `${path}.${key}` : key);
    }
  };
  walk(draft, '');
  return flags;
}
