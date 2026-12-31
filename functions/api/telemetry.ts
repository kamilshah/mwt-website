// Cloudflare Pages Function: POST /api/telemetry (T-120, docs/TELEMETRY.md). Takes a fault report from a page of the
// trial site. Only on a test address with TELEMETRY_DB set, only from this site's own pages, and only the fixed fields in
// lib/telemetry/events.ts: anything else is refused and not kept. The answer says nothing about what was stored.
import { json, readJsonBody, sameOrigin } from '../../lib/donation/http.ts';
import { BROWSER_EVENTS, parseReport } from '../../lib/telemetry/events.ts';
import { type TelemetryEnv, saveEvents, telemetryOn } from '../../lib/telemetry/store.ts';

export const MAX_REPORT_BYTES = 1_000;

type Context = { request: Request; env: TelemetryEnv; waitUntil?: (work: Promise<unknown>) => void };

export async function handleTelemetry(context: Context, save: typeof saveEvents = saveEvents): Promise<Response> {
  const { request, env } = context;
  if (!sameOrigin(request)) return json(403, { ok: false });
  const nothing = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
  if (!telemetryOn(request.url, env)) return nothing;
  const report = parseReport(await readJsonBody(request, MAX_REPORT_BYTES).then((b) => b.value, () => null));
  if (!report) return json(400, { ok: false });
  const { event, ...details } = report;
  const saving = save(request.url, env, [{ source: 'browser', area: 'page', event, problem: BROWSER_EVENTS[event], ...details }]);
  if (context.waitUntil) context.waitUntil(saving);
  else await saving;
  return nothing;
}

export const onRequestPost = (context: Context) => handleTelemetry(context);
