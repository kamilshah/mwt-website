// T-102 (#194, OD-3): the temporary store in Cloudflare D1. The table is in
// integrations/cloudflare-d1/donation-store/. Contents are encrypted here, before they reach the database:
// - AES-256-GCM with a fresh random nonce for every record;
// - the work reference, the details' own reference and the key version are bound to the record, so it can't be moved
//   to another donation or altered without the read failing;
// - the key is a Cloudflare secret (DONATION_STORE_KEY) and is never in the database.
// The store is off unless the database and a valid key are both configured, so checkout fails closed. Errors are fixed
// codes: a database or crypto message is never logged, returned or thrown on, because it could hold data.
// Relative imports only, so Node can run it in tests and Cloudflare can run it in a function.

import {
  type DetailsRef,
  type OverdueDetails,
  type ReadResult,
  type RemoveResult,
  type SaveResult,
  type SettlementGate,
  type TemporaryStore,
  SETTLE_WITHIN_MS,
  isDetailsRef,
} from './temporaryStore.ts';

/** The part of Cloudflare's D1 API that the store uses. */
export interface D1Like {
  prepare(sql: string): D1StatementLike;
}
export interface D1StatementLike {
  bind(...values: (string | number | null)[]): D1StatementLike;
  first<R>(): Promise<R | null>;
  all<R>(): Promise<{ results: R[] }>;
  run(): Promise<{ meta: { changes?: number } }>;
}

export type StoreEnv = {
  DONATION_STORE_DB?: D1Like;
  /** "<version>:<32 random bytes in base64>", e.g. version 1. New records use this key. */
  DONATION_STORE_KEY?: string;
  /** The key before the last change, in the same form. Used only to read records that it encrypted. */
  DONATION_STORE_KEY_PREVIOUS?: string;
};

export type StoreOptions<T> = {
  /** Checks decrypted contents. Returns null when they aren't what the caller stores. */
  parse: (value: unknown) => T | null;
  /** Decides when details may be removed (donationSettlementGate). The store can't be made without one. */
  gate: SettlementGate;
};

export type StoreSetup<T> = { status: 'on'; store: TemporaryStore<T> } | { status: 'off' };

/** One checkout's details as JSON; a basket has at most 20 lines, so this is generous. */
const MAX_CONTENTS_CHARS = 20_000;
const KEY_RE = /^([1-9][0-9]{0,5}):([A-Za-z0-9+/]{43}=)$/;

type Row = { payload_ref: string; work_ref: string; status: string; key_version: number; nonce: string; contents: string };
type RawKey = { version: number; bytes: Uint8Array<ArrayBuffer> };

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

function parseKey(value: string): RawKey | null {
  const m = KEY_RE.exec(value);
  return m ? { version: Number(m[1]), bytes: fromBase64(m[2]) } : null;
}

/** What is bound to the ciphertext: changing any of these makes the record unreadable. */
function boundTo(ref: DetailsRef, keyVersion: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(new TextEncoder().encode(JSON.stringify(['donation-details', 1, keyVersion, ref.workRef, ref.payloadRef])));
}

class D1TemporaryStore<T> implements TemporaryStore<T> {
  private readonly db: D1Like;
  private readonly current: RawKey;
  private readonly keys: Map<number, RawKey>;
  private readonly options: StoreOptions<T>;

  constructor(db: D1Like, current: RawKey, previous: RawKey | null, options: StoreOptions<T>) {
    this.db = db;
    this.current = current;
    this.keys = new Map([current, ...(previous ? [previous] : [])].map((k) => [k.version, k]));
    this.options = options;
  }

