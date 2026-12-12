-- Run once in the Supabase SQL editor AFTER deploying to Vercel.
-- Replace YOUR_APP_URL and YOUR_CRON_SECRET (same value as the CRON_SECRET env var).
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('outreach-linkedin', '*/5 * * * *', $$
  select net.http_get('https://ecomatrix-sales-automation.vercel.app/api/cron/linkedin',
    headers := '{"Authorization":"Bearer 477467946a143be1dbb0a9668c82eca01551a502bfe1c54beaf71340d55f0377"}'::jsonb, timeout_milliseconds := 55000);
$$);

-- New mail is checked every minute (the open app also checks every 20 seconds).
select cron.schedule('outreach-inbox', '* * * * *', $$
  select net.http_get('https://ecomatrix-sales-automation.vercel.app/api/cron/inbox',
    headers := '{"Authorization":"Bearer 477467946a143be1dbb0a9668c82eca01551a502bfe1c54beaf71340d55f0377"}'::jsonb, timeout_milliseconds := 55000);
$$);

select cron.schedule('outreach-sync', '*/5 * * * *', $$
  select net.http_get('https://ecomatrix-sales-automation.vercel.app/api/cron/sync',
    headers := '{"Authorization":"Bearer 477467946a143be1dbb0a9668c82eca01551a502bfe1c54beaf71340d55f0377"}'::jsonb, timeout_milliseconds := 55000);
$$);

select cron.schedule('outreach-guardrails', '0 12 * * *', $$
  select net.http_get('https://ecomatrix-sales-automation.vercel.app/api/cron/guardrails',
    headers := '{"Authorization":"Bearer 477467946a143be1dbb0a9668c82eca01551a502bfe1c54beaf71340d55f0377"}'::jsonb, timeout_milliseconds := 55000);
$$);

-- Keeps a lead search moving after the browser tab is closed.
select cron.schedule('outreach-leadgen', '* * * * *', $$
  select net.http_get('https://ecomatrix-sales-automation.vercel.app/api/cron/leadgen',
    headers := '{"Authorization":"Bearer 477467946a143be1dbb0a9668c82eca01551a502bfe1c54beaf71340d55f0377"}'::jsonb, timeout_milliseconds := 55000);
$$);
