// Places a fund photo beside one section of the fund's description (T-130, specs/07 §4).

export type CopySplit = { before: string; heading: string; text: string; after: string };

/** Splits Markdown around the section under the "## " heading, up to the next one; null if there is no such heading. */
export function splitAtSection(copy: string, heading: string): CopySplit | null {
  const parts = copy.split(/^(?=## )/m);
  const at = parts.findIndex((part) => part.split('\n', 1)[0].trim() === `## ${heading}`);
  if (at < 0) return null;
  const text = parts[at].split('\n').slice(1).join('\n').trim();
  return { before: parts.slice(0, at).join('').trim(), heading, text, after: parts.slice(at + 1).join('').trim() };
}
