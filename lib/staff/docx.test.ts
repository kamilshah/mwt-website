// @vitest-environment node
// T-128: the words come out of a Word document without a library.
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { docxText } from './docx.ts';

/** A zip holding one compressed file, which is all the reader needs. */
function zip(name: string, text: string): Uint8Array {
  const data = deflateRawSync(text);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(30 + name.length + data.length, 16);
  return new Uint8Array(Buffer.concat([local, Buffer.from(name), data, central, Buffer.from(name), end]));
}

describe('docxText', () => {
  it('reads paragraphs and decodes symbols', async () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Bags &amp; blankets</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Help </w:t></w:r><w:r><w:t>us</w:t></w:r></w:p></w:body></w:document>';
    await expect(docxText(zip('word/document.xml', xml))).resolves.toBe('Bags & blankets\nHelp us');
  });
  it('refuses other files', async () => {
    await expect(docxText(new TextEncoder().encode('plain text, not a zip at all'))).rejects.toThrow();
    await expect(docxText(zip('other.xml', '<x/>'))).rejects.toThrow();
  });
});
