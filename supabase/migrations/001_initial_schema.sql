-- Gratilo (gratilo.co.ke) — Portable PostgreSQL / Supabase Migration with Row-Level Security
-- Matches src/db/schema.ts (14 normalized tables)

CREATE TABLE IF NOT EXISTS profiles (
  id SERIAL PRIMARY KEY,
  uid TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  avatar_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  profile_id INTEGER NOT NULL UNIQUE REFERENCES profiles(id) ON DELETE RESTRICT,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  is_primary_owner BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS staff_users (
  id SERIAL PRIMARY KEY,
  profile_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  permissions_json JSONB NOT NULL DEFAULT '{"canCreateCreators":true,"canEditCreators":true,"canManageImages":true,"canViewTransactions":false,"canManageCategories":false}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  invited_by_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS creator_profiles (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  short_intro TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  welcome_message TEXT NOT NULL DEFAULT '',
  preferred_wording TEXT NOT NULL DEFAULT 'Send appreciation',
  suggested_amounts_json JSONB,
  custom_categories_json JSONB,
  social_links_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'active',
  deleted_at TIMESTAMPTZ,
  created_by_email TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS creator_images (
  id SERIAL PRIMARY KEY,
  creator_id INTEGER NOT NULL REFERENCES creator_profiles(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  alt_text TEXT NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  display_order INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT NOT NULL DEFAULT 'image/jpeg',
  size_bytes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appreciation_categories (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  icon_key TEXT NOT NULL DEFAULT 'heart',
  suggested_amount_major INTEGER NOT NULL DEFAULT 500,
  default_currency TEXT NOT NULL DEFAULT 'KES',
  display_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_providers (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  mode TEXT NOT NULL DEFAULT 'test',
  public_config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  webhook_configured BOOLEAN NOT NULL DEFAULT FALSE,
  health_status TEXT NOT NULL DEFAULT 'unverified',
  last_health_check_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supported_currencies (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL,
  provider_code TEXT NOT NULL,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  minor_unit_decimals INTEGER NOT NULL DEFAULT 2,
  min_amount_major INTEGER NOT NULL DEFAULT 100,
  max_amount_major INTEGER NOT NULL DEFAULT 500000,
  processing_currency TEXT NOT NULL,
  settlement_currency TEXT NOT NULL DEFAULT 'KES',
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(code, provider_code)
);

CREATE TABLE IF NOT EXISTS tip_transactions (
  id SERIAL PRIMARY KEY,
  reference TEXT NOT NULL UNIQUE,
  creator_id INTEGER NOT NULL REFERENCES creator_profiles(id) ON DELETE RESTRICT,
  category_id INTEGER REFERENCES appreciation_categories(id) ON DELETE SET NULL,
  category_name_snapshot TEXT NOT NULL DEFAULT 'Show appreciation',
  supporter_name TEXT NOT NULL DEFAULT '',
  supporter_email TEXT NOT NULL DEFAULT '',
  is_anonymous BOOLEAN NOT NULL DEFAULT FALSE,
  message TEXT NOT NULL DEFAULT '',
  moderation_status TEXT NOT NULL DEFAULT 'approved',
  amount_minor INTEGER NOT NULL,
  currency_code TEXT NOT NULL,
  processing_currency TEXT NOT NULL,
  settlement_currency TEXT NOT NULL DEFAULT 'KES',
  provider_code TEXT NOT NULL DEFAULT 'paystack',
  provider_reference TEXT UNIQUE,
  payment_method TEXT NOT NULL DEFAULT 'pending',
  status TEXT NOT NULL DEFAULT 'pending',
  gross_amount_minor INTEGER NOT NULL,
  provider_fee_minor INTEGER NOT NULL DEFAULT 0,
  net_amount_minor INTEGER NOT NULL DEFAULT 0,
  verification_source TEXT NOT NULL DEFAULT 'none',
  verified_at TIMESTAMPTZ,
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_events (
  id SERIAL PRIMARY KEY,
  transaction_id INTEGER REFERENCES tip_transactions(id) ON DELETE RESTRICT,
  provider_code TEXT NOT NULL,
  event_type TEXT NOT NULL,
  provider_event_id TEXT NOT NULL UNIQUE,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS platform_settings (
  id SERIAL PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  site_name TEXT NOT NULL DEFAULT 'Gratilo',
  domain TEXT NOT NULL DEFAULT 'gratilo.co.ke',
  tagline TEXT NOT NULL DEFAULT 'Thoughtful appreciation for the creators you admire.',
  contact_email TEXT NOT NULL DEFAULT 'hello@gratilo.co.ke',
  primary_color TEXT NOT NULL DEFAULT '#1B4332',
  default_currency TEXT NOT NULL DEFAULT 'KES',
  default_suggested_amounts_json JSONB NOT NULL DEFAULT '{"KES":[500,1500,3000,5000],"USD":[5,15,30,50]}'::jsonb,
  updated_by_email TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  actor_uid TEXT NOT NULL DEFAULT '',
  actor_email TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  ip_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enable Row-Level Security for Supabase deployments
ALTER TABLE creator_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE creator_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE appreciation_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE tip_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Public read access ONLY for active creator pages, their photos, and active categories
CREATE POLICY public_read_active_creators ON creator_profiles
  FOR SELECT USING (status = 'active' AND deleted_at IS NULL);

CREATE POLICY public_read_active_creator_images ON creator_images
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM creator_profiles cp
      WHERE cp.id = creator_images.creator_id AND cp.status = 'active' AND cp.deleted_at IS NULL
    )
  );

CREATE POLICY public_read_active_categories ON appreciation_categories
  FOR SELECT USING (is_active = TRUE);

-- Private financial & administrative tables deny anonymous direct table reads (service-role/backend only)
CREATE POLICY deny_public_transactions ON tip_transactions FOR SELECT USING (FALSE);
CREATE POLICY deny_public_payment_events ON payment_events FOR SELECT USING (FALSE);
CREATE POLICY deny_public_staff ON staff_users FOR SELECT USING (FALSE);
CREATE POLICY deny_public_audit_logs ON audit_logs FOR SELECT USING (FALSE);
