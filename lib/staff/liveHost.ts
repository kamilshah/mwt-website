// T-128: whether a request came to the live site, rather than a preview, the trial site or any other host.
import { SITE_URL } from '../site.ts';

const live = new URL(SITE_URL).hostname;
export const isLiveHost = (host: string): boolean => host === live || host === `www.${live}`;
