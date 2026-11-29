import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
const STREET_SUFFIX_RE =
  /\b\d+\s+[A-Za-z0-9'-]+\s+(street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|cl|way|court|ct|place|pl|terrace|ter|hill|gardens|gdns)\b/i;

function sanitizePrivacy(text) {
  return text
    .split('\n')
    .filter((line) => !UK_POSTCODE_RE.test(line) && !STREET_SUFFIX_RE.test(line))
    .join('\n')
    .replaceAll(UK_POSTCODE_RE, '[REDACTED]')
    .replaceAll(STREET_SUFFIX_RE, '[REDACTED]');
}

function getTargetFiles() {
  try {
    const baseRef = process.env.BASE_REF || 'origin/main';
    const out = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMRT', `${baseRef}...HEAD`], {
      encoding: 'utf8',
    });
    const files = out
      .split('\n')
      .map((s) => s.trim())
      .filter((f) => f && /\.(md|mdx|txt|json|js|mjs|ts|tsx)$/i.test(f))
      .filter((f) => !f.startsWith('.tmp/'));
    if (files.length > 0) return files;
  } catch {
    // Fall back when running locally without origin/main diff
  }
  return ['specs/00-existing-site-content.md'];
}

function runCspell(files) {
  try {
    const stdout = execFileSync(
      'npx',
      ['--yes', 'cspell', 'lint', '--no-progress', '--no-summary', ...files],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return { exitCode: 0, output: stdout };
  } catch (err) {
    const combined = `${err.stdout \vert{}\vert{} ''}\n${err.stderr || ''}`.trim();
    return { exitCode: err.status ?? 1, output: combined };
  }
}

async function triageWithAi(rawFindings, files) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !rawFindings.trim()) {
    return null;
  }

  const endpoint = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1/chat/completions';
  const model = process.env.SPELLCHECK_MODEL || 'gpt-4o-mini';

  const prompt = [
    'You are a spell-check review agent for Mercy Welfare Trust (UK Charity 1147907).',
    'Review these cspell unknown-word findings and list ONLY genuine spelling errors or typos.',
    'Ignore valid proper nouns, Islamic/charity terms (e.g., Zakat, Sadaqah, Fidiyah, Kaffarah, Lillah, Ahlul Bayt/Bayth, Syed, nisab, barakah, Jannah, HMRC), URLs, and code identifiers.',
    'Never output UK street addresses or postcodes.',
    'Format each real issue as: `- `file:line` — `word` (suggested fix: `...`)" or reply `No genuine spelling errors found.`',
    '',
    `Files checked: ${files.join(', ')}`,
    'CSpell output:',
    sanitizePrivacy(rawFindings).slice(0, 12000),
  ].join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`AI triage failed with HTTP ${res.status}`);
  }

  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || null;
}

const files = getTargetFiles();
const cspellResult = runCspell(files);
const safeRaw = sanitizePrivacy(cspellResult.output);

let aiSummary = null;
try {
  aiSummary = await triageWithAi(safeRaw, files);
} catch (err) {
  aiSummary = `AI triage skipped: ${sanitizePrivacy(err.message)}`;
}

const reportLines = [
  '### AI Spell-Check Report',
  '',
  `- **Files checked:** ${files.map((f) => `\`${f}\``).join(', ')}`,
  `- **CSpell status:** ${cspellResult.exitCode === 0 ? 'Passed (0 unknown words)' : 'Unknown words flagged'}`,
  '',
];

if (aiSummary) {
  reportLines.push('#### AI Triage', '', sanitizePrivacy(aiSummary), '');
}

if (cspellResult.exitCode !== 0 && safeRaw) {
  reportLines.push('<details><summary>Raw CSpell findings</summary>', '', '```text', safeRaw, '```', '', '</details>');
}

const markdownReport = sanitizePrivacy(reportLines.join('\n'));
const outPath = process.env.REPORT_PATH || '.tmp/spellcheck-report.md';
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, markdownReport, 'utf8');

console.log(markdownReport);
if (process.env.STRICT_SPELLCHECK === 'true' && cspellResult.exitCode !== 0) {
  process.exitCode = 1;
}
