// T-128: the page maker's server side (REQ-CMS-001). Every request is signed in and on the editor list; every
// publish is checked here again, whatever the screen said. Logs carry fixed labels only.
import { decide, type Policy } from '../cms/workflow.ts';
import { CONTACT_EMAIL } from '../site.ts';
import { isLiveHost } from './liveHost.ts';
import { signedEditor, type AccessEnv, type CertFetcher } from './access.ts';
import { handleAds, type AdsDeps, type AdsEnv } from './ads/api.ts';
import { claudeDrafter, type Draft, type Drafter, type Photo } from './ai.ts';
import { LIMITS, claimsIn, personalDetails, problems, prose, readDoc, toPage, toSlug, type Doc } from './doc.ts';
import { mentionsGuidance } from './wordChecks.ts';
import { MAX_PHOTO_BYTES, cleanJpeg } from './jpeg.ts';
import * as store from './store.ts';

export interface Bucket {
  put(key: string, value: Uint8Array): Promise<unknown>;
  get(key: string): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}
export type StaffEnv = AccessEnv & AdsEnv & {
  STAFF_DB?: store.Db;
  STAFF_PHOTOS?: Bucket;
  /** Its own key, with a spending limit in the Claude Console. Without it the editor works and AI is off. */
  PAGE_AI_KEY?: string;
  PAGE_AI_MODEL?: string;
  /** Lowers this environment's share of the monthly AI requests. It can't raise it. */
  PAGE_AI_MONTHLY_LIMIT?: string;
  /** "on" lets AI see photos. Off until the owner has checked how Claude handles them: a picture can show names or details. */
  PAGE_AI_PHOTOS?: string;
};
export type Deps = AdsDeps & { certs?: CertFetcher; drafter?: Drafter; now?: () => number };

/** Website editors publish ordinary pages themselves (constitution §5, 2027-01-01). */
export const POLICY: Policy = { editorRoles: ['editor'], publisherRoles: ['editor'], aiSelfApproval: true };

