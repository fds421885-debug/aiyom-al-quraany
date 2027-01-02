/**
 * Structure (complexes / mosques / circles) — القاعدة الأساسية is the
 * source of truth, exactly like people.
 *
 * Two contracts with the mother `structure-action` Edge Function
 * (derived from the sync-events URL, x-mother-sync-key header):
 *
 *   POST {action:'scope-list', platform:'yawm', creator}
 *     -> complexes -> mosques -> circles (the REAL structure of
 *        القاعدة الأساسية; the admin registration dialog lists the
 *        mosques of the chosen complex from here, never a stale local
 *        guess). Fallback when it fails: synced structure.* events
 *        merged with the local lists.
 *
 *   POST {action:'create-link', platform:'yawm', return_url, creator,
 *         operation:'add-mosque'|'edit-mosque'|'disable-mosque'|
 *                   'add-circle'|'edit-circle'|'disable-circle',
 *         complex_id?, mosque_id?, circle_id?,
 *         complex_name?, mosque_name?, circle_name?}
 *     -> {url}  (the mother's themed /structure page; return_url is the
 *        full current Yawm URL incl. tab, so «رجوع» lands on the exact
 *        tab). Mosque/circle add/edit/disable NEVER happen locally.
 *
 * Live structure.*.upsert/disabled sync events are consumed in
 * motherSync.applyEvent and merged into the local mosque/circle lists
 * here: a rename shows the new name, a disabled mosque/circle is
 * hidden, duplicates collapse — while the LOCAL row id (the reference
 * attendance/assignments/archives point at) is always preserved, so
 * Yawm operational data keeps working untouched.
 */
import {
  buildMotherCreatorPayload,
  getMotherSyncConfig,
  normalizePersonName,
  type FetchFn,
  type MotherInviteCreator,
  type MotherNamedRecord,
  type MotherSyncConfig,
  type MotherSyncState,
} from './motherSync.ts';
import type { HalqaRecord, MosqueRecord } from '../types.ts';

export interface MotherStructureOption {
  id: string;
  name: string;
  complexId?: string | null;
  mosqueId?: string | null;
  disabled?: boolean;
  /** Previous names after a rename in القاعدة الأساسية (local matching). */
  aliases?: string[];
}

export interface MotherStructureLists {
  complexes: MotherStructureOption[];
  mosques: MotherStructureOption[];
  circles: MotherStructureOption[];
}

export const EMPTY_STRUCTURE_LISTS: MotherStructureLists = {
  complexes: [],
  mosques: [],
  circles: [],
};

/** Derive …/functions/v1/structure-action from the sync-events URL. */
export function structureActionUrl(
  config: MotherSyncConfig = getMotherSyncConfig(),
): string {
  const url = config.syncEventsUrl.trim().replace(/\/+$/, '');
  if (!url.includes('/functions/v1/')) return '';
  return url.replace(/\/[^/]+$/, '/structure-action');
}

function postInit(config: MotherSyncConfig, body: Record<string, unknown>): RequestInit {
  return {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-mother-sync-key': config.syncKey,
    },
    body: JSON.stringify(body),
  };
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null;

const INACTIVE = new Set(['disabled', 'inactive', 'archived', 'deleted', 'suspended', 'withdrawn']);

function isDisabledRecord(rec: Record<string, unknown>): boolean {
  if (rec.disabled === true || rec.is_active === false) return true;
  const status = str(rec.status);
  return status ? INACTIVE.has(status.toLowerCase()) : false;
}

function optionOf(
  rec: Record<string, unknown>,
  entity: 'complex' | 'mosque' | 'circle',
  parent: { complexId?: string | null; mosqueId?: string | null } = {},
): MotherStructureOption | null {
  const id = str(rec.id) ?? str(rec[`${entity}_id`]) ?? str(rec.mother_id);
  const name = str(rec.name) ?? str(rec[`${entity}_name`]);
  if (!id || !name) return null;
  return {
    id,
    name,
    complexId:
      entity === 'complex'
        ? null
        : str(rec.complex_id) ?? str(rec.complexId) ?? parent.complexId ?? null,
    mosqueId:
      entity === 'circle'
        ? str(rec.mosque_id) ?? str(rec.mosqueId) ?? parent.mosqueId ?? null
        : null,
    disabled: isDisabledRecord(rec),
    aliases: Array.isArray(rec.aliases)
      ? rec.aliases.filter((a): a is string => typeof a === 'string' && Boolean(a.trim()))
      : [],
  };
}

