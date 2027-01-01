import {
  HalqaRecord,
  MosqueRecord,
  normalizeComplexManagerRole,
  normalizeLegacyAdminRole,
  normalizePlatformManagerRole,
  ROLE_TO_LABEL,
  UserProfile,
  UserRole,
  UserRoleAssignment,
} from '../types';

export const MULTI_MOSQUE_ROLES = new Set<string>([
  'teacher',
  'edu_coordinator',
  'coordinator',
  'admin_staff',
]);

export const COMPLEX_WIDE_ROLES = new Set<UserRole>([
  'complex_manager',
  'edu_supervisor',
  'admin_supervisor',
  'supervisor',
]);

export const SWITCHABLE_ROLE_ORDER: readonly UserRole[] = [
  'complex_manager',
  'admin_supervisor',
  'edu_supervisor',
  'supervisor',
  'edu_coordinator',
  'coordinator',
  'admin_staff',
  'teacher',
];

export function isMultiMosqueRole(role?: string | null): boolean {
  return Boolean(role && MULTI_MOSQUE_ROLES.has(normalizeLegacyAdminRole(role)));
}

export function isComplexWideRole(role?: UserRole | null): boolean {
  return Boolean(role && COMPLEX_WIDE_ROLES.has(role));
}

export function normalizeMosqueIds(
  primaryMosqueId?: string | null,
  mosqueIds?: Array<string | null | undefined> | null
): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];

  if (Array.isArray(mosqueIds)) {
    for (const raw of mosqueIds) {
      const id = typeof raw === 'string' ? raw.trim() : '';
      if (id && !seen.has(id)) {
        seen.add(id);
        ordered.push(id);
      }
    }
  }

  const primary = typeof primaryMosqueId === 'string' ? primaryMosqueId.trim() : '';
  if (primary && !seen.has(primary)) {
    seen.add(primary);
    if (ordered.length === 0) {
      ordered.push(primary);
    } else {
      ordered.unshift(primary);
    }
  }

  return ordered;
}

