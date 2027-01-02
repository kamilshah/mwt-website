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
-- T-129: the staff ads page (docs/STAFF-ADS-SETUP.md). No donor data and no Google token is ever stored here.
-- status: draft, back (sent back), waiting (for an approver), uploading, uploaded, unknown (Google gave no clear answer).
CREATE TABLE IF NOT EXISTS staff_ads (
  id TEXT PRIMARY KEY,
  doc TEXT NOT NULL,
  rev INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  authors TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_ads_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ad_id TEXT NOT NULL,
  action TEXT NOT NULL,
  rev INTEGER NOT NULL,
  actor TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
-- cspell:ignore signins
CREATE TABLE IF NOT EXISTS staff_ads_signins (
  state_hash TEXT PRIMARY KEY,
  ad_id TEXT NOT NULL,
  rev INTEGER NOT NULL,
  actor TEXT NOT NULL,
  verifier TEXT NOT NULL,
  at INTEGER NOT NULL
);
