-- Ensure ALL operational tables are enabled for Supabase Realtime (postgres_changes)
ALTER TABLE IF EXISTS public.evaluation_criteria REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.quran_day_archives REPLICA IDENTITY FULL;

DO $$
DECLARE
  tbl text;
  target_tables text[] := ARRAY[
    'complexes',
    'mosques',
    'halaqat',
    'quran_committees',
    'quran_day_schedules',
    'transport_buses',
    'platform_users',
    'supervisor_tasks',
    'admin_incidents',
    'evaluation_criteria',
    'student_transfers',
    'quran_day_archives'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH tbl IN ARRAY target_tables LOOP
      IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = tbl
      ) AND NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
      END IF;
    END LOOP;
  END IF;
END $$;
