-- AUGUR "Fuel": meal logs for rough calories/macros on hard training days.
-- Safe to run more than once.
create table if not exists meal_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  date date not null,
  logged_at timestamptz not null default now(),
  source_text text not null,
  items jsonb not null default '[]'::jsonb,
  kcal integer not null default 0,
  carbs_g numeric not null default 0,
  protein_g numeric not null default 0,
  fat_g numeric not null default 0
);

create index if not exists idx_meal_logs_user_date on meal_logs (user_id, date);

alter table meal_logs enable row level security;

drop policy if exists "Users can select own meals" on meal_logs;
drop policy if exists "Users can insert own meals" on meal_logs;
drop policy if exists "Users can update own meals" on meal_logs;
drop policy if exists "Users can delete own meals" on meal_logs;

create policy "Users can select own meals" on meal_logs for select using (auth.uid() = user_id);
create policy "Users can insert own meals" on meal_logs for insert with check (auth.uid() = user_id);
create policy "Users can update own meals" on meal_logs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users can delete own meals" on meal_logs for delete using (auth.uid() = user_id);
