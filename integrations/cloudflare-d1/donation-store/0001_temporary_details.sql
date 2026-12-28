-- T-102 (#194, OD-3): temporary donor details for online donations, encrypted by the website before they arrive.
-- One row per checkout. No donor field is ever readable here: `contents` is AES-256-GCM ciphertext. See
-- docs/DONATION-WORKFLOW.md "The encrypted temporary store". Trial and production use separate databases and keys.
CREATE TABLE temporary_details (
  payload_ref TEXT PRIMARY KEY NOT NULL,
  work_ref    TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL CHECK (status IN ('held', 'removed')),
  key_version INTEGER NOT NULL,
  nonce       TEXT NOT NULL,
  contents    TEXT NOT NULL,
  created_at  INTEGER NOT NULL, -- ms since 1970
  expires_at  INTEGER NOT NULL, -- ms since 1970: the date to settle by, never an automatic deletion
  removed_at  INTEGER,
  CHECK ((status = 'held' AND contents <> '' AND nonce <> '' AND removed_at IS NULL)
      OR (status = 'removed' AND contents = '' AND nonce = '' AND removed_at IS NOT NULL))
);

CREATE INDEX temporary_details_overdue ON temporary_details (status, expires_at);