  async save(ref: DetailsRef, contents: T, now: number): Promise<SaveResult> {
    const json = JSON.stringify(contents);
    if (!isDetailsRef(ref) || typeof json !== 'string' || json.length > MAX_CONTENTS_CHARS || this.options.parse(contents) === null) {
      return { status: 'refused', reason: 'invalid' };
    }
    try {
      const nonce = crypto.getRandomValues(new Uint8Array(12));
      const key = await importKey(this.current, 'encrypt');
      const sealed = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: nonce, additionalData: boundTo(ref, this.current.version) },
        key,
        new TextEncoder().encode(json),
      );
      const written = await this.db
        .prepare(
          `INSERT INTO temporary_details (payload_ref, work_ref, status, key_version, nonce, contents, created_at, expires_at)
           VALUES (?, ?, 'held', ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
        )
        .bind(ref.payloadRef, ref.workRef, this.current.version, toBase64(nonce), toBase64(new Uint8Array(sealed)), now, now + SETTLE_WITHIN_MS)
        .run();
      if (written.meta.changes === 1) return { status: 'saved' };
      const row = await this.row(ref);
      if (!row) return { status: 'refused', reason: 'conflict' }; // one of the references belongs to another record
      return row.status === 'held' ? { status: 'exists' } : { status: 'refused', reason: 'removed' };
    } catch {
      return { status: 'uncertain' };
    }
  }

  async read(ref: DetailsRef): Promise<ReadResult<T>> {
    let row: Row | null;
    try {
      row = await this.row(ref);
    } catch {
      return { status: 'failed', reason: 'unavailable' };
    }
    if (!row) return { status: 'missing' };
    if (row.status !== 'held') return { status: 'removed' };
    const raw = this.keys.get(row.key_version);
    if (!raw) return { status: 'failed', reason: 'unreadable' };
    try {
      const key = await importKey(raw, 'decrypt');
      const opened = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: fromBase64(row.nonce), additionalData: boundTo(ref, row.key_version) },
        key,
        fromBase64(row.contents),
      );
      const contents = this.options.parse(JSON.parse(new TextDecoder().decode(opened)));
      return contents === null ? { status: 'failed', reason: 'unreadable' } : { status: 'found', contents };
    } catch {
      return { status: 'failed', reason: 'unreadable' };
    }
  }

  async remove(ref: DetailsRef, now: number): Promise<RemoveResult> {
    try {
      const row = await this.row(ref);
      if (!row) return { status: 'kept', reason: 'not-found' };
      if (row.status === 'removed') return { status: 'removed' };
      const blocked = await this.options.gate(ref);
      if (blocked) return { status: 'kept', reason: blocked };
      // The row stays, with nothing in it, so the same reference can't be used to store details again.
      await this.db
        .prepare(
          `UPDATE temporary_details SET status = 'removed', contents = '', nonce = '', removed_at = ?
           WHERE payload_ref = ? AND work_ref = ? AND status = 'held'`,
        )
        .bind(now, ref.payloadRef, ref.workRef)
        .run();
      const after = await this.row(ref);
      return after?.status === 'removed' ? { status: 'removed' } : { status: 'kept', reason: 'unavailable' };
    } catch {
      return { status: 'kept', reason: 'unavailable' };
    }
  }

  async overdue(now: number, limit: number): Promise<OverdueDetails[]> {
    let results: { payload_ref: string; work_ref: string; expires_at: number }[];
    try {
      ({ results } = await this.db
        .prepare(
          `SELECT payload_ref, work_ref, expires_at FROM temporary_details
           WHERE status = 'held' AND expires_at <= ? ORDER BY expires_at, payload_ref LIMIT ?`,
        )
        .bind(now, limit)
        .all<{ payload_ref: string; work_ref: string; expires_at: number }>());
    } catch {
      throw new Error('temporary store unavailable');
    }
    return results.map((r) => ({ workRef: r.work_ref, payloadRef: r.payload_ref, expiresAt: r.expires_at }));
  }

  private row(ref: DetailsRef): Promise<Row | null> {
    return this.db
      .prepare('SELECT payload_ref, work_ref, status, key_version, nonce, contents FROM temporary_details WHERE payload_ref = ? AND work_ref = ?')
      .bind(ref.payloadRef, ref.workRef)
      .first<Row>();
  }
}

function importKey(key: RawKey, use: 'encrypt' | 'decrypt'): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', key.bytes, 'AES-GCM', false, [use]);
}

/**
 * The store, or off when the database or key is missing, a key is malformed, or both keys have the same version.
 * Trial and production have their own database and key, so neither can read the other's records.
 */
export function donationDetailsStore<T>(env: StoreEnv, options: StoreOptions<T>): StoreSetup<T> {
  if (!env.DONATION_STORE_DB || !env.DONATION_STORE_KEY) return { status: 'off' };
  const current = parseKey(env.DONATION_STORE_KEY);
  const previous = env.DONATION_STORE_KEY_PREVIOUS ? parseKey(env.DONATION_STORE_KEY_PREVIOUS) : null;
  if (!current || (env.DONATION_STORE_KEY_PREVIOUS && !previous) || previous?.version === current.version) return { status: 'off' };
  return { status: 'on', store: new D1TemporaryStore(env.DONATION_STORE_DB, current, previous, options) };
}
