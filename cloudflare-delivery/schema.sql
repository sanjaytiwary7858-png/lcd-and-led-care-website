CREATE TABLE IF NOT EXISTS deliveries (
  order_id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL,
  event_id TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  delivery_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (delivery_status IN ('pending', 'sending', 'sent')),
  email_sent INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS deliveries_expiry_idx ON deliveries(expires_at);
