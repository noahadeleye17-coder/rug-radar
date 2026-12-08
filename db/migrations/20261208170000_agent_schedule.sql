-- Runs the agent every 5 minutes by calling the site's /api/agent endpoint.
-- GitHub Actions' own schedule proved unreliable (no scheduled run in the first hour), so it is now only a backup.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'rug-radar-agent',
  '*/5 * * * *',
  $$ select net.http_post(
       url := 'https://rug-radar-murex.vercel.app/api/agent',
       headers := '{"content-type": "application/json"}'::jsonb,
       body := '{}'::jsonb,
       timeout_milliseconds := 120000
     ) $$
);
