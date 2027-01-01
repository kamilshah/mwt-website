// T-129: the ads a staff member works on, and what stops them being sent for approval (REQ-ADS-003). The same code runs in
// the browser (to tell the person) and on the server (which decides). Relative imports only.
// cspell:ignore wajib farz ahadith fatawa ayat scriptur obligat kaff arah
import { adLength, campaignProblems, type Campaign } from '../../../scripts/lib/ads-rules.mjs';
import { findClaims } from '../../cms/claims.ts';
import { CONTACT_EMAIL, SITE_URL } from '../../site.ts';
import { claimKey, personalDetails } from '../doc.ts';
import { CURRENCY, DAILY_LIMIT, STANDARD, pageFor, pageUrl } from './standard.ts';

/** Google's own limits for a headline and a description, and this page's limits on how much one campaign holds. */
export const AD_LIMITS = { notes: 6000, name: 80, groups: 4, headline: 30, headlines: 15, description: 90, descriptions: 4, keyword: 80, keywords: 30, note: 500 } as const;
/** Ad Grants asks for at least two ad groups in a campaign. */
export const MIN_GROUPS = 2;

export type AdGroup = { name: string; headlines: string[]; descriptions: string[]; keywords: string[] };
export type AdsDoc = {
  name: string;
  /** The slug of the page the ads lead to, from standard.ts. */
  page: string;
  /** US dollars a day, as typed. Only a person sets it. */
  budget: string;
  groups: AdGroup[];
  /** Figures, dates and names the person has ticked, by claimKey. */
  ticked: string[];
  /** The person has compared the ads with the page they lead to. */
  compared: boolean;
  /** The person has confirmed that the ads hold no religious guidance and don't say that all of a gift is passed on. */
  noGuidance: boolean;
};

const object = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const texts = (v: unknown, count: number, max: number): v is string[] => Array.isArray(v) && v.length <= count && v.every((t) => isText(t, max));

/** An AdsDoc from untrusted JSON, with unknown fields dropped; null if the shape is wrong or anything is far too long. */
export function readAds(input: unknown): AdsDoc | null {
  const d = object(input);
  if (!d || !isText(d.name, 200) || !isText(d.page, 60) || !pageFor(d.page) || !isText(d.budget, 12)) return null;
  if (!Array.isArray(d.groups) || d.groups.length > AD_LIMITS.groups || !texts(d.ticked, 200, 200)) return null;
  const groups: AdGroup[] = [];
  for (const value of d.groups) {
    const g = object(value);
    if (!g || !isText(g.name, 200) || !texts(g.headlines, AD_LIMITS.headlines, 200) || !texts(g.descriptions, AD_LIMITS.descriptions, 400) || !texts(g.keywords, AD_LIMITS.keywords, 200)) return null;
    groups.push({ name: g.name, headlines: g.headlines, descriptions: g.descriptions, keywords: g.keywords });
  }
  return { name: d.name, page: d.page, budget: d.budget, groups, ticked: d.ticked, compared: d.compared === true, noGuidance: d.noGuidance === true };
}

/** The budget as a number, or null if it isn't a plain amount above zero. */
export const amount = (budget: string): number | null => (/^\d{1,6}(\.\d{1,2})?$/.test(budget.trim()) && Number(budget) > 0 ? Number(budget) : null);

/** The campaign in the same format as the files in integrations/google-ads/campaigns/. */
export function toCampaign(doc: AdsDoc): Campaign {
  const path2 = pageFor(doc.page)?.path;
  return {
    name: doc.name.trim(),
    budget: { dailyAmount: amount(doc.budget) ?? 0, currency: CURRENCY },
    ...STANDARD,
    adGroups: doc.groups.map((g) => ({
      name: g.name.trim(),
      keywords: g.keywords.map((text) => ({ text: text.trim(), match: 'phrase' as const })),
      ads: [{ headlines: g.headlines.map((t) => t.trim()), descriptions: g.descriptions.map((t) => t.trim()), path1: 'donate', ...(path2 ? { path2 } : {}), url: pageUrl(doc.page) }],
    })),
  };
}

