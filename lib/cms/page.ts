// Ported from the charity platform's Website Module (W-1) so this site's CMS stays compatible with it (T-061).
// Page content schema (CMS, specs/06 §9): one page as a template plus typed
// blocks. Generic for every charity: projects, appeals and campaigns are templates, not any charity's funds.
// Rich text is structured (headings, paragraphs, lists, links), never HTML or Markdown, so nothing needs a parser
// or a sanitiser. Consent safeguards (from specs/06 §4a) are required fields.
import { Checker, join, type Result } from './check.ts';
import type { Link } from './settings.ts';

export const TEMPLATES = ['home', 'information', 'project', 'appeal', 'campaign', 'contact', 'policy'] as const;
export type Template = (typeof TEMPLATES)[number];
/** First path segments kept for the platform's own routes. */
export const RESERVED_SLUGS = ['api', 'admin', '_next', 'assets', 'media'] as const;

/** An image from the charity's media library. People shown need a consent reference; decorative images have no alt. */
export type Image = {
  readonly mediaId: string;
  readonly alt: string;
  readonly decorative?: boolean;
  readonly showsPeople: boolean;
  readonly consentRef?: string;
};
export type Inline = { readonly text: string; readonly href?: string; readonly strong?: boolean };
export type RichNode =
  | { readonly kind: 'heading'; readonly level: 2 | 3; readonly text: string }
  | { readonly kind: 'paragraph'; readonly content: readonly Inline[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly (readonly Inline[])[] };

export type Block =
  | { readonly type: 'hero'; readonly heading: string; readonly text?: string; readonly image?: Image; readonly action?: Link }
  | { readonly type: 'richText'; readonly content: readonly RichNode[] }
  | { readonly type: 'cardList'; readonly heading?: string; readonly cards: readonly { readonly title: string; readonly text: string; readonly href: string; readonly image?: Image }[] }
  | { readonly type: 'gallery'; readonly heading?: string; readonly images: readonly (Image & { readonly caption?: string })[] }
  | { readonly type: 'callToAction'; readonly heading: string; readonly text?: string; readonly action: Link }
  | { readonly type: 'faq'; readonly heading?: string; readonly items: readonly { readonly question: string; readonly answer: string }[] };
export const BLOCK_TYPES = ['hero', 'richText', 'cardList', 'gallery', 'callToAction', 'faq'] as const;

export type PageContent = {
  readonly template: Template;
  /** "" for the home page; otherwise lower-case path segments, e.g. "projects/clean-water". */
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly blocks: readonly Block[];
  /** True when the text names or describes identifiable people; then consentRef is required. */
  readonly namesRealPeople: boolean;
  readonly consentRef?: string;
  /** Required for campaigns (start and end) and appeals (start); not allowed on other templates. */
  readonly schedule?: { readonly start: string; readonly end?: string };
  /** When a person should next check the page is still true. */
  readonly reviewBy?: string;
  /**
   * Content that AI must never draft or change, such as religious guidance. Publishing it needs the named
   * reviewer (a role, never a person's name). The approval rules enforce this; the schema checks its shape.
   */
  readonly protected?: { readonly reason: string; readonly reviewer: string };
};

function image(c: Checker, value: unknown, path: string, extra: readonly string[] = []): void {
  const img = c.object(value, path, ['mediaId', 'alt', 'showsPeople'], ['decorative', 'consentRef', ...extra]);
  if (!img) return;
  c.ref(img.mediaId, join(path, 'mediaId'));
  if (img.decorative !== undefined) c.boolean(img.decorative, join(path, 'decorative'));
  if (img.decorative === true) {
    if (img.alt !== '') c.add(join(path, 'alt'), 'must be empty for a decorative image');
  } else c.text(img.alt, join(path, 'alt'), 5, 150);
  if (c.boolean(img.showsPeople, join(path, 'showsPeople')) && img.showsPeople && img.consentRef === undefined) {
    c.add(join(path, 'consentRef'), 'is required when the image shows people');
  }
  if (img.consentRef !== undefined) c.ref(img.consentRef, join(path, 'consentRef'));
  if (img.caption !== undefined) c.text(img.caption, join(path, 'caption'), 2, 200);
}

function inlines(c: Checker, value: unknown, path: string): void {
  c.list(value, path, 1, 50).forEach((v, i) => {
    const p = join(path, i);
    const span = c.object(v, p, ['text'], ['href', 'strong']);
    if (!span) return;
    c.text(span.text, join(p, 'text'), 1, 2000, true);
    if (span.href !== undefined) c.href(span.href, join(p, 'href'));
    if (span.strong !== undefined) c.boolean(span.strong, join(p, 'strong'));
  });
}

function richNode(c: Checker, value: unknown, path: string): void {
  const kind = (value as { kind?: unknown } | null)?.kind;
  if (kind === 'heading') {
    const n = c.object(value, path, ['kind', 'level', 'text']);
    if (n && n.level !== 2 && n.level !== 3) c.add(join(path, 'level'), 'must be 2 or 3 (the page title is level 1)');
    if (n) c.text(n.text, join(path, 'text'), 1, 120);
  } else if (kind === 'paragraph') {
    const n = c.object(value, path, ['kind', 'content']);
    if (n) inlines(c, n.content, join(path, 'content'));
  } else if (kind === 'list') {
    const n = c.object(value, path, ['kind', 'ordered', 'items']);
    if (!n) return;
    c.boolean(n.ordered, join(path, 'ordered'));
    c.list(n.items, join(path, 'items'), 1, 50).forEach((item, i) => inlines(c, item, join(join(path, 'items'), i)));
  } else c.add(join(path, 'kind'), 'must be heading, paragraph or list');
}

function block(c: Checker, value: unknown, path: string): void {
  const type = (value as { type?: unknown } | null)?.type;
  if (!c.oneOf(type, join(path, 'type'), BLOCK_TYPES)) return;
  const optionalHeading = (b: Record<string, unknown>) => b.heading !== undefined && c.text(b.heading, join(path, 'heading'), 1, 90);
  switch (type) {
    case 'hero': {
      const b = c.object(value, path, ['type', 'heading'], ['text', 'image', 'action']);
      if (!b) return;
      c.text(b.heading, join(path, 'heading'), 1, 90);
      if (b.text !== undefined) c.text(b.text, join(path, 'text'), 1, 300);
      if (b.image !== undefined) image(c, b.image, join(path, 'image'));
      if (b.action !== undefined) c.link(b.action, join(path, 'action'));
      return;
    }
    case 'richText': {
      const b = c.object(value, path, ['type', 'content']);
      if (b) c.list(b.content, join(path, 'content'), 1, 100).forEach((n, i) => richNode(c, n, join(join(path, 'content'), i)));
      return;
    }
    case 'cardList': {
      const b = c.object(value, path, ['type', 'cards'], ['heading']);
      if (!b) return;
      optionalHeading(b);
      c.list(b.cards, join(path, 'cards'), 1, 24).forEach((v, i) => {
        const p = join(join(path, 'cards'), i);
        const card = c.object(v, p, ['title', 'text', 'href'], ['image']);
        if (!card) return;
        c.text(card.title, join(p, 'title'), 1, 80);
        c.text(card.text, join(p, 'text'), 1, 300);
        c.href(card.href, join(p, 'href'));
        if (card.image !== undefined) image(c, card.image, join(p, 'image'));
      });
      return;
    }
    case 'gallery': {
      const b = c.object(value, path, ['type', 'images'], ['heading']);
      if (!b) return;
      optionalHeading(b);
      c.list(b.images, join(path, 'images'), 1, 12).forEach((v, i) => image(c, v, join(join(path, 'images'), i), ['caption']));
      return;
    }
    case 'callToAction': {
      const b = c.object(value, path, ['type', 'heading', 'action'], ['text']);
      if (!b) return;
      c.text(b.heading, join(path, 'heading'), 1, 90);
      if (b.text !== undefined) c.text(b.text, join(path, 'text'), 1, 300);
      c.link(b.action, join(path, 'action'));
      return;
    }
    case 'faq': {
      const b = c.object(value, path, ['type', 'items'], ['heading']);
      if (!b) return;
      optionalHeading(b);
      c.list(b.items, join(path, 'items'), 1, 30).forEach((v, i) => {
        const p = join(join(path, 'items'), i);
        const item = c.object(v, p, ['question', 'answer']);
        if (!item) return;
        c.text(item.question, join(p, 'question'), 3, 200);
        c.text(item.answer, join(p, 'answer'), 1, 2000);
      });
    }
  }
}

/** Checks one page from the CMS, an import or an AI draft. Returns the page, or every problem found. */
export function checkPage(input: unknown): Result<PageContent> {
  const c = new Checker();
  const p = c.object(input, '', ['template', 'slug', 'title', 'description', 'blocks', 'namesRealPeople'], ['consentRef', 'schedule', 'reviewBy', 'protected']);
  if (!p) return c.result(input);

  const template = c.oneOf(p.template, 'template', TEMPLATES) ? p.template : undefined;
  if (c.slug(p.slug, 'slug', RESERVED_SLUGS) && template && (template === 'home') !== (p.slug === '')) {
    c.add('slug', template === 'home' ? 'must be empty for the home page' : 'must not be empty: only the home page has no slug');
  }
  c.text(p.title, 'title', 3, 60);
  c.text(p.description, 'description', 50, 160);
  c.list(p.blocks, 'blocks', 1, 40).forEach((b, i) => block(c, b, join('blocks', i)));

  if (c.boolean(p.namesRealPeople, 'namesRealPeople') && p.namesRealPeople && p.consentRef === undefined) {
    c.add('consentRef', 'is required when the page names or describes identifiable people');
  }
  if (p.consentRef !== undefined) c.ref(p.consentRef, 'consentRef');
  if (p.reviewBy !== undefined) c.date(p.reviewBy, 'reviewBy');
  if (p.protected !== undefined) {
    const lock = c.object(p.protected, 'protected', ['reason', 'reviewer']);
    if (lock) {
      c.text(lock.reason, 'protected.reason', 3, 120);
      c.text(lock.reviewer, 'protected.reviewer', 2, 60);
    }
  }

  const needs = template === 'campaign' ? 'start and end' : template === 'appeal' ? 'start' : undefined;
  if (p.schedule === undefined) {
    if (needs) c.add('schedule', `is required for a ${template} page (${needs})`);
  } else if (!needs) {
    if (template) c.add('schedule', 'is only for campaign and appeal pages');
  } else {
    const s = c.object(p.schedule, 'schedule', ['start'], ['end']);
    if (s && c.date(s.start, 'schedule.start')) {
      if (s.end === undefined) {
        if (template === 'campaign') c.add('schedule.end', 'is required for a campaign page');
      } else if (c.date(s.end, 'schedule.end') && s.end < s.start) c.add('schedule.end', 'must not be before the start');
    }
  }
  return c.result(input);
}