const asArray = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
    : [];

/**
 * Parse a scope-list reply. Accepts the nested contract
 * ({complexes:[{…,mosques:[{…,circles:[…]}]}]}), a flat
 * ({complexes,mosques,circles}) shape, and either wrapped in
 * {data:…}/{structure:…}/{scope:…}. Parent ids are filled from the
 * nesting so cascading dialog lists are strict and exact.
 */
export function parseScopeListResponse(body: unknown): MotherStructureLists {
  const root =
    body && typeof body === 'object' && !Array.isArray(body)
      ? ((body as Record<string, unknown>).data ??
          (body as Record<string, unknown>).structure ??
          (body as Record<string, unknown>).scope ??
          body) as Record<string, unknown>
      : {};
  const lists: MotherStructureLists = { complexes: [], mosques: [], circles: [] };
  const pushMosque = (raw: Record<string, unknown>, complexId?: string | null) => {
    const mosque = optionOf(raw, 'mosque', { complexId });
    if (!mosque) return;
    lists.mosques.push(mosque);
    for (const c of [...asArray(raw.circles), ...asArray(raw.halaqat), ...asArray(raw.halaqas)]) {
      const circle = optionOf(c, 'circle', { complexId: mosque.complexId, mosqueId: mosque.id });
      if (circle) lists.circles.push(circle);
    }
  };
  for (const raw of asArray(root.complexes)) {
    const complex = optionOf(raw, 'complex');
    if (!complex) continue;
    lists.complexes.push(complex);
    for (const m of asArray(raw.mosques)) pushMosque(m, complex.id);
  }
  for (const m of asArray(root.mosques)) pushMosque(m, str(m.complex_id) ?? str(m.complexId));
  for (const c of [...asArray(root.circles), ...asArray(root.halaqat)]) {
    const circle = optionOf(c, 'circle');
    if (circle) lists.circles.push(circle);
  }
  return dedupeStructureLists(lists);
}

/** Dedupe by id, then by normalized name within the same parent. */
export function dedupeStructureLists(lists: MotherStructureLists): MotherStructureLists {
  const dedupe = (
    options: MotherStructureOption[],
    parentOf: (o: MotherStructureOption) => string,
  ): MotherStructureOption[] => {
    const seen = new Set<string>();
    return options.filter((o) => {
      if (!o.id || !o.name) return false;
      const byId = `id:${o.id}`;
      const byName = `name:${normalizePersonName(o.name)}|${parentOf(o)}`;
      if (seen.has(byId) || seen.has(byName)) return false;
      seen.add(byId);
      seen.add(byName);
      return true;
    });
  };
  return {
    complexes: dedupe(lists.complexes, () => ''),
    mosques: dedupe(lists.mosques, (o) => o.complexId ?? ''),
    circles: dedupe(lists.circles, (o) => o.mosqueId ?? ''),
  };
}

/**
 * Structure lists from the synced structure.* events (the light copy).
 * Disabled records are KEPT (flagged) so merging can hide the matching
 * local row / keep it out of the dialog; a mosque/circle with no known
 * parent complex is attached to the only complex when there is one.
 */
