// T-128: what the page maker's editor works on, and what stops it being published (REQ-CMS-001). The same code
// runs in the browser (to tell the editor) and on the server (which decides). Relative imports only.
import funds from '../../content/funds.json' with { type: 'json' };
import { checkClaims } from '../cms/claims.ts';
import { checkPage, type Image, type PageContent, type RichNode } from '../cms/page.ts';
import { mentionsGuidance } from './wordChecks.ts';

export const LIMITS = { notes: 12_000, ask: 300, photos: 4, blocks: 60, block: 2000 } as const;

export type DocBlock = { t: 'p' | 'h' | 'l'; x: string };
/** `people` and `story` are questions the editor must answer: null until they do. */
export type DocPhoto = { id: string; alt: string; people: boolean | null; consentRef: string; width: number; height: number };
export type Doc = {
  title: string;
  summary: string;
  blocks: DocBlock[];
  photos: DocPhoto[];
  /** The page quotes or describes a real person, so it needs a consent reference. */
  story: boolean | null;
  storyRef: string;
  /** Facts the editor has ticked, by claimKey. */
  ticked: string[];
  /** The editor confirms the page holds no religious guidance: a word check alone can miss it. */
  noGuidance: boolean;
};

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const answer = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
const object = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
export const PHOTO_ID = /^ph_[a-f0-9]{32}$/;

/** A Doc from untrusted JSON, with unknown fields dropped; null if the shape is wrong or anything is too long. */
export function readDoc(input: unknown): Doc | null {
  const d = object(input);
  if (!d || !isText(d.title, 200) || !isText(d.summary, 400) || !isText(d.storyRef, 64)) return null;
  if (!Array.isArray(d.blocks) || d.blocks.length > LIMITS.blocks || !Array.isArray(d.photos) || d.photos.length > LIMITS.photos) return null;
  if (!Array.isArray(d.ticked) || d.ticked.length > 300 || !d.ticked.every((k) => isText(k, 1000))) return null;
  const blocks: DocBlock[] = [];
  for (const value of d.blocks) {
    const b = object(value);
    if (!b || (b.t !== 'p' && b.t !== 'h' && b.t !== 'l') || !isText(b.x, LIMITS.block)) return null;
    blocks.push({ t: b.t, x: b.x });
  }
  const photos: DocPhoto[] = [];
  for (const value of d.photos) {
    const p = object(value);
    if (!p || !isText(p.id, 40) || !PHOTO_ID.test(p.id) || !isText(p.alt, 300) || !isText(p.consentRef, 64)) return null;
    if (!Number.isInteger(p.width) || !Number.isInteger(p.height)) return null;
    photos.push({ id: p.id, alt: p.alt, people: answer(p.people), consentRef: p.consentRef, width: p.width as number, height: p.height as number });
  }
  return { title: d.title, summary: d.summary, blocks, photos, story: answer(d.story), storyRef: d.storyRef, ticked: d.ticked as string[], noGuidance: d.noGuidance === true };
}

export const toSlug = (title: string): string =>
  title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'page';

/** The page as the site's CMS renderer takes it (lib/cms/page.ts). Empty blocks are left out. */
export function toPage(doc: Doc, slug: string): PageContent {
  const nodes: RichNode[] = [];
  let items: { text: string }[][] = [];
  const flush = () => {
    if (items.length) nodes.push({ kind: 'list', ordered: false, items });
    items = [];
  };
  for (const b of doc.blocks) {
    const text = b.x.trim();
    if (!text) continue;
    if (b.t === 'l') {
      items.push([{ text }]);
      continue;
    }
    flush();
    nodes.push(b.t === 'h' ? { kind: 'heading', level: 2, text } : { kind: 'paragraph', content: [{ text }] });
  }
  flush();
  const images: Image[] = doc.photos.map((p) => ({
    mediaId: p.id,
    alt: p.alt.trim(),
    showsPeople: p.people !== false,
    ...(p.people && p.consentRef.trim() ? { consentRef: p.consentRef.trim() } : {}),
  }));
  return {
    template: 'information',
    slug,
    title: doc.title.trim(),
    description: doc.summary.trim(),
    blocks: [{ type: 'richText', content: nodes }, ...(images.length ? [{ type: 'gallery' as const, images }] : [])],
    namesRealPeople: doc.story !== false,
    ...(doc.story && doc.storyRef.trim() ? { consentRef: doc.storyRef.trim() } : {}),
  };
}

export const claimKey = (claim: { kind: string; text: string }): string => `${claim.kind}:${claim.text}`;

/** Each figure, date, quote or titled name once. The site has no list of approved facts yet, so all are ticked by hand. */
export function claimsIn(doc: Doc): { key: string; kind: string; text: string }[] {
  const prose = { title: doc.title, description: doc.summary, body: doc.blocks.map((b) => b.x), alts: doc.photos.map((p) => p.alt) };
  const found = new Map<string, { key: string; kind: string; text: string }>();
  for (const flag of checkClaims(prose, [], '0000-00-00')) found.set(claimKey(flag), { key: claimKey(flag), kind: flag.kind, text: flag.text });
  return [...found.values()];
}

