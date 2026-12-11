-- Rates job every 15 minutes (hourly from 8 Nov 2026, every 15 min from 9 Nov 2026).
-- Run once, by hand, with the real secret.
-- Not a migration: it holds the project URL and needs the secret in Vault.
--   npx supabase db query --remote --yes -f supabase/setup/cron.sql   (after replacing <SECRET>)
-- Check runs:  select * from cron.job_run_details order by start_time desc limit 5;
--              select status_code, content from net._http_response order by created desc limit 5;

create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('<SECRET>', 'sola_secret', 'x-sola-secret for Sola edge functions')
  where not exists (select 1 from vault.secrets where name = 'sola_secret');

select cron.schedule(
  'sola-rates',
  '7,22,37,52 * * * *', -- every 15 minutes
  $$ select net.http_post(
       url := 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/rates-job',
       headers := jsonb_build_object('content-type', 'application/json',
                  'x-sola-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'sola_secret')),
       body := '{}'::jsonb,
       timeout_milliseconds := 30000) $$
);
