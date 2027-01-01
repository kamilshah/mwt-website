-- T-128: the page maker's D1 tables (docs/PAGE-MAKER-SETUP.md). No donor data is ever stored here.
-- Editors are recorded only by an opaque ID made from their sign-in (lib/staff/access.ts).
CREATE TABLE IF NOT EXISTS staff_pages (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  doc TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  live_version INTEGER,
  ai_by TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_versions (
  page_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  doc TEXT NOT NULL,
  content TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT NOT NULL,
  PRIMARY KEY (page_id, n)
);
CREATE TABLE IF NOT EXISTS staff_version_photos (
  page_id TEXT NOT NULL,
  n INTEGER NOT NULL,
  photo_id TEXT NOT NULL,
  PRIMARY KEY (page_id, n, photo_id)
);
CREATE TABLE IF NOT EXISTS staff_photos (
  id TEXT PRIMARY KEY,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id TEXT NOT NULL,
  action TEXT NOT NULL,
  version INTEGER,
  actor TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_ai_month (
  month TEXT PRIMARY KEY,
  used INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_ai_calls (
  actor TEXT NOT NULL,
  at INTEGER NOT NULL
);
