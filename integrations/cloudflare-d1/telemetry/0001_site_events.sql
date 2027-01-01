-- T-120: what happened on the trial site, for finding faults (docs/TELEMETRY.md). Its own database, never the one that
-- holds donor details. It holds fixed words, status codes, PayPal's own codes, page paths, times (ms since 1970) and
-- donation references, which are pseudonymous: they can be linked to a donor through the donations Sheet. Rows are
-- normally removed before they are 30 days old, by a clean-up that runs twice a day (.github/workflows/expire-trial-telemetry.yml).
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
  work_ref TEXT,                -- the donation's reference: linkable to a donor through the donations Sheet
  page TEXT                     -- browser reports only: one of the site's own pages, or '/other'
) STRICT;

CREATE INDEX site_events_recent ON site_events (source, at);

-- One row for each alert email, so one fault sends at most one an hour.
CREATE TABLE site_alerts (
  source TEXT NOT NULL,
  subject TEXT NOT NULL,
  hour INTEGER NOT NULL,        -- hours since 1970
  PRIMARY KEY (source, subject, hour)
) STRICT;
