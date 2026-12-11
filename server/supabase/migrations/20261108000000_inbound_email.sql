-- Build step 2: receive email (read from Gmail by server/gmail-script).
-- Tables for users, raw inbound emails and payouts. Rates, estimates and push tokens
-- arrive in step 3 and later; their payouts columns exist now but stay null until then.

create type parse_status as enum ('parsed', 'not_payout', 'failed');
create type payout_status as enum ('on_its_way', 'landed');

create table users (
  id uuid primary key default gen_random_uuid(),
  -- Linked at first sign-in (step 4). Null until then, so step 2 can be
  -- tested with a hand-made user row.
  auth_user_id uuid unique references auth.users (id) on delete cascade,
  name text not null,
  -- The Gmail address Sola reads payout emails from.
  inbound_address text not null unique check (inbound_address = lower(inbound_address)),
  home_currency text not null default 'GBP',
  stripe_cut numeric(6, 4) not null default 0.0100,
  cut_confirmed_at timestamptz,
  notify_on_way boolean not null default true,
  notify_landed boolean not null default true,
  created_at timestamptz not null default now()
);

-- Every email sent to a known Sola address, kept so it can be re-parsed later.
create table emails (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  received_at timestamptz not null default now(),
  to_address text not null,
  "from" text not null,
  subject text not null,
  date_header text not null, -- raw Date header; the parser needs it for paid_on
  message_id text,
  body_text text not null,
  parse_status parse_status not null,
  parse_reason text -- why it was not_payout / failed
);
create index emails_user_received on emails (user_id, received_at desc);

create table payouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  email_id uuid not null unique references emails (id) on delete cascade,
  source text not null default 'mercor',
  usd_cents integer not null check (usd_cents > 0),
  paid_on date not null,
  promised_min_days smallint,
  promised_max_days smallint,
  -- Filled in step 3 (rates and estimates).
  expected_land_on date,
  market_rate numeric(12, 6),
  estimated_gbp_pence integer,
  actual_gbp_pence integer,
  status payout_status not null default 'on_its_way',
  created_at timestamptz not null default now(),
  -- The same payout forwarded twice arrives as two different emails, so email_id alone
  -- can't catch it. Mercor pays at most once a day, so this is the real duplicate key.
  unique (user_id, source, paid_on, usd_cents)
);
create index payouts_user_paid on payouts (user_id, paid_on desc);

-- Row-level security: the app (step 4) reads only its own rows. The Edge Function
-- uses the service role key, which bypasses RLS.
alter table users enable row level security;
alter table emails enable row level security;
alter table payouts enable row level security;

create policy "own user row" on users
  for select using (auth_user_id = auth.uid());
create policy "own emails" on emails
  for select using (user_id in (select id from users where auth_user_id = auth.uid()));
create policy "own payouts" on payouts
  for select using (user_id in (select id from users where auth_user_id = auth.uid()));
