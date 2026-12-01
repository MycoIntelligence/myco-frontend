begin;
set local lock_timeout = '3s';

create or replace function public.canonicalize_email(raw_email text)
returns text
language plpgsql
immutable
strict
set search_path = ''
as $$
declare
  cleaned text := lower(btrim(raw_email));
  at_pos int;
  local_part text;
  domain_part text;
  plus_pos int;
begin
  at_pos := length(cleaned) - position('@' in reverse(cleaned)) + 1;
  if position('@' in cleaned) = 0 or at_pos <= 1 then
    return cleaned;
  end if;

  local_part := left(cleaned, at_pos - 1);
  domain_part := substring(cleaned from at_pos + 1);

  if domain_part = 'googlemail.com' then
    domain_part := 'gmail.com';
  end if;

  plus_pos := position('+' in local_part);
  if plus_pos > 1 then
    local_part := left(local_part, plus_pos - 1);
  end if;

  if domain_part = 'gmail.com' then
    local_part := replace(local_part, '.', '');
  end if;

  return local_part || '@' || domain_part;
end;
$$;

drop index if exists public.idx_website_customer_data_canonical_email;
create unique index if not exists idx_website_customer_data_canonical_email
  on public.website_customer_data (public.canonicalize_email(email));

create or replace function public.website_direct_signup_status(contact_email text)
returns text
language sql
stable
set search_path = ''
as $$
  select case when exists (
    select 1 from public.website_customer_data
    where public.canonicalize_email(email) = public.canonicalize_email(contact_email)
  ) then 'exists' else 'ready' end
$$;

create or replace function public.find_website_customer_by_canonical_email(contact_email text)
returns table (
  user_id uuid,
  full_name text,
  email text
)
language sql
stable
security definer
set search_path = ''
as $$
  select w.user_id, w.full_name, w.email
  from public.website_customer_data w
  where public.canonicalize_email(w.email) = public.canonicalize_email(contact_email)
  order by w.created_at asc
  limit 1
$$;

revoke all on function public.canonicalize_email(text) from public, anon, authenticated, service_role;
grant execute on function public.canonicalize_email(text) to service_role;

revoke all on function public.website_direct_signup_status(text) from public, anon, authenticated, service_role;
grant execute on function public.website_direct_signup_status(text) to service_role;

revoke all on function public.find_website_customer_by_canonical_email(text) from public, anon, authenticated, service_role;
grant execute on function public.find_website_customer_by_canonical_email(text) to service_role;

commit;
