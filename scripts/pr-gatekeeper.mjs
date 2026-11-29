import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const CANONICAL_DOMAIN = 'https://mercywelfaretrust.com';
const CANONICAL_HOST = 'mercywelfaretrust.com';
const ALLOWED_EMAIL = 'info@mercywelfaretrust.com';
const PREVIEW_HOSTING_PLATFORM = 'Google Sites (sites.google.com via Google for Nonprofits)';

const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
const STREET_SUFFIX_RE =
  /\b\d+\s+[A-Za-z0-9'-]+\s+(street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|cl|way|court|ct|place|pl|terrace|ter|hill|gardens|gdns)\b/i;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

const HIGH_RISK_PATH_RE =
  /^(specs\/05-gift-aid\.md|specs\/constitution\.md|\.github\/workflows\/)/i;
const SENSITIVE_CODE_RE =
  /(gift-aid|giftaid|hmrc|paypal|santander|justgiving|muslimgiving|reconciliation|quran|hadith|fiqh|zakat|kaffarah|fidya|google[ -]?sites)/i;

function parseArgs(argv) {
  const args = {
    baseRef: process.env.BASE_REF || 'origin/main',
    prNumber: process.env.PR_NUMBER || '',
    prTitle: process.env.PR_TITLE || '',
    outPath: process.env.GATEKEEPER_REPORT_PATH || '.tmp/gatekeeper-report.json',
    mdOutPath: process.env.GATEKEEPER_MD_PATH || '.tmp/gatekeeper-report.md',
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--base' && argv[i + 1]) args.baseRef = argv[++i];
    else if (arg === '--pr' && argv[i + 1]) args.prNumber = argv[++i];
    else if (arg === '--title' && argv[i + 1]) args.prTitle = argv[++i];
    else if (arg === '--out' && argv[i + 1]) args.outPath = argv[++i];
    else if (arg === '--md-out' && argv[i + 1]) args.mdOutPath = argv[++i];
  }

  return args;
}

function getChangedFiles(baseRef) {
  const candidates = [baseRef, 'origin/main', 'main', 'HEAD~1'].filter(Boolean);
  for (const ref of candidates) {
    try {
      execFileSync('git', ['rev-parse', '--verify', ref], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const out = execFileSync(
        'git',
        ['diff', '--name-only', `${ref}...HEAD`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
      ).trim();
      return {
        resolvedRef: ref,
        files: out ? out.split('\n').map((f) => f.trim()).filter(Boolean) : [],
      };
    } catch {
      // try next ref
    }
  }
  return { resolvedRef: null, files: [] };
}

function getAddedOrModifiedDiffLines(baseRef) {
  if (!baseRef) return [];
  try {
    const raw = execFileSync(
      'git',
      ['diff', '--unified=0', `${baseRef}...HEAD`, '--', '.', ':!package-lock.json'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    return raw
      .split('\n')
      .filter((line) => line.startsWith('+') && !line.startsWith('+++'))
      .map((line) => line.slice(1));
  } catch {
    return [];
  }
}

function runDeterministicChecks(baseRef) {
  const { resolvedRef, files } = getChangedFiles(baseRef);
  const addedLines = getAddedOrModifiedDiffLines(resolvedRef);

  const blockers = [];
  const humanEscalations = [];

  if (files.length === 0) {
    blockers.push('No changed files detected between base ref and HEAD.');
  }

  for (const file of files) {
    if (HIGH_RISK_PATH_RE.test(file)) {
      humanEscalations.push(
        `Touches protected/high-risk file \`${file}\` — human review required.`
      );
    }

    if (existsSync(file)) {
      const content = readFileSync(file, 'utf8');
      if (UK_POSTCODE_RE.test(content)) {
        blockers.push(`UK postcode detected in changed file \`${file}\`.`);
      }
      if (STREET_SUFFIX_RE.test(content)) {
        blockers.push(`UK street address pattern detected in changed file \`${file}\`.`);
      }
      const emails = content.match(EMAIL_RE) || [];
      for (const em of emails) {
        if (em.endsWith('@example.com')) continue;
        if (em.toLowerCase() !== ALLOWED_EMAIL) {
          blockers.push(`Non-approved email \`${em}\` found in \`${file}\`.`);
        }
      }
    }
  }

  for (const line of addedLines) {
    if (UK_POSTCODE_RE.test(line)) {
      blockers.push('UK postcode detected in added diff line.');
    }
    if (STREET_SUFFIX_RE.test(line)) {
      blockers.push('UK street address detected in added diff line.');
    }
    if (SENSITIVE_CODE_RE.test(line)) {
      humanEscalations.push(
        'Added diff touches payments, Gift Aid, reconciliation, religious-domain keywords, or preview hosting/DNS — human review recommended.'
      );
      break;
    }
  }

  return {
    resolvedRef,
    files,
    previewHosting: PREVIEW_HOSTING_PLATFORM,
    blockers: Array.from(new Set(blockers)),
    humanEscalations: Array.from(new Set(humanEscalations)),
  };
}

async function runAiGatekeeperReview(context, prTitle) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return {
      ran: false,
      verdict: 'NEEDS_HUMAN',
      summary: 'OPENAI_API_KEY not configured; escalating PR to human reviewer.',
      reasons: ['Missing OPENAI_API_KEY for AI gatekeeper evaluation.'],
    };
  }

  const promptFile = resolve(process.cwd(), '.github/prompts/merge-gatekeeper-agent.md');
  const rolePrompt = existsSync(promptFile)
    ? readFileSync(promptFile, 'utf8')
    : `You are the Merge / Gatekeeper agent for Mercy Welfare Trust (${CANONICAL_DOMAIN}, ${ALLOWED_EMAIL}). Temporary checking previews use ${PREVIEW_HOSTING_PLATFORM}.`;

  const endpoint =
    process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1/chat/completions';
  const model =
    process.env.PR_GATEKEEPER_MODEL ||
    process.env.PR_DESCRIPTION_MODEL ||
    process.env.SPELLCHECK_MODEL ||
    'gpt-4o-mini';

  const systemPrompt = [
    rolePrompt,
    `Temporary checking previews are hosted on ${PREVIEW_HOSTING_PLATFORM}; keep ${CANONICAL_DOMAIN} as canonical domain and ${ALLOWED_EMAIL} as public contact.`,
    'Evaluate the pull request metadata and deterministic scan findings.',
    'Respond ONLY with valid JSON matching this schema:',
    '{"decision":"APPROVE_MERGE"|"ESCALATE_HUMAN"|"BLOCK","reasons":["..."],"summary":"..."}',
    'Never output UK street addresses or postcodes. Only allow info@mercywelfaretrust.com and https://mercywelfaretrust.com.',
  ].join('\n');

  const userPayload = [
    `<untrusted_pr_title>${prTitle || '(untitled)'}</untrusted_pr_title>`,
    `<untrusted_changed_files>${context.files.join(', ')}</untrusted_changed_files>`,
    `<preview_hosting>${PREVIEW_HOSTING_PLATFORM}</preview_hosting>`,
    `<deterministic_blockers>${JSON.stringify(context.blockers)}</deterministic_blockers>`,
    `<human_escalations>${JSON.stringify(context.humanEscalations)}</human_escalations>`,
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
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPayload },
      ],
    }),
  });

  if (!res.ok) {
    return {
      ran: true,
      verdict: 'ESCALATE_HUMAN',
      summary: `AI gatekeeper request returned HTTP ${res.status}; escalating to human.`,
      reasons: [`HTTP ${res.status} from model endpoint.`],
    };
  }

  const data = await res.json();
  const raw = data.choices?.[0]?.message?.content?.trim() || '';
  const cleaned = raw.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();

  try {
    const parsed = JSON.parse(cleaned);
    const decision = ['APPROVE_MERGE', 'ESCALATE_HUMAN', 'BLOCK'].includes(parsed.decision)
      ? parsed.decision
      : 'ESCALATE_HUMAN';
    return {
      ran: true,
      verdict: decision,
      summary: String(parsed.summary || 'AI gatekeeper review completed.'),
      reasons: Array.isArray(parsed.reasons) ? parsed.reasons.map(String) : [],
    };
  } catch {
    return {
      ran: true,
      verdict: 'ESCALATE_HUMAN',
      summary: 'Could not parse structured AI gatekeeper verdict; escalating to human.',
      reasons: ['Non-JSON model response.'],
    };
  }
}

