// Cloudflare Pages Function: /api/staff/* (T-128, the page maker, and T-129, staff ads). Off until it is set up
// (docs/PAGE-MAKER-SETUP.md, docs/STAFF-ADS-SETUP.md).
import { handleStaff, type StaffEnv } from '../../../lib/staff/api.ts';

type Context = { request: Request; env: StaffEnv; waitUntil: (work: Promise<unknown>) => void };
export const onRequest = (context: Context): Promise<Response> => handleStaff(context.request, context.env, { waitUntil: (work) => context.waitUntil(work) });
