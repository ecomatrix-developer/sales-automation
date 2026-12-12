-- Speed: indexes for the lookups the app makes on every page load and every sync.
-- Safe to run more than once. Run in the Supabase SQL editor.

-- Leads: newest-first lists, owner filtering.
create index if not exists leads_created_idx on leads (created_at desc);
create index if not exists leads_owner_idx on leads (owner_id);
create index if not exists leads_search_idx on leads (search_id);

-- Enrollments: board per channel, per campaign, LinkedIn chat lookups from webhooks.
create index if not exists enrollments_channel_activity_idx on enrollments (channel, last_activity_at desc);
create index if not exists enrollments_campaign_idx on enrollments (campaign_id) where campaign_id is not null;
create index if not exists enrollments_chat_idx on enrollments (chat_id) where chat_id is not null;
create index if not exists enrollments_account_idx on enrollments (account_id) where account_id is not null;

-- Messages: conversation per person, inbound-only scans, thread lookups.
create index if not exists messages_lead_channel_idx on messages (lead_id, channel, created_at);
create index if not exists messages_channel_dir_idx on messages (channel, direction, created_at desc);
create index if not exists messages_thread_idx on messages (thread_ref) where thread_ref is not null;

-- Drafts: the approval queue and the pending counter in the sidebar.
create index if not exists drafts_pending_idx on drafts (created_at desc) where status in ('pending','failed');
create index if not exists drafts_lead_idx on drafts (lead_id, channel, status);
create index if not exists drafts_message_idx on drafts (message_id) where message_id is not null;

-- Activity log filters.
create index if not exists activity_action_idx on activity (action, created_at desc);

-- Prompt and knowledge lookups.
create index if not exists prompt_active_idx on prompt_versions (active) where active;
create index if not exists knowledge_enabled_idx on knowledge_docs (enabled) where enabled;

-- Lead generator.
create index if not exists lead_runs_created_idx on lead_runs (created_at desc);
create index if not exists prospects_lead_idx on prospects (lead_id) where lead_id is not null;

-- Webhook de-duplication and housekeeping.
create index if not exists webhook_events_created_idx on webhook_events (created_at desc);

analyze;
