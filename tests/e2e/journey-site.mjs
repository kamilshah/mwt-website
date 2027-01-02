// T-106 (#198): builds and serves the site that the donation journeys use, on its own port. It is the same code as the
// real site, with the two settings that switch checkout on (`onlinePayment`, and a made-up key for the verification
// check) and Google Analytics switched on with a made-up ID, which still does nothing except under the live address
// (T-126, tests/e2e/analytics.spec.mjs). The copy lives in .next/, so the repository's own settings and build are never touched, and it is never
// packaged or deployed.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const site = path.join(root, '.next', 'journey-site');
const PARTS = ['app', 'components', 'content', 'lib', 'public', 'scripts/lib', 'next.config.ts', 'package.json', 'tsconfig.json'];

fs.rmSync(site, { recursive: true, force: true });
for (const part of PARTS) fs.cpSync(path.join(root, part), path.join(site, part), { recursive: true, filter: (from) => !/\.test\.tsx?$/.test(from) });

const settingsFile = path.join(site, 'content', 'checkout.json');
const settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
fs.writeFileSync(settingsFile, JSON.stringify({ ...settings, onlinePayment: true }));
fs.writeFileSync(path.join(site, 'content', 'analytics.json'), JSON.stringify({ enabled: true, measurementId: 'G-SYNTHETIC1' }));

execFileSync(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'build'], {
  cwd: site,
  stdio: 'inherit',
  env: { ...process.env, NEXT_PUBLIC_TURNSTILE_SITE_KEY: 'SYNTHETIC', NEXT_TELEMETRY_DISABLED: '1' },
});

execFileSync(process.execPath, [path.join(root, 'scripts', 'serve-local-preview.mjs'), path.join(site, 'out')], { cwd: root, stdio: 'inherit' });
