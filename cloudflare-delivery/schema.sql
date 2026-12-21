CREATE TABLE IF NOT EXISTS deliveries (
  order_id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_plain TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  email_sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deliveries_expiry_idx ON deliveries(expires_at);
