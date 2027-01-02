// @vitest-environment node
// T-129 / REQ-ADS-003: who may approve, what blocks ads, the one-time Google sign-in, and that an upload is sent once and
// paused. Made-up content, and a stand-in for Google and for Claude: no test reaches either.
// cspell:ignore googleusercontent signins
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { handleStaff, type Deps, type StaffEnv } from '../api.ts';
import { fakeAccess, fakeDb, testEmail } from '../testing.ts';
import { claudeAdsDrafter, readAdsDraft } from './ai.ts';
import { adsClaims, adsProblems, readAds, toCampaign, type AdsDoc } from './doc.ts';
import { mentionsRuling } from '../wordChecks.ts';
import { PAGES, pageUrl } from './standard.ts';
import { getAd, saveAd } from './store.ts';

const ORIGIN = 'https://site.test';
const SCOPE = 'https://www.googleapis.com/auth/adwords';
let access: Awaited<ReturnType<typeof fakeAccess>>;
beforeAll(async () => {
  access = await fakeAccess();
});

const group = (name: string, phrase: string) => ({
  name,
  headlines: [`${name} Online`, 'Support Families in Need', 'Mercy Welfare Trust'],
  descriptions: ['Give online to help people in need.', 'Choose the cause you support and give today.'],
  keywords: [phrase, `${phrase} online`],
});
const ready: AdsDoc = { name: 'Test ads', page: 'sadaqah', budget: '30', groups: [group('Give Sadaqah', 'give sadaqah'), group('Donate Sadaqah', 'donate sadaqah')], ticked: [], compared: true, noGuidance: true };
const withText = (text: string): AdsDoc => ({ ...ready, groups: [{ ...ready.groups[0]!, descriptions: [text, 'Give today.'] }, ready.groups[1]!] });

/** Answers as Google does for an empty test account, and remembers what was sent. `override` can change an answer. */
function fakeGoogle(override: (step: string, body: Record<string, unknown>) => Response | 'broken' | undefined = () => undefined) {
  const steps: string[] = [];
  const bodies: Record<string, Record<string, unknown>> = {};
  let created = false;
  const json = (data: unknown, status = 200) => Response.json(data, { status });
  const fetcher = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const at = String(url);
    expect(init?.redirect).toBe('manual');
    const form = init?.body instanceof URLSearchParams;
    const body = (form ? Object.fromEntries(init.body as URLSearchParams) : JSON.parse(String(init?.body))) as Record<string, unknown>;
    const step = at.endsWith('/token') ? 'token' : at.endsWith('/revoke') ? 'revoke' : at.endsWith(':search') ? (/FROM customer\b/.test(String(body.query)) ? 'account' : 'search') : body.validateOnly ? 'validate' : 'create';
    steps.push(step);
    bodies[step] = body;
    const other = override(step, body);
    if (other === 'broken') throw new TypeError('connection lost');
    if (other) return other;
    if (step === 'token') return json({ access_token: 'made-up-token', scope: SCOPE });
    if (step === 'revoke' || step === 'validate') return json({});
    if (step === 'account') return json({ results: [{ customer: { testAccount: true, currencyCode: 'USD' } }] });
    if (step === 'create') {
      created = true;
      return json({ mutateOperationResponses: (body.mutateOperations as unknown[]).map(() => ({ anyResult: { resourceName: 'x' } })) });
    }
    if (created && /campaign\.status = 'ENABLED'/.test(String(body.query))) return json({ results: [{ campaign: { status: 'ENABLED' }, campaignBudget: { resourceName: 'b1', amountMicros: '200000000', period: 'DAILY' } }] });
    return json({ fieldMask: 'campaign.id' });
  });
  return { fetcher: fetcher as unknown as typeof fetch, steps, bodies };
}

const GOOGLE_ENV = { ADS_GOOGLE_CLIENT_ID: 'made-up.apps.googleusercontent.com', ADS_GOOGLE_CLIENT_SECRET: 'made-up-secret', ADS_ACCOUNT: 'test', ADS_CUSTOMER_ID: '1234567890' };