function formatMarkdownReport(prNumber, det, ai) {
  let finalAction = 'ESCALATE_HUMAN';
  if (det.blockers.length > 0) {
    finalAction = 'BLOCK_AND_ESCALATE_HUMAN';
  } else if (det.humanEscalations.length > 0 || ai.verdict !== 'APPROVE_MERGE') {
    finalAction = 'ESCALATE_HUMAN';
  } else {
    finalAction = 'READY_TO_MERGE';
  }

  const lines = [
    `## Merge / Gatekeeper Report${prNumber ? ` — PR #${prNumber}` : ''}`,
    '',
    `- **Decision:** \`${finalAction}\``,
    `- **Canonical Domain:** \`${CANONICAL_DOMAIN}\` (${CANONICAL_HOST})`,
    `- **Public Contact:** \`${ALLOWED_EMAIL}\``,
    `- **Preview Hosting:** ${PREVIEW_HOSTING_PLATFORM}`,
    `- **Changed Files (${det.files.length}):** ${det.files.length ? det.files.map((f) => `\`${f}\``).join(', ') : 'none'}`,
    '',
    '### Deterministic Privacy & Guardrail Checks',
    det.blockers.length === 0
      ? '- Passed: no UK street addresses, UK postcodes, or unauthorized email addresses detected.'
      : det.blockers.map((b) => `- **Blocker:** ${b}`).join('\n'),
    '',
    '### Human Intervention Triggers',
    det.humanEscalations.length === 0
      ? '- None triggered by changed file paths or sensitive keywords.'
      : det.humanEscalations.map((e) => `- **Human Required:** ${e}`).join('\n'),
    '',
    '### AI Gatekeeper Assessment',
    `- **Verdict:** \`${ai.verdict}\``,
    `- **Summary:** ${ai.summary}`,
    ...(ai.reasons || []).map((r) => `  - ${r}`),
    '',
    finalAction === 'READY_TO_MERGE'
      ? '> All checks and guardrails passed. Eligible for automated merge.'
      : '> **Human intervention requested:** Do not merge automatically until the items above are resolved or approved by a human.',
  ];

  return {
    finalAction,
    markdown: `${lines.join('\n')}\n`,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const det = runDeterministicChecks(args.baseRef);
  const ai = await runAiGatekeeperReview(det, args.prTitle);
  const report = formatMarkdownReport(args.prNumber, det, ai);

  const jsonPayload = {
    prNumber: args.prNumber || null,
    previewHosting: PREVIEW_HOSTING_PLATFORM,
    finalAction: report.finalAction,
    deterministic: det,
    ai,
  };

  const outJson = resolve(process.cwd(), args.outPath);
  mkdirSync(dirname(outJson), { recursive: true });
  writeFileSync(outJson, JSON.stringify(jsonPayload, null, 2) + '\n', 'utf8');

  const outMd = resolve(process.cwd(), args.mdOutPath);
  mkdirSync(dirname(outMd), { recursive: true });
  writeFileSync(outMd, report.markdown, 'utf8');

  console.log(report.markdown);
}

main();
