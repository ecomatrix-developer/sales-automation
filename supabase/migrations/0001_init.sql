-- Ecomatrix Outreach: schema
-- All access goes through the Next.js server using the service-role key.
-- Row Level Security is enabled with no write policies, so the public anon key
-- cannot read or change business data.

create extension if not exists pgcrypto;

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role text not null default 'manager' check (role in ('super_admin','manager','developer')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table settings (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table campaigns (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  tracking_name text not null default '',
  audience text not null default '',
  service text not null default '',
  one_liner text not null default '',
  default_hook text not null default '',
  sector_default text not null default '',
  code_default text not null default '',
  subjects jsonb not null default '[]'::jsonb,
  steps jsonb not null default '[]'::jsonb,
  proof_line text not null default '',
  sender_emails jsonb not null default '[]'::jsonb,
  daily_limit int not null default 20,
  instantly_campaign_id text,
  status text not null default 'draft' check (status in ('draft','approved','active','paused')),
  synced_at timestamptz,
  created_at timestamptz not null default now()
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('email','linkedin')),
  external_id text not null,
  name text not null default '',
  status text not null default 'ok',
  enabled boolean not null default true,
  daily_cap int,
  cap_date date,
  invites_today int not null default 0,
  messages_today int not null default 0,
  next_send_after timestamptz,
  created_at timestamptz not null default now(),
  unique (channel, external_id)
);

-- One lead generation search and its progress.
create table lead_runs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  config jsonb not null,
  status text not null default 'running' check (status in ('running','done','failed','cancelled')),
  phase text not null default 'discover',
  jobs jsonb not null default '[]'::jsonb,
  focus_ids jsonb,
  notes jsonb not null default '[]'::jsonb,
  locked_until timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table leads (
  id uuid primary key default gen_random_uuid(),
  first_name text not null default '',
  last_name text not null default '',
  email text,
  email_status text not null default 'unknown',
  title text not null default '',
  company text not null default '',
  company_domain text not null default '',
  website text not null default '',
  linkedin_url text,
  public_identifier text,
  provider_id text,
  phone text not null default '',
  city text not null default '',
  country text not null default '',
  sector text not null default '',
  building_code text not null default '',
  hook text not null default '',
  score int,
  score_reason text not null default '',
  best_campaign text,
  source text not null default 'manual' check (source in ('generated','upload','manual','inbound')),
  search_id uuid references lead_runs(id) on delete set null,
  bucket int not null default 3,
  owner_id uuid,
  notes text not null default '',
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index leads_email_uq on leads (lower(email)) where email is not null;
create unique index leads_li_uq on leads (public_identifier) where public_identifier is not null;
create index leads_provider_idx on leads (provider_id);
create index leads_domain_idx on leads (company_domain);

create table enrollments (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  channel text not null check (channel in ('email','linkedin')),
  -- Email only: LinkedIn runs one sequence for everyone.
  campaign_id uuid references campaigns(id) on delete cascade,
  stage text not null default 'ready',
  state text not null default 'active',
  step int not null default 0,
  next_action_at timestamptz,
  account_id uuid references accounts(id) on delete set null,
  external_id text,
  chat_id text,
  connection_status text not null default 'none',
  retries int not null default 0,
  last_error text,
  last_activity_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (lead_id, channel)
);
create index enrollments_due_idx on enrollments (channel, state, next_action_at);

-- Companies and people found by a search, before anyone chooses to contact them.
create table prospects (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references lead_runs(id) on delete cascade,
  kind text not null check (kind in ('company','person')),
  dedupe_key text not null,
  parent_id uuid references prospects(id) on delete set null,
  first_name text not null default '',
  last_name text not null default '',
  title text not null default '',
  company text not null default '',
  company_domain text not null default '',
  website text not null default '',
  company_linkedin_url text,
  linkedin_url text,
  public_identifier text,
  email text,
  email_status text not null default 'unknown',
  email_source text not null default '',
  phone text not null default '',
  city text not null default '',
  country text not null default '',
  industry text not null default '',
  employees int,
  about text not null default '',
  source text not null,
  signal text not null default '',
  signal_url text not null default '',
  external_ref text,
  score int,
  tier text check (tier in ('hot','warm','park','reject')),
  service text,
  reason text not null default '',
  hook text not null default '',
  flags jsonb not null default '[]'::jsonb,
  tried jsonb not null default '[]'::jsonb,
  status text not null default 'new' check (status in ('new','added','dismissed')),
  dismiss_reason text not null default '',
  lead_id uuid references leads(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (run_id, dedupe_key)
);
create index prospects_run_idx on prospects (run_id, score desc);
create index prospects_parent_idx on prospects (parent_id);
create index prospects_status_idx on prospects (status);

create table messages (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  channel text not null check (channel in ('email','linkedin')),
  direction text not null check (direction in ('inbound','outbound')),
  subject text not null default '',
  body text not null default '',
  external_id text unique,
  thread_ref text,
  account_ref text,
  author text not null default 'lead',
  created_at timestamptz not null default now()
);
create index messages_lead_idx on messages (lead_id, created_at);

create table drafts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references leads(id) on delete cascade,
  channel text not null check (channel in ('email','linkedin')),
  message_id uuid references messages(id) on delete set null,
  label text not null,
  sentiment text not null default 'neutral',
  reasoning text not null default '',
  subject text not null default '',
  body text not null default '',
  status text not null default 'pending' check (status in ('pending','sending','sent','rejected','failed','superseded')),
  warnings jsonb not null default '[]'::jsonb,
  history jsonb not null default '[]'::jsonb,
  token_hash text,
  token_expires_at timestamptz,
  decided_by text,
  sent_at timestamptz,
  error text,
  created_at timestamptz not null default now()
);
create index drafts_status_idx on drafts (status, created_at desc);
create index drafts_token_idx on drafts (token_hash);

create table prompt_versions (
  id uuid primary key default gen_random_uuid(),
  version int not null,
  content text not null,
  note text not null default '',
  active boolean not null default false,
  created_by text not null default '',
  created_at timestamptz not null default now()
);

create table knowledge_docs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  content text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table suppression (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('email','domain','linkedin')),
  value text not null,
  reason text not null default '',
  created_at timestamptz not null default now(),
  unique (kind, value)
);

create table activity (
  id uuid primary key default gen_random_uuid(),
  actor text not null,
  action text not null,
  entity text not null default '',
  entity_id text,
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index activity_time_idx on activity (created_at desc);

create table webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_key text not null unique,
  payload jsonb not null,
  error text,
  created_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['profiles','settings','campaigns','accounts','lead_runs','leads','enrollments','prospects',
    'messages','drafts','prompt_versions','knowledge_docs','suppression','activity','webhook_events']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- A signed-in user may read their own profile (nothing else is exposed to the anon key).
create policy profiles_self_read on profiles for select to authenticated using (id = auth.uid());
