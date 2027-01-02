// @vitest-environment node
// T-128 / REQ-CMS-001: sign-in, each publish refusal, the AI limit and what visitors can see. Made-up content
// only, and no test calls the paid API.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { handleStaff, monthlyLimit, type Deps, type StaffEnv } from './api.ts';
import { claudeDrafter, type Draft } from './ai.ts';
import { claimsIn, personalDetails, problems, protectedTopics, readDoc, toPage, type Doc } from './doc.ts';
import { mentionsGuidance } from './wordChecks.ts';
import { cleanJpeg } from './jpeg.ts';
import { SITE_URL, TITLE_TEMPLATE } from '../site.ts';
import { handlePublic, SLOT } from './publicPage.ts';
import { SHELL } from './shell.ts';
import { takeAiRequest } from './store.ts';
import { fakeAccess, fakeBucket, fakeDb, fakeJpeg, testEmail } from './testing.ts';

const ORIGIN = 'https://site.test';
let access: Awaited<ReturnType<typeof fakeAccess>>;
beforeAll(async () => {
  access = await fakeAccess();
});

const draft: Draft = {
  title: 'Winter warm packs',
  summary: 'Volunteers packed warm packs in one evening, and we would love more help next time.',
  blocks: [{ t: 'p', x: 'We packed warm packs for neighbours and would love more help next time.' }],
  alts: [],
  story: false,
};
const shellTitle = TITLE_TEMPLATE.replace('%s', () => SHELL.title);
// The shell as Next.js builds it: metadata in the head, and again inside a script.
const SHELL_HTML = `<title>${shellTitle}</title><meta name="robots" content="noindex, nofollow"/><main>${SLOT}</main><script>self.__next_f.push([1,"{\\"children\\":\\"${shellTitle}\\"},{\\"content\\":\\"noindex, nofollow\\"}"])</script>`;
const readyDoc: Doc = { title: draft.title, summary: draft.summary, blocks: draft.blocks, photos: [], story: false, storyRef: '', ticked: [], noGuidance: true };

function setup(extra: Partial<StaffEnv> = {}, drafter = vi.fn(async () => draft)) {
  const env: StaffEnv = { ...access.env, STAFF_DB: fakeDb(), STAFF_PHOTOS: fakeBucket(), ...extra };
  const deps: Deps = { certs: access.certs, drafter };
  const call = async (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
    const raw = body instanceof Uint8Array;
    const request = new Request(`${ORIGIN}/api/staff/${path}`, {
      method,
      headers: { 'Cf-Access-Jwt-Assertion': await access.token(), Origin: ORIGIN, 'Content-Type': raw ? 'image/jpeg' : 'application/json', ...headers },
      body: body === undefined ? undefined : raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
    });
    const res = await handleStaff(request, env, deps);
    return { status: res.status, body: (res.headers.get('Content-Type')?.includes('json') ? await res.json() : null) as Record<string, never> };
  };
  const visit = (path: string, origin = ORIGIN) =>
    handlePublic(new Request(`${origin}${path}`), {
      STAFF_DB: env.STAFF_DB,
      STAFF_PHOTOS: env.STAFF_PHOTOS,
      ASSETS: {
        fetch: async (r: Request) =>
          new Response(new URL(r.url).pathname === '/404.html' ? 'Not found' : SHELL_HTML, {
            headers: new URL(r.url).hostname.endsWith('.pages.dev') ? { 'X-Robots-Tag': 'noindex' } : {},
          }),
      },
    });
  const create = async (doc: Doc = readyDoc) => (await call('pages', 'POST', { doc })).body;
  const publish = (page: Record<string, never>) => call(`pages/${page.id}/publish`, 'POST', { rev: page.rev });
  return { env, call, create, publish, visit, drafter };
}

describe('sign-in', () => {
  it('refuses a missing, forged, expired, wrong-audience or unlisted token', async () => {
    const { env } = setup();
    const other = await fakeAccess();
    const cases = [
      ['', 401],
      [await other.token(), 401],
      [await access.token({ exp: 1 }), 401],
      [await access.token({ aud: ['other'] }), 401],
      [await access.token({ email: testEmail('stranger') }), 403],
    ] as const;
    for (const [token, status] of cases) {
      const res = await handleStaff(new Request(`${ORIGIN}/api/staff/me`, { headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {} }), env, { certs: access.certs });
      expect(res.status).toBe(status);
    }
  });
  it('is off until it is set up', async () => {
    const res = await handleStaff(new Request(`${ORIGIN}/api/staff/me`), {});
    expect(res.status).toBe(503);
  });
  it('refuses a change sent from another site', async () => {
    const { call } = setup();
    expect((await call('pages', 'POST', { doc: readyDoc }, { Origin: 'https://elsewhere.test' })).status).toBe(403);
  });
  it('records an ID, never the address', async () => {
    const { create, env } = setup();
    await create();
    const row = await env.STAFF_DB!.prepare('SELECT updated_by FROM staff_pages').bind().first<{ updated_by: string }>();
    expect(row!.updated_by).toMatch(/^u_[a-f0-9]{24}$/);
  });
});

