-- Myco Website — Auth & Customer Lookup Indexes
-- Adds functional B-tree indexes so lower-cased email lookups avoid sequential scans.

DO $$
BEGIN
  IF to_regclass('public.website_customer_data') IS NOT NULL THEN
    EXECUTE 'create index if not exists idx_website_customer_data_lower_email on public.website_customer_data (lower(email))';
  END IF;

  IF to_regclass('public.website_email_otp_challenges') IS NOT NULL THEN
    EXECUTE 'create index if not exists idx_website_email_otp_challenges_canonical_created on public.website_email_otp_challenges (canonical_email, created_at desc)';
  END IF;

  IF to_regclass('public.customers') IS NOT NULL THEN
    EXECUTE 'create index if not exists idx_customers_lower_contact_email on public.customers (lower(contact_email)) where status is distinct from ''revoked''';
  END IF;
END $$;