function setup({ google = fakeGoogle(), env: extra = {}, deps: more = {} }: { google?: ReturnType<typeof fakeGoogle>; env?: Partial<StaffEnv>; deps?: Partial<Deps> } = {}) {
  const people = ['owner', 'approver', 'writer', 'other'];
  let clock = Date.now();
  const env: StaffEnv = { ...access.env, STAFF_EDITORS: people.map(testEmail).join(','), ADS_OWNER: testEmail('owner'), ADS_APPROVERS: testEmail('approver'), STAFF_DB: fakeDb(), ...GOOGLE_ENV, ...extra };
  const drafter = vi.fn(async () => ({ name: 'Drafted', groups: ready.groups }));
  const as = (who: string) => async (path: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) => {
    const request = new Request(`${ORIGIN}/api/staff/${path}`, {
      method,
      headers: { 'Cf-Access-Jwt-Assertion': await access.token({ email: testEmail(who), exp: Math.floor(clock / 1000) + 600 }), Origin: ORIGIN, 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const res = await handleStaff(request, env, { certs: access.certs, adsDrafter: drafter, google: google.fetcher, now: () => clock, ...more });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (await res.json()) as any };
  };
  /** Ready ads, written and sent for approval by one person. */
  const sent = async (who = 'writer', doc = ready) => {
    const call = as(who);
    const made = (await call('ads/draft', 'POST', { ai: false, page: doc.page, budget: doc.budget })).body;
    const saved = (await call(`ads/${made.id}`, 'PUT', { rev: made.rev, doc })).body;
    const reply = await call(`ads/${made.id}/submit`, 'POST', { rev: saved.rev });
    expect(reply.body.status).toBe('waiting');
    return reply.body as { id: string; rev: number };
  };
  /** Approves, and comes back from Google with a code. */
  const upload = async (who: string, ad: { id: string; rev: number }) => {
    const started = await as(who)(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev });
    expect(started.status).toBe(200);
    const state = new URL(started.body.url).searchParams.get('state')!;
    return { state, reply: await as(who)('ads/upload', 'POST', { state, code: 'made-up-code' }) };
  };
  return { as, sent, upload, env, drafter, google, wait: (ms: number) => void (clock += ms) };
}

describe('the rules for ads', () => {
  it('accepts ready ads for every page on offer', () => {
    for (const page of PAGES) expect(adsProblems({ ...ready, page: page.slug })).toEqual([]);
  });
  it.each([
    ['no budget', { ...ready, budget: '' }, /daily budget/],
    ['a budget over the limit', { ...ready, budget: '330' }, /329/],
    ['one ad group', { ...ready, groups: [ready.groups[0]!] }, /another ad group/],
    ['a long headline', { ...ready, groups: [{ ...ready.groups[0]!, headlines: ['x'.repeat(33), 'Two', 'Three'] }, ready.groups[1]!] }, /3 characters too long/],
    ['a one-word phrase', { ...ready, groups: [{ ...ready.groups[0]!, keywords: ['sadaqah'] }, ready.groups[1]!] }, /one word/],
    ['a phrase we exclude', { ...ready, groups: [{ ...ready.groups[0]!, keywords: ['charity jobs near me'] }, ready.groups[1]!] }, /never shown for/],
    ['the 100% claim', withText('We pass on 100% of your gift.'), /passed on/],
    ['the no-deductions claim', withText('Given without any deductions.'), /passed on/],
    ['scripture', withText('A hadith about giving.'), /scholar/],
    ['an unticked figure', withText('Give £20 today.'), /Check 1 fact/],
    ['no comparison with the page', { ...ready, compared: false }, /doesn’t/],
  ])('stops %s', (_, doc, words) => {
    expect(adsProblems(doc).join(' ')).toMatch(words);
  });
  it.each(['Every penny goes to the poor.', 'All of your donation goes to them.', 'No fees taken.', 'Zero fees on your gift.', 'Hundred percent goes to the poor.', 'Your full donation is passed on.', 'Nothing is deducted.', 'Your gift goes directly to them.', 'We never take a cut.', 'We take nothing from your gift.', 'Every £1 you give reaches them.', 'Everything you give reaches the poor.', '100pc goes to the poor.'])('stops the no-fees claim “%s”', (text) => {
    expect(adsProblems(withText(text)).join(' ')).toMatch(/passed on\. ?/);
    expect(adsProblems(withText(text)).join(' ')).toMatch(/suggests/);
  });
  it.each(['Every Muslim must pay Zakat.', 'Zakat is mandatory for Muslims.', 'Zakat is a pillar of Islam.', 'Zakat is due on your savings.', 'Quranic teaching on giving.', 'The Koran asks us to give.', 'Authentic hadiths on charity.', 'Pay your Kaffarah here.', 'Give your Fidyah here.', 'Give Zakat Al Fitr before Eid prayer.', 'Zakat must be paid on savings held for a year', 'You have to give Zakat at 2.5% of savings', 'Zakat is one of the five duties', 'Everyone with savings owes Zakat'])('stops guidance in ads and in notes for AI: “%s”', (text) => {
    expect(adsProblems(withText(text)).join(' ')).toMatch(/Take out the religious guidance/);
    expect(mentionsRuling(text)).toBe(true);
  });
  it('leaves ordinary wording and notes alone', () => {
    for (const text of ['Give your Zakat online with Mercy Welfare Trust.', 'Support orphans and families in need.', 'Donate by bank transfer or PayPal.', 'Gift Aid your donation today.']) expect(adsProblems(withText(text))).toEqual([]);
    for (const text of ['The ads must mention our Zakat page and the winter appeal', 'We need to reach people who want to give Zakat online', 'Give Sadaqah to help families this winter']) expect(mentionsRuling(text)).toBe(false);
  });
  it('asks a person to confirm what the word checks can miss', () => {
    expect(adsProblems({ ...ready, noGuidance: false }).join(' ')).toMatch(/Confirm that the ads hold no religious guidance/);
  });
  it('accepts a figure once it is ticked', () => {
    const doc = withText('Give £20 today.');
    expect(adsProblems({ ...doc, ticked: adsClaims(doc).map((c) => c.key) })).toEqual([]);
  });
  it('makes a campaign that leads to the chosen page only', () => {
    expect(toCampaign(ready).adGroups.flatMap((g) => g.ads.map((a) => a.url))).toEqual([pageUrl('sadaqah'), pageUrl('sadaqah')]);
  });
  it('refuses a page that isn’t on the list, and drops unknown fields', () => {
    expect(readAds({ ...ready, page: 'kaffarah' })).toBeNull();
    expect(readAds({ ...ready, url: 'https://elsewhere.test' })).toEqual(ready);
  });
});

describe('AI drafting', () => {
  it('sends the notes as material, and never a budget', async () => {
    const { as, drafter } = setup();
    const { body } = await as('writer')('ads/draft', 'POST', { ai: true, page: 'sadaqah', budget: '25', notes: 'Ads about giving Sadaqah' });
    expect(body.doc).toMatchObject({ name: 'Drafted', budget: '25', compared: false, noGuidance: false, ticked: [] });
    expect(drafter).toHaveBeenCalledWith(expect.stringContaining('<notes>\nAds about giving Sadaqah\n</notes>'));
    expect(JSON.stringify(drafter.mock.calls)).not.toContain('25');
  });
  it('refuses personal details and rulings before AI sees them, and stops at the monthly limit', async () => {
    const { as, drafter } = setup({ env: { PAGE_AI_MONTHLY_LIMIT: '1' } });
    const ask = (notes: string) => as('writer')('ads/draft', 'POST', { ai: true, page: 'zakat', budget: '25', notes });
    expect((await ask('Call 07700 900123')).status).toBe(400);
    expect((await ask('Use a hadith')).status).toBe(400);
    expect(drafter).not.toHaveBeenCalled();
    expect((await ask('Zakat ads')).status).toBe(201);
    expect((await ask('Zakat ads')).status).toBe(429);
  });
  it('reads Claude’s answer as data', async () => {
    const answer = { name: 'N', groups: [{ name: 'G', headlines: ['A', 'A', 3], descriptions: ['D'], keywords: ['Give Now'] }] };
    const fetcher = vi.fn(async () => Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer) }] }));
    expect(await claudeAdsDrafter('made-up', undefined, fetcher as unknown as typeof fetch)('task')).toEqual({ name: 'N', groups: [{ name: 'G', headlines: ['A'], descriptions: ['D'], keywords: ['give now'] }] });
    for (const bad of [null, {}, { name: 'N', groups: [] }, { name: 'N', groups: [null] }]) expect(readAdsDraft(bad)).toBeNull();
  });
});

