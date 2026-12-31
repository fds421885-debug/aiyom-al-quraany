-- Migration: mother-platform (data-azm / قواعد عزم) sync light copy
-- اليوم القرآني keeps a READ-ONLY light copy of mother people/assignments,
-- fed by ordered sync events (see src/lib/motherSync.ts). People are created,
-- edited and disabled only on the mother platform; nothing here is a second
-- source of truth and no local person creation/editing is added.
--
-- RLS notes:
--   * RLS is enabled on every table below and NO anon policy is created, so
--     the browser anon/publishable key cannot read national_id/phone rows.
--   * Writes are for the sync writer only (service_role, server-side; it
--     bypasses RLS). Never put a service-role key in a VITE_* variable.
--   * VITE_MOTHER_SYNC_KEY must be a low-privilege, read-only, platform-scoped
--     key for fetching mother events — it is visible in the browser bundle.
--   * Authenticated read is allowed for signed-in staff screens; tighten to a
--     role/scope check (complex/mosque) before exposing these rows in the UI.
--   * Disable is soft (status='disabled', disabled_at set): rows are retained
--     so history/grades stay linked; active lists filter status <> 'disabled'.

CREATE TABLE IF NOT EXISTS public.mother_people (
  mother_person_id TEXT PRIMARY KEY,
  full_name        TEXT,
  national_id      TEXT,
  phone            TEXT,
  birth_date       DATE,
  gender           TEXT,
  status           TEXT NOT NULL DEFAULT 'active',
  complex_id       TEXT,
  mosque_id        TEXT,
  disabled_at      TIMESTAMPTZ,
  last_event_seq   BIGINT NOT NULL DEFAULT 0,
  synced_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mother_people_status_idx
  ON public.mother_people (status);
CREATE INDEX IF NOT EXISTS mother_people_complex_mosque_idx
  ON public.mother_people (complex_id, mosque_id);
CREATE INDEX IF NOT EXISTS mother_people_national_id_idx
  ON public.mother_people (national_id);

CREATE TABLE IF NOT EXISTS public.mother_assignments (
  mother_assignment_id TEXT PRIMARY KEY,
  mother_person_id     TEXT NOT NULL REFERENCES public.mother_people (mother_person_id),
  role                 TEXT,
  complex_id           TEXT,
  mosque_id            TEXT,
  halaqa_id            TEXT,
  status               TEXT NOT NULL DEFAULT 'active',
  last_event_seq       BIGINT NOT NULL DEFAULT 0,
  synced_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS mother_assignments_person_idx
  ON public.mother_assignments (mother_person_id);
CREATE INDEX IF NOT EXISTS mother_assignments_scope_idx
  ON public.mother_assignments (complex_id, mosque_id, status);

-- Singleton cursor: highest mother event seq applied to the light copy.
-- The consumer fetches events with seq > last_applied_seq (catch-up after
-- downtime) and ignores seq <= last_applied_seq (idempotent replay).
CREATE TABLE IF NOT EXISTS public.mother_sync_state (
  id               INT PRIMARY KEY CHECK (id = 1),
  last_applied_seq BIGINT NOT NULL DEFAULT 0,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.mother_sync_state (id, last_applied_seq)
VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.mother_people      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mother_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mother_sync_state  ENABLE ROW LEVEL SECURITY;

-- Signed-in staff may read the light copy; no INSERT/UPDATE/DELETE policies
-- are created for anon/authenticated, so only service_role (sync writer) writes.
DROP POLICY IF EXISTS mother_people_authenticated_read ON public.mother_people;
CREATE POLICY mother_people_authenticated_read
  ON public.mother_people FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS mother_assignments_authenticated_read ON public.mother_assignments;
CREATE POLICY mother_assignments_authenticated_read
  ON public.mother_assignments FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS mother_sync_state_authenticated_read ON public.mother_sync_state;
CREATE POLICY mother_sync_state_authenticated_read
  ON public.mother_sync_state FOR SELECT TO authenticated USING (true);

-- =====================================================================
-- FAKE SEED — TEST DATA ONLY, DO NOT RUN AGAINST REAL DATA.
-- Kept commented out so applying this migration never inserts fake people
-- into a live database. Uncomment only in a disposable dev database.
-- =====================================================================
-- INSERT INTO public.mother_people
--   (mother_person_id, full_name, national_id, phone, birth_date, gender,
--    status, complex_id, mosque_id, last_event_seq)
-- VALUES
--   ('fake-person-1', 'طالب وهمي للاختبار', '0000000000', '0500000000',
--    '2012-01-01', 'male', 'active', 'fake-complex-1', 'fake-mosque-1', 1)
-- ON CONFLICT (mother_person_id) DO NOTHING;
--
-- INSERT INTO public.mother_assignments
--   (mother_assignment_id, mother_person_id, role, complex_id, mosque_id, status, last_event_seq)
-- VALUES
--   ('fake-assignment-1', 'fake-person-1', 'student',
--    'fake-complex-1', 'fake-mosque-1', 'active', 2)
-- ON CONFLICT (mother_assignment_id) DO NOTHING;
