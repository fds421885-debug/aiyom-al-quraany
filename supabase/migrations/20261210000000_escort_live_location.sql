-- 20261210000000_escort_live_location.sql
-- Live GPS coordinates for staff escorts (teachers, coordinators, supervisors, admins)
-- so parents and admins can track their child's trip with educational staff in real time.

ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS live_lat DOUBLE PRECISION;

ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS live_lng DOUBLE PRECISION;

ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS live_location_updated_at TIMESTAMPTZ;
