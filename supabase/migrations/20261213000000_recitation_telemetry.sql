-- Migration: Smart forward-only Mushaf page counting & per-student recitation pace telemetry

ALTER TABLE public.platform_users
  ADD COLUMN IF NOT EXISTS recitation_telemetry JSONB;