export function syncedStructureLists(
  state: Pick<MotherSyncState, 'complexes' | 'mosques' | 'circles'>,
): MotherStructureLists {
  const from = (
    records: Record<string, MotherNamedRecord> | undefined,
    entity: 'complex' | 'mosque' | 'circle',
  ): MotherStructureOption[] =>
    Object.values(records ?? {})
      .map((r) => optionOf(r as Record<string, unknown>, entity))
      .filter((o): o is MotherStructureOption => Boolean(o));
  const complexes = from(state.complexes, 'complex');
  const mosques = from(state.mosques, 'mosque');
  const circles = from(state.circles, 'circle');
  if (complexes.length === 1) {
    for (const m of mosques) if (!m.complexId) m.complexId = complexes[0].id;
    for (const c of circles) if (!c.complexId) c.complexId = complexes[0].id;
  }
  const mosqueComplex = new Map(mosques.map((m) => [m.id, m.complexId]));
  for (const c of circles) {
    if (!c.complexId && c.mosqueId) c.complexId = mosqueComplex.get(c.mosqueId) ?? null;
  }
  return dedupeStructureLists({ complexes, mosques, circles });
}

/**
 * Merge scope lists for the registration dialog: `primary` (the real
 * القاعدة الأساسية scope-list) wins; `fallback` (synced events + local
 * lists) only fills what primary lacks. Matching is by id, then by
 * normalized name within the same parent NAME (base and local parent
 * ids may differ for the same complex/mosque). A place the primary
 * list marks disabled never reappears from the fallback, and disabled
 * options are never offered.
 */
export function mergeScopeLists(
  primary: MotherStructureLists,
  fallback: MotherStructureLists,
): MotherStructureLists {
  const parentName = (
    lists: MotherStructureLists,
    kind: 'complex' | 'mosque',
    id?: string | null,
  ): string => {
    if (!id) return '';
    const found = (kind === 'complex' ? lists.complexes : lists.mosques).find((o) => o.id === id);
    return found ? normalizePersonName(found.name) : `id:${id}`;
  };
  const keyOf = (
    lists: MotherStructureLists,
    entity: 'complex' | 'mosque' | 'circle',
    o: MotherStructureOption,
    name: string = o.name,
  ): string =>
    entity === 'complex'
      ? normalizePersonName(name)
      : entity === 'mosque'
        ? `${normalizePersonName(name)}|${parentName(lists, 'complex', o.complexId)}`
        : `${normalizePersonName(name)}|${parentName(lists, 'mosque', o.mosqueId)}`;
  const keysOf = (
    lists: MotherStructureLists,
    entity: 'complex' | 'mosque' | 'circle',
    o: MotherStructureOption,
  ): string[] => [o.name, ...(o.aliases ?? [])].map((n) => keyOf(lists, entity, o, n));
  const merge = (
    entity: 'complex' | 'mosque' | 'circle',
    a: MotherStructureOption[],
    b: MotherStructureOption[],
  ): MotherStructureOption[] => {
    const out: MotherStructureOption[] = [];
    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    const disabledKeys = new Set<string>();
    for (const o of a) {
      if (o.disabled) {
        for (const k of keysOf(primary, entity, o)) disabledKeys.add(k);
        seenIds.add(o.id);
        continue;
      }
      const keys = keysOf(primary, entity, o);
      if (seenIds.has(o.id) || keys.some((k) => seenKeys.has(k))) continue;
      seenIds.add(o.id);
      for (const k of keys) seenKeys.add(k);
      out.push(o);
    }
    for (const o of b) {
      if (o.disabled || seenIds.has(o.id)) continue;
      const keys = keysOf(fallback, entity, o);
      if (keys.some((k) => seenKeys.has(k) || disabledKeys.has(k))) continue;
      seenIds.add(o.id);
      for (const k of keys) seenKeys.add(k);
      out.push(o);
    }
    return out;
  };
  return {
    complexes: merge('complex', primary.complexes, fallback.complexes),
    mosques: merge('mosque', primary.mosques, fallback.mosques),
    circles: merge('circle', primary.circles, fallback.circles),
  };
}

/* ------------------------------------------------------------------ */
/* scope-list fetch                                                    */
/* ------------------------------------------------------------------ */

