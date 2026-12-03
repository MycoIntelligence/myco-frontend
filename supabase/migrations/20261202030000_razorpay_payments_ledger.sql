create table if not exists public.razorpay_verified_payments (
  payment_id text primary key,
  order_id text unique,
  user_id uuid not null,
  organization_id text not null,
  period text not null check (period in ('monthly', 'annual')),
  amount_paise integer,
  currency text,
  created_at timestamptz not null default now()
);

create index if not exists idx_razorpay_verified_payments_user_id
  on public.razorpay_verified_payments (user_id, created_at desc);

alter table public.razorpay_verified_payments enable row level security;

revoke all on table public.razorpay_verified_payments from anon, authenticated;

create or replace function public.claim_website_razorpay_payment(
  p_payment_id text,
  p_order_id text,
  p_user_id uuid,
  p_organization_id text,
  p_period text,
  p_amount_paise integer default null,
  p_currency text default null
)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  clean_payment_id text := trim(coalesce(p_payment_id, ''));
  clean_order_id text := nullif(trim(coalesce(p_order_id, '')), '');
  claimed_id text;
begin
  if clean_payment_id = '' then
    return 'invalid_payment_id';
  end if;

  insert into public.razorpay_verified_payments (
    payment_id,
    order_id,
    user_id,
    organization_id,
    period,
    amount_paise,
    currency
  )
  values (
    clean_payment_id,
    clean_order_id,
    p_user_id,
    trim(coalesce(p_organization_id, '')),
    p_period,
    p_amount_paise,
    nullif(trim(coalesce(p_currency, '')), '')
  )
  on conflict do nothing
  returning payment_id into claimed_id;

  if claimed_id is null then
    return 'already_processed';
  end if;

  return 'claimed';
end;
$$;

create or replace function public.release_website_razorpay_payment(
  p_payment_id text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.razorpay_verified_payments
  where payment_id = trim(coalesce(p_payment_id, ''));
end;
$$;

revoke all on function public.claim_website_razorpay_payment(text, text, uuid, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.claim_website_razorpay_payment(text, text, uuid, text, text, integer, text) to service_role;

revoke all on function public.release_website_razorpay_payment(text) from public, anon, authenticated;
grant execute on function public.release_website_razorpay_payment(text) to service_role;
