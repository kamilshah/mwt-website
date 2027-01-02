// T-129: the staff ads page's server side (REQ-ADS-003). lib/staff/api.ts has already checked the sign-in, the editor list and
// that a change comes from the site's own pages. Every rule the screens show is checked here again. Logs carry fixed labels only.
import { AdsError } from '../../../scripts/lib/ads-client.mjs';
import { CONTACT_EMAIL } from '../../site.ts';
import { actorId, emailsIn } from '../access.ts';
import { personalDetails } from '../doc.ts';
import { takeAiRequest, type Db } from '../store.ts';
import { claudeAdsDrafter, type AdsDraft, type AdsDrafter } from './ai.ts';
import { AD_LIMITS, adsProblems, amount, readAds, toCampaign, type AdsDoc } from './doc.ts';
import { mentionsRuling } from '../wordChecks.ts';
import { exchangeCode, giveBack, googleSettings, randomText, sha256, signInUrl, uploadCampaign, type GoogleEnv, type GoogleSettings } from './google.ts';
import { CURRENCY, DAILY_LIMIT, pageFor, pageUrl } from './standard.ts';
import * as store from './store.ts';

export type AdsEnv = GoogleEnv & {
  /** The Owner's sign-in email. The Owner may approve any ads, their own included. */
  ADS_OWNER?: string;
  /** Other approvers' sign-in emails, separated by commas. They can't approve ads they worked on. */
  ADS_APPROVERS?: string;
  PAGE_AI_KEY?: string;
  PAGE_AI_MODEL?: string;
};
export type AdsDeps = { adsDrafter?: AdsDrafter; google?: typeof fetch; waitUntil?: (work: Promise<unknown>) => void };
type Context = { method: string; path: string; origin: string; body: () => Promise<Record<string, unknown> | null>; env: AdsEnv; deps: AdsDeps; db: Db; actor: string; aiLimit: number; now: () => number };

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const fail = (status: number, error: string) => reply(status, { ok: false, error });
const MOVED_ON = 'Someone else changed these ads. Open them again.';

/** What this person may approve. */
async function roleOf(env: AdsEnv, actor: string): Promise<'owner' | 'approver' | 'staff'> {
  const isIn = async (list: string | undefined) => (await Promise.all(emailsIn(list).map(actorId))).includes(actor);
  if (await isIn(env.ADS_OWNER)) return 'owner';
  return (await isIn(env.ADS_APPROVERS)) ? 'approver' : 'staff';
}

