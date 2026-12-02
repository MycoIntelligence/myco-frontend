create or replace function public.find_website_auth_user_for_reset(
  contact_email text,
  canonical_contact_email text,
  hmac_auth_email text default null,
  canonical_hmac_auth_email text default null
)
returns table (
  user_id uuid,
  auth_email text,
  user_metadata jsonb,
  app_metadata jsonb
)
language sql
security definer
set search_path = auth, public
as $$
  select
    u.id as user_id,
    u.email::text as auth_email,
    coalesce(u.raw_user_meta_data, '{}'::jsonb) as user_metadata,
    coalesce(u.raw_app_meta_data, '{}'::jsonb) as app_metadata
  from auth.users u
  where lower(coalesce(u.email, '')) in (
      lower(trim(coalesce(contact_email, ''))),
      lower(trim(coalesce(canonical_contact_email, ''))),
      lower(trim(coalesce(hmac_auth_email, ''))),
      lower(trim(coalesce(canonical_hmac_auth_email, '')))
    )
    or lower(coalesce(u.raw_user_meta_data->>'myco_contact_email', '')) in (
      lower(trim(coalesce(contact_email, ''))),
      lower(trim(coalesce(canonical_contact_email, '')))
    )
    or lower(coalesce(u.raw_user_meta_data->>'canonical_email', '')) = lower(trim(coalesce(canonical_contact_email, '')))
    or lower(coalesce(u.raw_app_meta_data->>'myco_contact_email', '')) in (
      lower(trim(coalesce(contact_email, ''))),
      lower(trim(coalesce(canonical_contact_email, '')))
    )
  limit 1;
$$;

revoke all on function public.find_website_auth_user_for_reset(text, text, text, text) from public, anon, authenticated;
grant execute on function public.find_website_auth_user_for_reset(text, text, text, text) to service_role;
