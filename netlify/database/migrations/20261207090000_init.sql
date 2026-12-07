-- Rug Radar schema. Fresh database, separate from Long Tail Wrapped.

create table if not exists token_cache (
  key text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

-- Every pool the agent has looked at.
create table if not exists pools (
  address text primary key,
  dex text,
  name text,
  base_token text not null,
  quote_token text,
  created_at timestamptz,
  first_seen_at timestamptz not null default now()
);
create index if not exists pools_base_token_idx on pools (base_token);

-- One graded call per pool (is_call = true); later re-scores (wallet watch) have is_call = false.
create table if not exists verdicts (
  id bigserial primary key,
  pool text not null references pools (address),
  token text not null,
  symbol text,
  scored_at timestamptz not null default now(),
  scoring_version text not null,
  verdict text not null check (verdict in ('safe', 'caution', 'danger')),
  risk_points int not null,
  checks jsonb not null,
  inputs jsonb not null,
  explanation text,
  explanation_source text,
  is_call boolean not null default true
);
create unique index if not exists verdicts_one_call_per_pool on verdicts (pool) where is_call;
create index if not exists verdicts_scored_at_idx on verdicts (scored_at desc);
create index if not exists verdicts_token_idx on verdicts (token, scored_at desc);

-- 24h and 7d re-checks of each call.
create table if not exists grades (
  verdict_id bigint not null references verdicts (id),
  horizon text not null check (horizon in ('24h', '7d')),
  checked_at timestamptz not null default now(),
  reserve_usd numeric,
  price_usd numeric,
  volume_24h_usd numeric,
  reserve_change numeric,
  price_change numeric,
  outcome text not null check (outcome in ('rugged', 'survived', 'mixed')),
  correct boolean,
  primary key (verdict_id, horizon)
);

-- CoinGecko calls per UTC day, so the agent stays inside the monthly credit budget.
create table if not exists api_usage (
  day date not null,
  source text not null,
  calls int not null default 0,
  primary key (day, source)
);

-- Agent runs. The newest unfinished run that started under 16 minutes ago acts as the lock.
create table if not exists agent_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  discovered int,
  scored int,
  graded int,
  calls int,
  error text
);
create index if not exists agent_runs_started_idx on agent_runs (started_at desc);

-- Sign In With Solana and wallet watch (carried over from Long Tail Wrapped).
create table if not exists auth_nonces (
  nonce text primary key,
  wallet text,
  message text,
  created_at timestamptz not null default now()
);

create table if not exists watchers (
  wallet text primary key,
  email text,
  email_verified boolean not null default false,
  verify_token text,
  enabled boolean not null default true,
  checking boolean not null default false,
  check_started_at timestamptz,
  check_error text,
  last_check_at timestamptz,
  last_manual_check_at timestamptz,
  last_alert_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists watch_checks (
  id bigserial primary key,
  wallet text not null,
  token text not null,
  status text not null,
  signals jsonb,
  run_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);
create index if not exists watch_checks_wallet_run_idx on watch_checks (wallet, run_at desc);
