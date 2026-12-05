-- Gratilo (gratilo.co.ke) — Migration 002: Financial Operations, Supporter Directory, Transaction Notes & Storage
-- Mirrors src/db/schema.ts additions with Supabase Row-Level Security

CREATE TABLE IF NOT EXISTS supporters (
  id SERIAL PRIMARY KEY,
  normalized_email TEXT UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  provider_payer_name TEXT NOT NULL DEFAULT '',
  internal_notes TEXT NOT NULL DEFAULT '',
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS supporters_email_idx ON supporters(normalized_email);

ALTER TABLE tip_transactions
  ADD COLUMN IF NOT EXISTS supporter_id INTEGER REFERENCES supporters(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_description TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider_payer_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider_payer_email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider_transaction_id TEXT,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS flag_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS flagged_by_email TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS flagged_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS tip_transactions_supporter_idx ON tip_transactions(supporter_id);
CREATE INDEX IF NOT EXISTS tip_transactions_provider_idx ON tip_transactions(provider_code);
CREATE INDEX IF NOT EXISTS tip_transactions_currency_idx ON tip_transactions(currency_code);

CREATE TABLE IF NOT EXISTS transaction_notes (
  id SERIAL PRIMARY KEY,
  transaction_id INTEGER NOT NULL REFERENCES tip_transactions(id) ON DELETE CASCADE,
  author_email TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'owner',
  note TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS transaction_notes_tx_idx ON transaction_notes(transaction_id);

-- Row-Level Security: strict backend-only access for customer records and internal notes
ALTER TABLE supporters ENABLE ROW LEVEL SECURITY;
ALTER TABLE transaction_notes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS deny_public_supporters ON supporters;
CREATE POLICY deny_public_supporters ON supporters FOR SELECT USING (FALSE);

DROP POLICY IF EXISTS deny_public_transaction_notes ON transaction_notes;
CREATE POLICY deny_public_transaction_notes ON transaction_notes FOR SELECT USING (FALSE);

-- Currency ordering: 1. USD, 2. EUR, 3. GBP, 4. KES
UPDATE supported_currencies SET display_order = 1 WHERE code = 'USD';
UPDATE supported_currencies SET display_order = 2 WHERE code = 'EUR';
UPDATE supported_currencies SET display_order = 3 WHERE code = 'GBP';
UPDATE supported_currencies SET display_order = 4 WHERE code = 'KES';
UPDATE supported_currencies SET display_order = 5 WHERE code NOT IN ('USD', 'EUR', 'GBP', 'KES');

-- Optional Supabase Storage bucket setup for creator profile images (run in Supabase SQL Editor if using Supabase Storage)
-- INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
-- VALUES ('creator-images', 'creator-images', TRUE, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
-- ON CONFLICT (id) DO NOTHING;
