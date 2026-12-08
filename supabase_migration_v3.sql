-- Columns the app writes that supabase_migration_v2.sql did not create.
-- Safe to run more than once. After running it, the fallback code paths in
-- modal_app.py (save_settings / log_habits) are no longer needed.
ALTER TABLE habit_logs
  ADD COLUMN IF NOT EXISTS party BOOLEAN DEFAULT false;
ALTER TABLE user_baselines
  ADD COLUMN IF NOT EXISTS target_wake_time TEXT DEFAULT '07:00',
  ADD COLUMN IF NOT EXISTS debt_payback_rate NUMERIC DEFAULT 0.33;