export function normalizeRoleAssignments(
  assignments?: Array<Partial<UserRoleAssignment> | null | undefined> | null
): UserRoleAssignment[] {
  if (!Array.isArray(assignments)) return [];
  const seen = new Set<string>();
  const result: UserRoleAssignment[] = [];

  const hasSupervisor = assignments.some(
    (item) =>
      item?.role === 'edu_supervisor' ||
      item?.role === 'admin_supervisor' ||
      item?.role === 'supervisor'
  );
  for (const item of assignments) {
    if (!item || !item.role) continue;
    // Judges are teachers/supervisors, not a separate role: a legacy
    // judge assignment displays as teacher, or is dropped when a
    // supervisor assignment already says who the person is.
    if ((item.role as string) === 'judge' && hasSupervisor) continue;
    // Legacy mosque-admin assignment = «إداري» (admin_staff), same role.
    const role = normalizeLegacyAdminRole(
      ((item.role as string) === 'judge' ? 'teacher' : item.role) as UserRole,
    );
    const mosqueId = typeof item.mosqueId === 'string' && item.mosqueId.trim() ? item.mosqueId.trim() : null;
    const halqaId = typeof item.halqaId === 'string' && item.halqaId.trim() ? item.halqaId.trim() : null;
    const key = `${role}|${mosqueId || '*'}|${halqaId || '*'}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      role,
      mosqueId,
      halqaId,
      ...(item.addedAt ? { addedAt: item.addedAt } : {}),
    });
  }

  return result;
}

export function getUserRoleAssignments(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): UserRoleAssignment[] {
  if (!user) return [];
  // A legacy mosque-admin primary role displays/filters as «إداري».
  user = { ...user, role: normalizeLegacyAdminRole(user.role) };
  const collected: UserRoleAssignment[] = [];

  // Primary role assignment(s)
  if (isComplexWideRole(user.role)) {
    collected.push({ role: user.role, mosqueId: null, halqaId: null });
  } else if (user.role === 'teacher') {
    const baseMids = normalizeMosqueIds(user.mosqueId, user.mosqueIds);
    const linkedHalaqat = Array.isArray(halaqat)
      ? halaqat.filter((h) => h.teacherId === user.id || (user.halqaId && h.id === user.halqaId))
      : [];
    const coveredMosques = new Set<string>();
    for (const h of linkedHalaqat) {
      if (!h.mosqueId) continue;
      coveredMosques.add(h.mosqueId);
      collected.push({ role: 'teacher', mosqueId: h.mosqueId, halqaId: h.id });
    }
    for (const mid of baseMids) {
      if (!coveredMosques.has(mid)) {
        collected.push({
          role: 'teacher',
          mosqueId: mid,
          halqaId: mid === user.mosqueId ? user.halqaId || null : null,
        });
      }
    }
    if (baseMids.length === 0 && linkedHalaqat.length === 0) {
      collected.push({ role: 'teacher', mosqueId: null, halqaId: user.halqaId || null });
    }
  } else if (isMultiMosqueRole(user.role)) {
    const baseMids = normalizeMosqueIds(user.mosqueId, user.mosqueIds);
    if (baseMids.length === 0) {
      collected.push({ role: user.role, mosqueId: null, halqaId: null });
    } else {
      for (const mid of baseMids) {
        collected.push({ role: user.role, mosqueId: mid, halqaId: null });
      }
    }
  } else {
    collected.push({
      role: user.role,
      mosqueId: user.mosqueId || null,
      halqaId: user.halqaId || null,
    });
  }

  // Additional role assignments stored for this single account
  if (Array.isArray(user.roleAssignments)) {
    for (const extra of user.roleAssignments) {
      if (!extra || !extra.role) continue;
      collected.push({
        role: extra.role,
        mosqueId: isComplexWideRole(extra.role) ? null : extra.mosqueId || null,
        halqaId: extra.role === 'teacher' ? extra.halqaId || null : null,
        addedAt: extra.addedAt,
      });
    }
  }

  // Also include any halaqat where teacherId === user.id even when user's primary role is supervisory
  if (user.role !== 'teacher' && Array.isArray(halaqat)) {
    for (const h of halaqat) {
      if (h.teacherId === user.id && h.mosqueId) {
        collected.push({ role: 'teacher', mosqueId: h.mosqueId, halqaId: h.id });
      }
    }
  }

  return normalizeRoleAssignments(collected);
}

export function getUserEffectiveRoles(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): UserRole[] {
  if (!user) return [];
  const assignments = getUserRoleAssignments(user, halaqat);
  const roleSet = new Set<UserRole>(assignments.map((a) => a.role));
  roleSet.add(normalizeLegacyAdminRole(user.role));

  const ordered: UserRole[] = [];
  for (const r of SWITCHABLE_ROLE_ORDER) {
    if (roleSet.has(r)) ordered.push(r);
  }
  for (const r of roleSet) {
    if (!ordered.includes(r)) ordered.push(r);
  }
  return ordered;
}

export function userHasRole(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  role?: UserRole | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): boolean {
  if (!user || !role) return false;
  const wanted = normalizePersonRole(role);
  if (!wanted) return false;
  if (normalizePersonRole(user.role) === wanted) return true;
  if (Array.isArray(user.roleAssignments) && user.roleAssignments.some((a) => normalizePersonRole(a.role) === wanted)) {
    return true;
  }
  if (
    role === 'teacher' &&
    Array.isArray(halaqat) &&
    halaqat.some((h) => h.teacherId === user.id)
  ) {
    return true;
  }
  return false;
}

export function getUserMosqueIdsForRole(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  role?: UserRole | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): string[] {
  if (!user || !role) return [];
  if (isComplexWideRole(role)) return [];

  const assignments = getUserRoleAssignments(user, halaqat);
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const a of assignments) {
    if (a.role === role && a.mosqueId && !seen.has(a.mosqueId)) {
      seen.add(a.mosqueId);
      ids.push(a.mosqueId);
    }
  }

  return ids;
}

export function getUserMosqueIds(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): string[] {
  if (!user) return [];
  const base = normalizeMosqueIds(user.mosqueId, user.mosqueIds);
  const seen = new Set<string>(base);

  if (Array.isArray(user.roleAssignments)) {
    for (const a of user.roleAssignments) {
      if (a?.mosqueId && !seen.has(a.mosqueId)) {
        seen.add(a.mosqueId);
        base.push(a.mosqueId);
      }
    }
  }

  if (Array.isArray(halaqat) && halaqat.length > 0) {
    for (const h of halaqat) {
      if (!h.mosqueId) continue;
      if (h.teacherId === user.id || (user.role === 'teacher' && user.halqaId && h.id === user.halqaId)) {
        if (!seen.has(h.mosqueId)) {
          seen.add(h.mosqueId);
          base.push(h.mosqueId);
        }
      }
    }
  }

  return base;
}

export function userBelongsToMosque(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  mosqueId?: string | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): boolean {
  if (!user || !mosqueId) return false;
  return getUserMosqueIds(user, halaqat).includes(mosqueId);
}

export function userBelongsToMosqueInRole(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  mosqueId?: string | null,
  role?: UserRole | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): boolean {
  if (!user || !role) return false;
  if (!userHasRole(user, role, halaqat)) return false;
  if (isComplexWideRole(role)) return true;
  if (!mosqueId) return false;
  return getUserMosqueIdsForRole(user, role, halaqat).includes(mosqueId);
}

export function resolveUserMosques(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  mosques?: MosqueRecord[],
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): MosqueRecord[] {
  if (!user || !Array.isArray(mosques) || mosques.length === 0) return [];
  const ids = getUserMosqueIds(user, halaqat);
  if (ids.length === 0) return [];
  const byId = new Map(mosques.map((m) => [m.id, m] as const));
  const result: MosqueRecord[] = [];
  for (const id of ids) {
    const m = byId.get(id);
    if (m) result.push(m);
  }
  return result;
}

export function resolveUserMosquesForRole(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  role?: UserRole | null,
  mosques?: MosqueRecord[],
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): MosqueRecord[] {
  if (!user || !role || !Array.isArray(mosques) || mosques.length === 0) return [];
  const ids = getUserMosqueIdsForRole(user, role, halaqat);
  if (ids.length === 0) return [];
  const byId = new Map(mosques.map((m) => [m.id, m] as const));
  const result: MosqueRecord[] = [];
  for (const id of ids) {
    const m = byId.get(id);
    if (m) result.push(m);
  }
  return result;
}

export function formatUserMosquesLabel(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  mosqueMap?: Map<string, Pick<MosqueRecord, 'name'>> | Record<string, Pick<MosqueRecord, 'name'>>,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
  fallback = 'غير محدد'
): string {
  const ids = getUserMosqueIds(user, halaqat);
  if (ids.length === 0) return fallback;

  const names: string[] = [];
  for (const id of ids) {
    const mosque =
      mosqueMap instanceof Map
        ? mosqueMap.get(id)
        : mosqueMap
        ? mosqueMap[id]
        : undefined;
    if (mosque?.name) {
      names.push(mosque.name);
    }
  }
  return names.length > 0 ? names.join('، ') : fallback;
}

export function formatUserRolesLabel(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'> | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): string {
  if (!user) return '';
  const roles = getUserEffectiveRoles(user, halaqat);
  return roles.map((r) => ROLE_TO_LABEL[r] || r).join(' • ');
}


/* ------------------------------------------------------------------ */
/* Multi-role people in role lists/sections/filters                   */
/*                                                                    */
/* One person may hold several roles (e.g. معلم + إداري). He appears   */
/* in EACH role's list/section/filter, once per list (deduped by      */
/* person), with his OTHER roles noted under his name:                */
/* «وأيضًا: معلم، منسق تعليمي» — the current list's role excluded.     */
/* Counts/badges use the same helpers so they match the lists, and    */
/* bulk selection stays one entry per person.                         */
/* ------------------------------------------------------------------ */

/** Display order for a person's roles (note text, role badges). */
export const PERSON_ROLE_ORDER: readonly UserRole[] = [
  'system_admin',
  'complex_manager',
  'edu_supervisor',
  'admin_supervisor',
  'supervisor',
  'edu_coordinator',
  'coordinator',
  'admin_staff',
  'financial_officer',
  'equipment_officer',
  'media_officer',
  'teacher',
  'student',
  'parent',
  'display',
];

/**
 * Canonical display role for any stored/synced spelling: legacy
 * mosque-admin = «إداري», platform/complex manager variants collapse,
 * a legacy judge is a teacher (المحكّمون معلمون/مشرفون, no own role).
 * Unknown values return null so they never render as a role.
 */
export function normalizePersonRole(role?: string | null): UserRole | null {
  const raw = String(role ?? '').trim();
  if (!raw) return null;
  if (raw === 'judge' || raw === 'محكّم' || raw === 'محكم') return 'teacher';
  const normalized = normalizeComplexManagerRole(
    normalizePlatformManagerRole(normalizeLegacyAdminRole(raw as UserRole)),
  ) as string;
  return normalized in ROLE_TO_LABEL ? (normalized as UserRole) : null;
}

export type PersonRoleCarrier = Pick<
  UserProfile,
  'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId' | 'roleAssignments'
> & { motherPersonId?: string | null };

/** Every role this person holds, deduped, in display order. */
export function getPersonRoles(
  user?: PersonRoleCarrier | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
): UserRole[] {
  if (!user) return [];
  const found = new Set<UserRole>();
  const primary = normalizePersonRole(user.role);
  if (primary) found.add(primary);
  for (const a of user.roleAssignments ?? []) {
    const r = normalizePersonRole(a?.role);
    if (r) found.add(r);
  }
  // Teaching a halqa is the teacher role even when the primary role
  // is supervisory/admin and no assignment row was stored.
  if (
    Array.isArray(halaqat) &&
    halaqat.some((h) => h.teacherId && h.teacherId === user.id)
  ) {
    found.add('teacher');
  }
  return PERSON_ROLE_ORDER.filter((r) => found.has(r));
}

export function personHasAnyRole(
  user: PersonRoleCarrier | null | undefined,
  roles: UserRole | readonly UserRole[],
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
): boolean {
  const wanted = new Set(
    (Array.isArray(roles) ? roles : [roles])
      .map((r) => normalizePersonRole(r))
      .filter((r): r is UserRole => Boolean(r)),
  );
  if (wanted.size === 0) return false;
  return getPersonRoles(user, halaqat).some((r) => wanted.has(r));
}

/**
 * The role a list/section/filter is "about" for this person: the
 * specific filtered role when given, else his primary role when it
 * belongs to the list, else the first of his roles that does.
 */
export function currentListRole(
  user: PersonRoleCarrier,
  listRoles: readonly UserRole[],
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
): UserRole | null {
  const mine = getPersonRoles(user, halaqat);
  const primary = normalizePersonRole(user.role);
  if (primary && listRoles.includes(primary)) return primary;
  return mine.find((r) => listRoles.includes(r)) ?? primary ?? mine[0] ?? null;
}

/**
 * «وأيضًا: معلم، منسق تعليمي» — his other roles under his name in a
 * list, excluding the current list role(s). Empty for single-role.
 */
export function otherRolesNote(
  user?: PersonRoleCarrier | null,
  currentRole?: UserRole | readonly UserRole[] | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
): string {
  if (!user) return '';
  const excluded = new Set(
    (currentRole == null
      ? []
      : Array.isArray(currentRole)
        ? currentRole
        : [currentRole]
    )
      .map((r) => normalizePersonRole(r))
      .filter((r): r is UserRole => Boolean(r)),
  );
  const others = getPersonRoles(user, halaqat).filter((r) => !excluded.has(r));
  if (others.length === 0) return '';
  return `وأيضًا: ${others.map((r) => ROLE_TO_LABEL[r]).join('، ')}`;
}

/** Stable person key: mother person id when known, else local id. */
export function personKey(user: PersonRoleCarrier): string {
  return String(user.motherPersonId ?? '').trim() || String(user.id ?? '').trim();
}

/**
 * One entry per person. Duplicate rows of the same person (same
 * mother id / local id) merge: the first row wins for display and
 * gains the other rows' roles as assignments, so no role is lost
 * and bulk selection can never take the person twice.
 */
export function dedupePeopleByPerson<T extends PersonRoleCarrier>(users: readonly T[]): T[] {
  const byKey = new Map<string, T>();
  const order: T[] = [];
  for (const u of users) {
    const key = personKey(u);
    if (!key) {
      order.push(u);
      continue;
    }
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, u);
      order.push(u);
      continue;
    }
    const extraRoles = getPersonRoles(u).filter(
      (r) => !getPersonRoles(existing).includes(r),
    );
    if (extraRoles.length > 0) {
      const merged = {
        ...existing,
        roleAssignments: [
          ...(existing.roleAssignments ?? []),
          ...extraRoles.map((role) => ({ role })),
        ],
      } as T;
      byKey.set(key, merged);
      order[order.indexOf(existing)] = merged;
    }
  }
  return order;
}

/** People holding any of `roles`, once each — a role list/section. */
export function peopleInRole<T extends PersonRoleCarrier>(
  users: readonly T[],
  roles: UserRole | readonly UserRole[],
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
): T[] {
  return dedupePeopleByPerson(users).filter((u) => personHasAnyRole(u, roles, halaqat));
}

/** Count matching peopleInRole, for badges/KPI cards. */
export function countPeopleInRole<T extends PersonRoleCarrier>(
  users: readonly T[],
  roles: UserRole | readonly UserRole[],
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>,
): number {
  return peopleInRole(users, roles, halaqat).length;
}

const ACTIVE_MOSQUE_STORAGE_PREFIX = 'qd_active_mosque_';
const ACTIVE_ROLE_STORAGE_PREFIX = 'qd_active_role_';

export function getStoredActiveMosqueId(userId?: string | null): string {
  if (!userId || typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(`${ACTIVE_MOSQUE_STORAGE_PREFIX}${userId}`) || '';
  } catch {
    return '';
  }
}

export function setStoredActiveMosqueId(userId?: string | null, mosqueId?: string | null): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const key = `${ACTIVE_MOSQUE_STORAGE_PREFIX}${userId}`;
    if (mosqueId) {
      window.localStorage.setItem(key, mosqueId);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getStoredActiveRole(userId?: string | null): UserRole | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(`${ACTIVE_ROLE_STORAGE_PREFIX}${userId}`);
    // A stored legacy mosque-admin active role is the admin interface.
    return val ? normalizeLegacyAdminRole(val as UserRole) : null;
  } catch {
    return null;
  }
}

export function setStoredActiveRole(userId?: string | null, role?: UserRole | null): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    const key = `${ACTIVE_ROLE_STORAGE_PREFIX}${userId}`;
    if (role) {
      window.localStorage.setItem(key, role);
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // ignore storage quota errors
  }
}
