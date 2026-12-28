-- Kernel's small database (D1 "kernel-data"). Apply with:
--   npx.cmd wrangler d1 execute kernel-data --remote --file schema.sql

-- Daily nudges: where to send, and when. No name, email, account or reading data.
CREATE TABLE IF NOT EXISTS nudges (
  id TEXT PRIMARY KEY,      -- hash of the endpoint
  endpoint TEXT NOT NULL,   -- the address the phone's push service gave us
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  tz TEXT NOT NULL,         -- e.g. Australia/Sydney
  at TEXT NOT NULL,         -- local time, HH:00 or HH:30
  sent TEXT,                -- local day of the last nudge
  created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS nudges_due ON nudges (tz, at);

-- Refusals by push services, as daily totals, to find out why nudges fail. No device address.
CREATE TABLE IF NOT EXISTS push_refusals (
  day TEXT NOT NULL,
  service TEXT NOT NULL,
  status INTEGER NOT NULL,
  reason TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, service, status, reason)
);

-- Visit totals: one row per day, event and source. Nothing here identifies a visitor.
CREATE TABLE IF NOT EXISTS hits (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  src TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, src)
);
