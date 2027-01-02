// Cloudflare Pages Function: /pages/* (T-128). Pages published in the page maker, without a build.
import { handlePublic, type PublicEnv } from '../../lib/staff/publicPage.ts';

export const onRequest = ({ request, env }: { request: Request; env: PublicEnv }): Promise<Response> => handlePublic(request, env);
