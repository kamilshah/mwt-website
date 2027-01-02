// T-129: the staff ads page's records in D1. Every step names the revision and the status it was taken from, so two people
// can't act on different versions, and an approval is only ever for the version that was on the screen.
// cspell:ignore signins
import type { Db } from '../store.ts';
import type { AdsDoc } from './doc.ts';

export type Status = 'draft' | 'back' | 'waiting' | 'uploading' | 'uploaded' | 'unknown';
export type AdRow = { id: string; doc: string; rev: number; status: Status; authors: string; note: string; updated_at: string };
export type LogRow = { action: string; actor: string; note: string; at: string };
export type SignIn = { ad_id: string; rev: number; actor: string; verifier: string; at: number };

/** Time enough to sign in to Google. */
const SIGN_IN_MS = 10 * 60_000;
/** An upload that hasn't reported back by now never will. */
const UPLOAD_MS = 5 * 60_000;

export const authorsOf = (row: AdRow): string[] => JSON.parse(row.authors) as string[];
/** The status as it really stands: an upload that stopped half way has an unknown result. */
export const statusOf = (row: AdRow, now: number): Status => (row.status === 'uploading' && now - Date.parse(row.updated_at) > UPLOAD_MS ? 'unknown' : row.status);

export const getAd = (db: Db, id: string) => db.prepare('SELECT * FROM staff_ads WHERE id = ?').bind(id).first<AdRow>();
export async function listAds(db: Db): Promise<AdRow[]> {
  return (await db.prepare('SELECT * FROM staff_ads ORDER BY updated_at DESC LIMIT 200').bind().all<AdRow>()).results;
}
export async function adLog(db: Db, id: string): Promise<LogRow[]> {
  return (await db.prepare('SELECT action, actor, note, at FROM staff_ads_log WHERE ad_id = ? ORDER BY id DESC LIMIT 50').bind(id).all<LogRow>()).results;
}

export async function createAd(db: Db, id: string, doc: AdsDoc, action: string, actor: string, at: string): Promise<void> {
  await db.batch([
    db.prepare('INSERT INTO staff_ads (id, doc, authors, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)').bind(id, JSON.stringify(doc), JSON.stringify([actor]), at, actor),
    db.prepare("INSERT INTO staff_ads_log (ad_id, action, rev, actor, at) VALUES (?, ?, 1, ?, ?)").bind(id, action, actor, at),
  ]);
}

/** Saves changed ads. Everyone who has saved them is remembered, because they can't then approve them. False if they have moved on. */
export async function saveAd(db: Db, row: AdRow, rev: number, doc: AdsDoc, actor: string, at: string): Promise<boolean> {
  // The list of authors comes from the row that was read, so the save must be for that same version.
  if (row.rev !== rev) return false;
  const authors = [...new Set([...authorsOf(row), actor])];
  const open = "id = ? AND rev = ? AND status IN ('draft', 'back')";
  const results = await db.batch([
    db.prepare(`INSERT INTO staff_ads_log (ad_id, action, rev, actor, at) SELECT id, 'save', rev + 1, ?, ? FROM staff_ads WHERE ${open}`).bind(actor, at, row.id, rev),
    db.prepare(`UPDATE staff_ads SET doc = ?, authors = ?, rev = rev + 1, updated_at = ?, updated_by = ? WHERE ${open}`).bind(JSON.stringify(doc), JSON.stringify(authors), at, actor, row.id, rev),
  ]);
  return results.at(-1)?.meta.changes === 1;
}

/** Moves this exact version from one status to another and records who did it. False, with nothing changed, if it has moved on. */
export async function moveAd(db: Db, row: Pick<AdRow, 'id' | 'rev'>, from: Status, to: Status, action: string, actor: string, note: string, at: string): Promise<boolean> {
  const results = await db.batch([
    db
      .prepare('INSERT INTO staff_ads_log (ad_id, action, rev, actor, note, at) SELECT id, ?, rev, ?, ?, ? FROM staff_ads WHERE id = ? AND rev = ? AND status = ?')
      .bind(action, actor, note, at, row.id, row.rev, from),
    db.prepare('UPDATE staff_ads SET status = ?, note = ?, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ? AND status = ?').bind(to, note, at, actor, row.id, row.rev, from),
  ]);
  return results.at(-1)?.meta.changes === 1;
}

/** Deletes ads that were never uploaded. What happened to them stays in the log. */
export async function removeAd(db: Db, row: AdRow, actor: string, at: string): Promise<boolean> {
  const open = "id = ? AND rev = ? AND status IN ('draft', 'back')";
  const results = await db.batch([
    db.prepare(`INSERT INTO staff_ads_log (ad_id, action, rev, actor, at) SELECT id, 'delete', rev, ?, ? FROM staff_ads WHERE ${open}`).bind(actor, at, row.id, row.rev),
    db.prepare(`DELETE FROM staff_ads WHERE ${open}`).bind(row.id, row.rev),
  ]);
  return results.at(-1)?.meta.changes === 1;
}

/** Remembers one Google sign-in that has been started, for one person and one version. Old ones are cleared away. */
export async function startSignIn(db: Db, stateHash: string, signIn: SignIn): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM staff_ads_signins WHERE at < ?').bind(signIn.at - SIGN_IN_MS),
    db.prepare('INSERT INTO staff_ads_signins (state_hash, ad_id, rev, actor, verifier, at) VALUES (?, ?, ?, ?, ?, ?)').bind(stateHash, signIn.ad_id, signIn.rev, signIn.actor, signIn.verifier, signIn.at),
  ]);
}

/** Takes a started sign-in, which can happen once. null if there is none, it is too old, or someone else started it. */
export async function takeSignIn(db: Db, stateHash: string, actor: string, now: number): Promise<SignIn | null> {
  const row = await db.prepare('DELETE FROM staff_ads_signins WHERE state_hash = ? RETURNING ad_id, rev, actor, verifier, at').bind(stateHash).first<SignIn>();
  return row && row.actor === actor && now - row.at <= SIGN_IN_MS ? row : null;
}