export interface StructureRequest {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** Build POST {action:'scope-list',platform:'yawm',creator} (pure). */
export function buildScopeListRequest(
  creator: MotherInviteCreator,
  config: MotherSyncConfig = getMotherSyncConfig(),
): StructureRequest | null {
  const url = structureActionUrl(config);
  if (!url || !config.syncKey) return null;
  const body: Record<string, unknown> = {
    action: 'scope-list',
    platform: 'yawm',
    creator: buildMotherCreatorPayload(creator),
  };
  return { url, body, init: postInit(config, body) };
}

/**
 * Ask القاعدة الأساسية for its real complexes→mosques→circles.
 * Throws the REAL error on failure — the caller falls back to synced
 * structure events + local lists (never an empty/wrong dialog).
 */
export async function fetchMotherScopeList(
  creator: MotherInviteCreator,
  options: { config?: MotherSyncConfig; fetchFn?: FetchFn } = {},
): Promise<MotherStructureLists> {
  const request = buildScopeListRequest(creator, options.config ?? getMotherSyncConfig());
  if (!request) {
    throw new Error('لم تُضبط إعدادات الربط مع القاعدة الأساسية فلا يمكن جلب قائمة المجمعات والمساجد منها.');
  }
  const fetchFn = options.fetchFn ?? fetch;
  const response = await fetchFn(request.url, request.init);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const serverError =
      body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
        ? String((body as { error: string }).error)
        : '';
    throw new Error(
      serverError
        ? `${serverError} (HTTP ${response.status})`
        : `تعذّر جلب قائمة المساجد من القاعدة الأساسية (HTTP ${response.status}).`,
    );
  }
  return parseScopeListResponse(body);
}

/* ------------------------------------------------------------------ */
/* create-link (add / edit / disable mosque & circle in the mother)    */
/* ------------------------------------------------------------------ */

export type MotherStructureOperation =
  | 'add-mosque'
  | 'edit-mosque'
  | 'disable-mosque'
  | 'add-circle'
  | 'edit-circle'
  | 'disable-circle';

export interface MotherStructureLinkInput {
  operation: MotherStructureOperation;
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  circleId?: string | null;
  circleName?: string | null;
  /** Full current Yawm URL incl. tab/state — the exact return screen. */
  returnUrl?: string | null;
}

/** Build POST {action:'create-link',…} to structure-action (pure). */
export function buildStructureLinkRequest(
  creator: MotherInviteCreator,
  input: MotherStructureLinkInput,
  config: MotherSyncConfig = getMotherSyncConfig(),
): StructureRequest | null {
  const url = structureActionUrl(config);
  if (!url || !config.syncKey) return null;
  const body: Record<string, unknown> = {
    action: 'create-link',
    platform: 'yawm',
    operation: input.operation,
    creator: buildMotherCreatorPayload(creator),
    return_url:
      input.returnUrl ??
      (typeof window !== 'undefined' ? window.location.href : ''),
  };
  if (input.complexId) body.complex_id = input.complexId;
  if (input.complexName) body.complex_name = input.complexName;
  if (input.mosqueId) body.mosque_id = input.mosqueId;
  if (input.mosqueName) body.mosque_name = input.mosqueName;
  if (input.circleId) body.circle_id = input.circleId;
  if (input.circleName) body.circle_name = input.circleName;
  return { url, body, init: postInit(config, body) };
}

/**
 * Ask القاعدة الأساسية for the themed /structure page URL for one
 * mosque/circle operation and return it to open directly. On ANY
 * failure this throws the REAL error — nothing is added/edited/
 * disabled locally as a fallback.
 */
