-- Private bucket for artwork / references (uploads via service role from Next.js API)
insert into storage.buckets (id, name, public)
values ('order-files', 'order-files', false)
on conflict (id) do nothing;
