// The page maker's calls to its own server. A failure always comes back as words to show the editor.
export type Reply<T> = ({ ok: true } & T) | { ok: false; error: string; problems?: string[] };

export async function call<T>(path: string, method = 'GET', body?: unknown): Promise<Reply<T>> {
  try {
    const raw = body instanceof Blob;
    const res = await fetch(`/api/staff/${path}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': raw ? 'image/jpeg' : 'application/json' },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    return (await res.json()) as Reply<T>;
  } catch {
    return { ok: false, error: 'That didn’t work. Check your connection, and reload the page if you’ve been away a while.' };
  }
}

/** Redraws a photo smaller, as JPEG, which also leaves behind where and when it was taken. */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  for (const quality of [0.82, 0.65, 0.5]) {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
    if (blob && blob.size <= 1_000_000) return blob;
  }
  throw new Error('too large');
}
