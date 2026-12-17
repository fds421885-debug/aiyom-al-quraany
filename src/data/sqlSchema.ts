export const LATEST_SQL_SCHEMA = `-- ============================================================================
-- منصة اليوم القرآني — المخطط المحدث لقاعدة البيانات (Supabase PostgreSQL)
-- آخر تحديث: واجهة المعلم والمصحف (604 صفحات)، الترشيحات ومواضع الوقوف، البث المباشر، قفل التوزيع، واجهة المنسق التعليمي واللجان المتزامنة والعمر الإلزامي
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. إعدادات المنصة العامة
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  description TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. المجمعات القرآنية
CREATE TABLE IF NOT EXISTS public.complexes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL,
  manager_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. المساجد التابعة للمجمعات (مع إحداثيات خرائط Google)
CREATE TABLE IF NOT EXISTS public.mosques (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  location TEXT NOT NULL,
  mosque_type TEXT NOT NULL CHECK (mosque_type IN ('مسجد رئيسي', 'تابع للمسجد الرئيسي')) DEFAULT 'تابع للمسجد الرئيسي',
  branch_name TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  address TEXT NOT NULL DEFAULT '',
  attendance_finalized BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_mosques_complex_id ON public.mosques(complex_id);

-- 4. مواعيد اليوم القرآني لكل مجمع (مع المسجد المستضيف)
CREATE TABLE IF NOT EXISTS public.quran_day_schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID UNIQUE NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  host_mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL,
  passing_percentage INTEGER NOT NULL DEFAULT 50,
  distribution_confirmed BOOLEAN NOT NULL DEFAULT false,
  distribution_status TEXT NOT NULL DEFAULT 'idle',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. الحلقات الأساسية التابعة للمساجد (خارج اليوم القرآني)
CREATE TABLE IF NOT EXISTS public.halaqat (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  mosque_id UUID NOT NULL REFERENCES public.mosques(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  teacher_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_halaqat_complex_id ON public.halaqat(complex_id);
CREATE INDEX IF NOT EXISTS idx_halaqat_mosque_id ON public.halaqat(mosque_id);

-- 6. لجان ومجموعات اليوم القرآني (داخل اليوم القرآني)
CREATE TABLE IF NOT EXISTS public.quran_committees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  sheikh_names TEXT NOT NULL DEFAULT '',
  member_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  branch_mosque_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  lead_teacher_id UUID,
  currently_reciting_student_id UUID,
  current_asker_name TEXT NOT NULL DEFAULT '',
  current_question TEXT NOT NULL DEFAULT '',
  current_live_notes TEXT NOT NULL DEFAULT '',
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  supervisor_decision TEXT,
  avg_exam_seconds INTEGER NOT NULL DEFAULT 510,
  tested_count INTEGER NOT NULL DEFAULT 0,
  live_session JSONB,
  status TEXT NOT NULL CHECK (status IN ('نشطة', 'تسميع جارٍ', 'متوقفة')) DEFAULT 'نشطة',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quran_committees_complex_id ON public.quran_committees(complex_id);

-- 7. باصات النقل الخاصة بالمساجد والمجمع (مع حالة التعبئة والانطلاق ورابط السائق)
CREATE TABLE IF NOT EXISTS public.transport_buses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  driver_name TEXT NOT NULL DEFAULT '',
  driver_national_id TEXT NOT NULL DEFAULT '',
  driver_phone TEXT NOT NULL DEFAULT '',
  trip_direction TEXT NOT NULL CHECK (trip_direction IN ('go', 'return')) DEFAULT 'go',
  is_accompanied BOOLEAN NOT NULL DEFAULT true,
  boarding_stage TEXT NOT NULL CHECK (boarding_stage IN ('idle', 'boarding', 'ready')) DEFAULT 'idle',
  driver_token TEXT UNIQUE,
  driver_link_expires_at TIMESTAMPTZ,
  status TEXT NOT NULL CHECK (status IN ('وصل للمقر', 'في الطريق', 'توّه يعبّي', 'معطل')) DEFAULT 'في الطريق',
  passenger_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  status_updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  filling_started_at TIMESTAMPTZ,
  departed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transport_buses_complex_id ON public.transport_buses(complex_id);
CREATE INDEX IF NOT EXISTS idx_transport_buses_driver_token ON public.transport_buses(driver_token);

-- 8. مستخدمو وحسابات المنصة (كافة الأدوار والصلاحيات)
CREATE TABLE IF NOT EXISTS public.platform_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  national_id CHAR(10) UNIQUE NOT NULL CHECK (national_id ~ '^\\d{10}$'),
  name TEXT NOT NULL,
  age INTEGER,
  phone TEXT NOT NULL DEFAULT '',
  parent_phone TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  role_title TEXT NOT NULL,
  assigned_complex TEXT,
  assigned_committee TEXT,
  complex_id UUID REFERENCES public.complexes(id) ON DELETE SET NULL,
  mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL,
  mosque_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  halqa_id UUID REFERENCES public.halaqat(id) ON DELETE SET NULL,
  quran_committee_id UUID REFERENCES public.quran_committees(id) ON DELETE SET NULL,
  halqa_name TEXT,
  track TEXT,
  plan_mode TEXT DEFAULT 'juz',
  plan_approval_status TEXT DEFAULT 'approved',
  plan_rejection_note TEXT DEFAULT '',
  plan_start_surah INTEGER,
  plan_start_ayah INTEGER,
  plan_end_surah INTEGER,
  plan_end_ayah INTEGER,
  plan_start_page INTEGER,
  plan_end_page INTEGER,
  plan_pages_count INTEGER,
  recitation_stop_surah INTEGER,
  recitation_stop_ayah INTEGER,
  recitation_stop_page INTEGER,
  active_reciting_student_id UUID,
  active_reciting_surah TEXT,
  active_reciting_page INTEGER,
  recitation_telemetry JSONB,
  failed_parts JSONB DEFAULT '[]'::jsonb,
  committee_transfer_status TEXT DEFAULT 'idle',
  parent_national_id TEXT,
  children_names TEXT,
  trip_approved BOOLEAN NOT NULL DEFAULT true,
  transport_assignment TEXT NOT NULL DEFAULT 'unassigned',
  companion_user_id UUID,
  companion_name TEXT NOT NULL DEFAULT '',
  companion_phone TEXT NOT NULL DEFAULT '',
  trip_status TEXT NOT NULL DEFAULT 'بانتظار الانطلاق',
  delivery_verified_at TIMESTAMPTZ,
  returned_at TIMESTAMPTZ,
  returned_with TEXT NOT NULL DEFAULT '',
  return_recorded_by TEXT NOT NULL DEFAULT '',
  temporary_halqa_name TEXT,
  temporary_teacher_id UUID,
  late_delivered BOOLEAN NOT NULL DEFAULT false,
  attendance_status TEXT NOT NULL DEFAULT 'غائب' CHECK (attendance_status IN ('حاضر', 'متأخر', 'غائب')),
  arrival_method TEXT DEFAULT 'لم يحضر بعد',
  recitation_status TEXT DEFAULT 'لم يبدأ' CHECK (recitation_status IN ('لم يبدأ', 'قيد التسميع', 'سمّع كاملاً')),
  has_tested BOOLEAN NOT NULL DEFAULT false,
  exam_score NUMERIC(5,2),
  outside_exam_score NUMERIC(5,2),
  exam_questions JSONB DEFAULT '[]'::jsonb,
  exam_mistakes JSONB DEFAULT '[]'::jsonb,
  exam_evaluations JSONB NOT NULL DEFAULT '[]'::jsonb,
  exam_overall_note TEXT NOT NULL DEFAULT '',
  direct_token TEXT UNIQUE,
  is_online BOOLEAN NOT NULL DEFAULT false,
  last_seen_at TIMESTAMPTZ,
  is_trial BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9. مهام المشرف الإداري والإداريين
CREATE TABLE IF NOT EXISTS public.supervisor_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  task_type TEXT NOT NULL DEFAULT 'general',
  target_halqa_name TEXT,
  target_student_id UUID,
  assigned_to_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'doing', 'done')) DEFAULT 'pending',
  created_by_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  claimed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  duration_minutes INTEGER,
  due_at TIMESTAMPTZ,
  failed_attempts JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supervisor_tasks_complex_id ON public.supervisor_tasks(complex_id);
CREATE INDEX IF NOT EXISTS idx_supervisor_tasks_assigned_to ON public.supervisor_tasks(assigned_to_id);

-- 10. بلاغات وحلول المشرف الإداري
CREATE TABLE IF NOT EXISTS public.admin_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('bus_fill', 'route_delay', 'unclaimed_task', 'field_issues')) DEFAULT 'field_issues',
  severity_label TEXT NOT NULL DEFAULT 'متابعة',
  title TEXT NOT NULL,
  sub_label TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  contact_phone TEXT NOT NULL DEFAULT '',
  source_key TEXT,
  solved BOOLEAN NOT NULL DEFAULT false,
  assigned_admin_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  resolution_note TEXT NOT NULL DEFAULT '',
  solved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_incidents_complex_id ON public.admin_incidents(complex_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_incidents_complex_source_key
  ON public.admin_incidents(complex_id, source_key)
  WHERE source_key IS NOT NULL;

-- 11. معايير التقييم للمشرف التعليمي واللجان (أرقام / نجوم)
CREATE TABLE IF NOT EXISTS public.evaluation_criteria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('numbers', 'stars')) DEFAULT 'numbers',
  max_value INTEGER NOT NULL DEFAULT 10,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_evaluation_criteria_complex_id ON public.evaluation_criteria(complex_id);

-- 12. طلبات نقل الطلاب المباشرة في اليوم القرآني (مع تتبع التأخر +3 دقائق)
CREATE TABLE IF NOT EXISTS public.student_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  student_id UUID NOT NULL REFERENCES public.platform_users(id) ON DELETE CASCADE,
  from_halqa_id UUID REFERENCES public.halaqat(id) ON DELETE SET NULL,
  to_halqa_id UUID REFERENCES public.halaqat(id) ON DELETE SET NULL,
  admin_staff_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  teacher_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  task_id UUID REFERENCES public.supervisor_tasks(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('transferring', 'completed')) DEFAULT 'transferring',
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_student_transfers_complex_id ON public.student_transfers(complex_id);
CREATE INDEX IF NOT EXISTS idx_student_transfers_task_id ON public.student_transfers(task_id);

-- التحديثات الآمنة للجداول القائمة
ALTER TABLE public.complexes ADD COLUMN IF NOT EXISTS manager_id UUID;

ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';
ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS attendance_finalized BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.quran_day_schedules ADD COLUMN IF NOT EXISTS host_mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL;
ALTER TABLE public.quran_day_schedules ADD COLUMN IF NOT EXISTS passing_percentage INTEGER DEFAULT 50;
ALTER TABLE public.quran_day_schedules ADD COLUMN IF NOT EXISTS distribution_confirmed BOOLEAN DEFAULT false;
ALTER TABLE public.quran_day_schedules ADD COLUMN IF NOT EXISTS distribution_status TEXT NOT NULL DEFAULT 'idle';

ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS driver_national_id TEXT NOT NULL DEFAULT '';
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS driver_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS trip_direction TEXT NOT NULL DEFAULT 'go';
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS is_accompanied BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS boarding_stage TEXT NOT NULL DEFAULT 'idle';
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS driver_token TEXT;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS driver_link_expires_at TIMESTAMPTZ;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS filling_started_at TIMESTAMPTZ;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS departed_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS idx_transport_buses_driver_token_uniq ON public.transport_buses(driver_token) WHERE driver_token IS NOT NULL;

ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS member_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS branch_mosque_ids JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS current_asker_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS current_question TEXT NOT NULL DEFAULT '';
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS current_live_notes TEXT NOT NULL DEFAULT '';
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS supervisor_decision TEXT;
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS avg_exam_seconds INTEGER DEFAULT 510;
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS tested_count INTEGER DEFAULT 0;
ALTER TABLE public.quran_committees ADD COLUMN IF NOT EXISTS live_session JSONB;

CREATE UNIQUE INDEX IF NOT EXISTS idx_quran_committees_unique_name_per_complex
  ON public.quran_committees (complex_id, lower(trim(name)));

ALTER TABLE public.supervisor_tasks ADD COLUMN IF NOT EXISTS task_type TEXT NOT NULL DEFAULT 'general';
ALTER TABLE public.supervisor_tasks ADD COLUMN IF NOT EXISTS target_halqa_name TEXT;
ALTER TABLE public.supervisor_tasks ADD COLUMN IF NOT EXISTS target_student_id UUID;
ALTER TABLE public.supervisor_tasks ADD COLUMN IF NOT EXISTS duration_minutes INTEGER;
ALTER TABLE public.supervisor_tasks ADD COLUMN IF NOT EXISTS due_at TIMESTAMPTZ;
ALTER TABLE public.supervisor_tasks ADD COLUMN IF NOT EXISTS failed_attempts JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS parent_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS complex_id UUID REFERENCES public.complexes(id) ON DELETE SET NULL;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS mosque_ids JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS halqa_id UUID REFERENCES public.halaqat(id) ON DELETE SET NULL;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS quran_committee_id UUID REFERENCES public.quran_committees(id) ON DELETE SET NULL;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS halqa_name TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS track TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS parent_national_id TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS children_names TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS trip_approved BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS transport_assignment TEXT NOT NULL DEFAULT 'unassigned';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS companion_user_id UUID;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS companion_name TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS companion_phone TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS trip_status TEXT NOT NULL DEFAULT 'بانتظار الانطلاق';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS delivery_verified_at TIMESTAMPTZ;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS returned_with TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS return_recorded_by TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS temporary_halqa_name TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS temporary_teacher_id UUID;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS late_delivered BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS attendance_status TEXT NOT NULL DEFAULT 'غائب';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS arrival_method TEXT DEFAULT 'لم يحضر بعد';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_status TEXT DEFAULT 'لم يبدأ';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS has_tested BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_score NUMERIC(5,2);
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS outside_exam_score NUMERIC(5,2);
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_questions JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_mistakes JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_evaluations JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_overall_note TEXT NOT NULL DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS direct_token TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS is_online BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;

ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS age INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_mode TEXT DEFAULT 'juz';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_approval_status TEXT DEFAULT 'approved';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_rejection_note TEXT DEFAULT '';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_start_surah INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_start_ayah INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_end_surah INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_end_ayah INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_start_page INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_end_page INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS plan_pages_count INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_stop_surah INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_stop_ayah INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_stop_page INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS active_reciting_student_id UUID;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS active_reciting_surah TEXT;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS active_reciting_page INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_telemetry JSONB;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS failed_parts JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS committee_transfer_status TEXT DEFAULT 'idle';
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_started_at TIMESTAMPTZ;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_ended_at TIMESTAMPTZ;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS recitation_duration_seconds INTEGER;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_started_at TIMESTAMPTZ;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_ended_at TIMESTAMPTZ;
ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS exam_duration_seconds INTEGER;

ALTER TABLE public.platform_users DROP CONSTRAINT IF EXISTS platform_users_plan_approval_status_check;
ALTER TABLE public.platform_users ADD CONSTRAINT platform_users_plan_approval_status_check CHECK (
  plan_approval_status IS NULL OR plan_approval_status IN ('pending', 'approved', 'rejected', 'excluded')
);

ALTER TABLE public.platform_users DROP CONSTRAINT IF EXISTS platform_users_attendance_status_check;
ALTER TABLE public.platform_users ADD CONSTRAINT platform_users_attendance_status_check CHECK (
  attendance_status IN ('حاضر', 'متأخر', 'غائب')
);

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

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'complexes_manager_id_fkey'
  ) THEN
    ALTER TABLE public.complexes
      ADD CONSTRAINT complexes_manager_id_fkey
      FOREIGN KEY (manager_id) REFERENCES public.platform_users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'halaqat_teacher_id_fkey'
  ) THEN
    ALTER TABLE public.halaqat
      ADD CONSTRAINT halaqat_teacher_id_fkey
      FOREIGN KEY (teacher_id) REFERENCES public.platform_users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'quran_committees_lead_teacher_id_fkey'
  ) THEN
    ALTER TABLE public.quran_committees
      ADD CONSTRAINT quran_committees_lead_teacher_id_fkey
      FOREIGN KEY (lead_teacher_id) REFERENCES public.platform_users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'quran_committees_current_student_fkey'
  ) THEN
    ALTER TABLE public.quran_committees
      ADD CONSTRAINT quran_committees_current_student_fkey
      FOREIGN KEY (currently_reciting_student_id) REFERENCES public.platform_users(id) ON DELETE SET NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'platform_users_direct_token_key'
  ) THEN
    ALTER TABLE public.platform_users
      ADD CONSTRAINT platform_users_direct_token_key UNIQUE (direct_token);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_platform_users_national_id ON public.platform_users(national_id);
CREATE INDEX IF NOT EXISTS idx_platform_users_role ON public.platform_users(role);
CREATE INDEX IF NOT EXISTS idx_platform_users_complex_id ON public.platform_users(complex_id);
CREATE INDEX IF NOT EXISTS idx_platform_users_mosque_id ON public.platform_users(mosque_id);
CREATE INDEX IF NOT EXISTS idx_platform_users_halqa_id ON public.platform_users(halqa_id);
CREATE INDEX IF NOT EXISTS idx_platform_users_qcommittee_id ON public.platform_users(quran_committee_id);
CREATE INDEX IF NOT EXISTS idx_platform_users_direct_token ON public.platform_users(direct_token);
CREATE INDEX IF NOT EXISTS idx_platform_users_companion_user ON public.platform_users(companion_user_id) WHERE companion_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_platform_users_temp_teacher ON public.platform_users(temporary_teacher_id) WHERE temporary_teacher_id IS NOT NULL;

-- 11. تفعيل أمان الصفوف (RLS)
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.complexes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quran_day_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mosques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.halaqat ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quran_committees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_buses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supervisor_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.evaluation_criteria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_transfers ENABLE ROW LEVEL SECURITY;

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

CREATE INDEX IF NOT EXISTS idx_quran_day_archives_complex_id ON public.quran_day_archives(complex_id, archived_at DESC);
ALTER TABLE public.quran_day_archives ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'app_settings' AND policyname = 'allow_all_app_settings') THEN
    CREATE POLICY allow_all_app_settings ON public.app_settings FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'complexes' AND policyname = 'allow_all_complexes') THEN
    CREATE POLICY allow_all_complexes ON public.complexes FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'quran_day_schedules' AND policyname = 'allow_all_quran_day_schedules') THEN
    CREATE POLICY allow_all_quran_day_schedules ON public.quran_day_schedules FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'mosques' AND policyname = 'allow_all_mosques') THEN
    CREATE POLICY allow_all_mosques ON public.mosques FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'halaqat' AND policyname = 'allow_all_halaqat') THEN
    CREATE POLICY allow_all_halaqat ON public.halaqat FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'quran_committees' AND policyname = 'allow_all_quran_committees') THEN
    CREATE POLICY allow_all_quran_committees ON public.quran_committees FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'transport_buses' AND policyname = 'allow_all_transport_buses') THEN
    CREATE POLICY allow_all_transport_buses ON public.transport_buses FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'platform_users' AND policyname = 'allow_all_platform_users') THEN
    CREATE POLICY allow_all_platform_users ON public.platform_users FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'supervisor_tasks' AND policyname = 'allow_all_supervisor_tasks') THEN
    CREATE POLICY allow_all_supervisor_tasks ON public.supervisor_tasks FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'admin_incidents' AND policyname = 'allow_all_admin_incidents') THEN
    CREATE POLICY allow_all_admin_incidents ON public.admin_incidents FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'evaluation_criteria' AND policyname = 'allow_all_evaluation_criteria') THEN
    CREATE POLICY allow_all_evaluation_criteria ON public.evaluation_criteria FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'student_transfers' AND policyname = 'allow_all_student_transfers') THEN
    CREATE POLICY allow_all_student_transfers ON public.student_transfers FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'quran_day_archives' AND policyname = 'allow_all_quran_day_archives') THEN
    CREATE POLICY allow_all_quran_day_archives ON public.quran_day_archives FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;

INSERT INTO public.app_settings (key, value, description) VALUES
  ('allow_trial_auto_register', 'false', 'إلزامية التحقق من الهوية المسجلة مسبقًا')
ON CONFLICT (key) DO UPDATE SET value = 'false';

-- تفعيل التحديث اللحظي (Supabase Realtime) لجميع الجداول التشغيلية بدون استعلامات دورية مهدرة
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
ALTER TABLE IF EXISTS public.evaluation_criteria REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.quran_day_archives REPLICA IDENTITY FULL;
ALTER TABLE IF EXISTS public.app_settings REPLICA IDENTITY FULL;

DO $$
DECLARE
  tbl text;
  target_tables text[] := ARRAY[
    'app_settings',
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

-- إنشاء حساب مدير النظام الأساسي (يُنفَّذ يدوياً لمرة واحدة في Supabase SQL Editor):
-- استبدل REPLACE_WITH_ADMIN_10_DIGIT_ID برقم هوية مكوّن من 10 أرقام ثم أزل علامتي التعليق /* */
/*
INSERT INTO public.platform_users (national_id, name, role, role_title, direct_token, is_trial, is_active)
VALUES (
  'REPLACE_WITH_ADMIN_10_DIGIT_ID',
  'مدير النظام الرئيسي',
  'system_admin',
  'مدير النظام',
  encode(gen_random_bytes(16), 'hex'),
  false,
  true
)
ON CONFLICT (national_id) DO UPDATE SET
  role = 'system_admin',
  role_title = 'مدير النظام',
  is_trial = false,
  is_active = true,
  direct_token = COALESCE(public.platform_users.direct_token, encode(gen_random_bytes(16), 'hex'));
*/`;