describe('who can do what', () => {
  it('lets staff write and send, but not approve, send back or resolve', async () => {
    const { as, sent } = setup();
    const ad = await sent();
    for (const action of ['approve', 'back', 'resolve']) expect((await as('other')(`ads/${ad.id}/${action}`, 'POST', { rev: ad.rev, note: 'x', there: true })).status).toBe(403);
  });
  it('stops a named approver approving ads they worked on, but not the Owner', async () => {
    const { as, sent } = setup();
    const theirs = await sent('approver');
    expect((await as('approver')(`ads/${theirs.id}/approve`, 'POST', { rev: theirs.rev })).status).toBe(403);
    expect((await as('owner')(`ads/${theirs.id}/approve`, 'POST', { rev: theirs.rev })).status).toBe(200);
    const own = await sent('owner');
    expect((await as('owner')(`ads/${own.id}/approve`, 'POST', { rev: own.rev })).status).toBe(200);
  });
  it('counts an edit as working on them, even after someone else sends them', async () => {
    const { as, sent } = setup();
    const ad = await sent();
    const open = (await as('approver')(`ads/${ad.id}/withdraw`, 'POST', { rev: ad.rev })).body;
    const saved = (await as('approver')(`ads/${ad.id}`, 'PUT', { rev: open.rev, doc: { ...ready, name: 'Changed' } })).body;
    await as('writer')(`ads/${ad.id}/submit`, 'POST', { rev: saved.rev });
    expect((await as('approver')(`ads/${ad.id}/approve`, 'POST', { rev: saved.rev })).status).toBe(403);
  });
  it('records each change, with who and when', async () => {
    const { as, sent } = setup();
    const ad = await sent();
    await as('other')(`ads/${ad.id}/withdraw`, 'POST', { rev: ad.rev });
    const { log } = (await as('other')(`ads/${ad.id}`, 'PUT', { rev: ad.rev, doc: { ...ready, name: 'Changed' } })).body;
    expect(log.map((e: { action: string; you: boolean }) => [e.action, e.you])).toEqual([['save', true], ['withdraw', true], ['submit', false], ['save', false], ['write', false]]);
  });
  it('never drops someone who changed the ads, even when two saves cross', async () => {
    const { as, sent, env } = setup();
    const ad = await sent();
    await as('writer')(`ads/${ad.id}/withdraw`, 'POST', { rev: ad.rev });
    const stale = (await getAd(env.STAFF_DB!, ad.id))!;
    await as('approver')(`ads/${ad.id}`, 'PUT', { rev: ad.rev, doc: ready });
    expect(await saveAd(env.STAFF_DB!, stale, ad.rev + 1, ready, 'u_someone', new Date().toISOString())).toBe(false);
    await as('writer')(`ads/${ad.id}/submit`, 'POST', { rev: ad.rev + 1 });
    expect((await as('approver')(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev + 1 })).status).toBe(403);
  });
  it('gives nobody the right to approve when no approver is set', async () => {
    const { as, sent } = setup({ env: { ADS_OWNER: '', ADS_APPROVERS: undefined } });
    const ad = await sent();
    expect((await as('owner')(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev })).status).toBe(403);
  });
  it('refuses strangers and changes sent from another site', async () => {
    const { as } = setup();
    expect((await as('stranger')('ads')).status).toBe(403);
    expect((await as('writer')('ads/draft', 'POST', { page: 'zakat', budget: '5' }, { Origin: 'https://elsewhere.test' })).status).toBe(403);
  });
  it('sends back with a note, and refuses an old version or unready ads', async () => {
    const { as, sent } = setup();
    const ad = await sent();
    expect((await as('approver')(`ads/${ad.id}/back`, 'POST', { rev: ad.rev, note: '' })).status).toBe(400);
    expect((await as('approver')(`ads/${ad.id}/back`, 'POST', { rev: ad.rev, note: `Ask ${testEmail('someone')}` })).status).toBe(400);
    expect((await as('approver')(`ads/${ad.id}/back`, 'POST', { rev: ad.rev, note: 'Shorter please' })).body).toMatchObject({ status: 'back', note: 'Shorter please' });
    expect((await as('writer')(`ads/${ad.id}/submit`, 'POST', { rev: ad.rev - 1 })).status).toBe(409);
    const broken = (await as('writer')(`ads/${ad.id}`, 'PUT', { rev: ad.rev, doc: { ...ready, budget: '999' } })).body;
    expect((await as('writer')(`ads/${ad.id}/submit`, 'POST', { rev: broken.rev })).status).toBe(422);
  });
  it('can’t be edited or deleted while it waits, and keeps no address', async () => {
    const { as, sent, env } = setup();
    const ad = await sent();
    expect((await as('writer')(`ads/${ad.id}`, 'PUT', { rev: ad.rev, doc: ready })).status).toBe(409);
    expect((await as('writer')(`ads/${ad.id}/delete`, 'POST', { rev: ad.rev })).status).toBe(409);
    const rows = await env.STAFF_DB!.prepare('SELECT authors, updated_by FROM staff_ads').bind().all();
    expect(JSON.stringify(rows)).not.toContain('example');
  });
});

