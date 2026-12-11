-- Build step 6: notifications (Web Push to the home-screen app).
-- Replaces the spec's push_tokens (Expo) with standard Web Push subscriptions.

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

alter table push_subscriptions enable row level security;
create policy "own subscriptions" on push_subscriptions
  for all to authenticated
  using (user_id in (select id from users where auth_user_id = auth.uid()))
  with check (user_id in (select id from users where auth_user_id = auth.uid()));

-- Each notification goes out once per payout.
alter table payouts
  add column notified_way_at timestamptz,
  add column notified_landed_at timestamptz;

-- Payouts already landed or confirmed before notifications existed never notify.
update payouts set notified_way_at = now(), notified_landed_at = now();
