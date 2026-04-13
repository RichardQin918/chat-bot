-- Packaging order chat MVP schema

create table if not exists customers (
  id bigint generated always as identity primary key,
  name text,
  company_name text,
  email text unique,
  phone text,
  created_at timestamptz default now()
);

create table if not exists orders (
  id bigint generated always as identity primary key,
  customer_id bigint references customers(id) on delete set null,
  status text not null default 'draft',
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
  transcript_summary text,
  design_brief text,
  sales_summary text,
  production_checklist text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists order_files (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders(id) on delete cascade,
  storage_path text not null,
  file_name text,
  mime_type text,
  uploaded_at timestamptz default now()
);

create table if not exists chat_sessions (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint references customers(id) on delete set null,
  order_id bigint references orders(id) on delete set null,
  status text default 'active',
  created_at timestamptz default now()
);

create table if not exists chat_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references chat_sessions(id) on delete cascade,
  role text not null,
  content text not null,
  created_at timestamptz default now()
);

create index if not exists idx_chat_messages_session on chat_messages(session_id);
create index if not exists idx_orders_status on orders(status);
create index if not exists idx_order_files_order on order_files(order_id);

-- Storage bucket (create in dashboard or via SQL API); policy: service role only for MVP uploads from API

comment on table orders is 'Packaging quote/order; status: draft | submitted | ...';