describe('uploading', () => {
  it('sends an approver to Google for a short sign-in to this site only', async () => {
    const { as, sent } = setup();
    const ad = await sent();
    const url = new URL((await as('approver')(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev })).body.url);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ redirect_uri: `${ORIGIN}/staff/ads/`, access_type: 'online', scope: SCOPE, code_challenge_method: 'S256' });
  });
  it('checks with Google, creates one paused campaign, and gives the access back', async () => {
    const kept: Promise<unknown>[] = [];
    const { sent, upload, google, env } = setup({ deps: { waitUntil: (work) => kept.push(work) } });
    const { reply } = await upload('approver', await sent());
    expect(reply.body).toMatchObject({ status: 'uploaded', running: 200 });
    expect(google.steps.filter((s) => s === 'create')).toHaveLength(1);
    expect(google.steps.indexOf('validate')).toBeLessThan(google.steps.indexOf('create'));
    expect(google.steps.at(-1)).toBe('revoke');
    const campaigns = (google.bodies.create!.mutateOperations as Record<string, { create: Record<string, unknown> }>[]).flatMap((o) => (o.campaignOperation ? [o.campaignOperation.create] : []));
    expect(campaigns).toMatchObject([{ name: 'Test ads', status: 'PAUSED' }]);
    expect(kept).toHaveLength(1);
    for (const table of ['staff_ads', 'staff_ads_log', 'staff_ads_signins']) expect(JSON.stringify(await env.STAFF_DB!.prepare(`SELECT * FROM ${table}`).bind().all())).not.toContain('made-up-token');
    expect(JSON.stringify(reply.body)).not.toContain('made-up-token');
  });
  it('uses a sign-in once, for the person who started it, and not for long', async () => {
    const { as, sent, upload, google, wait } = setup();
    const ad = await sent();
    const start = async (): Promise<string> => new URL((await as('approver')(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev })).body.url).searchParams.get('state')!;
    const use = (who: string, state: string): Promise<{ status: number }> => as(who)('ads/upload', 'POST', { state, code: 'made-up-code' });
    expect((await use('owner', await start())).status).toBe(400);
    const late = await start();
    wait(11 * 60_000);
    expect((await use('approver', late)).status).toBe(400);
    expect((await use('approver', 'invented')).status).toBe(400);
    expect(google.steps).toEqual([]);
    const { state } = await upload('approver', ad);
    expect((await use('approver', state)).status).toBe(400);
    expect(google.steps.filter((s) => s === 'create')).toHaveLength(1);
  });
  it('doesn’t upload ads that changed after the approver signed in, or send two approvals twice', async () => {
    const { as, sent, google } = setup();
    const ad = await sent();
    const start = async (who: string): Promise<string> => new URL((await as(who)(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev })).body.url).searchParams.get('state')!;
    const [a, b] = [await start('approver'), await start('owner')];
    const replies = await Promise.all([as('approver')('ads/upload', 'POST', { state: a, code: 'c' }), as('owner')('ads/upload', 'POST', { state: b, code: 'c' })]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(google.steps.filter((s) => s === 'create')).toHaveLength(1);

    const second = await sent();
    const state = new URL((await as('approver')(`ads/${second.id}/approve`, 'POST', { rev: second.rev })).body.url).searchParams.get('state')!;
    await as('writer')(`ads/${second.id}/withdraw`, 'POST', { rev: second.rev });
    expect((await as('approver')('ads/upload', 'POST', { state, code: 'c' })).status).toBe(409);
    expect(google.steps.filter((s) => s === 'create')).toHaveLength(1);
  });

  const refusal = (code: string, status = 400) => Response.json({ error: { details: [{ errors: [{ errorCode: { adError: code }, location: { fieldPathElements: [{ fieldName: 'mutate_operations', index: 0 }] } }] }] } }, { status });
  const failures: [string, string, () => Response | 'broken', string][] = [
    ['the sign-in fails', 'token', () => Response.json({}, { status: 400 }), 'waiting'],
    ['Google can’t be reached', 'token', () => 'broken' as const, 'waiting'],
    ['the permission wasn’t ticked', 'token', () => Response.json({ access_token: 't', scope: 'openid' }), 'waiting'],
    ['the account is the live one', 'account', () => Response.json({ results: [{ customer: { currencyCode: 'USD' } }] }), 'waiting'],
    ['the name is taken', 'search', () => Response.json({ results: [{ campaign: { id: '5', name: 'Test ads', resourceName: 'customers/1234567890/campaigns/5' } }] }), 'waiting'],
    ['Google doesn’t accept the wording', 'validate', () => refusal('LINE_TOO_WIDE'), 'back'],
  ];
  it.each(failures)('creates nothing when %s', async (_, step, answer, status) => {
    const { sent, upload, google } = setup({ google: fakeGoogle((s) => (s === step ? answer() : undefined)) });
    const { reply } = await upload('approver', await sent());
    expect(reply.body.status).toBe(status);
    expect(reply.body.note).toMatch(/Nothing was uploaded|nothing was created/);
    expect(google.steps).not.toContain('create');
  });
  it('never sends again by itself when Google’s answer is unclear', async () => {
    const { as, sent, upload, google } = setup({ google: fakeGoogle((s) => (s === 'create' ? 'broken' : undefined)) });
    const ad = await sent();
    const { reply } = await upload('approver', ad);
    expect(reply.body.status).toBe('unknown');
    expect(google.steps.at(-1)).toBe('revoke');
    expect((await as('approver')(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev })).status).toBe(409);
    expect((await as('approver')(`ads/${ad.id}/resolve`, 'POST', { rev: ad.rev, there: false })).body.status).toBe('waiting');
    expect(google.steps.filter((s) => s === 'create')).toHaveLength(1);
  });
  it('keeps a warning about an unclear upload after someone finds the campaign', async () => {
    const { as, sent, env } = setup();
    const ad = await sent();
    await env.STAFF_DB!.prepare("UPDATE staff_ads SET status = 'unknown', note = 'IT MAY NOT BE PAUSED' WHERE id = ?").bind(ad.id).run();
    const { body } = await as('approver')(`ads/${ad.id}/resolve`, 'POST', { rev: ad.rev, there: true });
    expect(body).toMatchObject({ status: 'uploaded', note: 'IT MAY NOT BE PAUSED' });
  });
  it('gives the access back when the Google Ads permission was unticked', async () => {
    const { sent, upload, google } = setup({ google: fakeGoogle((s) => (s === 'token' ? Response.json({ access_token: 't', scope: 'openid' }) : undefined)) });
    await upload('approver', await sent());
    expect(google.steps).toEqual(['token', 'revoke']);
  });
  it('asks a person to look when an upload never finished', async () => {
    const { as, sent, env, wait } = setup();
    const ad = await sent();
    await env.STAFF_DB!.prepare("UPDATE staff_ads SET status = 'uploading' WHERE id = ?").bind(ad.id).run();
    expect((await as('approver')(`ads/${ad.id}`)).body.status).toBe('uploading');
    wait(6 * 60_000);
    expect((await as('approver')(`ads/${ad.id}`)).body.status).toBe('unknown');
    expect((await as('approver')(`ads/${ad.id}/resolve`, 'POST', { rev: ad.rev, there: true })).body.status).toBe('uploaded');
  });
  it('is off until every setting is right', async () => {
    for (const env of [{ ADS_GOOGLE_CLIENT_SECRET: '' }, { ADS_ACCOUNT: 'real' }, { ADS_CUSTOMER_ID: '123-456-7890' }, { ADS_LOGIN_CUSTOMER_ID: 'x' }]) {
      const { as, sent } = setup({ env });
      const ad = await sent();
      expect((await as('owner')(`ads/${ad.id}/approve`, 'POST', { rev: ad.rev })).status).toBe(503);
      expect((await as('owner')('ads')).body.upload).toBe('off');
    }
  });
});
