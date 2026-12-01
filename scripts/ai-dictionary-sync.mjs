import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const UK_POSTCODE_RE = /\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/i;
const STREET_SUFFIX_RE =
  /\b\d+\s+[A-Za-z0-9'-]+\s+(street|st|road|rd|avenue|ave|lane|ln|drive|dr|close|cl|way|court|ct|place|pl|terrace|ter|hill|gardens|gdns)\b/i;
const TOKEN_RE = /^[A-Za-z][A-Za-z0-9_-]{1,39}$/;

function isPrivacySafeToken(token) {
  return !UK_POSTCODE_RE.test(token) && !STREET_SUFFIX_RE.test(token);
}

function getTargetFiles() {
  try {
    const baseRef = process.env.BASE_REF || 'origin/main';
    const out = execFileSync(
      'git',
      ['diff', '--name-only', '--diff-filter=ACMRT', `${baseRef}...HEAD`],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
    const files = out
      .split('\n')
      .map((s) => s.trim())
      .filter((f) => f && !f.startsWith('.tmp/') && f !== 'cspell.json');
    if (files.length > 0) return files;
  } catch {
    // Fall back when running locally without origin/main diff
  }
  return ['specs/00-existing-site-content.md'];
}

function collectUnknownWords(files) {
  let rawOutput = '';
  try {
    rawOutput = execFileSync(
      'npx',
      ['cspell', 'lint', '--no-progress', '--no-summary', '--', ...files],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
    );
  } catch (err) {
    rawOutput = `${err.stdout || ''}\n${err.stderr || ''}`;
  }

  const candidates = new Set();
  const wordRegex = /Unknown word \(([^)\r\n]+)\)/g;
  for (const match of rawOutput.matchAll(wordRegex)) {
    const word = match[1].trim();
    if (TOKEN_RE.test(word) && isPrivacySafeToken(word)) {
      candidates.add(word);
    }
  }
  return Array.from(candidates);
}

function loadDictionary(dictPath) {
  if (!existsSync(dictPath)) {
    return {
      version: '0.2',
      language: 'en-GB',
      ignorePaths: ['node_modules/**', '.next/**', '.tmp/**', '.git/**', 'package-lock.json'],
      words: [],
    };
  }
  const parsed = JSON.parse(readFileSync(dictPath, 'utf8'));
  return {
    ...parsed,
    words: Array.isArray(parsed.words) ? parsed.words : [],
  };
}

async function sanityCheckWordsWithAi(words) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || words.length === 0) {
    return [];
  }

  const endpoint = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1/chat/completions';
  const model = process.env.SPELLCHECK_MODEL || 'gpt-4o-mini';

  const systemPrompt = [
    'You are a strict dictionary sanity-check agent for Mercy Welfare Trust (UK Charity 1147907).',
    'Given candidate unknown words from CSpell, decide which words SHOULD be added to cspell.json.',
    'Approve ONLY legitimate Islamic/charity terms, valid personal/place/organisation names, or valid repository identifiers/abbreviations.',
    'REJECT obvious typos/misspellings of common English words, low-value fragments, or anything resembling a UK street address or postcode.',
    'Respond ONLY with valid JSON: {"approved": ["word1", "word2"]}.',
  ].join(' ');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify({ candidates: words }) },
      ],
    }),
  });

  if (!res.ok) {
    throw new Error(`AI dictionary sanity check failed with HTTP ${res.status}`);
  }

  const data = await res.json();
  const content = data.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(content);
  const approvedList = Array.isArray(parsed.approved) ? parsed.approved : [];

  const candidateSet = new Set(words);
  return Array.from(
    new Set(
      approvedList
        .map((w) => (typeof w === 'string' ? w.trim() : ''))
        .filter((w) => candidateSet.has(w) && isPrivacySafeToken(w))
    )
  );
}

const dictPath = resolve(process.cwd(), 'cspell.json');
// By default the AI only *suggests* words; a human adds them. Set WRITE_DICTIONARY=true to write locally.
const writeDictionary = process.env.WRITE_DICTIONARY === 'true';
const dictionary = loadDictionary(dictPath);
const existingSet = new Set(dictionary.words);

const targetFiles = getTargetFiles();
const candidates = collectUnknownWords(targetFiles).filter((w) => !existingSet.has(w));

let approved = [];
let statusNote = 'No new candidate words found.';

if (candidates.length > 0) {
  if (!process.env.OPENAI_API_KEY) {
    statusNote = `Found ${candidates.length} candidate word(s), but OPENAI_API_KEY is not set; skipped AI approval.`;
  } else {
    approved = await sanityCheckWordsWithAi(candidates);
    if (approved.length > 0 && writeDictionary) {
      const mergedWords = Array.from(new Set([...dictionary.words, ...approved])).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: 'base' })
      );
      mkdirSync(dirname(dictPath), { recursive: true });
      writeFileSync(dictPath, JSON.stringify({ ...dictionary, words: mergedWords }, null, 2) + '\n', 'utf8');
      statusNote = `Added ${approved.length} AI-approved word(s) to cspell.json: ${approved.join(', ')}.`;
    } else if (approved.length > 0) {
      statusNote = `AI suggests adding ${approved.length} word(s) to cspell.json. Review and add them by hand if they are correct.`;
    } else {
      statusNote = `Reviewed ${candidates.length} candidate word(s); AI approved 0 words for cspell.json.`;
    }
  }
}

const summaryLines = [
  '### AI Dictionary Sanity Check',
  '',
  `- **Status:** ${statusNote}`,
  `- **Candidates reviewed:** ${candidates.length > 0 ? candidates.map((w) => `\`${w}\``).join(', ') : 'None'}`,
  `- **${writeDictionary ? 'Added to' : 'Suggested for'} \`cspell.json\`:** ${approved.length > 0 ? approved.map((w) => `\`${w}\``).join(', ') : 'None'}`,
];

const reportText = summaryLines.join('\n');
console.log(reportText);

if (process.env.DICT_REPORT_PATH) {
  mkdirSync(dirname(resolve(process.env.DICT_REPORT_PATH)), { recursive: true });
  writeFileSync(process.env.DICT_REPORT_PATH, `${reportText}\n`, 'utf8');
}

const summaryFile = process.env.GITHUB_STEP_SUMMARY;
if (summaryFile) {
  writeFileSync(summaryFile, `${reportText}\n`, { flag: 'a' });
}
