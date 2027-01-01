// T-128: the page maker's records in D1. Every change to a page names the revision it was made from, so two
// editors can't silently overwrite each other, and publishing is one batch: it happens completely or not at all.
import type { Doc } from './doc.ts';

export interface Db {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<{ meta: { changes?: number } }[]>;
}
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  run(): Promise<{ meta: { changes?: number } }>;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}

export type PageRow = { id: string; slug: string; doc: string; rev: number; live_version: number | null; ai_by: string | null; updated_at: string };

// The owner's limit is 200 a month across every environment. Each environment counts its own, so each has a fixed
// share that no setting can raise: the live site, and one database shared by everything else.
export const LIVE_AI_LIMIT = 180;
export const OTHER_AI_LIMIT = 20;
export const HOURLY_AI_PER_EDITOR = 20;

export const getPage = (db: Db, id: string) => db.prepare('SELECT * FROM staff_pages WHERE id = ?').bind(id).first<PageRow>();

export async function listPages(db: Db): Promise<PageRow[]> {
  return (await db.prepare('SELECT * FROM staff_pages ORDER BY updated_at DESC LIMIT 200').bind().all<PageRow>()).results;
}

async function freeSlug(db: Db, wanted: string, id: string): Promise<string> {
  for (let n = 1; n <= 50; n++) {
    const slug = n === 1 ? wanted : `${wanted}-${n}`;
    const taken = await db.prepare('SELECT id FROM staff_pages WHERE slug = ? AND id <> ?').bind(slug, id).first();
    if (!taken && slug !== 'media') return slug;
  }
  return `${wanted}-${id.slice(-8)}`;
}

