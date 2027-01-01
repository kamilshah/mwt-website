-- T-123: the kind of browser and device, for example 'Safari 19, iOS, phone' (docs/TELEMETRY.md). Only the fixed words
-- and version number that lib/telemetry/device.ts makes. Empty for requests that no visitor sends.
-- It must run before the version of the site that writes it: without the column, no event is stored at all. Deploy Trial
-- Site does that (scripts/migrate-telemetry-db.mjs).
ALTER TABLE site_events ADD COLUMN device TEXT;
