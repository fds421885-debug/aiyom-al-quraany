-- Migration: Quran Day Archives (historical snapshots per complex when ending/starting new Quran Day)

CREATE TABLE IF NOT EXISTS public.quran_day_archives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  host_mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL,
  host_mosque_name TEXT NOT NULL DEFAULT '',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  archived_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  snapshot JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_quran_day_archives_complex_id
  ON public.quran_day_archives(complex_id, archived_at DESC);

ALTER TABLE public.quran_day_archives ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'quran_day_archives' AND policyname = 'allow_all_quran_day_archives'
  ) THEN
    CREATE POLICY allow_all_quran_day_archives
      ON public.quran_day_archives FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

ALTER TABLE IF EXISTS public.quran_day_archives REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'quran_day_archives'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.quran_day_archives;
  END IF;
END $$;
