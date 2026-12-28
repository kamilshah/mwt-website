-- T-100 (#192): when each donation alert was last sent, so a restart never repeats one (lib/donation/d1AlertHistory.ts).
-- No personal data: opaque references, fixed words, a one-way hash of the mailbox, counts and times (ms since 1970).
CREATE TABLE donation_alerts (
  subject TEXT NOT NULL,        -- the work reference, or 'system' for an integration problem
  step TEXT NOT NULL,           -- the failing step or part
  mailbox TEXT NOT NULL,        -- first 16 hex characters of the mailbox's SHA-256 hash, never the address
  sent_at INTEGER NOT NULL,
  previous_sent_at INTEGER,     -- put back when a send definitely failed
  PRIMARY KEY (subject, step, mailbox)
) STRICT;

CREATE TABLE donation_part_failures (
  part TEXT NOT NULL PRIMARY KEY,
  failures INTEGER NOT NULL     -- runs in a row in which this part failed; the row goes when it works again
) STRICT;