const adText = (doc: AdsDoc): string[] => doc.groups.flatMap((g) => [...g.headlines, ...g.descriptions]);
export const adsProse = (doc: AdsDoc): string => [doc.name, ...doc.groups.flatMap((g) => [g.name, ...g.headlines, ...g.descriptions, ...g.keywords])].join('\n');

/** Each figure, date, quote or titled name in the ads once, for a person to tick. */
export function adsClaims(doc: AdsDoc): { key: string; kind: string; text: string }[] {
  const found = new Map<string, { key: string; kind: string; text: string }>();
  for (const claim of adText(doc).flatMap(findClaims)) found.set(claimKey(claim), { key: claimKey(claim), kind: claim.kind, text: claim.text });
  return [...found.values()];
}

// Word checks for two things that no ad may say. They can't catch every wording, so a person also confirms both (`noGuidance`
// below) and the approver reads every line. They refuse too much rather than too little: changing a line is cheap.
//
// Naming a cause such as Zakat is fine. Scripture, rulings and what someone must give are not (constitution R5), nor are
// Fidyah and Kaffarah, which are left out of the pages for the same reason.
const GUIDANCE =
  /\b(qur['’]?an\w*|kor?ran\w*|hadiths?|ahadith|sunnah?|fatwas?|fatawa|fiqh|nisab|ayahs?|ayat|surahs?|verses?|scriptur\w*|prophet\w*|halal|haram|shari['’]?ah?|allah\w*|obligat\w*|compulsory|mandatory|wajib|fardh?|farz|pillars?|sin|sins|sinful|rulings?|scholars?|kaff?arah?|fid[iy]+ah?|fitrah?|fitra|eid prayers?)\b|ﷺ|\b(muslims?|believers?)\b.{0,40}\b(must|should|have to|has to|need to|needs to|required?|expected)\b|\b(zakat|zakah|sadaqah?)\b.{0,20}\b(due|required|owed?|necessary)\b/i;
// What someone must give, in either order: "Zakat must be paid", "you have to give Zakat". "The ads must mention our Zakat page"
// says nothing about giving, so it passes.
const CAUSE = String.raw`\b(zakat|zakah|sadaqah?)\b`;
const OBLIGED = new RegExp(
  [
    String.raw`${CAUSE}[^.\n]{0,40}\b(must|should|have to|has to|need to|needs to|ought to|owes?|duty|duties|minimum|at least|2\.5)\b`,
    String.raw`\b(must|should|have to|has to|need to|needs to|ought to|required to|supposed to)\b[^.\n]{0,20}\b(give|pay|donate|offer|calculate|send)\b[^.\n]{0,40}${CAUSE}`,
    String.raw`\b(owes?|owed|owing|due|duty|duties)\b[^.\n]{0,40}${CAUSE}`,
  ].join('|'),
  'i',
);
/** Notes for AI: wording that reads as scripture or a ruling, which it must not be given to write about. */
export const mentionsRuling = (text: string): boolean => GUIDANCE.test(text) || OBLIGED.test(text);
// In an ad itself, any word of obligation is refused. In notes, "the ads must mention…" is ordinary.
const MUST = /\b(must|have to|has to|required|duty|duties|owes?|owed|due)\b/i;