describe('publishing', () => {
  it('publishes a ready page, which visitors then see', async () => {
    const { create, publish, visit } = setup();
    const page = await create();
    expect((await visit(`/pages/${page.slug}/`)).status).toBe(404);
    expect((await publish(page)).status).toBe(200);
    const res = await visit(`/pages/${page.slug}/`, SITE_URL);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('<h1>Winter warm packs</h1>');
    expect(html).toContain('<title>Winter warm packs | ');
    expect(html).not.toContain('noindex');
    expect(html).not.toContain(SHELL.title);
  });

  it('lets search engines list a published page on the live site only', async () => {
    const { call, create, publish, visit } = setup();
    const added = (await call('photos', 'POST', fakeJpeg())).body;
    const page = await create({ ...readyDoc, photos: [{ id: added.id, alt: 'Bags of warm clothes on a table', people: false, consentRef: '', width: 1, height: 1 }] });
    expect((await publish(page)).status).toBe(200);
    for (const path of [`/pages/${page.slug}/`, `/pages/media/${added.id}.jpg`]) {
      const live = await visit(path, SITE_URL);
      expect(live.status).toBe(200);
      expect(live.headers.get('X-Robots-Tag')).toBeNull();
      for (const host of ['https://site.pages.dev', 'https://branch.site.pages.dev', 'https://preview.example']) {
        const other = await visit(path, host);
        expect(other.status).toBe(200);
        expect(other.headers.get('X-Robots-Tag')).toBe('noindex');
        if (path.endsWith('/')) expect(await other.text()).not.toContain('index, follow"');
      }
    }
    expect(await (await visit(`/pages/${page.slug}/`, SITE_URL)).text()).toContain('content="index, follow"');
  });

  it('keeps a title’s quotes from breaking the page’s scripts', async () => {
    const { create, publish, visit } = setup();
    const doc = { ...readyDoc, title: 'Warm "packs" \\ & more' };
    const page = await create({ ...doc, ticked: claimsIn(doc).map((c) => c.key) });
    expect((await publish(page)).status).toBe(200);
    const html = await (await visit(`/pages/${page.slug}/`)).text();
    const script = html.slice(html.indexOf('<script>'));
    expect(script.match(/<\/script>/g)).toHaveLength(1);
    expect(script).not.toContain('"packs"');
  });

  it.each([
    ['an unticked figure', { blocks: [{ t: 'p', x: 'We gave out 120 warm packs to neighbours who asked us for help.' }] }, /Check 1 fact/],
    ['a photo of people without consent', { photos: 'people' }, /consent reference for photo 1/],
    ['a photo nobody has said shows people or not', { photos: 'unanswered' }, /whether photo 1 shows people/],
    ['no answer about real people', { story: null }, /whether the page quotes or describes a real person/],
    ['a claim that all of a gift is passed on', { blocks: [{ t: 'p', x: 'Every penny reaches the poor, so please help us to pack more bags.' }] }, /passed on/],
    ['a real person’s story without consent', { story: true }, /person in the story/],
    ['religious guidance', { blocks: [{ t: 'p', x: 'Here is how much zakat you should pay to our warm packs appeal.' }] }, /religious guidance/],
    ['guidance not confirmed absent', { noGuidance: false }, /holds no religious guidance/],
    ['bank details', { blocks: [{ t: 'p', x: 'Send your gift by bank transfer and help us pack more warm bags.' }] }, /bank details/],
    ['fund details', { blocks: [{ t: 'p', x: 'Every gift to the Education Fund helps our neighbours this winter.' }] }, /fund “Education Fund”/],
    ['policy wording', { blocks: [{ t: 'p', x: 'Our safeguarding policy says every helper works in pairs at all times.' }] }, /policy wording/],
    ['a phone number', { blocks: [{ t: 'p', x: 'Ring the organiser on 07700 900123 if you would like to help us pack.' }] }, /personal details/],
    ['a short summary', { summary: 'Too short.' }, /summary 50 to 160/],
  ])('refuses %s, and changes nothing live', async (_name, patch, reason) => {
    const { call, create, publish, visit } = setup();
    let doc = { ...readyDoc, ...patch } as Doc;
    const shown = (patch as { photos?: string }).photos;
    if (shown) {
      const added = (await call('photos', 'POST', fakeJpeg())).body;
      doc = { ...readyDoc, photos: [{ id: added.id, alt: 'Three children smiling', people: shown === 'people' ? true : null, consentRef: '', width: 1, height: 1 }] };
    }
    const page = await create(doc);
    const res = await publish(page);
    expect(res.status).toBe(422);
    expect((res.body.problems as unknown as string[]).join(' ')).toMatch(reason);
    expect((await visit(`/pages/${page.slug}/`)).status).toBe(404);
  });

  it.each(['We pass on 100% of your donation', 'Your donation goes directly to families', 'All of the money goes to families', 'We take no admin fees', 'Nothing is deducted'])('refuses “%s”', (text) => {
    expect(protectedTopics(text)).toContain('how much of a donation is passed on');
  });

  it.each(['The event is free of charge', 'Thank you for all your donations', 'We gave out 100% cotton blankets', 'There is no cost to join us', 'Every £10 buys a warm blanket'])('allows “%s”', (text) => {
    expect(protectedTopics(text)).toEqual([]);
    expect(mentionsGuidance(text)).toBe(false);
  });

  it('treats anything but a clear yes or no as unanswered, and an unanswered photo as one of people', () => {
    const photo = { id: `ph_${'a'.repeat(32)}`, alt: 'Three children smiling', consentRef: '', width: 1, height: 1 };
    const doc = readDoc({ ...readyDoc, story: undefined, photos: [{ ...photo, people: 'no' }] })!;
    expect([doc.story, doc.photos[0]!.people]).toEqual([null, null]);
    expect(JSON.stringify(toPage(doc, 'a-page'))).toContain('"showsPeople":true');
  });

  it('needs each claim ticked by name', () => {
    const doc = { ...readyDoc, blocks: [{ t: 'p' as const, x: 'On 14 March Mrs Example said “it helped” and we raised £50.' }] };
    const claims = claimsIn(doc);
    expect(claims.map((c) => c.kind).sort()).toEqual(['date', 'money', 'person', 'quotation']);
    expect(problems({ ...doc, ticked: claims.map((c) => c.key) }, 'info@mercywelfaretrust.com')).toEqual([]);
  });

  it('refuses a stale copy, restores an earlier version and takes a page down', async () => {
    const { call, create, publish, visit } = setup();
    const first = await create();
    const live = (await publish(first)).body;
    const changed = (await call(`pages/${first.id}`, 'PUT', { rev: live.rev, doc: { ...readyDoc, title: 'Warm packs again' } })).body;
    expect((await call(`pages/${first.id}`, 'PUT', { rev: live.rev, doc: readyDoc })).status).toBe(409);
    expect(await (await visit(`/pages/${first.slug}/`)).text()).toContain('Winter warm packs');
    const second = (await publish(changed)).body;
    expect(second.slug).toBe(first.slug);
    const restored = (await call(`pages/${first.id}/restore`, 'POST', { rev: second.rev, version: 1 })).body;
    expect((restored.doc as unknown as Doc).title).toBe('Winter warm packs');
    await call(`pages/${first.id}/unpublish`, 'POST', { rev: restored.rev });
    expect((await visit(`/pages/${first.slug}/`)).status).toBe(404);
  });

  it('gives two pages with one title different addresses', async () => {
    const { create } = setup();
    expect((await create()).slug).toBe('winter-warm-packs');
    expect((await create()).slug).toBe('winter-warm-packs-2');
  });

  it('shows a photo to visitors only while a live page holds it, without its camera details', async () => {
    const { call, create, publish, visit } = setup();
    const added = (await call('photos', 'POST', fakeJpeg())).body;
    const page = await create({ ...readyDoc, photos: [{ id: added.id, alt: 'Bags of warm clothes on a table', people: false, consentRef: '', width: 1, height: 1 }] });
    expect((await visit(`/pages/media/${added.id}.jpg`)).status).toBe(404);
    const live = (await publish(page)).body;
    const res = await visit(`/pages/media/${added.id}.jpg`);
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).toString('latin1')).not.toContain('Exif');
    await call(`pages/${page.id}/unpublish`, 'POST', { rev: live.rev });
    expect((await visit(`/pages/media/${added.id}.jpg`)).status).toBe(404);
  });

  it('refuses a file that is not a small JPEG', async () => {
    const { call } = setup();
    expect((await call('photos', 'POST', new TextEncoder().encode('<svg/>'))).status).toBe(400);
    expect(cleanJpeg(fakeJpeg(4000, 10))).toBeNull();
  });
});

