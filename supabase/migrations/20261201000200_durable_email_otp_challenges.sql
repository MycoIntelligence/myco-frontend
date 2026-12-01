begin;
set local lock_timeout = '3s';

create table if not exists public.website_email_otp_challenges (
  id text primary key,
  email text not null,
  canonical_email text not null,
  attempts integer not null default 0 check (attempts >= 0),
  consumed boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_website_email_otp_challenges_expires_at
  on public.website_email_otp_challenges (expires_at);

alter table public.website_email_otp_challenges enable row level security;

revoke all on table public.website_email_otp_challenges from public, anon, authenticated, service_role;

create or replace function public.register_website_email_otp_challenge(
  challenge_id text,
  contact_email text,
  canonical_contact_email text,
  expires_at_ts timestamptz
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.website_email_otp_challenges
  where expires_at <= now() - interval '1 hour';

  insert into public.website_email_otp_challenges (id, email, canonical_email, expires_at)
  values (challenge_id, lower(btrim(contact_email)), lower(btrim(canonical_contact_email)), expires_at_ts)
  on conflict (id) do nothing;
end;
$$;

create or replace function public.consume_website_email_otp_attempt(
  challenge_id text,
  is_match boolean,
  max_attempts integer default 5
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec public.website_email_otp_challenges%rowtype;
begin
  select *
  into rec
  from public.website_email_otp_challenges
  where id = challenge_id
  for update;

  if not found then
    return 'missing';
  end if;

  if rec.expires_at <= now() then
    return 'expired';
  end if;

  if rec.consumed then
    return 'consumed';
  end if;

  if rec.attempts >= max_attempts then
    return 'locked';
  end if;

  if is_match then
    update public.website_email_otp_challenges
    set consumed = true
    where id = challenge_id;
    return 'verified';
  end if;

  update public.website_email_otp_challenges
  set attempts = rec.attempts + 1
  where id = challenge_id;
  return 'invalid';
end;
$$;

revoke all on function public.register_website_email_otp_challenge(text, text, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.register_website_email_otp_challenge(text, text, text, timestamptz)
  to service_role;

revoke all on function public.consume_website_email_otp_attempt(text, boolean, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.consume_website_email_otp_attempt(text, boolean, integer)
  to service_role;

commit;
