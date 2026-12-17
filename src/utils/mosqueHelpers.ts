import { HalqaRecord, MosqueRecord, UserProfile } from '../types';

export const MULTI_MOSQUE_ROLES = new Set<string>([
  'teacher',
  'edu_coordinator',
  'coordinator',
  'admin_staff',
]);

export function isMultiMosqueRole(role?: string | null): boolean {
  return Boolean(role && MULTI_MOSQUE_ROLES.has(role));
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

export function getUserMosqueIds(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId'> | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): string[] {
  if (!user) return [];
  const base = normalizeMosqueIds(user.mosqueId, user.mosqueIds);
  const seen = new Set<string>(base);

  if (user.role === 'teacher' && Array.isArray(halaqat) && halaqat.length > 0) {
    for (const h of halaqat) {
      if (!h.mosqueId) continue;
      if (h.teacherId === user.id || (user.halqaId && h.id === user.halqaId)) {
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
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId'> | null,
  mosqueId?: string | null,
  halaqat?: Array<Pick<HalqaRecord, 'id' | 'mosqueId' | 'teacherId'>>
): boolean {
  if (!user || !mosqueId) return false;
  return getUserMosqueIds(user, halaqat).includes(mosqueId);
}

export function resolveUserMosques(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId'> | null,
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

export function formatUserMosquesLabel(
  user?: Pick<UserProfile, 'id' | 'role' | 'mosqueId' | 'mosqueIds' | 'halqaId'> | null,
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

const ACTIVE_MOSQUE_STORAGE_PREFIX = 'qd_active_mosque_';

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
