// T-123 (docs/TELEMETRY.md): the kind of browser and device a request came from, for finding faults that happen on only
// some of them. It is read from the User-Agent header that every browser sends anyway; nothing is asked of the device.
// Only words from the lists here and the browser's main version number come out, never the header itself.

const BROWSERS: [name: string, form: RegExp][] = [
// cspell:ignore FBAN FBAV
  // A page opened inside another app. Payment windows often fail there. No version: it would be the app's.
  ['in-app browser', /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|GSA\/|; wv\)/],
  ['Edge', /Edg(?:e|A|iOS)?\/(\d{1,3})\b/],
  ['Opera', /(?:OPR|OPT)\/(\d{1,3})\b/],
  ['Samsung Internet', /SamsungBrowser\/(\d{1,3})\b/],
  ['Firefox', /(?:Firefox|FxiOS)\/(\d{1,3})\b/],
  ['Chrome', /(?:Chrome|CriOS)\/(\d{1,3})\b/],
  ['Safari', /Version\/(\d{1,3})\b.*Safari\//],
  ['in-app browser', /(?:iPhone|iPad|iPod).*AppleWebKit/], // on Apple's devices, an app's own browser leaves out "Safari"
];
const SYSTEMS: [name: string, form: RegExp][] = [
  ['iOS', /iPhone|iPad|iPod/],
  ['Android', /Android/],
  ['Windows', /Windows/],
  ['ChromeOS', /CrOS/],
  ['macOS', /Macintosh/],
  ['Linux', /Linux/],
];

/** For example "Safari 19, iOS, phone". An iPad usually says that it is a Mac, so it can come out as a computer. */
export function describeDevice(userAgent: string | null): string {
  const ua = (userAgent ?? '').slice(0, 500);
  let browser = 'other browser';
  for (const [name, form] of BROWSERS) {
    const found = form.exec(ua);
    if (!found) continue;
    browser = found[1] ? `${name} ${Number(found[1])}` : name;
    break;
  }
  const system = SYSTEMS.find(([, form]) => form.test(ua))?.[0];
  const kind = !system ? 'unknown device' : /iPad/.test(ua) || (system === 'Android' && !/Mobile/.test(ua)) ? 'tablet' : system === 'iOS' || system === 'Android' ? 'phone' : 'computer';
  return `${browser}, ${system ?? 'other system'}, ${kind}`;
}
