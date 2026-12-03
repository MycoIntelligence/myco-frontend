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
  with params as (
    select
      nullif(lower(trim(coalesce(contact_email, ''))), '') as v_contact_email,
      nullif(lower(trim(coalesce(canonical_contact_email, ''))), '') as v_canonical_email,
      nullif(lower(trim(coalesce(hmac_auth_email, ''))), '') as v_hmac_email,
      nullif(lower(trim(coalesce(canonical_hmac_auth_email, ''))), '') as v_canonical_hmac
  )
  select
    u.id as user_id,
    u.email::text as auth_email,
    coalesce(u.raw_user_meta_data, '{}'::jsonb) as user_metadata,
    coalesce(u.raw_app_meta_data, '{}'::jsonb) as app_metadata
  from auth.users u
  cross join params p
  where (p.v_contact_email is not null or p.v_canonical_email is not null)
    and (
      (
        u.email is not null
        and (
          lower(u.email) in (p.v_contact_email, p.v_canonical_email, p.v_hmac_email, p.v_canonical_hmac)
          or (p.v_canonical_email is not null and public.canonicalize_email(lower(u.email)) = p.v_canonical_email)
        )
      )
      or (
        nullif(lower(trim(coalesce(u.raw_app_meta_data->>'myco_contact_email', ''))), '') in (p.v_contact_email, p.v_canonical_email)
      )
      or (
        p.v_canonical_email is not null
        and nullif(lower(trim(coalesce(u.raw_app_meta_data->>'myco_contact_email', ''))), '') is not null
        and public.canonicalize_email(lower(trim(u.raw_app_meta_data->>'myco_contact_email'))) = p.v_canonical_email
      )
    )
  order by u.created_at asc
  limit 1;
$$;

revoke all on function public.find_website_auth_user_for_reset(text, text, text, text) from public, anon, authenticated;
grant execute on function public.find_website_auth_user_for_reset(text, text, text, text) to service_role;