export async function fetchStructureActionUrl(
  creator: MotherInviteCreator,
  input: MotherStructureLinkInput,
  options: { config?: MotherSyncConfig; fetchFn?: FetchFn } = {},
): Promise<string> {
  const request = buildStructureLinkRequest(
    creator,
    input,
    options.config ?? getMotherSyncConfig(),
  );
  if (!request) {
    throw new Error(
      'لم تُضبط إعدادات الربط مع القاعدة الأساسية (رابط الأحداث أو مفتاح المزامنة) فلا يمكن فتح صفحة المساجد والحلقات منها.',
    );
  }
  const fetchFn = options.fetchFn ?? fetch;
  const response = await fetchFn(request.url, request.init);
  const body = (await response.json().catch(() => null)) as {
    url?: unknown;
    actionUrl?: unknown;
    link?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok) {
    const serverError = typeof body?.error === 'string' && body.error ? body.error : '';
    throw new Error(
      serverError
        ? `${serverError} (HTTP ${response.status})`
        : `تعذّر فتح صفحة المساجد والحلقات من القاعدة الأساسية (HTTP ${response.status}).`,
    );
  }
  const url =
    typeof body?.url === 'string' && body.url
      ? body.url
      : typeof body?.actionUrl === 'string' && body.actionUrl
        ? body.actionUrl
        : typeof body?.link === 'string' && body.link
          ? body.link
          : null;
  if (!url) {
    throw new Error('ردّت القاعدة الأساسية دون رابط لصفحة المساجد والحلقات، فلم يُعدَّل أي شيء هنا.');
  }
  return url;
}

/* ------------------------------------------------------------------ */
/* Merge synced structure into the local mosque/circle lists           */
/* ------------------------------------------------------------------ */

export interface MergedStructure {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
}

/**
 * Union mother structure into the local lists without breaking Yawm
 * operational references:
 *  - matched by mother id (== local id or a previously stamped
 *    motherMosqueId/motherCircleId), else by a UNIQUE normalized name
 *    whose parent does not conflict (ambiguous names never match);
 *  - a matched local row keeps its local id and every operational
 *    field, gains the mother name (rename) + mother id stamp;
 *  - a matched DISABLED mother record hides the local row (the row
 *    itself and everything referencing it stay intact for reactivation);
 *  - an unmatched active mother mosque/circle is added (defaults for
 *    local-only fields) so a place created in القاعدة الأساسية shows
 *    up live; an unmatched disabled one is ignored;
 *  - local rows with no mother counterpart stay (legacy operational
 *    data is never dropped by a partial structure list).
 * `complexId`/`complexName` scope the merge to one complex screen:
 * mother places of a different known complex are not pulled in, and
 * added rows carry the local complex id.
 */
