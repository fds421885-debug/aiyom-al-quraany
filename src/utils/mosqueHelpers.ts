import { HalqaRecord, MosqueRecord, normalizeLegacyAdminRole, normalizeViewerRole, ROLE_TO_LABEL, UserProfile, UserRole, UserRoleAssignment } from '../types';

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
    // «عارض» assignment (viewer/display) = display, mosque-bound, NO circle.
    const role = normalizeViewerRole(normalizeLegacyAdminRole(
      ((item.role as string) === 'judge' ? 'teacher' : item.role) as UserRole,
    ));
    const mosqueId = typeof item.mosqueId === 'string' && item.mosqueId.trim() ? item.mosqueId.trim() : null;
    const halqaId = role === 'display'
      ? null
      : typeof item.halqaId === 'string' && item.halqaId.trim() ? item.halqaId.trim() : null;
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
  roleSet.add(normalizeViewerRole(normalizeLegacyAdminRole(user.role)));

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
  const wanted = normalizeViewerRole(normalizeLegacyAdminRole(role));
  if (normalizeViewerRole(normalizeLegacyAdminRole(user.role)) === wanted) return true;
  if (Array.isArray(user.roleAssignments) && user.roleAssignments.some((a) => normalizeViewerRole(normalizeLegacyAdminRole(a.role)) === wanted)) {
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
