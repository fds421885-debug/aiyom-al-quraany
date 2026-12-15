-- Migration: Add Display ('العارض') role, Honor Roll exact start/end timings, distribution status, and Realtime on app_settings
ALTER TABLE public.platform_users DROP CONSTRAINT IF EXISTS platform_users_role_check;
ALTER TABLE public.platform_users ADD CONSTRAINT platform_users_role_check CHECK (
  role IN (
    'system_admin',
    'complex_manager',
    'edu_supervisor',
    'admin_supervisor',
    'edu_coordinator',
    'admin_staff',
    'display',
    'teacher',
    'parent',
    'student',
    'supervisor',
    'judge',
    'coordinator'
  )
);

ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS recitation_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recitation_ended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recitation_duration_seconds INTEGER,
  ADD COLUMN IF NOT EXISTS exam_started_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exam_ended_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS exam_duration_seconds INTEGER;

ALTER TABLE public.quran_day_schedules
  ADD COLUMN IF NOT EXISTS distribution_status TEXT NOT NULL DEFAULT 'idle';

ALTER TABLE IF EXISTS public.app_settings REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'app_settings'
    ) AND NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'app_settings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
    END IF;
  END IF;
END $$;
