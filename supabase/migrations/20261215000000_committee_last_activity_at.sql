-- Ensure quran_committees.last_activity_at exists for accurate 2-minute idle detection
ALTER TABLE public.quran_committees
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE public.quran_committees
SET last_activity_at = COALESCE(last_activity_at, created_at, now())
WHERE last_activity_at IS NULL;
