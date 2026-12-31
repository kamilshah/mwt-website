-- T-120: what happened on the trial site, for finding faults (docs/TELEMETRY.md). Its own database, never the one that
-- holds donor details. No personal data: fixed words, status codes, PayPal's own codes, page paths, opaque donation
-- references and times (ms since 1970). Rows are removed after 30 days (lib/telemetry/store.ts).
CREATE TABLE site_events (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('server', 'browser')),
  area TEXT NOT NULL,           -- the endpoint, 'paypal' for a call to PayPal, or 'page' for a browser report
  event TEXT NOT NULL,
  problem INTEGER NOT NULL CHECK (problem IN (0, 1)),
  status INTEGER,               -- HTTP status
  code TEXT,                    -- PayPal's issue code, or the kind of browser error
  debug_id TEXT,                -- PayPal's reference for one failed call, which PayPal support asks for
  work_ref TEXT,                -- the donation's opaque reference, as in the ledger
  page TEXT,                    -- browser reports only: the path, never a query
  place TEXT                    -- browser reports only: script file, line and column
) STRICT;

CREATE INDEX site_events_recent ON site_events (source, at);

-- One row for each alert email, so one fault sends at most one an hour.
CREATE TABLE site_alerts (
  source TEXT NOT NULL,
  subject TEXT NOT NULL,
  hour INTEGER NOT NULL,        -- hours since 1970
  PRIMARY KEY (source, subject, hour)
) STRICT;
