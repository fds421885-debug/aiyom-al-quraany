/**
 * «إداري» (admin_staff) quick-login repair planning — pure logic.
 *
 * Verified gap: AdminAccounts shows «نسخ الرابط» on every row, but
 * ensureDirectLoginLinksForUsers only repaired/created a local
 * platform_users row for a مدير منصة. An إداري who exists only in
 * القاعدة الأساسية (synthetic `mother:<id>` row) — or whose local row
 * carries a legacy mosque-admin role / is inactive / has no token —
 * got «تعذر توليد رابط الدخول لهذا الحساب» and no link.
 *
 * This module decides, for one admin account, the local-row repair:
 * normalize a legacy admin role to admin_staff/«إداري», reactivate
 * (never a disabled/pending mother account), backfill phone and the
 * complex/mosque scope when missing, or create the minimal login row
 * when none exists. A multi-role person whose PRIMARY role is another
 * role keeps that primary role — only login capability is repaired.
 * platformService executes the plan against Supabase and returns a
 * link only after the token write is read back.
 */
import { normalizePersonName } from './motherSync.ts';

export interface AdminLoginUserLike {
  name?: string | null;
  role?: string | null;
  roleTitle?: string | null;
  roleAssignments?: Array<{ role?: string | null }> | null;
  motherStatus?: string | null;
  phone?: string | null;
  complexId?: string | null;
  mosqueId?: string | null;
  mosqueIds?: string[] | null;
  assignedComplex?: string | null;
}

export interface AdminLoginRowLike {
  role?: string | null;
  role_title?: string | null;
  phone?: string | null;
  complex_id?: string | null;
  mosque_id?: string | null;
  is_active?: boolean | null;
}

const ADMIN_ROLE_VALUES = new Set([
  'admin_staff',
  'admin',
  'administrator',
  'mosque_admin',
  'mosque_manager',
  'إداري',
  'إداري مسجد',
]);

export function isAdminStaffRole(
  role?: string | null,
  roleTitle?: string | null,
): boolean {
  const r = String(role ?? '').trim();
  if (ADMIN_ROLE_VALUES.has(r) || ADMIN_ROLE_VALUES.has(r.toLowerCase())) return true;
  const title = String(roleTitle ?? '').trim();
  return title === 'إداري' || title === 'إداري مسجد';
}

/** True when the account holds «إداري» as primary or an additional role. */
export function userIsAdminStaff(user: AdminLoginUserLike): boolean {
  return (
    isAdminStaffRole(user.role, user.roleTitle) ||
    (user.roleAssignments ?? []).some((a) => isAdminStaffRole(a.role))
  );
}

/**
 * A pending (بانتظار الاعتماد) or disabled mother admin gets NO quick
 * link: approval/activation in القاعدة الأساسية comes first, and a
 * disabled account is never resurrected locally.
 */
export function adminQuickLoginBlocked(user: AdminLoginUserLike): boolean {
  return user.motherStatus === 'pending' || user.motherStatus === 'disabled';
}

export interface LocalScopeOption {
  id: string;
  name: string;
  complexId?: string | null;
}

export interface ResolvedAdminScope {
  complexId: string | null;
  mosqueIds: string[];
}

/**
 * Resolve the admin's scope to LOCAL complex/mosque ids: an id that
 * exists locally wins; otherwise a unique name match (complex by
 * assignedComplex name, mosque by the mother mosque name) — mother ids
 * are never written into local FK columns blind.
 */
export function resolveAdminLocalScope(
  user: AdminLoginUserLike,
  complexes: LocalScopeOption[],
  mosques: LocalScopeOption[],
  motherMosqueName?: string | null,
): ResolvedAdminScope {
  let complexId: string | null = null;
  if (user.complexId && complexes.some((c) => c.id === user.complexId)) {
    complexId = user.complexId;
  } else if (user.assignedComplex) {
    const matches = complexes.filter(
      (c) => normalizePersonName(c.name) === normalizePersonName(user.assignedComplex),
    );
    if (matches.length === 1) complexId = matches[0].id;
  }
  const wantedMosqueIds = [
    ...new Set([user.mosqueId, ...(user.mosqueIds ?? [])].filter(Boolean) as string[]),
  ];
  let mosqueIds = wantedMosqueIds.filter((id) => mosques.some((m) => m.id === id));
  if (!mosqueIds.length && motherMosqueName) {
    const matches = mosques.filter(
      (m) =>
        normalizePersonName(m.name) === normalizePersonName(motherMosqueName) &&
        (!complexId || !m.complexId || m.complexId === complexId),
    );
    if (matches.length === 1) mosqueIds = [matches[0].id];
  }
  if (!complexId && mosqueIds.length) {
    complexId = mosques.find((m) => m.id === mosqueIds[0])?.complexId ?? null;
  }
  return { complexId, mosqueIds };
}

/**
 * Patch for an existing local row (token is added by the caller).
 * Only missing fields are backfilled; a primary role that is not an
 * admin variant (multi-role teacher+admin…) is left exactly as is.
 */
export function adminLoginRepairPatch(
  user: AdminLoginUserLike,
  row: AdminLoginRowLike,
  scope: ResolvedAdminScope,
  phone: string,
): Record<string, unknown> {
  const patch: Record<string, unknown> = { is_active: true };
  if (isAdminStaffRole(row.role, row.role_title) || !String(row.role ?? '').trim()) {
    // Canonical «إداري» — a legacy mosque-admin value is the same role.
    if (String(row.role ?? '') !== 'admin_staff') patch.role = 'admin_staff';
    if (String(row.role_title ?? '') !== 'إداري') patch.role_title = 'إداري';
  }
  if (!row.phone && phone) patch.phone = phone;
  if (!row.complex_id && scope.complexId) patch.complex_id = scope.complexId;
  if (!row.mosque_id && scope.mosqueIds.length) {
    patch.mosque_id = scope.mosqueIds[0];
    patch.mosque_ids = scope.mosqueIds;
  }
  return patch;
}

/** Minimal login row for a mother-only admin (no local row yet). */
export function adminLoginInsertPayload(
  user: AdminLoginUserLike,
  loginId: string,
  phone: string,
  scope: ResolvedAdminScope,
  token: string,
): Record<string, unknown> {
  return {
    name: String(user.name ?? '').trim(),
    national_id: loginId,
    phone,
    role: 'admin_staff',
    role_title: 'إداري',
    complex_id: scope.complexId,
    mosque_id: scope.mosqueIds[0] ?? null,
    mosque_ids: scope.mosqueIds,
    assigned_complex: user.assignedComplex ?? null,
    halqa_name: null,
    attendance_status: 'غائب',
    arrival_method: 'لم يحضر بعد',
    recitation_status: 'لم يبدأ',
    has_tested: false,
    exam_questions: [],
    direct_token: token,
    is_trial: false,
    is_active: true,
  };
}