export async function handleAds(c: Context): Promise<Response> {
  const { method, path, db, actor, env } = c;
  const at = () => new Date(c.now()).toISOString();
  const role = await roleOf(env, actor);
  const settings = googleSettings(env);
  const mayApprove = (row: store.AdRow) => role === 'owner' || (role === 'approver' && !store.authorsOf(row).includes(actor));
  const view = async (id: string, extra: Record<string, unknown> = {}) => {
    const row = (await store.getAd(db, id))!;
    const log = (await store.adLog(db, id)).map((e) => ({ action: e.action, note: e.note, at: e.at, you: e.actor === actor }));
    return { ok: true, id, rev: row.rev, status: store.statusOf(row, c.now()), note: row.note, doc: JSON.parse(row.doc) as AdsDoc, log, mayApprove: mayApprove(row), ...extra };
  };

  if (path === '') {
    if (method !== 'GET') return fail(405, 'Not allowed.');
    const ads = (await store.listAds(db)).map((row) => {
      const doc = JSON.parse(row.doc) as AdsDoc;
      return { id: row.id, name: doc.name, budget: doc.budget, status: store.statusOf(row, c.now()), at: row.updated_at, mayApprove: mayApprove(row) };
    });
    return reply(200, { ok: true, ads, role, upload: settings ? (settings.live ? 'live' : 'test') : 'off' });
  }

  const route = /^(draft|upload|ad_[a-f0-9]{32})(?:\/(submit|withdraw|back|approve|resolve|delete))?$/.exec(path);
  if (!route) return fail(404, 'Not found.');
  const [, root = '', action] = route;
  const body = method === 'GET' ? {} : await c.body();
  if (!body) return fail(400, 'That request couldn’t be read.');

  if (root === 'draft') return method === 'POST' && !action ? draft(c, body, view) : fail(405, 'Not allowed.');
  if (root === 'upload') return method === 'POST' && !action ? upload(c, body, settings, mayApprove, view) : fail(405, 'Not allowed.');

  const row = await store.getAd(db, root);
  if (!row) return fail(404, 'Not found.');
  const status = store.statusOf(row, c.now());
  if (method === 'GET' && !action) return reply(200, await view(root));
  if (method === 'PUT' && !action) {
    const doc = readAds(body.doc);
    if (!doc) return fail(400, 'These ads couldn’t be saved. Check that nothing is too long.');
    if (!(await store.saveAd(db, row, Number(body.rev), doc, actor, at()))) return fail(409, MOVED_ON);
    return reply(200, await view(root));
  }
  if (method !== 'POST' || !action) return fail(405, 'Not allowed.');
  if (Number(body.rev) !== row.rev) return fail(409, MOVED_ON);
  const move = async (from: store.Status, to: store.Status, name: string, note = '') =>
    status === from && (await store.moveAd(db, row, row.status, to, name, actor, note, at())) ? reply(200, await view(root)) : fail(409, MOVED_ON);

  if (action === 'delete') return (await store.removeAd(db, row, actor, at())) ? reply(200, { ok: true }) : fail(409, MOVED_ON);
  if (action === 'submit') {
    const problems = adsProblems(JSON.parse(row.doc) as AdsDoc);
    if (problems.length) return reply(422, { ok: false, error: 'These ads aren’t ready to send.', problems });
    return move(status === 'back' ? 'back' : 'draft', 'waiting', 'submit');
  }
  if (action === 'withdraw') return move('waiting', 'draft', 'withdraw');

  // The rest is for approvers.
  if (!mayApprove(row)) return fail(403, role === 'approver' ? 'You worked on these ads, so someone else has to approve them.' : 'Only an approver can do that.');
  if (action === 'back') {
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (!note || note.length > AD_LIMITS.note) return fail(400, `Say what needs changing, in up to ${AD_LIMITS.note} characters.`);
    if (personalDetails(note, CONTACT_EMAIL).length) return fail(400, 'Take out phone numbers, addresses and email addresses first. Notes are kept.');
    return move('waiting', 'back', 'back', note);
  }
  if (action === 'resolve') {
    // "There" also means the person saw that it is paused. What the upload itself found is kept beside that.
    if (typeof body.there !== 'boolean') return fail(400, 'Say whether the campaign is in Google Ads, and paused.');
    return body.there ? move('unknown', 'uploaded', 'found', row.note) : move('unknown', 'waiting', 'not-found');
  }

  // Approve: this records nothing yet. It starts a Google sign-in that is good for this person and this version only.
  if (status !== 'waiting') return fail(409, MOVED_ON);
  const problems = adsProblems(JSON.parse(row.doc) as AdsDoc);
  if (problems.length) return reply(422, { ok: false, error: 'These ads aren’t ready to upload.', problems });
  if (!settings) return fail(503, 'Uploading to Google Ads isn’t set up yet.');
  const state = randomText();
  const verifier = randomText();
  await store.startSignIn(db, await sha256(state), { ad_id: row.id, rev: row.rev, actor, verifier, at: c.now() });
  return reply(200, { ok: true, url: await signInUrl(settings, `${c.origin}/staff/ads/`, state, verifier) });
}

type View = (id: string, extra?: Record<string, unknown>) => Promise<Record<string, unknown>>;

/** New ads, with words from AI or blank to write by hand. */
async function draft(c: Context, body: Record<string, unknown>, view: View): Promise<Response> {
  const { db, actor, env, deps } = c;
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  const page = typeof body.page === 'string' ? pageFor(body.page) : undefined;
  const budget = typeof body.budget === 'string' ? body.budget.trim() : '';
  if (!page) return fail(400, 'Choose the page the ads lead to.');
  const perDay = amount(budget);
  if (perDay === null || perDay > DAILY_LIMIT) return fail(400, `Enter a daily budget above zero and up to ${CURRENCY} ${DAILY_LIMIT}.`);
  const id = `ad_${crypto.randomUUID().replace(/-/g, '')}`;
  const base = { page: page.slug, budget, ticked: [], compared: false, noGuidance: false };
  const at = () => new Date(c.now()).toISOString();

  if (body.ai !== true) {
    const blank = () => ({ name: '', headlines: ['', '', ''], descriptions: ['', ''], keywords: [] });
    await store.createAd(db, id, { ...base, name: `${page.name} ads`, groups: [blank(), blank()] }, 'write', actor, at());
    return reply(201, await view(id));
  }
  if (!notes || notes.length > AD_LIMITS.notes) return fail(400, `Say what the ads are about, in up to ${AD_LIMITS.notes} characters.`);
  if (personalDetails(notes, CONTACT_EMAIL).length) return fail(400, 'Take out phone numbers, addresses and email addresses first.');
  if (mentionsRuling(notes)) return fail(400, 'This mentions religious guidance, which AI doesn’t write. Take it out first.');
  if (!env.PAGE_AI_KEY && !deps.adsDrafter) return fail(503, 'AI isn’t set up yet. You can still write the ads yourself.');
  const taken = await takeAiRequest(db, actor, c.aiLimit, c.now());
  if (taken === 'hour') return fail(429, 'That’s a lot of AI requests in an hour. Please wait a little.');
  if (taken === 'month') return fail(429, 'This month’s AI requests are used up. You can still write the ads yourself.');
  let words: AdsDraft;
  try {
    const drafter = deps.adsDrafter ?? claudeAdsDrafter(env.PAGE_AI_KEY!, env.PAGE_AI_MODEL || undefined);
    words = await drafter(`The ads lead to the charity's “${page.name}” donation page, ${pageUrl(page.slug)}.\n<notes>\n${notes}\n</notes>`);
  } catch {
    console.error('staff ads: ai failed');
    return fail(502, 'AI couldn’t do that just now. Your notes are kept, and you can write the ads yourself.');
  }
  await store.createAd(db, id, { ...base, name: words.name || `${page.name} ads`, groups: words.groups }, 'draft', actor, at());
  return reply(201, await view(id));
}