export const monthlyLimit = (env: StaffEnv, host: string): number => {
  const share = isLiveHost(host) ? store.LIVE_AI_LIMIT : store.OTHER_AI_LIMIT;
  const set = Number(env.PAGE_AI_MONTHLY_LIMIT ?? share);
  return Number.isInteger(set) && set >= 0 ? Math.min(set, share) : 0;
};

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status: number, error: string) => reply(status, { ok: false, error });
const newId = (prefix: string) => `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;

async function readBytes(request: Request, max: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get('Content-Length') ?? 0) > max) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part && !part.done; part = await reader!.read()) {
    size += part.value.length;
    if (size > max) {
      await reader!.cancel();
      return null;
    }
    chunks.push(part.value);
  }
  const all = new Uint8Array(size);
  chunks.reduce((at, c) => (all.set(c, at), at + c.length), 0);
  return all;
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) return null;
  const raw = await readBytes(request, 200_000);
  try {
    const value: unknown = raw && JSON.parse(new TextDecoder().decode(raw));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const base64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

/** Replaces the sizes the page sent with the stored ones; null if a photo doesn't exist. */
async function knownPhotos(db: store.Db, doc: Doc): Promise<Doc | null> {
  const photos = [];
  for (const photo of doc.photos) {
    const row = await store.getPhoto(db, photo.id);
    if (!row) return null;
    photos.push({ ...photo, width: row.width, height: row.height });
  }
  return { ...doc, photos };
}

const view = async (db: store.Db, page: store.PageRow) => ({
  ok: true,
  id: page.id,
  slug: page.slug,
  rev: page.rev,
  live: page.live_version,
  doc: JSON.parse(page.doc) as Doc,
  versions: await store.versions(db, page.id),
});

export async function handleStaff(request: Request, env: StaffEnv, deps: Deps = {}): Promise<Response> {
  const now = deps.now ?? Date.now;
  const who = await signedEditor(request, env, deps.certs, now());
  if (!who.ok) return fail(who.status, who.status === 503 ? 'The staff pages aren’t set up yet.' : who.status === 403 ? 'You aren’t on the list of website editors.' : 'Please sign in again.');
  const db = env.STAFF_DB;
  if (!db) return fail(503, 'The staff pages aren’t set up yet.');

  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api\/staff\/?/, '').replace(/\/$/, '');
  const method = request.method;
  // A change must come from the site's own pages.
  if (method !== 'GET' && request.headers.get('Origin') !== url.origin) return fail(403, 'Refused.');
  const at = new Date(now()).toISOString();
  const ai = { limit: monthlyLimit(env, url.hostname), ready: Boolean(env.PAGE_AI_KEY || deps.drafter), photos: env.PAGE_AI_PHOTOS === 'on' };

  try {
    if (method === 'GET' && path === 'me') return reply(200, { ok: true, email: who.email, pageMaker: Boolean(env.STAFF_PHOTOS), ai: { ...ai, used: await store.aiUsed(db, now()) } });
    if (path === 'ads' || path.startsWith('ads/')) {
      return await handleAds({ method, path: path.slice(4), origin: url.origin, body: () => readJson(request), env, deps, db, actor: who.actor, aiLimit: ai.limit, now });
    }
    const photos = env.STAFF_PHOTOS;
    if (!photos) return fail(503, 'The page maker isn’t set up yet.');
    if (method === 'GET' && path === 'pages') {
      const pages = (await store.listPages(db)).map((p) => ({ id: p.id, slug: p.slug, title: (JSON.parse(p.doc) as Doc).title, live: p.live_version !== null }));
      return reply(200, { ok: true, pages });
    }
    if (method === 'POST' && path === 'photos') {
      const raw = await readBytes(request, MAX_PHOTO_BYTES);
      const clean = raw && cleanJpeg(raw);
      if (!clean) return fail(400, 'That photo couldn’t be used.');
      const id = newId('ph');
      await photos.put(id, clean.bytes);
      await store.addPhoto(db, id, clean.width, clean.height, who.actor, at);
      return reply(201, { ok: true, id, width: clean.width, height: clean.height });
    }
    const photo = /^photos\/(ph_[a-f0-9]{32})$/.exec(path);
    if (method === 'GET' && photo) {
      const object = await photos.get(photo[1]!);
      return object
        ? new Response(await object.arrayBuffer(), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } })
        : fail(404, 'Not found.');
    }

    const route = /^(draft|pages)(?:\/(pg_[a-f0-9]{32})(?:\/(change|publish|restore|unpublish))?)?$/.exec(path);
    if (!route) return fail(404, 'Not found.');
    const [, root, id, action] = route;
    const body = method === 'GET' ? {} : await readJson(request);
    if (!body) return fail(400, 'That request couldn’t be read.');

    /** One counted AI request; a Response when it can't be made or fails. */
    const askAi = async (task: string, withPhotos: Photo[]): Promise<Draft | Response> => {
      if (!ai.ready) return fail(503, 'AI isn’t set up yet. You can still write the page yourself.');
      const taken = await store.takeAiRequest(db, who.actor, ai.limit, now());
      if (taken === 'hour') return fail(429, 'That’s a lot of AI requests in an hour. Please wait a little.');
      if (taken === 'month') return fail(429, 'This month’s AI requests are used up. You can still write and publish by hand.');
      try {
        const drafter = deps.drafter ?? claudeDrafter(env.PAGE_AI_KEY!, env.PAGE_AI_MODEL || undefined);
        return await drafter({ task, photos: withPhotos });
      } catch {
        console.error('page maker: ai failed');
        return fail(502, 'AI couldn’t do that just now. Your words are kept, and you can write the page yourself.');
      }
    };

    if (root === 'draft' && !id && method === 'POST') {
      const notes = typeof body.text === 'string' ? body.text.trim() : '';
      const ids = Array.isArray(body.photos) ? body.photos : [];
      if (!notes || notes.length > LIMITS.notes || ids.length > LIMITS.photos) return fail(400, `Add some words (up to ${LIMITS.notes} characters) and up to ${LIMITS.photos} photos.`);
      if (personalDetails(notes, CONTACT_EMAIL).length) return fail(400, 'Take out phone numbers, addresses and email addresses first.');
      if (mentionsGuidance(notes)) return fail(400, 'This mentions religious guidance, which AI doesn’t draft. Take it out, or ask for it to be written and approved.');
      const attached = [];
      const sent: Photo[] = [];
      for (const photoId of ids) {
        const row = typeof photoId === 'string' ? await store.getPhoto(db, photoId) : null;
        const object = row ? await photos.get(photoId as string) : null;
        if (!row || !object) return fail(400, 'A photo is missing. Add it again.');
        attached.push({ id: photoId as string, alt: '', people: null, consentRef: '', width: row.width, height: row.height });
        if (ai.photos) sent.push({ base64: base64(new Uint8Array(await object.arrayBuffer())) });
      }
      const draft = await askAi(`There are ${sent.length} photos, attached in order.\n<notes>\n${notes}\n</notes>`, sent);
      if (draft instanceof Response) return draft;
      const doc: Doc = {
        title: draft.title,
        summary: draft.summary,
        blocks: draft.blocks,
        photos: attached.map((p, i) => ({ ...p, alt: draft.alts[i] ?? '' })),
        // AI can say there is a real person; only the editor can say there isn't.
        story: draft.story || null,
        storyRef: '',
        ticked: [],
        noGuidance: false,
      };
      const pageId = newId('pg');
      await store.createPage(db, pageId, doc, toSlug(doc.title), who.actor, who.actor, at);
      return reply(201, await view(db, (await store.getPage(db, pageId))!));
    }
    if (root !== 'pages') return fail(404, 'Not found.');

    if (!id) {
      if (method !== 'POST') return fail(405, 'Not allowed.');
      // A page written by hand.
      const read = readDoc(body.doc);
      const doc = read && (await knownPhotos(db, read));
      if (!doc) return fail(400, 'That page couldn’t be saved.');
      const pageId = newId('pg');
      await store.createPage(db, pageId, doc, toSlug(doc.title), who.actor, null, at);
      return reply(201, await view(db, (await store.getPage(db, pageId))!));
    }

    const page = await store.getPage(db, id);
    if (!page) return fail(404, 'Not found.');
    const stale = () => fail(409, 'Someone else changed this page. Open it again.');
    if (method === 'GET' && !action) return reply(200, await view(db, page));
    if (method === 'PUT' && !action) {
      const read = readDoc(body.doc);
      const doc = read && (await knownPhotos(db, read));
      if (!doc) return fail(400, 'That page couldn’t be saved. Check that nothing is too long.');
      if (!(await store.savePage(db, page, Number(body.rev), doc, toSlug(doc.title), who.actor, null, at))) return stale();
      return reply(200, await view(db, (await store.getPage(db, id))!));
    }
    if (method !== 'POST' || !action) return fail(405, 'Not allowed.');
    if (action === 'unpublish') {
      await store.unpublishPage(db, id, who.actor, at);
      return reply(200, await view(db, (await store.getPage(db, id))!));
    }
    if (Number(body.rev) !== page.rev) return stale();
    const doc = JSON.parse(page.doc) as Doc;

    if (action === 'change') {
      const ask = typeof body.ask === 'string' ? body.ask.trim() : '';
      if (!ask || ask.length > LIMITS.ask) return fail(400, `Say what to change, in up to ${LIMITS.ask} characters.`);
      if (personalDetails(`${ask}\n${prose(doc)}`, CONTACT_EMAIL).length) return fail(400, 'Take out phone numbers, addresses and email addresses first.');
      if (mentionsGuidance(`${ask}\n${prose(doc)}`)) return fail(400, 'This mentions religious guidance, which AI doesn’t change.');
      const draft = await askAi(
        `Change the page as the request asks and keep everything else the same.\n<request>\n${ask}\n</request>\n<page>\n${JSON.stringify({ title: doc.title, summary: doc.summary, blocks: doc.blocks, alts: doc.photos.map((p) => p.alt) })}\n</page>`,
        [],
      );
      if (draft instanceof Response) return draft;
      const changed: Doc = {
        ...doc,
        title: draft.title,
        summary: draft.summary,
        blocks: draft.blocks,
        photos: doc.photos.map((p, i) => ({ ...p, alt: draft.alts[i] || p.alt })),
        story: draft.story || doc.story,
        noGuidance: false,
      };
      if (!(await store.savePage(db, page, page.rev, changed, toSlug(changed.title), who.actor, who.actor, at))) return stale();
      return reply(200, await view(db, (await store.getPage(db, id))!));
    }

    if (action === 'restore') {
      const old = await store.versionDoc(db, id, Number(body.version));
      if (!old) return fail(404, 'Not found.');
      const restored = JSON.parse(old.doc) as Doc;
      if (!(await store.savePage(db, page, page.rev, restored, page.slug, who.actor, null, at))) return stale();
      await store.audit(db, id, 'restore', Number(body.version), who.actor, at);
      return reply(200, await view(db, (await store.getPage(db, id))!));
    }

    // Publish.
    const found = problems(doc, CONTACT_EMAIL);
    const actor = { kind: 'human' as const, id: who.actor, roles: ['editor'] };
    const revision = {
      status: 'in_review' as const,
      lastEditedBy: who.actor,
      claimsResolved: claimsIn(doc).every((c) => doc.ticked.includes(c.key)),
      ...(page.ai_by ? { aiRequestedBy: page.ai_by } : {}),
    };
    const allowed = [decide('submit', { ...revision, status: 'draft' }, actor, POLICY), decide('approve', revision, actor, POLICY), decide('publish', { ...revision, status: 'approved' }, actor, POLICY)].every((d) => d.allowed);
    if (found.length || !allowed) return reply(422, { ok: false, error: 'This page isn’t ready to publish.', problems: found });
    if (!(await store.publishPage(db, page, JSON.stringify(toPage(doc, page.slug)), doc.photos.map((p) => p.id), who.actor, at))) return stale();
    return reply(200, await view(db, (await store.getPage(db, id))!));
  } catch {
    console.error('page maker: request failed');
    return fail(500, 'Something went wrong. Please try again.');
  }
}
