// T-128: takes the words out of a Word document in the browser, without a library. A .docx file is a zip; the
// words are in word/document.xml. Only text is read: no pictures, links or formatting.
const MAX_XML = 2_000_000;

async function inflate(data: Uint8Array): Promise<string> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let out = '';
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    out += decoder.decode(part.value, { stream: true });
    if (out.length > MAX_XML) {
      await reader.cancel();
      throw new Error('too long');
    }
  }
  return out + decoder.decode();
}

async function entry(bytes: Uint8Array, wanted: string): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  let at = view.getUint32(end + 16, true);
  for (let i = view.getUint16(end + 10, true); i > 0; i--) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const nameLength = view.getUint16(at + 28, true);
    if (new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength)) === wanted) {
      const local = view.getUint32(at + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const data = bytes.subarray(start, start + view.getUint32(at + 20, true));
      const method = view.getUint16(at + 10, true);
      if (method === 0) return new TextDecoder().decode(data);
      if (method === 8) return inflate(data);
      break;
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  throw new Error('not a Word document');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, code: string) =>
    code[0] === '#' ? String.fromCodePoint(Number(code[1] === 'x' ? `0x${code.slice(2)}` : code.slice(1))) : (ENTITIES[code.toLowerCase()] ?? all),
  );

export async function docxText(bytes: Uint8Array): Promise<string> {
  const xml = await entry(bytes, 'word/document.xml');
  return xml
    .split('</w:p>')
    .map((paragraph) =>
      [...paragraph.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)].map((m) => (m[1] !== undefined ? decode(m[1]) : m[0] === '<w:br/>' ? '\n' : ' ')).join(''),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
