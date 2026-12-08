-- Migration: Mandatory student age, plan approvals, passing percentage, Ghazawat committees & live synchronized exam sessions

alter table if exists public.platform_users
  add column if not exists age integer,
  add column if not exists plan_approval_status text default 'approved',
  add column if not exists plan_rejection_note text default '',
  add column if not exists plan_mode text default 'juz',
  add column if not exists failed_parts jsonb default '[]'::jsonb,
  add column if not exists committee_transfer_status text default 'idle';

alter table if exists public.quran_day_schedules
  add column if not exists passing_percentage integer default 50;

alter table if exists public.quran_committees
  add column if not exists supervisor_decision text,
  add column if not exists branch_mosque_ids jsonb default '[]'::jsonb,
  add column if not exists avg_exam_seconds integer default 510,
  add column if not exists tested_count integer default 0,
  add column if not exists live_session jsonb;

-- Ensure unique committee name per complex (case/whitespace trimmed enforced in app + unique index)
create unique index if not exists idx_quran_committees_unique_name_per_complex
  on public.quran_committees (complex_id, lower(trim(name)));
