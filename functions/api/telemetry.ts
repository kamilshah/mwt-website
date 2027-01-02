// Cloudflare Pages Function: POST /api/telemetry (T-120, docs/TELEMETRY.md). Takes a fault report from a page of the
// trial site. Only on a test address with TELEMETRY_DB set, only from this site's own pages, and only the fixed fields in
// and words in lib/telemetry/events.ts: anything else is refused and not kept. The Origin check isn't proof of who sent it. The answer says nothing about what was stored.
// DELETE /api/telemetry removes records past their time and nothing else. It takes no input and tells nothing, so it needs
// no secret: anyone calling it can only do what is already due.
import catalogue from '../../content/funds.json' with { type: 'json' };
import { isTestHost } from '../../lib/contact/environment.ts';
import { json, readJsonBody, sameOrigin } from '../../lib/donation/http.ts';
import { describeDevice } from '../../lib/telemetry/device.ts';
import { BROWSER_EVENTS, parseReport } from '../../lib/telemetry/events.ts';
import { type TelemetryEnv, removeExpired, saveEvents, telemetryOn } from '../../lib/telemetry/store.ts';

export const MAX_REPORT_BYTES = 1_000;

/** The pages a report may name. Any other address is kept as '/other', so a page an editor adds needs no change here. */
export const PAGES: ReadonlySet<string> = new Set([
  '/', '/about-us/', '/donate/', '/donate/basket/', '/gift-aid-form/', '/contact-us/', '/100-donation-policy/', '/privacy-policy/', '/bank-transfer/', '/our-projects/', '/our-projects/past/',
  '/zakat/', '/sadaqah/', '/fidiyah/', '/kaffarah/', '/lillah/', '/ahlul-bayth-fund/', '/counselling-and-psychotherapy/',
  ...catalogue.funds.map((f) => `/product/${f.slug}/`),
]);

type Context = { request: Request; env: TelemetryEnv; waitUntil?: (work: Promise<unknown>) => void };

export async function handleTelemetry(context: Context, save: typeof saveEvents = saveEvents): Promise<Response> {
  const { request, env } = context;
  if (!sameOrigin(request)) return json(403, { ok: false });
  const nothing = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!telemetryOn(request.url, env)) return nothing;
  const report = parseReport(await readJsonBody(request, MAX_REPORT_BYTES).then((b) => b.value, () => null));
  if (!report) return json(400, { ok: false });
  const { event, page, ...details } = report;
  const saving = save(request.url, env, [{ source: 'browser', area: 'page', event, problem: BROWSER_EVENTS[event].problem, page: PAGES.has(page) ? page : '/other', device: describeDevice(request.headers.get('User-Agent')), ...details }]);
  if (context.waitUntil) context.waitUntil(saving);
  else await saving;
  return nothing;
}

export async function handleExpiry({ request, env }: Context, now: number = Date.now()): Promise<Response> {
  if (!isTestHost(request.url)) return json(200, { ok: true, telemetry: 'off' });
  if (!env.TELEMETRY_DB) {
    // The database may still hold records, so the scheduled run must fail rather than look finished.
    console.error('[telemetry] old records not removed: no database connected');
    return json(503, { ok: false });
  }
  try {
    await removeExpired(env.TELEMETRY_DB, now);
    return json(200, { ok: true, telemetry: 'on' });
  } catch {
    console.error('[telemetry] old records not removed');
    return json(503, { ok: false });
  }
}

export const onRequestDelete = (context: Context) => handleExpiry(context);
export const onRequestPost = (context: Context) => handleTelemetry(context);
