-- Enable Supabase Realtime (postgres_changes) for live event-driven updates without polling
-- Safe & idempotent: checks pg_publication_tables before adding each table

ALTER TABLE IF EXISTS public.supervisor_tasks REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.admin_incidents REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.transport_buses REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.platform_users REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.mosques REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.halaqat REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.quran_committees REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.quran_day_schedules REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.complexes REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.student_transfers REPLICA IDENTITY FULL;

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
    'student_transfers'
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