describe('AI', () => {
  const ask = { text: 'we packed warm bags and want more helpers', photos: [] };

  it('drafts a page that is not yet publishable or live, and the editor who asked may publish it', async () => {
    const { call, publish } = setup();
    const page = (await call('draft', 'POST', ask)).body;
    expect((await publish(page)).status).toBe(422);
    const saved = (await call(`pages/${page.id}`, 'PUT', { rev: page.rev, doc: { ...(page.doc as unknown as Doc), story: false, noGuidance: true } })).body;
    expect((await publish(saved)).status).toBe(200);
  });

  it.each([
    'call 07700 900123 about the bags',
    `write to ${testEmail('someone')} about the bags`,
    'how much zakat should people pay',
    'Authentic hadiths tell us to give',
    'The Quranic verse about charity',
    'The Koran says give to orphans',
    'Every Muslim must give two and a half percent',
    'Sadaqah wipes away sins',
    'Islam teaches us to feed our neighbours',
  ])('never sends “%s”', async (text) => {
    const { call, drafter } = setup();
    expect((await call('draft', 'POST', { text, photos: [] })).status).toBe(400);
    expect(drafter).not.toHaveBeenCalled();
  });

  it('allows the charity’s public address', () => {
    expect(personalDetails('Write to info@mercywelfaretrust.com', 'info@mercywelfaretrust.com')).toEqual([]);
  });

  it('counts each request, failures included, and stops at the limit', async () => {
    const drafter = vi.fn(async () => draft).mockRejectedValueOnce(new Error('down'));
    const { call } = setup({ PAGE_AI_MONTHLY_LIMIT: '2' }, drafter);
    expect((await call('draft', 'POST', ask)).status).toBe(502);
    expect((await call('draft', 'POST', ask)).status).toBe(201);
    expect((await call('draft', 'POST', ask)).status).toBe(429);
    expect(drafter).toHaveBeenCalledTimes(2);
    expect((await call('me')).body.ai).toMatchObject({ limit: 2, used: 2 });
  });

  // T-136
  it('tells the staff home only the person’s own address, and whether the page maker is set up', async () => {
    const { ok, ai, ...rest } = (await setup().call('me')).body;
    expect([ok, Boolean(ai), rest]).toEqual([true, true, { email: testEmail('editor'), pageMaker: true }]);
    expect((await setup({ STAFF_PHOTOS: undefined }).call('me')).body.pageMaker).toBe(false);
  });

  it('holds the limit when requests arrive together, and caps each editor by the hour', async () => {
    const db = fakeDb();
    const together = await Promise.all(Array.from({ length: 5 }, () => takeAiRequest(db, 'u_a', 3, Date.now())));
    expect(together.filter((r) => r === 'ok')).toHaveLength(3);
    const results = [];
    for (let i = 0; i < 21; i++) results.push(await takeAiRequest(db, 'u_b', 200, Date.now()));
    expect(results.at(-1)).toBe('hour');
  });

  it('gives the live site and everywhere else fixed shares that add up to 200 and can’t be raised', () => {
    const live = new URL(SITE_URL).hostname;
    for (const env of [{}, { PAGE_AI_MONTHLY_LIMIT: '5000' }]) {
      expect(monthlyLimit(env, live) + monthlyLimit(env, 'test.pages.dev')).toBe(200);
      expect(monthlyLimit(env, `www.${live}`)).toBe(180);
    }
    expect(monthlyLimit({ PAGE_AI_MONTHLY_LIMIT: 'lots' }, live)).toBe(0);
  });

  it('keeps photos from AI unless that is switched on', async () => {
    for (const [setting, count] of [[undefined, 0], ['on', 1]] as const) {
      const { call, drafter } = setup({ PAGE_AI_PHOTOS: setting });
      const added = (await call('photos', 'POST', fakeJpeg())).body;
      expect((await call('draft', 'POST', { ...ask, photos: [added.id] })).status).toBe(201);
      expect((drafter.mock.calls[0] as unknown as [{ photos: unknown[] }])[0].photos).toHaveLength(count);
    }
  });

  it('makes one API request for one counted request, even when the service is busy', async () => {
    const fetcher = vi.fn(async () => new Response('busy', { status: 529 }));
    await expect(claudeDrafter('test-key', undefined, fetcher as unknown as typeof fetch)({ task: 'notes', photos: [] })).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('asks Claude for structured output with fallbacks, and refuses a refusal', async () => {
    const sent: { headers: Headers; body: Record<string, unknown> }[] = [];
    let stop = 'end_turn';
    const fetcher = (async (_url: unknown, init: RequestInit) => {
      sent.push({ headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
      return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [{ type: 'text', text: JSON.stringify(draft) }], stop_reason: stop, usage: { input_tokens: 1, output_tokens: 1 } });
    }) as typeof fetch;
    const drafter = claudeDrafter('test-key', undefined, fetcher);
    await expect(drafter({ task: 'notes', photos: [] })).resolves.toMatchObject({ title: draft.title });
    expect(sent[0]!.body).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default', output_config: { format: { type: 'json_schema' } } });
    expect(sent[0]!.headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    stop = 'refusal';
    await expect(drafter({ task: 'notes', photos: [] })).rejects.toThrow();
  });
});
