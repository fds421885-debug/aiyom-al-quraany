import { useEffect, useMemo, useState } from 'react';
import {
  applyMotherViewToLocalRow,
  createMotherSyncState,
  getMotherSyncConfig,
  mergeMotherViews,
  MOTHER_SYNC_STATE_VERSION,
  MOTHER_SYNC_STORAGE_KEY,
  MOTHER_SYNC_POLL_MS,
  motherPeopleViews,
  syncOnce,
  type MotherMergeScope,
  type MotherPersonView,
  type MotherSyncState,
} from '../lib/motherSync';
import {
  normalizeLegacyAdminRole,
  ROLE_TO_LABEL,
  type HalqaRecord,
  type MosqueRecord,
  type UserProfile,
} from '../types';
import {
  mergeMotherStructureIntoLocal,
  syncedStructureLists,
  type MergedStructure,
} from '../lib/motherStructure';

/**
 * Mother-platform (data-azm / قواعد عزم) sync runner + UI merge.
 *
 * Runner: mounted globally in App after login (not only student screens),
 * polls every 20s while logged in and the tab is visible (paused while
 * hidden), and syncs immediately on focus / visibility return / pageshow —
 * an approval in القاعدة الأساسية drops the «بانتظار الاعتماد» badge
 * without a reload, and returning from registration refreshes the lists.
 * It fetches events since the last applied seq and applies them to the
 * local read-only light copy (localStorage mother_sync_state_v3), then
 * broadcasts `mother-sync-updated` so every list re-merges. The v3 key is
 * the repair for v2 copies whose cursor advanced past structure.*
 * events they did not understand: v3 starts at seq 0 and replays
 * (idempotent), so mosque/circle renames and disables land live.
 *
 * Merge: useMergedMotherPeople(localRows, scope) unions the light copy
 * into a list — mother-only people (every role: student, teacher,
 * coordinator, supervisor, admin, complex manager, parent…)
 * appear as synthetic rows, pending marked motherStatus=
 * 'pending', disabled hidden; matched local rows keep all operational
 * fields and only gain motherPersonId/motherStatus/fromMother stamps.
 * person.deleted removes the merged copy AND the local row matched by
 * mother id (tombstone), leaving no disabled ghost.
 *
 * Guarded: unconfigured endpoint/key = no-op; fetch errors are swallowed
 * (console warning) so login/flows are never broken by the mother.
 */

export const MOTHER_SYNC_UPDATED_EVENT = 'mother-sync-updated';
export const MOTHER_CREATOR_STORAGE_KEY = 'mother_invite_creator_v1';

function loadState(): MotherSyncState {
  try {
    const raw = window.localStorage.getItem(MOTHER_SYNC_STORAGE_KEY);
    if (!raw) return createMotherSyncState();
    const parsed = JSON.parse(raw) as Partial<MotherSyncState>;
    // Repair: an old-version or empty copy must not trust its cursor —
    // replay from 0 so nobody the cursor skipped stays invisible.
    const peopleCount = parsed.people ? Object.keys(parsed.people).length : 0;
    if (parsed.version !== MOTHER_SYNC_STATE_VERSION || (peopleCount === 0 && (parsed.lastAppliedSeq ?? 0) > 0)) {
      return createMotherSyncState();
    }
    return {
      version: MOTHER_SYNC_STATE_VERSION,
      people: parsed.people ?? {},
      assignments: parsed.assignments ?? {},
      complexes: parsed.complexes ?? {},
      mosques: parsed.mosques ?? {},
      circles: parsed.circles ?? {},
      deletedPersonIds: parsed.deletedPersonIds ?? {},
      lastAppliedSeq:
        typeof parsed.lastAppliedSeq === 'number' ? parsed.lastAppliedSeq : 0,
    };
  } catch {
    return createMotherSyncState();
  }
}

let inFlight: Promise<void> | null = null;
let lastRunAt = 0;