const POSTCODE = /\b[A-PR-UWYZ][A-HK-Y]?\d[A-Z\d]?\s*\d[ABD-HJLNP-UW-Z]{2}\b/gi;
const STREET = /\b\d{1,4}[a-z]?\s+(?:[A-Za-z']+\s+){1,2}(?:street|road|lane|avenue|drive|close|terrace|court|place|crescent|gardens)\b/gi;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?:\+\d{1,3}[\s-]?|\b0)\d(?:[\s-]?\d){8,10}\b/g;

/** Phone numbers, email and street addresses and postcodes in a text, except the charity's public address. */
export function personalDetails(text: string, publicEmail: string): string[] {
  const found = [EMAIL, POSTCODE, STREET, PHONE].flatMap((re) => text.match(re) ?? []);
  return [...new Set(found.filter((m) => m.toLowerCase() !== publicEmail))];
}
export const withoutPersonalDetails = (text: string, publicEmail: string): string =>
  personalDetails(text, publicEmail).reduce((t, found) => t.split(found).join(''), text);

// Claims that all of a gift is passed on. "Free of charge" and "thank you for all your donations" are ordinary, so they pass.
const GIFT = String.raw`(donations?|gifts?|money|contributions?|payments?|funds raised)`;
const PASSES = String.raw`(goes?|going|went|reach\w*|pass\w*|spend|spends|spent|used|given|sent)`;
const PASSED_ON = new RegExp(
  [
    String.raw`\b(100\s?(%|per\s?cent)|hundred\s+per\s?cent)[^.\n]{0,60}\b(${GIFT}|${PASSES})\b`,
    String.raw`\b(${GIFT}|${PASSES})\b[^.\n]{0,60}\b(100\s?(%|per\s?cent)|hundred\s+per\s?cent)`,
    String.raw`\b(every|each|the last) (single |last )?(penny|pence|pound)\b`,
    String.raw`\b(all|whole|full|entire|total)\b( of)?( (your|the|each|every|our))?( \w+)? ${GIFT}\b[^.\n]{0,30}\b${PASSES}\b`,
    String.raw`\b${GIFT}\b[^.\n]{0,40}\b(in full|in its entirety|directly|straight) (to|on)\b`,
    String.raw`\b(no|zero|without|never|nil|0%)\b.{0,25}\b(deduct\w*|admin\w*|overheads?)\b`,
    String.raw`\bnothing (is )?(taken|deducted|kept)\b`,
    String.raw`\b(take|takes|keep|keeps|deduct|deducts) nothing\b`,
    String.raw`\b(everything|all) (that )?(you|we) (give|donate|receive|raise|collect)\b[^.\n]{0,30}\b${PASSES}\b`,
  ].join('|'),
  'i',
);
// Fund details and policy wording keep their own approvals (specs/constitution.md §5), so the page maker refuses
// them outright. Deliberately cautious: it also refuses a passing mention.
const PROTECTED: readonly [string, RegExp][] = [
  ['bank details', /\b(sort[ -]code|account (number|no)|iban|bank (details|account|transfer))\b|\b\d{2}-\d{2}-\d{2}\b/i],
  ['Gift Aid', /\bgift[ -]?aid\b/i],
  ['how much of a donation is passed on', PASSED_ON],
  ['policy wording', /\b(policy|policies|terms and conditions|refunds?)\b/i],
];
const FUND_NAMES = funds.funds.map((f) => f.name);
const named = (name: string) => new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&').replace(/ /g, '\\s+')}\\b`, 'i');

/** What in this text belongs to content the page maker may not publish. */
export const protectedTopics = (text: string): string[] => [
  ...PROTECTED.filter(([, re]) => re.test(text)).map(([topic]) => topic),
  ...FUND_NAMES.filter((name) => named(name).test(text)).map((name) => `the fund “${name}”`),
];

export const prose = (doc: Doc): string => [doc.title, doc.summary, ...doc.blocks.map((b) => b.x), ...doc.photos.map((p) => p.alt)].join('\n');

/** Everything that stops this page being published, in words an editor can act on. Empty means ready. */
export function problems(doc: Doc, publicEmail: string): string[] {
  const out: string[] = [];
  const title = doc.title.trim().length;
  const summary = doc.summary.trim().length;
  if (title < 3 || title > 60) out.push('Make the title 3 to 60 characters.');
  if (summary < 50 || summary > 160) out.push(`Make the summary 50 to 160 characters (it has ${summary}).`);
  if (doc.blocks.map((b) => b.x.trim()).join('').length < 50) out.push('Add a little more text to the page.');
  doc.photos.forEach((p, i) => {
    const alt = p.alt.trim();
    if (alt.length < 5 || alt.length > 150 || /^(image|photo)\b/i.test(alt)) out.push(`Describe photo ${i + 1} in 5 to 150 characters, not starting “photo” or “image”.`);
    if (p.people === null) out.push(`Say whether photo ${i + 1} shows people.`);
    if (p.people && !p.consentRef.trim()) out.push(`Add a consent reference for photo ${i + 1}.`);
  });
  if (doc.story === null) out.push('Say whether the page quotes or describes a real person.');
  if (doc.story && !doc.storyRef.trim()) out.push('Add a consent reference for the person in the story.');
  const unticked = claimsIn(doc).filter((c) => !doc.ticked.includes(c.key)).length;
  if (unticked) out.push(`Check ${unticked} ${unticked === 1 ? 'fact' : 'facts'}.`);
  const details = personalDetails(prose(doc), publicEmail);
  if (details.length) out.push(`Take out personal details: ${details.join(', ')}`);
  if (mentionsGuidance(prose(doc))) out.push('This mentions religious guidance, which the page maker can’t publish. A scholar has to approve it.');
  else if (!doc.noGuidance) out.push('Confirm that the page holds no religious guidance, fund details or policy wording.');
  const topics = protectedTopics(prose(doc));
  if (topics.length) out.push(`This mentions ${topics.join(', ')}. Fund details and policy wording keep their usual approval, so the page maker can’t publish them.`);
  if (!out.length) {
    const page = checkPage(toPage(doc, toSlug(doc.title)));
    if (!page.ok) out.push(...page.issues.map((i) => `${i.path} ${i.message}`));
  }
  return out;
}
