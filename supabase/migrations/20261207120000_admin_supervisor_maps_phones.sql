-- Incremental migration: phones, Google Maps mosque coordinates, host mosque, bus tracking, supervisor tasks & incidents

ALTER TABLE public.platform_users ADD COLUMN IF NOT EXISTS phone TEXT NOT NULL DEFAULT '';

ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
ALTER TABLE public.mosques ADD COLUMN IF NOT EXISTS address TEXT NOT NULL DEFAULT '';

ALTER TABLE public.quran_day_schedules ADD COLUMN IF NOT EXISTS host_mosque_id UUID REFERENCES public.mosques(id) ON DELETE SET NULL;

ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS filling_started_at TIMESTAMPTZ;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS departed_at TIMESTAMPTZ;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS current_lat DOUBLE PRECISION;
ALTER TABLE public.transport_buses ADD COLUMN IF NOT EXISTS current_lng DOUBLE PRECISION;

CREATE TABLE IF NOT EXISTS public.supervisor_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  complex_id UUID NOT NULL REFERENCES public.complexes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  assigned_to_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'doing', 'done')) DEFAULT 'pending',
  created_by_id UUID REFERENCES public.platform_users(id) ON DELETE SET NULL,
  claimed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supervisor_tasks_complex_id ON public.supervisor_tasks(complex_id);
CREATE INDEX IF NOT EXISTS idx_supervisor_tasks_assigned_to ON public.supervisor_tasks(assigned_to_id);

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

ALTER TABLE public.supervisor_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_incidents ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'supervisor_tasks' AND policyname = 'allow_all_supervisor_tasks') THEN
    CREATE POLICY allow_all_supervisor_tasks ON public.supervisor_tasks FOR ALL USING (true) WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'admin_incidents' AND policyname = 'allow_all_admin_incidents') THEN
    CREATE POLICY allow_all_admin_incidents ON public.admin_incidents FOR ALL USING (true) WITH CHECK (true);
  END IF;
END $$;