export function runMotherSync(force = false): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const config = getMotherSyncConfig();
  if (!config.syncEventsUrl || !config.syncKey) return Promise.resolve();
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastRunAt < 3000) return Promise.resolve();
  lastRunAt = Date.now();
  inFlight = (async () => {
    try {
      // Drain pages: syncOnce fetches one page; repeat while it advances.
      let state = loadState();
      for (let page = 0; page < 20; page += 1) {
        const next = await syncOnce(state, { config });
        const advanced = next.lastAppliedSeq > state.lastAppliedSeq;
        state = next;
        if (!advanced) break;
      }
      try {
        window.localStorage.setItem(MOTHER_SYNC_STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Storage full/blocked: still broadcast so lists can re-read.
      }
      window.dispatchEvent(new CustomEvent(MOTHER_SYNC_UPDATED_EVENT));
    } catch (error) {
      console.warn('[mother-sync] catch-up skipped:', error);
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/** Global runner: mount once in App after login. Safe to mount again. */
export function useMotherSyncOnMount(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    void runMotherSync(true);
    // Immediate catch-up on return; runMotherSync dedupes in-flight calls,
    // so focus + visibilitychange firing together fetch only once.
    const onReturn = () => void runMotherSync(true);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void runMotherSync(true);
    };
    // Live polling: every 20s while logged in, paused while hidden.
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void runMotherSync();
    }, MOTHER_SYNC_POLL_MS);
    window.addEventListener('focus', onReturn);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('online', onReturn);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onReturn);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('online', onReturn);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled]);
}

/** Reactive light-copy state: updates on sync broadcast / cross-tab storage. */
export function useMotherSyncState(): MotherSyncState {
  const [state, setState] = useState<MotherSyncState>(() =>
    typeof window === 'undefined' ? createMotherSyncState() : loadState(),
  );
  useEffect(() => {
    const reload = () => setState(loadState());
    reload();
    window.addEventListener(MOTHER_SYNC_UPDATED_EVENT, reload);
    window.addEventListener('storage', reload);
    window.addEventListener('focus', reload);
    return () => {
      window.removeEventListener(MOTHER_SYNC_UPDATED_EVENT, reload);
      window.removeEventListener('storage', reload);
      window.removeEventListener('focus', reload);
    };
  }, []);
  return state;
}

