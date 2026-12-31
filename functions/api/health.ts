// Cloudflare Pages Function: GET /api/health (T-035). For an uptime monitor: says whether the site's functions
// are running and whether each form and the trial site's telemetry (T-120) have all their settings. It makes no outbound calls and returns no setting
// values, names of people or anything personal: only "ready" or "not-configured" per part. Never cached.
import { gmailConfigured } from '../../lib/contact/gmail.ts';
import { sheetConfigured } from '../../lib/contact/sheet.ts';
import { type GiftAidEnv, giftAidConfigured } from './gift-aid.ts';
import type { ContactEnv } from './contact.ts';
import { alertRecipients, telemetryOn } from '../../lib/telemetry/store.ts';

export type HealthEnv = ContactEnv & GiftAidEnv;
type Readiness = 'ready' | 'not-configured';

const state = (ready: boolean): Readiness => (ready ? 'ready' : 'not-configured');

export function healthReport(env: HealthEnv, requestUrl: string) {
  return {
    status: 'ok' as const,
    contactForm: state(Boolean(env.TURNSTILE_SECRET_KEY && env.CONTACT_TO_EMAIL && env.CONTACT_FROM_EMAIL && gmailConfigured(env))),
    giftAidForm: state(giftAidConfigured(env)),
    failureAlerts: state(sheetConfigured(env)),
    telemetry: state(telemetryOn(requestUrl, env)),
    telemetryAlerts: state(Boolean(telemetryOn(requestUrl, env) && alertRecipients(env).length > 0 && env.CONTACT_FROM_EMAIL && gmailConfigured(env))),
  };
}

export function handleHealth(request: Request, env: HealthEnv): Response {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const body = JSON.stringify(healthReport(env, request.url));
  return new Response(request.method === 'HEAD' ? null : body, {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
  });
}

export const onRequest = ({ request, env }: { request: Request; env: HealthEnv }) => handleHealth(request, env);