/** The approver is back from Google with a one-time code: upload the version they approved, once. */
async function upload(c: Context, body: Record<string, unknown>, settings: GoogleSettings | null, mayApprove: (row: store.AdRow) => boolean, view: View): Promise<Response> {
  const { db, actor } = c;
  const at = () => new Date(c.now()).toISOString();
  const google = c.deps.google ?? ((url, init) => fetch(url, init));
  if (!settings) return fail(503, 'Uploading to Google Ads isn’t set up yet.');
  const state = typeof body.state === 'string' ? body.state : '';
  const code = typeof body.code === 'string' ? body.code : '';
  const signIn = state && state.length <= 200 ? await store.takeSignIn(db, await sha256(state), actor, c.now()) : null;
  if (!signIn) return fail(400, 'That Google sign-in has already been used or is too old. Open the ads and approve them again.');
  // From here the screen can go back to the ads it was about.
  const stop = (status: number, error: string) => reply(status, { ok: false, error, id: signIn.ad_id });
  if (!code || code.length > 2000) return stop(400, 'You didn’t finish signing in to Google, so nothing was uploaded.');
  const row = await store.getAd(db, signIn.ad_id);
  if (!row || row.rev !== signIn.rev || row.status !== 'waiting' || !mayApprove(row)) return stop(409, MOVED_ON);
  const doc = JSON.parse(row.doc) as AdsDoc;
  if (adsProblems(doc).length) return stop(422, 'These ads aren’t ready to upload.');
  // One upload at a time for this version: only one request can win this step.
  if (!(await store.moveAd(db, row, 'waiting', 'uploading', 'approve', actor, '', at()))) return stop(409, MOVED_ON);

  const work = async (): Promise<Response> => {
    const done = (to: store.Status, action: string, note: string) => store.moveAd(db, row, 'uploading', to, action, actor, note, at());
    let token: string | undefined;
    try {
      token = await exchangeCode(settings, `${c.origin}/staff/ads/`, code, signIn.verifier, google);
      const result = await uploadCampaign(toCampaign(doc), token, settings, google);
      const notes = result.notes.slice(0, 12).join('. ').slice(0, 2000);
      if (result.outcome === 'created') {
        await done('uploaded', 'upload', notes);
        return reply(200, await view(row.id, { running: result.running }));
      }
      if (result.outcome === 'refused') {
        await done('back', 'refused', `Google wouldn’t accept these ads, so nothing was created. ${notes}`);
        return reply(200, await view(row.id));
      }
      await done('unknown', 'unclear', notes);
      return reply(200, await view(row.id));
    } catch (error) {
      if (error instanceof AdsError) {
        // Thrown only before the request to create was sent, so nothing was created and it can be tried again.
        const why = /USER_PERMISSION_DENIED|NOT_ADS_USER|ACTION_NOT_PERMITTED/.test(error.message) ? 'That Google account can’t edit the charity’s Google Ads. Approve again and sign in with one that can' : error.message;
        await done('waiting', 'failed', `Nothing was uploaded. ${why}.`);
        return reply(200, await view(row.id));
      }
      console.error('staff ads: upload failed');
      await done('unknown', 'unclear', '');
      return stop(500, 'Something went wrong during the upload. Look in Google Ads before trying again.');
    } finally {
      if (token) await giveBack(token, google);
    }
  };
  // If the person closes the page, this gives the upload some time to finish. One that is cut off shows as unclear after a few
  // minutes, and a person then looks in Google Ads.
  const job = work();
  c.deps.waitUntil?.(job);
  return job;
}
