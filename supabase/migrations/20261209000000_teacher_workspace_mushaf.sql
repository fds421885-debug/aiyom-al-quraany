-- Migration: Teacher Workspace, Exact 604-Page Madinah Mushaf Nominations,
-- Recitation Bookmarks, Live Teacher Recitation Broadcast & Distribution Lock

-- 1. Extend platform_users with exact Surah/Ayah/Page plan range, recitation bookmark,
--    live teacher listening state, and 'excluded' nomination status support.
ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS plan_start_surah integer,
  ADD COLUMN IF NOT EXISTS plan_start_ayah integer,
  ADD COLUMN IF NOT EXISTS plan_end_surah integer,
  ADD COLUMN IF NOT EXISTS plan_end_ayah integer,
  ADD COLUMN IF NOT EXISTS plan_start_page integer,
  ADD COLUMN IF NOT EXISTS plan_end_page integer,
  ADD COLUMN IF NOT EXISTS plan_pages_count integer,
  ADD COLUMN IF NOT EXISTS recitation_stop_surah integer,
  ADD COLUMN IF NOT EXISTS recitation_stop_ayah integer,
  ADD COLUMN IF NOT EXISTS recitation_stop_page integer,
  ADD COLUMN IF NOT EXISTS active_reciting_student_id uuid,
  ADD COLUMN IF NOT EXISTS active_reciting_surah text,
  ADD COLUMN IF NOT EXISTS active_reciting_page integer;

-- Drop old check constraint on plan_approval_status if it exists so 'excluded' is allowed
DO $$
DECLARE
  con_name text;
BEGIN
  SELECT c.conname INTO con_name
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  WHERE t.relname = 'platform_users'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%plan_approval_status%'
  LIMIT 1;
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.platform_users DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE public.platform_users
  ADD CONSTRAINT platform_users_plan_approval_status_check
  CHECK (
    plan_approval_status IS NULL
    OR plan_approval_status IN ('pending', 'approved', 'rejected', 'excluded')
  );

-- 2. Extend quran_day_schedules with distribution_confirmed toggle
--    (Admin Staff clicks "تم التوزيع" to unlock the Teacher's "قراءة" tab).
ALTER TABLE public.quran_day_schedules
  ADD COLUMN IF NOT EXISTS distribution_confirmed boolean DEFAULT false;

-- 3. Helpful index for live recitation monitoring & companion escort queries
CREATE INDEX IF NOT EXISTS idx_platform_users_companion_user
  ON public.platform_users (companion_user_id)
  WHERE companion_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_platform_users_temp_teacher
  ON public.platform_users (temporary_teacher_id)
  WHERE temporary_teacher_id IS NOT NULL;
