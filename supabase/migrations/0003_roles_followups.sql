-- Custom roles, follow-up reminders and per-campaign signatures. Safe to run more than once.

-- Roles: the three built-in ones live in code; this table holds roles the owner creates.
create table if not exists roles (
  key text primary key,
  name text not null,
  -- Which built-in role decides what data this role may see (all / own leads / masked).
  base text not null default 'manager' check (base in ('super_admin','manager','developer')),
  permissions jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
alter table roles enable row level security;

-- A profile may now hold a custom role key.
alter table profiles drop constraint if exists profiles_role_check;

-- Follow-ups: nurture reminders, out-of-office returns, call/meeting follow-up dates.
alter table leads add column if not exists follow_up_at timestamptz;
alter table leads add column if not exists follow_up_note text not null default '';
create index if not exists leads_follow_up_idx on leads (follow_up_at) where follow_up_at is not null;

-- Each campaign may use its own signature ({{sender_signature}}). Empty = the owner's name.
alter table campaigns add column if not exists signature text not null default '';
