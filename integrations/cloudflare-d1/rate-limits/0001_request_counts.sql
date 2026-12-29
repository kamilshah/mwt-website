-- T-112 (#134): how many times a form or checkout has been used in the current time window. Setup and privacy:
-- docs/RATE-LIMITING.md. `bucket` is a keyed hash: no address, name or form value is ever stored. Trial and
-- production use separate databases and keys, and neither is the donor-details database.
CREATE TABLE request_counts (
  bucket     TEXT PRIMARY KEY NOT NULL,
  uses       INTEGER NOT NULL,
  expires_at INTEGER NOT NULL -- ms since 1970: the end of the window, after which the row means nothing
) WITHOUT ROWID;
