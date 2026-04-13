-- Chat context optimization: active window, summaries, order_drafts, message metadata

create table if not exists order_drafts (
  id bigint generated always as identity primary key,
  session_id uuid not null references chat_sessions(id) on delete cascade,
  customer_name text,
  company_name text,
  email text,
  phone text,
  packaging_type text,
  product_type text,
  dimensions text,
  quantity int,
  material text,
  print_requirements text,
  finish text,
  deadline date,
  artwork_status text,
  special_instructions text,
  estimated_budget numeric,
  summary text,
  missing_fields text[] default '{}',
  ready_to_submit boolean default false,
  updated_at timestamptz default now(),
  constraint order_drafts_session_id_key unique (session_id)
);

create index if not exists idx_order_drafts_session on order_drafts(session_id);

create table if not exists chat_summaries (
  id bigint generated always as identity primary key,
  session_id uuid not null references chat_sessions(id) on delete cascade,
  summary text not null,
  covered_until_message_id bigint references chat_messages(id) on delete set null,
  created_at timestamptz default now()
);

create index if not exists idx_chat_summaries_session on chat_summaries(session_id);

alter table chat_messages add column if not exists token_estimate int;
alter table chat_messages add column if not exists is_filler boolean default false;
alter table chat_messages add column if not exists active_context boolean default true;
alter table chat_messages add column if not exists merged_into_id bigint references chat_messages(id) on delete set null;
alter table chat_messages add column if not exists message_importance text;

create index if not exists idx_chat_messages_session_active
  on chat_messages(session_id, created_at)
  where active_context = true;
