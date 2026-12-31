// Cloudflare Pages Function: POST /api/telemetry (T-120, docs/TELEMETRY.md). Takes a fault report from a page of the
// trial site. Only on a test address with TELEMETRY_DB set, only from this site's own pages, and only the fixed fields in
// and words in lib/telemetry/events.ts: anything else is refused and not kept. The Origin check isn't proof of who sent it. The answer says nothing about what was stored.
import catalogue from '../../content/funds.json' with { type: 'json' };
import { json, readJsonBody, sameOrigin } from '../../lib/donation/http.ts';
import { BROWSER_EVENTS, parseReport } from '../../lib/telemetry/events.ts';
import { type TelemetryEnv, saveEvents, telemetryOn } from '../../lib/telemetry/store.ts';

export const MAX_REPORT_BYTES = 1_000;

/** The pages a report may name. Any other address is kept as '/other', so a page an editor adds needs no change here. */
export const PAGES: ReadonlySet<string> = new Set([
  '/', '/about-us/', '/donate/', '/donate/basket/', '/gift-aid-form/', '/contact-us/', '/100-donation-policy/', '/privacy-policy/', '/bank-transfer/', '/our-projects/',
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
  const saving = save(request.url, env, [{ source: 'browser', area: 'page', event, problem: BROWSER_EVENTS[event].problem, page: PAGES.has(page) ? page : '/other', ...details }]);
  if (context.waitUntil) context.waitUntil(saving);
  else await saving;
  return nothing;
}

export const onRequestPost = (context: Context) => handleTelemetry(context);
