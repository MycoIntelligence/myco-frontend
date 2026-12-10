-- Myco Website — Auth & Customer Lookup Indexes
-- Adds B-tree functional lower-case indexes (and trigram GIN indexes when pg_trgm is available) with lock_timeout safety.

DO $$
BEGIN
  SET LOCAL lock_timeout = '3s';

  IF to_regclass('public.website_customer_data') IS NOT NULL THEN
    EXECUTE 'create index if not exists idx_website_customer_data_lower_email on public.website_customer_data (lower(email))';
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
      EXECUTE 'create index if not exists idx_website_customer_data_email_trgm on public.website_customer_data using gin (email gin_trgm_ops)';
    END IF;
  END IF;

  IF to_regclass('public.website_email_otp_challenges') IS NOT NULL THEN
    EXECUTE 'create index if not exists idx_website_email_otp_challenges_canonical_created on public.website_email_otp_challenges (canonical_email, created_at desc)';
  END IF;

  IF to_regclass('public.customers') IS NOT NULL THEN
    EXECUTE 'create index if not exists idx_customers_lower_contact_email on public.customers (lower(contact_email)) where status is distinct from ''revoked''';
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
      EXECUTE 'create index if not exists idx_customers_contact_email_trgm on public.customers using gin (contact_email gin_trgm_ops) where status is distinct from ''revoked''';
    END IF;
  END IF;
END $$;
