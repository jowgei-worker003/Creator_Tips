-- Gratilo (gratilo.co.ke) — Migration 003: Schema Sync & Contribution Acknowledgement Audit Trail
-- Purely additive and idempotent; safe to run on existing Cloud SQL or Supabase PostgreSQL databases.

ALTER TABLE creator_profiles
  ADD COLUMN IF NOT EXISTS paypal_hosted_config_json JSONB;

ALTER TABLE tip_transactions
  ADD COLUMN IF NOT EXISTS attribution_mode TEXT NOT NULL DEFAULT 'direct_api',
  ADD COLUMN IF NOT EXISTS recovery_from_reference TEXT,
  ADD COLUMN IF NOT EXISTS acknowledgement_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS acknowledgement_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS acknowledgement_policy_version TEXT NOT NULL DEFAULT '';
