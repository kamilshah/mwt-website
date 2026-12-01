// Shared privacy guardrail patterns (constitution R1, R3; test plan T-PRIV-001..003).
// Used by scripts/privacy-scan.mjs. Keep in sync with the gatekeeper workflow regexes.

export const ALLOWED_EMAILS = new Set(['info@mercywelfaretrust.com']);
export const ALLOWED_EMAIL_DOMAINS = ['users.noreply.github.com'];

// Full UK postcode (outward + inward code).
export const POSTCODE_RE =
  /(^|[^A-Za-z0-9])([A-PR-UWYZ][0-9]{1,2}|[A-PR-UWYZ][A-HK-Y][0-9]{1,2}|[A-PR-UWYZ][0-9][A-HJKSTUW]|[A-PR-UWYZ][A-HK-Y][0-9][ABEHMNPRVWXY])[ \t]+[0-9][ABD-HJLNP-UW-Z]{2}([^A-Za-z0-9]|$)/;

// A house number followed by one or two words and a street type, i.e. a number, then one or two words, then "street", "road" and so on.
// Deliberately requires a leading number so that ordinary words ("Google Drive", "the way") don't match.
export const STREET_RE =
  /\b[0-9]{1,4}[a-z]?[ \t]+([A-Za-z']+[ \t]+){1,2}(street|road|lane|avenue|drive|close|terrace|court|place|crescent|gardens)\b/i;

export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export function isAllowedEmail(email) {
  const lower = email.toLowerCase();
  if (ALLOWED_EMAILS.has(lower)) return true;
  return ALLOWED_EMAIL_DOMAINS.some((d) => lower.endsWith(`@${d}`));
}

/** Returns a list of finding kinds for one line of text (never the matched text itself). */
export function scanLine(line) {
  const findings = [];
  if (POSTCODE_RE.test(line)) findings.push('postcode');
  if (STREET_RE.test(line)) findings.push('street-address');
  for (const email of line.match(EMAIL_RE) ?? []) {
    if (!isAllowedEmail(email)) {
      findings.push('email');
      break;
    }
  }
  return findings;
}
