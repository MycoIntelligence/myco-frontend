-- Myco Website — Auth & Customer Lookup Indexes
-- Uses CREATE INDEX CONCURRENTLY (outside a transaction/DO block) so index builds never block writes.
-- Note: Indexes on public.customers or pg_trgm gin_trgm_ops should also be created CONCURRENTLY in environments where that table/extension exists.

create index concurrently if not exists idx_website_customer_data_lower_email
  on public.website_customer_data (lower(email));

create index concurrently if not exists idx_website_email_otp_challenges_canonical_created
  on public.website_email_otp_challenges (canonical_email, created_at desc);
