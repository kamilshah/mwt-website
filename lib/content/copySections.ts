// Places fund photos beside sections of the fund's description (T-130, specs/07 §4).

/** Part of a description: plain Markdown, or one "## " section with the photo that sits beside it. */
export type CopyPart<P> = { text: string; heading?: undefined; photo?: undefined } | { text: string; heading: string; photo: P };

/** Splits Markdown so that each section named by a photo stands alone; everything between stays together, in order. */
export function placePhotos<P extends { section?: string }>(copy: string, photos: readonly P[]): CopyPart<P>[] {
  const parts: CopyPart<P>[] = [];
  for (const part of copy.split(/^(?=## )/m)) {
    const [first, ...rest] = part.split('\n');
    const photo = photos.find((p) => p.section && first.trim() === `## ${p.section}`);
    const last = parts.at(-1);
    if (photo?.section) parts.push({ heading: photo.section, text: rest.join('\n').trim(), photo });
    else if (last && !last.photo) last.text = `${last.text}\n\n${part.trim()}`;
    else if (part.trim()) parts.push({ text: part.trim() });
  }
  return parts;
}
