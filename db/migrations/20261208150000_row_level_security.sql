-- Supabase exposes the public schema through its REST API. Turning on row level security with no
-- policies blocks that API completely; the app connects as the database owner, which bypasses RLS.
alter table token_cache enable row level security;
alter table pools enable row level security;
alter table verdicts enable row level security;
alter table grades enable row level security;
alter table api_usage enable row level security;
alter table agent_runs enable row level security;
alter table auth_nonces enable row level security;
alter table watchers enable row level security;
alter table watch_checks enable row level security;
