// Cloudflare Pages Function: /api/staff/* (T-128, the page maker). Off until it is set up (docs/PAGE-MAKER-SETUP.md).
import { handleStaff, type StaffEnv } from '../../../lib/staff/api.ts';

export const onRequest = ({ request, env }: { request: Request; env: StaffEnv }): Promise<Response> => handleStaff(request, env);