export function mergeMotherStructureIntoLocal(
  localMosques: MosqueRecord[],
  localHalaqat: HalqaRecord[],
  mother: MotherStructureLists,
  scope: { complexId?: string | null; complexName?: string | null } = {},
): MergedStructure {
  const motherComplexName = new Map(mother.complexes.map((c) => [c.id, c.name]));
  const inScope = (complexId?: string | null): boolean => {
    if (!scope.complexId && !scope.complexName) return true;
    if (!complexId) return true;
    if (scope.complexId && complexId === scope.complexId) return true;
    const name = motherComplexName.get(complexId);
    return Boolean(
      name && scope.complexName &&
        normalizePersonName(name) === normalizePersonName(scope.complexName),
    );
  };

  // --- mosques ---
  const mosques: MosqueRecord[] = [];
  const hiddenMosqueLocalIds = new Set<string>();
  const matchedLocalMosque = new Map<string, MosqueRecord>(); // mother id -> local row
  const usedLocalMosques = new Set<string>();
  const localMosqueByName = new Map<string, MosqueRecord[]>();
  for (const m of localMosques) {
    const key = normalizePersonName(m.name);
    localMosqueByName.set(key, [...(localMosqueByName.get(key) ?? []), m]);
  }
  for (const mm of mother.mosques) {
    if (!inScope(mm.complexId)) continue;
    let local =
      localMosques.find(
        (m) => !usedLocalMosques.has(m.id) && (m.id === mm.id || m.motherMosqueId === mm.id),
      ) ?? null;
    if (!local) {
      const byName = [
        ...new Map(
          [mm.name, ...(mm.aliases ?? [])]
            .flatMap((n) => localMosqueByName.get(normalizePersonName(n)) ?? [])
            .map((m) => [m.id, m] as const),
        ).values(),
      ].filter(
        (m) =>
          !usedLocalMosques.has(m.id) &&
          (!scope.complexId || m.complexId === scope.complexId || !m.complexId),
      );
      if (byName.length === 1) local = byName[0];
    }
    if (local) {
      usedLocalMosques.add(local.id);
      matchedLocalMosque.set(mm.id, local);
      if (mm.disabled) {
        hiddenMosqueLocalIds.add(local.id);
      } else {
        mosques.push({ ...local, name: mm.name, motherMosqueId: mm.id });
      }
    } else if (!mm.disabled) {
      const added: MosqueRecord = {
        id: mm.id,
        motherMosqueId: mm.id,
        complexId: scope.complexId || mm.complexId || '',
        name: mm.name,
        location: '',
        mosqueType: 'مسجد رئيسي',
        branchName: '—',
        createdAt: '',
      };
      matchedLocalMosque.set(mm.id, added);
      mosques.push(added);
    }
  }
  for (const m of localMosques) {
    if (!usedLocalMosques.has(m.id) && !hiddenMosqueLocalIds.has(m.id)) mosques.push(m);
  }
  // Local mosque id for a mother mosque id (for circle parent mapping).
  const localMosqueIdOf = (motherMosqueId?: string | null): string | null => {
    if (!motherMosqueId) return null;
    return matchedLocalMosque.get(motherMosqueId)?.id ?? motherMosqueId;
  };
  const mosqueNameOf = (id: string): string =>
    mosques.find((m) => m.id === id)?.name ??
    localMosques.find((m) => m.id === id)?.name ??
    mother.mosques.find((m) => m.id === id)?.name ??
    '';

  // --- circles ---
  const halaqat: HalqaRecord[] = [];
  const usedLocalCircles = new Set<string>();
  const localCircleByName = new Map<string, HalqaRecord[]>();
  for (const h of localHalaqat) {
    const key = normalizePersonName(h.name);
    localCircleByName.set(key, [...(localCircleByName.get(key) ?? []), h]);
  }
  for (const mc of mother.circles) {
    if (!inScope(mc.complexId)) continue;
    const parentLocalId = localMosqueIdOf(mc.mosqueId);
    // A circle of a disabled (hidden) mosque is hidden with it.
    const parentHidden = Boolean(parentLocalId && hiddenMosqueLocalIds.has(parentLocalId));
    let local =
      localHalaqat.find(
        (h) => !usedLocalCircles.has(h.id) && (h.id === mc.id || h.motherCircleId === mc.id),
      ) ?? null;
    if (!local) {
      const motherMosque = mc.mosqueId
        ? mother.mosques.find((m) => m.id === mc.mosqueId)
        : undefined;
      const motherMosqueNames = new Set(
        [motherMosque?.name ?? '', ...(motherMosque?.aliases ?? [])]
          .filter(Boolean)
          .map(normalizePersonName),
      );
      const byName = [
        ...new Map(
          [mc.name, ...(mc.aliases ?? [])]
            .flatMap((n) => localCircleByName.get(normalizePersonName(n)) ?? [])
            .map((h) => [h.id, h] as const),
        ).values(),
      ].filter((h) => {
        if (usedLocalCircles.has(h.id)) return false;
        if (parentLocalId && h.mosqueId === parentLocalId) return true;
        // Parent known on both sides and different: not the same circle.
        if (motherMosqueNames.size > 0 && h.mosqueId) {
          return motherMosqueNames.has(normalizePersonName(mosqueNameOf(h.mosqueId)));
        }
        return !parentLocalId;
      });
      if (byName.length === 1) local = byName[0];
    }
    if (local) {
      usedLocalCircles.add(local.id);
      if (!mc.disabled && !parentHidden) {
        halaqat.push({ ...local, name: mc.name, motherCircleId: mc.id });
      }
    } else if (!mc.disabled && !parentHidden) {
      halaqat.push({
        id: mc.id,
        motherCircleId: mc.id,
        complexId: scope.complexId || mc.complexId || '',
        mosqueId: parentLocalId || '',
        name: mc.name,
        teacherId: null,
        createdAt: '',
      });
    }
  }
  for (const h of localHalaqat) {
    if (!usedLocalCircles.has(h.id) && !hiddenMosqueLocalIds.has(h.mosqueId)) {
      halaqat.push(h);
    }
  }
  return { mosques, halaqat };
}
