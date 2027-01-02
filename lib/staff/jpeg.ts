// T-128: photos are stored only as plain JPEG. This removes the parts that carry location, camera and comment
// details, and reads the size. Anything it doesn't understand is refused.
export const MAX_PHOTO_BYTES = 1_000_000;
export const MAX_PHOTO_SIDE = 1600;

export function cleanJpeg(input: Uint8Array): { bytes: Uint8Array<ArrayBuffer>; width: number; height: number } | null {
  if (input.length > MAX_PHOTO_BYTES || input[0] !== 0xff || input[1] !== 0xd8) return null;
  const keep: Uint8Array[] = [input.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let at = 2;
  while (at + 4 <= input.length) {
    if (input[at] !== 0xff) return null;
    const marker = input[at + 1]!;
    const size = (input[at + 2]! << 8) | input[at + 3]!;
    if (size < 2 || at + 2 + size > input.length) return null;
    if (marker === 0xda) {
      // The picture itself: everything up to the end marker, and nothing after it.
      let end = at + 2 + size;
      while (end + 1 < input.length && !(input[end] === 0xff && input[end + 1] === 0xd9)) end++;
      if (end + 1 >= input.length || !width || !height || width > MAX_PHOTO_SIDE || height > MAX_PHOTO_SIDE) return null;
      keep.push(input.subarray(at, end + 2));
      const bytes = new Uint8Array(keep.reduce((n, part) => n + part.length, 0));
      keep.reduce((offset, part) => (bytes.set(part, offset), offset + part.length), 0);
      return { bytes, width, height };
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      height = (input[at + 5]! << 8) | input[at + 6]!;
      width = (input[at + 7]! << 8) | input[at + 8]!;
    }
    // APP1 to APP15 (Exif, XMP, GPS and the like) and comments are dropped.
    if (!((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe)) keep.push(input.subarray(at, at + 2 + size));
    at += 2 + size;
  }
  return null;
}
