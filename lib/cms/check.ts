// Ported from the charity platform's Website Module (W-1) so this site's CMS stays compatible with it (T-061).
// Small validation helpers for the website content schemas (CMS, specs/06 §9).
// Each schema walks untrusted JSON (from the CMS, an import or an AI draft) and reports every problem with its path.
// No dependency.

export type Issue = { readonly path: string; readonly message: string };
export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly issues: readonly Issue[] };

const HTML = /<\s*[a-z!/?]/i;
const SLUG_SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REF = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export class Checker {
  readonly issues: Issue[] = [];

  /** Records a problem; only the first one per path, so a missing field isn't also reported as "must be text". */
  add(path: string, message: string): void {
    if (!this.issues.some((i) => i.path === path)) this.issues.push({ path, message });
  }

  /** A plain object with exactly the allowed keys; reports missing required keys and unknown ones. */
  object(value: unknown, path: string, required: readonly string[], optional: readonly string[] = []): Record<string, unknown> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return void this.add(path, 'must be an object');
    const record = value as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!required.includes(key) && !optional.includes(key)) this.add(join(path, key.slice(0, 40)), 'is not a known field');
    }
    for (const key of required) if (record[key] === undefined) this.add(join(path, key), 'is required');
    return record;
  }

  /** Plain text: trimmed (unless `inline`, a span within a paragraph), within length, no control characters, no HTML. */
  text(value: unknown, path: string, min: number, max: number, inline = false): value is string {
    if (typeof value !== 'string') return this.fail(path, 'must be text');
    if (!inline && value !== value.trim()) return this.fail(path, 'must not start or end with spaces');
    if (value.length < min || value.length > max) return this.fail(path, `must be ${min} to ${max} characters`);
    if (hasControl(value)) return this.fail(path, 'must not contain control characters');
    if (HTML.test(value)) return this.fail(path, 'must not contain HTML');
    return true;
  }

  list(value: unknown, path: string, min: number, max: number): unknown[] {
    if (!Array.isArray(value)) return this.add(path, 'must be a list'), [];
    if (value.length < min || value.length > max) this.add(path, `must have ${min} to ${max} items`);
    return value.slice(0, max);
  }

  oneOf<T extends string>(value: unknown, path: string, options: readonly T[]): value is T {
    return options.includes(value as T) || this.fail(path, `must be one of: ${options.join(', ')}`);
  }

  boolean(value: unknown, path: string): value is boolean {
    return typeof value === 'boolean' || this.fail(path, 'must be true or false');
  }

  /** A link target: a site path, a fragment, or an https, mailto or tel URL. */
  href(value: unknown, path: string): void {
    if (!this.text(value, path, 1, 300)) return;
    const ok = value.startsWith('/') ? !/^\/[/\\]/.test(value) : value.startsWith('#') || /^(https:\/\/[^\s/]|mailto:|tel:)/i.test(value);
    if (!ok || /\s/.test(value)) this.add(path, 'must be a site path, #fragment, or an https, mailto or tel URL');
  }

  /** A labelled link, as used in navigation, footers and calls to action. */
  link(value: unknown, path: string): void {
    const l = this.object(value, path, ['label', 'href']);
    if (!l) return;
    this.text(l.label, join(path, 'label'), 1, 40);
    this.href(l.href, join(path, 'href'));
  }

  /** An opaque reference to another record (media item, consent record), never free text. */
  ref(value: unknown, path: string): void {
    if (typeof value !== 'string' || !REF.test(value)) this.add(path, 'must be a reference of letters, digits, dots, hyphens or underscores');
  }

  /** A calendar date as YYYY-MM-DD. */
  date(value: unknown, path: string): value is string {
    const ok = typeof value === 'string' && DATE.test(value) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value);
    return ok || this.fail(path, 'must be a real date as YYYY-MM-DD');
  }

  /** Lower-case URL path segments joined by "/", e.g. "projects/clean-water". "" is the home page. */
  slug(value: unknown, path: string, reserved: readonly string[]): value is string {
    if (typeof value !== 'string') return this.fail(path, 'must be text');
    if (value === '') return true;
    const parts = value.split('/');
    if (value.length > 100 || parts.length > 3 || !parts.every((p) => SLUG_SEGMENT.test(p))) {
      return this.fail(path, 'must be up to 3 lower-case segments of letters, digits and single hyphens');
    }
    return !reserved.includes(parts[0] ?? '') || this.fail(path, `must not start with a reserved segment (${reserved.join(', ')})`);
  }

  result<T>(value: unknown): Result<T> {
    return this.issues.length ? { ok: false, issues: this.issues } : { ok: true, value: value as T };
  }

  private fail(path: string, message: string): false {
    this.add(path, message);
    return false;
  }
}

/** Control characters other than tab and newline. */
const hasControl = (s: string): boolean => [...s].some((ch) => {
  const code = ch.charCodeAt(0);
  return (code < 32 && code !== 9 && code !== 10) || code === 127;
});

export const join = (path: string, key: string | number): string => (typeof key === 'number' ? `${path}[${key}]` : path ? `${path}.${key}` : key);
