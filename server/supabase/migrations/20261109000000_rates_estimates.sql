-- Build step 3: rates and estimates.

-- ECB USD→GBP reference rates (via Frankfurter), one row per ECB working day.
create table rates (
  date date primary key,
  usd_gbp numeric(12, 6) not null,
  source text not null default 'ecb',
  fetched_at timestamptz not null default now()
);

-- Hourly live rate for the rate pill and converter (Coinbase public rates, no key).
create table live_rates (
  id bigint generated always as identity primary key,
  usd_gbp numeric(12, 6) not null,
  source text not null,
  fetched_at timestamptz not null default now()
);
create index live_rates_fetched on live_rates (fetched_at desc);

-- Which ECB day's rate a payout used, and whether that rate is final. Until the ECB
-- publishes the rate for the day after paid_on, the estimate uses the newest rate
-- and the hourly job redoes it.
alter table payouts
  add column market_rate_date date,
  add column rate_final boolean not null default false;

-- Learned delay between paid_on and money in the bank, in UK working days.
alter table users add column land_delay_days smallint not null default 2;

alter table rates enable row level security;
alter table live_rates enable row level security;
create policy "rates are public data" on rates for select to authenticated using (true);
create policy "live rates are public data" on live_rates for select to authenticated using (true);