// The Owner's decision of 31 December 2026: the checkout adds a fee, so no ad says that all of a gift is passed on.
const GIFT = String.raw`(donations?|gifts?|money|contributions?|zakat|zakah|sadaqah?|lillah|payments?|amount)`;
const NO_FEE_CLAIM = new RegExp(
  [
    String.raw`\b100\s?(%|per\s?cent|pc\b|pct\b)`,
    String.raw`\bhundred\s+per\s?cent`,
    String.raw`\b(every|each|the last) (single )?(penny|pence|pound|p|£\s?\d+)\b`,
    String.raw`\b(all|whole|full|entire|total)\b( of)?( (your|the|each|every|our))?( \w+)? ${GIFT}\b`,
    String.raw`\b${GIFT}\b.{0,20}\b(in full|in its entirety|fully|directly|straight)\b`,
    String.raw`\b(no|zero|without|free of|never|nil|£0|0%)\b.{0,25}\b(fees?|deduct\w*|admin\w*|costs?|charges?|overheads?|cuts?)\b`,
    String.raw`\b(fee|cost|admin)[- ]free\b`,
    String.raw`\bnothing (is )?(taken|deducted|kept|lost)\b`,
    String.raw`\b(take|takes|keep|keeps|deduct|deducts) nothing\b`,
    String.raw`\b(everything|all) (that )?(you|we) (give|donate|receive|raise|collect)\b`,
  ].join('|'),
  'i',
);

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Everything that stops these ads being sent or uploaded, in words a person can act on. Empty means ready. */
export function adsProblems(doc: AdsDoc): string[] {
  const out: string[] = [];
  const budget = amount(doc.budget);
  if (!doc.name.trim()) out.push('Give the campaign a name.');
  else if (doc.name.trim().length > AD_LIMITS.name) out.push(`Shorten the campaign name to ${AD_LIMITS.name} characters.`);
  if (budget === null) out.push('Enter a daily budget above zero, such as 30 or 30.50.');
  else if (budget > DAILY_LIMIT) out.push(`Lower the budget. Google’s limit is ${CURRENCY} ${DAILY_LIMIT} a day for all campaigns together.`);
  if (doc.groups.length < MIN_GROUPS) out.push(`Add another ad group. Google asks for at least ${MIN_GROUPS}.`);

  doc.groups.forEach((g, i) => {
    const at = g.name.trim() || `Ad group ${i + 1}`;
    if (!g.name.trim()) out.push(`Give ad group ${i + 1} a name.`);
    const lines = (list: string[], what: string, min: number, max: number) => {
      if (list.length < min) out.push(`${at}: add ${count(min - list.length, what)}.`);
      list.forEach((t, n) => {
        const length = adLength(t.trim());
        if (!length) out.push(`${at}: ${what} ${n + 1} is empty.`);
        else if (length > max) out.push(`${at}: ${what} ${n + 1} is ${count(length - max, 'character')} too long.`);
      });
      if (new Set(list.map((t) => t.trim().toLowerCase())).size < list.length) out.push(`${at}: two ${what}s are the same.`);
    };
    lines(g.headlines, 'headline', 3, AD_LIMITS.headline);
    lines(g.descriptions, 'description', 2, AD_LIMITS.description);
    lines(g.keywords, 'search phrase', 1, AD_LIMITS.keyword);
    for (const k of g.keywords) {
      const words = k.trim().toLowerCase().split(/\s+/);
      if (words.length === 1 && words[0]) out.push(`${at}: “${k.trim()}” is one word. Google asks for two or more.`);
      const blocked = STANDARD.negativeKeywords.find((n) => ` ${words.join(' ')} `.includes(` ${n.text} `));
      if (blocked) out.push(`${at}: “${k.trim()}” holds “${blocked.text}”, which our ads are never shown for.`);
    }
    if ([...g.headlines, ...g.descriptions].some((t) => NO_FEE_CLAIM.test(t))) out.push(`${at}: take out the wording that says, or suggests, that all of a donation is passed on.`);
  });

  const all = adsProse(doc);
  const details = personalDetails(all, CONTACT_EMAIL);
  if (details.length) out.push(`Take out personal details: ${details.join(', ')}`);
  if (mentionsRuling(all) || adText(doc).some((t) => MUST.test(t))) out.push('Take out the religious guidance, and words such as “must” or “due”. A scholar has to approve guidance.');
  const unticked = adsClaims(doc).filter((c) => !doc.ticked.includes(c.key)).length;
  if (unticked) out.push(`Check ${count(unticked, 'fact')}.`);
  if (!doc.compared) out.push('Confirm that the ads say nothing the page doesn’t.');
  if (!doc.noGuidance) out.push('Confirm that the ads hold no religious guidance, and don’t say that all of a donation is passed on.');
  // The same rules as the campaign files, last: anything the messages above missed.
  if (!out.length) out.push(...campaignProblems(toCampaign(doc), SITE_URL));
  return out;
}
