// T-116: Cloudflare can take a little while to move the trial address to a new deployment. When the workflow says which
// build it has just deployed (TRIAL_BUILD_ID), wait for that build, so an older copy of the site is never tested instead.
import { ORIGIN } from './trial-site.mjs';

const WAIT_MS = 180_000;
const EVERY_MS = 5_000;

export async function waitForBuild(id, { fetchImpl = fetch, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!/^[\w-]{1,64}$/.test(id)) throw new Error('TRIAL_BUILD_ID is not a build ID.');
  const deadline = now() + WAIT_MS;
  for (;;) {
    // Next.js names this file after the build, so only the build itself can answer.
    const res = await fetchImpl(`${ORIGIN}/_next/static/${id}/_buildManifest.js`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) }).catch(() => null);
    if (res?.status === 200) return;
    if (now() >= deadline) throw new Error(`The trial site did not show the new build within ${WAIT_MS / 1000} seconds (last answer: ${res?.status ?? 'none'}).`);
    await sleep(EVERY_MS);
  }
}

export default async function setup() {
  if (process.env.TRIAL_BUILD_ID !== undefined) await waitForBuild(process.env.TRIAL_BUILD_ID);
}
