import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const START_URL = 'https://mercywelfaretrust.com/';
const ORIGIN = new URL(START_URL).origin;
const MAX_PAGES = 100;
const DELAY_MS = 350;

const visited = new Set();
const queue = [normalizeUrl(START_URL)];
const pages = [];

function normalizeUrl(rawHref, baseUrl = START_URL) {
  try {
    const u = new URL(rawHref, baseUrl);
    if (u.origin !== ORIGIN) return null;
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    u.hash = '';
    const lowerPath = u.pathname.toLowerCase();
    if (/\.(jpg|jpeg|png|gif|webp|svg|ico|pdf|zip|css|js|woff2?|mp4|mp3)$/i.test(lowerPath)) {
      return null;
    }
    if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
      u.pathname = u.pathname.slice(0, -1);
    }
    return u.toString();
  } catch {
    return null;
  }
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function extractLinks(html, pageUrl) {
  const links = new Set();
  const hrefRe = /href\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = hrefRe.exec(html)) !== null) {
    const normalized = normalizeUrl(match[1], pageUrl);
    if (normalized) links.add(normalized);
  }
  return [...links];
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim() : 'Untitled';
}

function htmlToText(html) {
  const withoutScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<svg[\s\S]*?<\/svg>/gi, '\n');

  const mainMatch =
    withoutScripts.match(/<main[^>]*>([\s\S]*?)<\/main>/i) ||
    withoutScripts.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const scope = mainMatch ? mainMatch[1] : withoutScripts;

  const withBreaks = scope
    .replace(/<\/(h[1-6]|p|li|tr|div|section|header|footer|br)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ');

  return decodeEntities(withBreaks)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

while (queue.length > 0 && pages.length < MAX_PAGES) {
  const url = queue.shift();
  if (!url || visited.has(url)) continue;
  visited.add(url);

  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MWTContentAudit/1.0)',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
    });

    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || !contentType.includes('text/html')) continue;

    const html = await res.text();
    const title = extractTitle(html);
    const text = htmlToText(html);
    pages.push({ url, title, text });

    for (const nextUrl of extractLinks(html, url)) {
      if (!visited.has(nextUrl) && !queue.includes(nextUrl)) {
        queue.push(nextUrl);
      }
    }

    await sleep(DELAY_MS);
  } catch (err) {
    console.error(`Failed ${url}:`, err.message);
  }
}

const outPath = '.tmp/crawled-site.md';
await mkdir(dirname(outPath), { recursive: true });

const markdown = [
  '# Raw Crawl Output: mercywelfaretrust.com',
  '',
  `Total pages fetched: ${pages.length}`,
  '',
  ...pages.flatMap((p) => [
    `## ${p.title}`,
    `- **URL:** ${p.url}`,
    '',
    p.text,
    '',
    '---',
    '',
  ]),
].join('\n');

await writeFile(outPath, markdown, 'utf8');
console.log(`Wrote ${pages.length} pages to ${outPath}`);
