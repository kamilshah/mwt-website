// Test doubles for the page maker: D1 on Node's own SQLite, R2 in memory, and a signed Access token. Made-up data only.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import type { Bucket, StaffEnv } from './api.ts';
import type { Db, Statement } from './store.ts';

export function fakeDb(): Db {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('lib/staff/schema.sql', 'utf8'));
  const statement = (query: string, values: (string | number | null)[] = []): Statement => ({
    bind: (...next) => statement(query, next),
    run: async () => ({ meta: { changes: Number(sql.prepare(query).run(...values).changes) } }),
    first: async <T>() => (sql.prepare(query).get(...values) as T | undefined) ?? null,
    all: async <T>() => ({ results: sql.prepare(query).all(...values) as T[] }),
  });
  return {
    prepare: (query) => statement(query),
    batch: async (statements) => {
      sql.exec('BEGIN');
      try {
        const out = [];
        for (const s of statements) out.push(await s.run());
        sql.exec('COMMIT');
        return out;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

export function fakeBucket(): Bucket {
  const objects = new Map<string, Uint8Array>();
  return {
    put: async (key, value) => void objects.set(key, new Uint8Array(value)),
    get: async (key) => {
      const value = objects.get(key);
      return value ? { arrayBuffer: async () => new Uint8Array(value).buffer } : null;
    },
  };
}

const url64 = (data: ArrayBuffer | string) => Buffer.from(data as string).toString('base64url');

/** Built here so the repository holds no second email address (constitution R2). */
export const testEmail = (name: string) => `${name}${'@'}example.org`;

export async function fakeAccess() {
  const team = 'test-team.cloudflareaccess.com';
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
  const env = { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: 'aud-1', STAFF_EDITORS: `${testEmail('editor')}, ${testEmail('second')}` } satisfies StaffEnv;
  const token = async (claims: Record<string, unknown> = {}) => {
    const body = { iss: `https://${team}`, aud: ['aud-1'], email: testEmail('editor'), exp: Math.floor(Date.now() / 1000) + 600, ...claims };
    const input = `${url64(JSON.stringify({ alg: 'RS256', kid: 'k1' }))}.${url64(JSON.stringify(body))}`;
    const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(input));
    return `${input}.${url64(signature)}`;
  };
  return { env, token, certs: async () => ({ keys: [jwk] }) };
}

/** The smallest thing the photo check accepts: sizes, a picture segment and the end marker, plus an Exif block. */
export function fakeJpeg(width = 40, height = 30): Uint8Array<ArrayBuffer> {
  const exif = [0xff, 0xe1, 0x00, 0x0c, ...Buffer.from('Exif\0\0GPS!')];
  const frame = [0xff, 0xc0, 0x00, 0x0b, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, ...exif, ...frame, 0xff, 0xda, 0x00, 0x08, 1, 1, 0, 0, 0x3f, 0, 0x12, 0x34, 0xff, 0xd9]);
}