function ageFromBirthDate(birthDate?: string | null): number | null {
  if (!birthDate) return null;
  const born = new Date(birthDate);
  if (Number.isNaN(born.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age -= 1;
  return age >= 0 && age < 120 ? age : null;
}

function syntheticRow(
  view: MotherPersonView,
  scope: MotherMergeScope,
  localComplexId?: string,
  localMosqueId?: string,
): UserProfile {
  const complexId = localComplexId || scope.complexId || view.complexId || undefined;
  const mosqueId = localMosqueId || scope.mosqueId || view.mosqueId || undefined;
  return {
    id: `mother:${view.motherId}`,
    motherPersonId: view.motherId,
    motherStatus: view.status,
    fromMother: true,
    nationalId: view.nationalId,
    name: view.name,
    age: ageFromBirthDate(view.birthDate),
    phone: view.phone || undefined,
    roleTitle: ROLE_TO_LABEL[view.primaryRole] || view.primaryRole,
    role: view.primaryRole,
    roleAssignments: view.roles.map((role) => ({ role, mosqueId: mosqueId ?? null })),
    assignedComplex: view.complexName || scope.complexName || undefined,
    complexId,
    mosqueId,
    mosqueIds: mosqueId ? [mosqueId] : undefined,
    halqaId: view.halqaId || undefined,
    halqaName: view.halqaName || undefined,
    parentPhone: view.parentPhone || undefined,
    linkedStudentIds: view.linkedStudentIds.length ? view.linkedStudentIds : undefined,
    attendanceStatus: 'غائب',
    arrivalMethod: '',
    recitationStatus: 'لم يبدأ',
    hasTested: false,
    examQuestions: [],
    examMistakes: [],
    examEvaluations: [],
    isOnline: false,
    isActive: view.status === 'active',
    redirectMessage: '',
  };
}

/**
 * Union mother-synced people into a local list (students/accounts/staff…).
 * Scope narrows by complex/mosque (positive mismatch only; see
 * mergeMotherViews). Every role is merged — the caller's own role filter
 * decides which list each person lands in.
 */
export function useMergedMotherPeople(
  localRows: UserProfile[],
  scope: MotherMergeScope = {},
): UserProfile[] {
  const state = useMotherSyncState();
  const scopeKey = JSON.stringify({
    c: scope.complexId, cn: scope.complexName, m: scope.mosqueId, mn: scope.mosqueName,
    h: scope.circleId, hn: scope.circleName,
    cs: scope.complexes?.map((c) => c.id), ms: scope.mosques?.map((m) => m.id),
    hs: scope.circles?.map((c) => c.id),
  });
  return useMemo(() => {
    // Local legacy mosque-admin rows display/filter as «إداري» even when
    // no synced view exists yet (display normalization only).
    localRows = localRows.map((row) =>
      normalizeLegacyAdminRole(row.role) === row.role &&
      !(row.roleAssignments ?? []).some((a) => normalizeLegacyAdminRole(a.role) !== a.role)
        ? row
        : {
            ...row,
            role: normalizeLegacyAdminRole(row.role),
            roleTitle:
              normalizeLegacyAdminRole(row.role) === 'admin_staff' ? ROLE_TO_LABEL.admin_staff : row.roleTitle,
            roleAssignments: (row.roleAssignments ?? []).map((a) => ({
              ...a,
              role: normalizeLegacyAdminRole(a.role),
            })),
          },
    );
    const views = motherPeopleViews(state);
    const deletedMotherIds = Object.keys(state.deletedPersonIds ?? {});
    if (!views.length && !deletedMotherIds.length) return localRows;
    const parsedScope = JSON.parse(scopeKey) as Record<string, unknown>;
    void parsedScope;
    const result = mergeMotherViews(localRows, views, { ...scope, deletedMotherIds }, (row, view) => ({
      // Edit events reflect name/phone/national id; operational fields stay.
      ...applyMotherViewToLocalRow(row as UserProfile & Record<string, unknown>, view),
      // Existing rows track every transition (pending -> active removes the
      // badge, -> disabled hides the row in mergeMotherViews) on each sync.
      motherStatus: view.status,
      isActive: view.status === 'active' ? true : view.status === 'disabled' ? false : row.isActive,
      fromMother: true,
      ...(view.roles.length
        ? {
            role: view.primaryRole,
            roleTitle: ROLE_TO_LABEL[view.primaryRole] || view.primaryRole,
            roleAssignments: view.roles.map((role) => ({
              role,
              mosqueId: view.mosqueId ?? row.mosqueId ?? null,
              halqaId: view.halqaId ?? null,
            })),
          }
        : {}),
      ...(view.halqaId ? { halqaId: view.halqaId } : {}),
      ...(view.halqaName ? { halqaName: view.halqaName } : {}),
      ...(view.parentPhone && !row.parentPhone ? { parentPhone: view.parentPhone } : {}),
      ...(view.linkedStudentIds.length ? { linkedStudentIds: view.linkedStudentIds } : {}),
    }));
    if (!result.motherOnly.length) return result.rows;
    const synthetic = result.motherOnly.map((view) =>
      syntheticRow(
        view,
        scope,
        result.localComplexId.get(view.motherId),
        result.localMosqueId.get(view.motherId),
      ),
    );
    return [...result.rows, ...synthetic];
    // scope object identity changes per render; scopeKey captures its content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localRows, state, scopeKey]);
}

/**
 * Union synced structure (structure.*.upsert/disabled from
 * القاعدة الأساسية) into the local mosque/circle lists, live on every
 * sync broadcast: renames show, disabled places hide, duplicates
 * collapse, and local row ids — the operational references — never
 * change. Scope to one complex screen with complexId/complexName.
 */
export function useMergedMotherStructure(
  localMosques: MosqueRecord[],
  localHalaqat: HalqaRecord[],
  scope: { complexId?: string | null; complexName?: string | null } = {},
): MergedStructure {
  const state = useMotherSyncState();
  const scopeKey = `${scope.complexId ?? ''}|${scope.complexName ?? ''}`;
  return useMemo(() => {
    const mother = syncedStructureLists(state);
    if (!mother.mosques.length && !mother.circles.length) {
      return { mosques: localMosques, halaqat: localHalaqat };
    }
    const [complexId, complexName] = scopeKey.split('|');
    return mergeMotherStructureIntoLocal(localMosques, localHalaqat, mother, {
      complexId: complexId || null,
      complexName: complexName || null,
    });
    // scopeKey captures the scope content.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localMosques, localHalaqat, state, scopeKey]);
}
