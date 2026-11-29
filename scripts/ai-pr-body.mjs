import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi;
const STREET_SUFFIX_RE =
  /\b\d+\s+[A-Za-z0-9'-]+\s+(street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|cl|way|court|ct|place|pl|terrace|ter|hill|gardens|gdns)\b/gi;

function sanitizePrivacy(text) {
  return text
    .split('\n')
    .filter((line) => !UK_POSTCODE_RE.test(line) && !STREET_SUFFIX_RE.test(line))
    .join('\n')
    .replaceAll(UK_POSTCODE_RE, '[REDACTED]')
    .replaceAll(STREET_SUFFIX_RE, '[REDACTED]');
}

function parseArgs(argv) {
  const args = {
    baseRef: process.env.BASE_REF || '',
    outPath: process.env.PR_BODY_PATH || '.tmp/pr-body.md',
    title: process.env.PR_TITLE || '',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base' && argv[i + 1]) {
      args.baseRef = argv[++i];
    } else if (arg === '--out' && argv[i + 1]) {
      args.outPath = argv[++i];
    } else if (arg === '--title' && argv[i + 1]) {
      args.title = argv[++i];
    }
  }

  return args;
}

function resolveBaseRef(explicitRef) {
  const candidates = [
    explicitRef,
    'origin/main',
    'main',
    'HEAD~1',
  ].filter(Boolean);

  for (const ref of candidates) {
    try {
      execFileSync('git', ['rev-parse', '--verify', ref], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      return ref;
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function collectGitContext(baseRef) {
  let commits = '';
  let changedFiles = '';
  let stat = '';
  let patch = '';

  if (baseRef) {
    try {
      commits = execFileSync('git', ['log', '--oneline', `${baseRef}..HEAD`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch {
      commits = '';
    }

    try {
      changedFiles = execFileSync(
        'git',
        ['diff', '--name-status', `${baseRef}...HEAD`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      ).trim();
    } catch {
      changedFiles = '';
    }

    try {
      stat = execFileSync('git', ['diff', '--stat', `${baseRef}...HEAD`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch {
      stat = '';
    }

    try {
      patch = execFileSync(
        'git',
        [
          'diff',
          `${baseRef}...HEAD`,
          '--',
          '.',
          ':!package-lock.json',
          ':!.next/**',
          ':!.tmp/**',
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      ).trim();
    } catch {
      patch = '';
    }
  }

  if (!changedFiles) {
    try {
      changedFiles = execFileSync('git', ['status', '--short'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    } catch {
      changedFiles = '';
    }
  }

  return {
    commits: sanitizePrivacy(commits).slice(0, 4000),
    changedFiles: sanitizePrivacy(changedFiles).slice(0, 4000),
    stat: sanitizePrivacy(stat).slice(0, 4000),
    patch: sanitizePrivacy(patch).slice(0, 14000),
  };
}

function loadTemplate() {
  const templatePath = resolve(process.cwd(), '.github/pull_request_template.md');
  if (existsSync(templatePath)) {
    return sanitizePrivacy(readFileSync(templatePath, 'utf8')).trim();
  }
  return '';
}

function buildFallbackBody(context) {
  const fileLines = context.changedFiles
    ? context.changedFiles
        .split('\n')
        .filter(Boolean)
        .slice(0, 25)
        .map((line) => `- \`${line.trim()}\``)
        .join('\n')
    : '- Updated repository files';

  const commitLines = context.commits
    ? context.commits
        .split('\n')
        .filter(Boolean)
        .slice(0, 15)
        .map((line) => `- ${line.trim()}`)
        .join('\n')
    : '- Branch changes ready for review';

  return [
    '## Summary',
    commitLines,
    '',
    '### Changed Files',
    fileLines,
    '',
    '## Compliance & Privacy',
    '- Excludes UK street addresses and postcodes across site, spec, and workflow files.',
    '- Uses `info@mercywelfaretrust.com` as the public contact email.',
    '',
    '## Verification',
    '- Pending or verified locally before merge.',
  ].join('\n');
}

async function generateBodyWithAi(context, title, template) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return null;
  }

  const endpoint =
    process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1/chat/completions';
  const model = process.env.SPELLCHECK_MODEL || 'gpt-4o-mini';

  const prompt = [
    'You are a pull request description writer for Mercy Welfare Trust (UK Registered Charity No. 1147907).',
    'Write a clear, accurate Markdown pull request body based ONLY on the provided git metadata and diff.',
    'Follow the template structure if provided, and include a Compliance & Privacy section.',
    'STRICT PRIVACY RULES: Never output any UK street address or UK postcode. Always keep `info@mercywelfaretrust.com` as the public contact email.',
    'Do not invent test runs or commands that are not evidenced in the diff or commits; note unverified items clearly.',
    '',
    title ? `PR Title: ${sanitizePrivacy(title)}` : '',
    template ? `Template:\n${template}` : '',
    context.commits ? `Commits:\n${context.commits}` : '',
    context.changedFiles ? `Changed files:\n${context.changedFiles}` : '',
    context.stat ? `Diff stat:\n${context.stat}` : '',
    context.patch ? `Diff excerpt:\n${context.patch}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      messages: [{ role: 'user', content: prompt }],
    }),
  });

  if (!res.ok) {
    throw new Error(`AI PR description failed with HTTP ${res.status}`);
  }

  const data = await res.json();
  const rawContent = data.choices?.[0]?.message?.content?.trim();
  if (!rawContent) {
    return null;
  }

  return sanitizePrivacy(rawContent);
}

const args = parseArgs(process.argv.slice(2));
const baseRef = resolveBaseRef(args.baseRef);
const gitContext = collectGitContext(baseRef);
const template = loadTemplate();

let body;
try {
  body = (await generateBodyWithAi(gitContext, args.title, template)) || buildFallbackBody(gitContext);
} catch (err) {
  console.error(`Warning: ${sanitizePrivacy(err.message)}; using fallback PR body.`);
  body = buildFallbackBody(gitContext);
}

const finalBody = `${sanitizePrivacy(body).trim()}\n`;
const outFile = resolve(process.cwd(), args.outPath);
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, finalBody, 'utf8');

console.log(finalBody);
