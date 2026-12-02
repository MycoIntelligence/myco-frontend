create table if not exists public.website_device_fingerprints (
  fingerprint_hash text not null,
  canonical_email text not null,
  email text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (fingerprint_hash, canonical_email)
);

create index if not exists idx_website_device_fingerprints_hash
  on public.website_device_fingerprints (fingerprint_hash);

alter table public.website_device_fingerprints enable row level security;

revoke all on table public.website_device_fingerprints from anon, authenticated;

create or replace function public.website_device_signup_status(
  device_fp_hash text,
  account_canonical_email text,
  max_accounts integer default 1
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_hash text := lower(trim(coalesce(device_fp_hash, '')));
  normalized_email text := lower(trim(coalesce(account_canonical_email, '')));
  effective_limit integer := greatest(coalesce(max_accounts, 1), 0);
  other_count integer := 0;
begin
  if normalized_hash = '' or effective_limit = 0 then
    return 'allowed';
  end if;

  perform pg_advisory_xact_lock(hashtext('website_device_fp:' || normalized_hash));

  if exists (
    select 1
    from public.website_device_fingerprints wdf
    where wdf.fingerprint_hash = normalized_hash
      and wdf.canonical_email = normalized_email
  ) then
    return 'allowed';
  end if;

  select count(*)::integer
  into other_count
  from public.website_device_fingerprints wdf
  where wdf.fingerprint_hash = normalized_hash
    and wdf.canonical_email <> normalized_email;

  if other_count >= effective_limit then
    return 'blocked';
  end if;

  return 'allowed';
end;
$$;

create or replace function public.register_website_device_signup(
  device_fp_hash text,
  account_canonical_email text,
  account_email text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  normalized_hash text := lower(trim(coalesce(device_fp_hash, '')));
  normalized_canonical text := lower(trim(coalesce(account_canonical_email, '')));
  normalized_email text := lower(trim(coalesce(account_email, '')));
begin
  if normalized_hash = '' or normalized_canonical = '' then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('website_device_fp:' || normalized_hash));

  insert into public.website_device_fingerprints (
    fingerprint_hash,
    canonical_email,
    email
  )
  values (
    normalized_hash,
    normalized_canonical,
    normalized_email
  )
  on conflict (fingerprint_hash, canonical_email) do update
    set email = excluded.email,
        last_seen_at = now();
end;
$$;

revoke all on function public.website_device_signup_status(text, text, integer) from public, anon, authenticated;
grant execute on function public.website_device_signup_status(text, text, integer) to service_role;

revoke all on function public.register_website_device_signup(text, text, text) from public, anon, authenticated;
grant execute on function public.register_website_device_signup(text, text, text) to service_role;
