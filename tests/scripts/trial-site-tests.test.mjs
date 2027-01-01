// T-116: the browser tests of the deployed trial site only read it, reach no other site, test the build that was just
// deployed, and run in CI without a secret (.github/workflows/deploy-test.yml, docs/TRIAL-SITE-TESTS.md).
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { ORIGIN, isFaultReport, refusal } from '../trial/trial-site.mjs';
import { waitForBuild } from '../trial/wait-for-deploy.mjs';

const specs = readdirSync('tests/trial').filter((f) => f.endsWith('.spec.mjs')).map((f) => [f, readFileSync(`tests/trial/${f}`, 'utf8')]);

describe('trial site tests read only', () => {
  it('test the trial project’s own address and no other', () => {
    assert.equal(ORIGIN, 'https://mwt-website-test.pages.dev');
  });

  it('let through plain reads of the trial site, and stop everything else', () => {
    assert.equal(refusal('GET', `${ORIGIN}/donate/`), null);
    assert.equal(refusal('HEAD', `${ORIGIN}/`), null);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) assert.ok(refusal(method, `${ORIGIN}/api/contact`), method);
    for (const url of ['https://mercywelfaretrust.com/', 'https://www.paypal.com/', `${ORIGIN}.example.org/`]) assert.ok(refusal('GET', url), url);
  });

  it('answer a fault report themselves, only when it has nothing but the fixed fields (T-120)', () => {
    const report = { event: 'script-error', page: '/donate/', code: 'TypeError' };
    const url = `${ORIGIN}/api/telemetry`;
    assert.ok(isFaultReport('POST', url, JSON.stringify(report)));
    for (const [to, body] of [[`${ORIGIN}/api/contact`, report], ['https://example.org/api/telemetry', report], [url, { ...report, message: 'typed' }], [url, null]])
      assert.ok(!isFaultReport('POST', to, JSON.stringify(body)), `${to} ${JSON.stringify(body)}`);
    assert.ok(!isFaultReport('POST', url, 'text'));
  });

  it('go through that check in every file, with no way round it', () => {
    assert.ok(specs.length >= 4);
    for (const [name, text] of specs) {
      assert.match(text, /import \{[^}]*\btest\b[^}]*\} from '\.\/trial-site\.mjs';/, name);
      assert.doesNotMatch(text, /@playwright\/test|\brequest\b\s*[,}.]|\bfetch\(|newContext|\.route\(|unroute/, name);
    }
  });
});

describe('trial site test settings', () => {
  it('fail a check that passes only on its retry, and never let a service worker hide a request', () => {
    const config = readFileSync('playwright.trial.config.mjs', 'utf8');
    assert.match(config, /^ {2}failOnFlakyTests: true,/m);
    assert.match(config, /serviceWorkers: 'block'/);
  });
});

describe('waiting for the new build', () => {
  const clock = () => {
    let t = 0;
    return { now: () => t, sleep: async (ms) => void (t += ms) };
  };

  it('starts only once the trial address shows that build', async () => {
    const asked = [];
    const answers = [404, 'down', 200];
    const fetchImpl = async (url) => {
      asked.push(url);
      const status = answers.shift();
      if (status === 'down') throw new Error('synthetic: no answer');
      return { status };
    };
    await waitForBuild('Abc_-123', { fetchImpl, ...clock() });
    assert.deepEqual(new Set(asked), new Set([`${ORIGIN}/_next/static/Abc_-123/_buildManifest.js`]));
    assert.equal(asked.length, 3);
  });

  it('fails if it never does, or if the build ID is missing or odd', async () => {
    await assert.rejects(waitForBuild('Abc', { fetchImpl: async () => ({ status: 404 }), ...clock() }), /did not show the new build/);
    for (const id of ['', '../x', 'a b']) await assert.rejects(waitForBuild(id), /not a build ID/);
  });
});

describe('Deploy Trial Site runs them', () => {
  const yaml = readFileSync('.github/workflows/deploy-test.yml', 'utf8');
  const [deploy, job] = yaml.split('\n  trial-tests:\n');

  it('after the deploy, on the build it deployed', () => {
    assert.ok(job, 'job trial-tests exists');
    assert.match(job, /^ {4}needs: deploy$/m);
    assert.match(deploy, /build_id: \$\{\{ steps\.build_id\.outputs\.id \}\}/);
    assert.match(job, /TRIAL_BUILD_ID: \$\{\{ needs\.deploy\.outputs\.build_id \}\}\n\s+run: npm run test:trial$/m);
    assert.doesNotMatch(job, /continue-on-error|\|\| true/, 'a failure fails the run, so the build can’t be promoted');
  });

  it('with no secret and no environment', () => {
    assert.doesNotMatch(job, /secrets\.|^ {4}environment:|github\.token/m);
  });
});
