-- Migration: Support multi-mosque assignments for teachers, educational coordinators, and admin staff
-- Mirrors app_settings user_mosque_ids fallback into platform_users.mosque_ids JSONB

ALTER TABLE IF EXISTS public.platform_users
  ADD COLUMN IF NOT EXISTS mosque_ids JSONB NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.platform_users
SET mosque_ids = jsonb_build_array(mosque_id)
WHERE mosque_id IS NOT NULL
  AND mosque_id <> ''
  AND (mosque_ids IS NULL OR mosque_ids = '[]'::jsonb);

ALTER TABLE IF EXISTS public.app_settings REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'app_settings'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.app_settings;
    END IF;
  END IF;
END $$;