export async function createPage(db: Db, id: string, doc: Doc, slug: string, actor: string, aiBy: string | null, at: string): Promise<void> {
  await db
    .prepare('INSERT INTO staff_pages (id, slug, doc, ai_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, await freeSlug(db, slug, id), JSON.stringify(doc), aiBy, at, actor)
    .run();
}

/** Saves a draft. False if someone else saved since `rev`. The address follows the title until first published. */
export async function savePage(db: Db, page: PageRow, rev: number, doc: Doc, slug: string, actor: string, aiBy: string | null, at: string): Promise<boolean> {
  const everPublished = await db.prepare('SELECT 1 AS x FROM staff_versions WHERE page_id = ? LIMIT 1').bind(page.id).first();
  const result = await db
    .prepare('UPDATE staff_pages SET doc = ?, slug = ?, ai_by = COALESCE(?, ai_by), rev = rev + 1, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ?')
    .bind(JSON.stringify(doc), everPublished ? page.slug : await freeSlug(db, slug, page.id), aiBy, at, actor, page.id, rev)
    .run();
  return result.meta.changes === 1;
}

export async function versions(db: Db, id: string) {
  return (await db.prepare('SELECT n, published_at FROM staff_versions WHERE page_id = ? ORDER BY n DESC LIMIT 20').bind(id).all<{ n: number; published_at: string }>()).results;
}
export const versionDoc = (db: Db, id: string, n: number) => db.prepare('SELECT doc FROM staff_versions WHERE page_id = ? AND n = ?').bind(id, n).first<{ doc: string }>();

/** Publishes the draft at `rev`. False, with nothing changed, if the draft has moved on. */
export async function publishPage(db: Db, page: PageRow, content: string, photoIds: string[], actor: string, at: string): Promise<boolean> {
  const n = ((await db.prepare('SELECT MAX(n) AS n FROM staff_versions WHERE page_id = ?').bind(page.id).first<{ n: number | null }>())?.n ?? 0) + 1;
  const current = 'EXISTS (SELECT 1 FROM staff_pages WHERE id = ? AND rev = ?)';
  const results = await db.batch([
    db
      .prepare(`INSERT INTO staff_versions (page_id, n, doc, content, published_at, published_by) SELECT ?, ?, ?, ?, ?, ? WHERE ${current}`)
      .bind(page.id, n, page.doc, content, at, actor, page.id, page.rev),
    ...photoIds.map((photo) => db.prepare(`INSERT INTO staff_version_photos (page_id, n, photo_id) SELECT ?, ?, ? WHERE ${current}`).bind(page.id, n, photo, page.id, page.rev)),
    db.prepare(`INSERT INTO staff_audit (page_id, action, version, actor, at) SELECT ?, 'publish', ?, ?, ? WHERE ${current}`).bind(page.id, n, actor, at, page.id, page.rev),
    db.prepare('UPDATE staff_pages SET live_version = ?, updated_at = ?, updated_by = ? WHERE id = ? AND rev = ?').bind(n, at, actor, page.id, page.rev),
  ]);
  return results.at(-1)?.meta.changes === 1;
}

export async function unpublishPage(db: Db, id: string, actor: string, at: string): Promise<void> {
  await db.batch([
    db.prepare(`INSERT INTO staff_audit (page_id, action, version, actor, at) SELECT id, 'unpublish', live_version, ?, ? FROM staff_pages WHERE id = ? AND live_version IS NOT NULL`).bind(actor, at, id),
    db.prepare('UPDATE staff_pages SET live_version = NULL, updated_at = ?, updated_by = ? WHERE id = ?').bind(at, actor, id),
  ]);
}

export async function audit(db: Db, id: string, action: string, version: number, actor: string, at: string): Promise<void> {
  await db.prepare('INSERT INTO staff_audit (page_id, action, version, actor, at) VALUES (?, ?, ?, ?, ?)').bind(id, action, version, actor, at).run();
}

export const livePage = (db: Db, slug: string) =>
  db
    .prepare('SELECT v.content AS content FROM staff_pages p JOIN staff_versions v ON v.page_id = p.id AND v.n = p.live_version WHERE p.slug = ?')
    .bind(slug)
    .first<{ content: string }>();

/** A photo is public only while a published page that holds it is live. */
export const photoIsLive = async (db: Db, photoId: string): Promise<boolean> =>
  Boolean(
    await db
      .prepare('SELECT 1 AS x FROM staff_version_photos f JOIN staff_pages p ON p.id = f.page_id AND p.live_version = f.n WHERE f.photo_id = ? LIMIT 1')
      .bind(photoId)
      .first(),
  );

export async function addPhoto(db: Db, id: string, width: number, height: number, actor: string, at: string): Promise<void> {
  await db.prepare('INSERT INTO staff_photos (id, width, height, created_at, created_by) VALUES (?, ?, ?, ?, ?)').bind(id, width, height, at, actor).run();
}
export const getPhoto = (db: Db, id: string) => db.prepare('SELECT width, height FROM staff_photos WHERE id = ?').bind(id).first<{ width: number; height: number }>();

export const monthOf = (now: number): string => new Date(now).toISOString().slice(0, 7);
export const aiUsed = async (db: Db, now: number): Promise<number> =>
  (await db.prepare('SELECT used FROM staff_ai_month WHERE month = ?').bind(monthOf(now)).first<{ used: number }>())?.used ?? 0;

/**
 * Counts one AI request before it is made, so that two editors pressing at once can't pass the limit. A request
 * that then fails still counts: it may have been billed.
 */
export async function takeAiRequest(db: Db, actor: string, limit: number, now: number): Promise<'ok' | 'month' | 'hour'> {
  await db.prepare('DELETE FROM staff_ai_calls WHERE at <= ?').bind(now - 3_600_000).run();
  const mine = await db
    .prepare('INSERT INTO staff_ai_calls (actor, at) SELECT ?, ? WHERE (SELECT COUNT(*) FROM staff_ai_calls WHERE actor = ?) < ?')
    .bind(actor, now, actor, HOURLY_AI_PER_EDITOR)
    .run();
  if (mine.meta.changes !== 1) return 'hour';
  if (limit < 1) return 'month';
  const month = await db
    .prepare('INSERT INTO staff_ai_month (month, used) VALUES (?, 1) ON CONFLICT (month) DO UPDATE SET used = used + 1 WHERE used < ?')
    .bind(monthOf(now), limit)
    .run();
  return month.meta.changes === 1 ? 'ok' : 'month';
}
