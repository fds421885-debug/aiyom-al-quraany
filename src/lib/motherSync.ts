/**
 * Mother-platform (data-azm / القاعدة الأساسية) sync consumer for اليوم القرآني.
 *
 * The mother platform is the single source of truth for people, assignments,
 * complexes and mosques. This module keeps a light, read-only local copy by
 * applying the mother's ordered sync events. It never creates or edits a
 * person locally: creation / editing / disabling happen on the mother
 * platform (see MotherLinkButtons) and arrive here as events.
 *
 * Contract (shared with the mother):
 *   event = { seq, id, type, person_id, payload, occurred_at }
 *   type ∈ person.created | person.updated | person.disabled |
 *          person.reactivated | person.deleted | assignment.changed |
 *          complex.upserted | mosque.upserted |
 *          structure.{complex,mosque,circle}.upsert |
 *          structure.{complex,mosque,circle}.disabled
 *   person payload: id, full_name, national_id, phone, birth_date, gender,
 *                   status, complex_id, mosque_id
 *
 * This platform is allowed all person / assignment / complex / mosque events.
 * Sign-in/login is intentionally untouched by this module.
 */

export type MotherEventType =
  | 'person.created'
  | 'person.updated'
  | 'person.disabled'
  | 'person.reactivated'
  | 'person.deleted'
  | 'assignment.changed'
  | 'complex.upserted'
  | 'mosque.upserted'
  | 'structure.complex.upsert'
  | 'structure.complex.disabled'
  | 'structure.mosque.upsert'
  | 'structure.mosque.disabled'
  | 'structure.circle.upsert'
  | 'structure.circle.disabled';

export interface MotherSyncEvent {
  /** Monotonic sequence assigned by the mother; the ordering/idempotency key. */
  seq: number;
  id: string;
  type: MotherEventType | string;
  person_id: string | null;
  payload: Record<string, unknown>;
  occurred_at: string;
}

export interface MotherPerson {
  /** Mother person_id — the stable key across platforms. */
  id: string;
  full_name?: string | null;
  national_id?: string | null;
  phone?: string | null;
  birth_date?: string | null;
  gender?: string | null;
  status?: string | null;
  complex_id?: string | null;
  mosque_id?: string | null;
  /** Soft-disable flag: record is retained, person leaves the active list. */
  disabled: boolean;
  /** seq of the last event that touched this record. */
  updated_seq: number;
  [key: string]: unknown;
}

export interface MotherAssignment {
  id: string;
  person_id: string;
  role?: string | null;
  complex_id?: string | null;
  mosque_id?: string | null;
  halaqa_id?: string | null;
  status?: string | null;
  /** Second-role approval: pending grants NOTHING until approved. */
  approval_status?: string | null;
  updated_seq: number;
  [key: string]: unknown;
}

export interface MotherNamedRecord {
  id: string;
  name?: string | null;
  /** Parent ids as sent by القاعدة الأساسية (mosque->complex, circle->mosque/complex). */
  complex_id?: string | null;
  mosque_id?: string | null;
  complex_name?: string | null;
  mosque_name?: string | null;
  status?: string | null;
  /** Soft-disable from القاعدة الأساسية: hidden in Yawm lists, record retained. */
  disabled?: boolean;
  /** Previous names (renames), so local rows still match by old name. */
  aliases?: string[];
  updated_seq: number;
  [key: string]: unknown;
}

export interface MotherSyncState {
  /** Copy format version; older copies are replayed from seq 0 (see hook). */
  version?: number;
  people: Record<string, MotherPerson>;
  assignments: Record<string, MotherAssignment>;
  complexes: Record<string, MotherNamedRecord>;
  mosques: Record<string, MotherNamedRecord>;
  /** Circles (حلقات) from structure.circle.* events, keyed by mother id. */
  circles?: Record<string, MotherNamedRecord>;
  /**
   * Tombstones: mother person_id -> seq of its person.deleted event.
   * The person and assignments leave the copy entirely; the tombstone
   * remains so list merging also drops the LOCAL row matched by that
   * mother id (no disabled ghost reappearing as an ordinary local row).
   */
  deletedPersonIds?: Record<string, number>;
  /** Highest seq applied so far; events with seq <= this are ignored. */
  lastAppliedSeq: number;
}

export function createMotherSyncState(): MotherSyncState {
  return { version: MOTHER_SYNC_STATE_VERSION, people: {}, assignments: {}, complexes: {}, mosques: {}, circles: {}, deletedPersonIds: {}, lastAppliedSeq: 0 };
}

/**
 * localStorage key of the light sync copy (written by hooks/useMotherSync).
 * Bumped v1 -> v2 for the UI-merge repair, then v2 -> v3 for structure
 * events: v2 copies advanced the cursor past structure.* events they did
 * not understand, so a v2 cursor must not be trusted to mean "structure
 * already applied". The v3 copy starts empty and replays from seq 0,
 * which is safe because applyEvent is idempotent. v2/v1 are only read
 * fallbacks for direct person links until the first v3 sync lands.
 */
export const MOTHER_SYNC_STORAGE_KEY = 'mother_sync_state_v3';
export const MOTHER_SYNC_PREVIOUS_STORAGE_KEY = 'mother_sync_state_v2';
export const MOTHER_SYNC_LEGACY_STORAGE_KEY = 'mother_sync_state_v1';
export const MOTHER_SYNC_STATE_VERSION = 3;

const INACTIVE_STATUSES = new Set(['disabled', 'inactive', 'archived', 'deleted', 'suspended', 'withdrawn', 'منسحب', 'معطّل', 'معطل']);

export function isActivePerson(person: MotherPerson): boolean {
  if (person.disabled) return false;
  return !INACTIVE_STATUSES.has(String(person.status ?? 'active').toLowerCase());
}

/** Active people only — disabled people are retained in state but excluded here. */
export function activePeople(state: MotherSyncState): MotherPerson[] {
  return Object.values(state.people).filter(isActivePerson);
}

export function activeAssignments(state: MotherSyncState, personId?: string): MotherAssignment[] {
  return Object.values(state.assignments).filter(
    (a) =>
      (!personId || a.person_id === personId) &&
      !INACTIVE_STATUSES.has(String(a.status ?? 'active').toLowerCase()) &&
      a.status !== 'removed',
  );
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : value == null ? null : String(value);
}

/** Copy only defined payload fields so partial updates never erase known data. */
function definedFields(payload: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload)) if (v !== undefined) out[k] = v;
  return out;
}

function upsertPerson(
  state: MotherSyncState,
  event: MotherSyncEvent,
  patch: Partial<MotherPerson>,
): Record<string, MotherPerson> {
  const personId = str(event.payload.id) ?? event.person_id;
  if (!personId) return state.people;
  const existing = state.people[personId];
  const merged: MotherPerson = {
    ...existing,
    ...definedFields(event.payload),
    ...patch,
    id: personId,
    disabled: patch.disabled ?? existing?.disabled ?? false,
    updated_seq: event.seq,
  };
  return { ...state.people, [personId]: merged };
}

type StructureEntity = 'complex' | 'mosque' | 'circle';

/**
 * Parse a structure event (structure.mosque.upsert / .disabled, plus the
 * legacy complex.upserted / mosque.upserted / halqa.* spellings) into the
 * record to upsert. Payload may be flat or nested under the entity name;
 * ids/names/parents are read under every spelling the mother uses.
 * Returns null for non-structure events.
 */
export function parseStructureEvent(
  event: MotherSyncEvent,
): { entity: StructureEntity; record: MotherNamedRecord } | null {
  const type = String(event.type ?? '').toLowerCase();
  const entity: StructureEntity | null = type.includes('circle') || type.includes('halqa')
    ? 'circle'
    : type.includes('mosque')
      ? 'mosque'
      : type.includes('complex')
        ? 'complex'
        : null;
  if (!entity || !(type.startsWith('structure.') || type.endsWith('.upserted') || type.endsWith('.disabled') || type.endsWith('.upsert'))) {
    return null;
  }
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const nested = [payload[entity], payload.structure, payload.record, payload.data]
    .find((v) => v && typeof v === 'object' && !Array.isArray(v)) as Record<string, unknown> | undefined;
  const src: Record<string, unknown> = { ...payload, ...(nested ?? {}) };
  const id = str(src.id) ?? str(src[`${entity}_id`]) ?? str(src.mother_id) ?? str(src.motherId);
  if (!id) return null;
  const status = str(src.status);
  const disabled =
    type.includes('disabled') || type.includes('deleted') || type.includes('deactivated') ||
    src.disabled === true || src.is_active === false ||
    (status ? INACTIVE_STATUSES.has(status.toLowerCase()) : false);
  const record: MotherNamedRecord = {
    ...definedFields(src),
    id,
    name: str(src.name) ?? str(src[`${entity}_name`]) ?? null,
    complex_id: entity === 'complex' ? null : str(src.complex_id) ?? str(src.complexId),
    mosque_id: entity === 'circle' ? str(src.mosque_id) ?? str(src.mosqueId) : null,
    complex_name: str(src.complex_name) ?? str(src.complexName),
    mosque_name: str(src.mosque_name) ?? str(src.mosqueName),
    status: disabled ? 'disabled' : status ?? 'active',
    disabled,
    updated_seq: event.seq,
  };
  return { entity, record };
}

/**
 * Apply one event. Pure: returns a new state (or the same reference when the
 * event is a duplicate/replay). Idempotent — seq <= lastAppliedSeq is ignored,
 * so re-delivery and full replays are safe.
 */
export function applyEvent(state: MotherSyncState, event: MotherSyncEvent): MotherSyncState {
  if (!event || typeof event.seq !== 'number' || !Number.isFinite(event.seq)) return state;
  if (event.seq <= state.lastAppliedSeq) return state;

  const next: MotherSyncState = { ...state, lastAppliedSeq: event.seq };
  const payload = event.payload ?? {};
  const deletedPersonId =
    event.type === 'person.deleted' ? str(payload.id) ?? event.person_id : null;
  // Live person payloads carry their assignments inline (mother contract);
  // upsert them too so role/scope/status are right even if the separate
  // assignment.changed event is in another page or was filtered.
  if (!deletedPersonId && Array.isArray(payload.assignments)) {
    let assignments = state.assignments;
    for (const raw of payload.assignments) {
      if (!raw || typeof raw !== 'object') continue;
      const a = raw as Record<string, unknown>;
      const personId = str(a.person_id) ?? event.person_id ?? str(payload.id);
      if (!personId) continue;
      const scopeKey =
        [personId, str(a.role) ?? '', str(a.complex_id) ?? '', str(a.mosque_id) ?? '', str(a.halaqa_id) ?? str(a.circle_id) ?? ''].join(':');
      const assignmentId =
        Object.keys(assignments).find(
          (k) => str(a.id) && assignments[k].mother_assignment_id === str(a.id),
        ) ?? scopeKey;
      assignments = {
        ...assignments,
        [assignmentId]: {
          ...assignments[assignmentId],
          ...definedFields(a),
          halaqa_id: str(a.halaqa_id) ?? str(a.circle_id) ?? assignments[assignmentId]?.halaqa_id ?? null,
          mother_assignment_id: str(a.id) ?? assignments[assignmentId]?.mother_assignment_id ?? null,
          id: assignmentId,
          person_id: personId,
          updated_seq: event.seq,
        },
      };
    }
    next.assignments = assignments;
  }

  switch (event.type) {
    case 'person.created':
    case 'person.updated': {
      const pid = str(payload.id) ?? event.person_id;
      if (pid && state.deletedPersonIds?.[pid] !== undefined) {
        const tombstones = { ...state.deletedPersonIds };
        delete tombstones[pid];
        next.deletedPersonIds = tombstones;
      }
      const status = str(payload.status);
      const disabled = status ? INACTIVE_STATUSES.has(status.toLowerCase()) : undefined;
      next.people = upsertPerson(state, event, disabled === undefined ? {} : { disabled });
      break;
    }
    case 'person.disabled':
      // Soft-disable: keep the record (history/grades stay linked), drop from active lists.
      next.people = upsertPerson(state, event, { status: 'disabled', disabled: true });
      break;
    case 'person.deleted': {
      // Hard delete from القاعدة الأساسية: the merged copy AND every
      // assignment go, and a tombstone stays so mergeMotherViews drops
      // the local record matched by this mother id too. Unlike
      // person.disabled there is no retained record and no ghost row.
      if (deletedPersonId) {
        const people = { ...state.people };
        delete people[deletedPersonId];
        next.people = people;
        next.assignments = Object.fromEntries(
          Object.entries(next.assignments ?? state.assignments).filter(
            ([, a]) => a.person_id !== deletedPersonId,
          ),
        );
        next.deletedPersonIds = {
          ...(state.deletedPersonIds ?? {}),
          [deletedPersonId]: event.seq,
        };
      }
      break;
    }
    case 'person.reactivated':
      next.people = upsertPerson(state, event, {
        status: str(payload.status) ?? 'active',
        disabled: false,
      });
      break;
    case 'assignment.changed': {
      const personId = str(payload.person_id) ?? event.person_id;
      if (!personId) break;
      const scopeKey =
        [personId, str(payload.role) ?? '', str(payload.complex_id) ?? '', str(payload.mosque_id) ?? '', str(payload.halaqa_id) ?? str(payload.circle_id) ?? ''].join(':');
      const assignmentId =
        Object.keys(state.assignments).find(
          (k) => str(payload.id) && state.assignments[k].mother_assignment_id === str(payload.id),
        ) ?? scopeKey;
      const existing = state.assignments[assignmentId];
      next.assignments = {
        ...state.assignments,
        [assignmentId]: {
          ...existing,
          ...definedFields(payload),
          halaqa_id: str(payload.halaqa_id) ?? str(payload.circle_id) ?? existing?.halaqa_id ?? null,
          mother_assignment_id: str(payload.id) ?? existing?.mother_assignment_id ?? null,
          id: assignmentId,
          person_id: personId,
          updated_seq: event.seq,
        },
      };
      break;
    }
    default: {
      // Structure (complex/mosque/circle upsert + disabled): retained in
      // the copy even when disabled, so list merging can hide the local
      // row without touching Yawm operational references to it.
      const structure = parseStructureEvent(event);
      if (structure) {
        const { entity, record } = structure;
        const key = entity === 'complex' ? 'complexes' : entity === 'mosque' ? 'mosques' : 'circles';
        const existing = (state[key] ?? {})[record.id];
        const aliases = new Set(existing?.aliases || []);
        if (existing?.name && record.name && existing.name !== record.name) {
          aliases.add(existing.name);
        }
        next[key] = {
          ...(state[key] ?? {}),
          [record.id]: {
            ...existing,
            ...record,
            // A partial event (e.g. disabled with only an id) never
            // erases the known name/parents.
            name: record.name ?? existing?.name ?? null,
            complex_id: record.complex_id ?? existing?.complex_id ?? null,
            mosque_id: record.mosque_id ?? existing?.mosque_id ?? null,
            complex_name: record.complex_name ?? existing?.complex_name ?? null,
            mosque_name: record.mosque_name ?? existing?.mosque_name ?? null,
            aliases: [...aliases],
          },
        };
      }
      break;
    }
      // Unknown/filtered event type: still advance lastAppliedSeq so polling
      // does not refetch it forever.
      break;
  }
  return next;
}

/**
 * Apply a batch in seq order regardless of input order. Already-applied
 * events are skipped, so this doubles as downtime catch-up: fetch everything
 * since lastAppliedSeq and pass it here.
 */
export function applyEvents(state: MotherSyncState, events: MotherSyncEvent[]): MotherSyncState {
  const ordered = [...events].sort((a, b) => a.seq - b.seq);
  let current = state;
  for (const event of ordered) current = applyEvent(current, event);
  return current;
}


/* ------------------------------------------------------------------ */
/* Resolve a local row to its mother person_id (direct deep links)     */
/* ------------------------------------------------------------------ */

export interface MotherPersonLookup {
  nationalId?: string | null;
  phone?: string | null;
  name?: string | null;
}

/** Digits only, Arabic-Indic/Eastern digits folded to ASCII. */
export function normalizeDigits(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
}

/** Saudi phone reduced to the subscriber digits (no 966 / leading 0). */
export function normalizePhone(value?: string | null): string {
  let digits = normalizeDigits(value);
  if (digits.startsWith('00966')) digits = digits.slice(5);
  else if (digits.startsWith('966') && digits.length > 9) digits = digits.slice(3);
  return digits.replace(/^0+/, '');
}

/** Name comparison form: diacritics/tatweel dropped, hamza/ya/ta variants folded. */
export function normalizePersonName(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625]/g, '\u0627')
    .replace(/\u0649/g, '\u064a')
    .replace(/\u0629/g, '\u0647')
    .replace(/\u0624/g, '\u0648')
    .replace(/\u0626/g, '\u064a')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

// Parsed-copy cache: many rows resolve on one screen, so re-reading/parsing
// localStorage per row would be wasteful. Keyed by the raw stored string.
let cachedRaw: string | null = null;
let cachedPeople: MotherPerson[] = [];

function peopleFromStorage(): MotherPerson[] {
  try {
    const raw =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem(MOTHER_SYNC_STORAGE_KEY) ??
          localStorage.getItem(MOTHER_SYNC_PREVIOUS_STORAGE_KEY) ??
          localStorage.getItem(MOTHER_SYNC_LEGACY_STORAGE_KEY)
        : null;
    if (raw === cachedRaw) return cachedPeople;
    cachedRaw = raw;
    cachedPeople = [];
    if (!raw) return cachedPeople;
    const parsed = JSON.parse(raw) as Partial<MotherSyncState>;
    const people = parsed?.people;
    if (people && typeof people === 'object') {
      cachedPeople = Object.entries(people)
        .filter(([, v]) => Boolean(v) && typeof v === 'object')
        .map(([key, v]) => ({ ...(v as MotherPerson), id: (v as MotherPerson).id || key }));
    }
    return cachedPeople;
  } catch {
    return [];
  }
}

function toPeopleList(
  source?: MotherSyncState | Record<string, MotherPerson> | MotherPerson[] | null,
): MotherPerson[] {
  if (!source) return peopleFromStorage();
  if (Array.isArray(source)) return source;
  const record =
    'people' in source && source.people && typeof source.people === 'object'
      ? (source as MotherSyncState).people
      : (source as Record<string, MotherPerson>);
  return Object.entries(record)
    .filter(([, v]) => Boolean(v) && typeof v === 'object')
    .map(([key, v]) => ({ ...v, id: v.id || key }));
}

/**
 * Find the mother person_id for a local row, from the light sync copy in
 * localStorage (`mother_sync_state_v1`, people keyed by mother id with
 * national_id/full_name/phone). Local rows carry no motherPersonId, so this
 * is what makes edit/disable open THAT person in the mother instead of a
 * generic page.
 *
 * Match order: (1) national_id, digits-normalized, exact; (2) phone AND
 * name, both normalized. Ambiguous matches (more than one distinct mother
 * id) return null rather than risk opening/disabling the wrong person, as
 * does no match (person not synced to the mother yet).
 *
 * `source` is injectable for tests; by default the localStorage copy is read.
 */
export function findMotherPersonId(
  lookup: MotherPersonLookup,
  source?: MotherSyncState | Record<string, MotherPerson> | MotherPerson[] | null,
): string | null {
  const people = toPeopleList(source);
  if (!people.length) return null;

  const uniqueId = (matches: MotherPerson[]): string | null => {
    const ids = [...new Set(matches.map((p) => p.id).filter(Boolean))];
    return ids.length === 1 ? ids[0] : null;
  };

  const nationalId = normalizeDigits(lookup.nationalId);
  if (nationalId) {
    const byNational = people.filter((p) => normalizeDigits(p.national_id) === nationalId);
    if (byNational.length) return uniqueId(byNational);
  }

  const phone = normalizePhone(lookup.phone);
  const name = normalizePersonName(lookup.name);
  if (phone && name) {
    const byPhoneName = people.filter(
      (p) => normalizePhone(p.phone) === phone && normalizePersonName(p.full_name) === name,
    );
    if (byPhoneName.length) return uniqueId(byPhoneName);
  }

  return null;
}

/* ------------------------------------------------------------------ */
/* Mother platform links (create / edit / disable live on the mother)  */
/* ------------------------------------------------------------------ */

export interface MotherSyncConfig {
  /** Mother frontend base URL — person-page links only (/person, /register). */
  baseUrl: string;
  /**
   * Full mother sync-events endpoint base URL (no query string), e.g. the
   * mother Supabase Edge Function .../functions/v1/sync-events. From
   * VITE_MOTHER_SYNC_EVENTS_URL; only when that is absent does it fall back
   * to {VITE_MOTHER_PLATFORM_URL}/sync/events (legacy same-host wiring,
   * which needs a rewrite/proxy on the mother frontend host).
   */
  syncEventsUrl: string;
  /** Read-only, platform-scoped sync key. Never a service-role/secret key. */
  syncKey: string;
}

/** Reads env names only; values are supplied by deployment, never hard-coded. */
export function getMotherSyncConfig(
  env: Record<string, string | undefined> = (import.meta as { env?: Record<string, string | undefined> }).env ?? {},
): MotherSyncConfig {
  const baseUrl = (env.VITE_MOTHER_PLATFORM_URL ?? '').trim().replace(/\/+$/, '');
  const syncEventsUrl =
    (env.VITE_MOTHER_SYNC_EVENTS_URL ?? '').trim().replace(/\/+$/, '') ||
    (baseUrl ? `${baseUrl}/sync/events` : '');
  return {
    baseUrl,
    syncEventsUrl,
    syncKey: (env.VITE_MOTHER_SYNC_KEY ?? '').trim(),
  };
}

export function isMotherConfigured(config: MotherSyncConfig = getMotherSyncConfig()): boolean {
  return Boolean(config.baseUrl);
}

export const MOTHER_REGISTER_PLATFORM = 'yawm';

export interface MotherPersonUrls {
  create: string;
  /** Direct link to this person in the mother; without an id it opens the
   *  mother person page with the action (person not synced yet). */
  edit: string;
  disable: string;
}

/**
 * Mother person-page URLs — direct deep link to ONE person:
 *   edit:    {base}/person?id=<motherId>&action=edit&platform=yawm&return=<current url>
 *   disable: {base}/person?id=<motherId>&action=disable&platform=yawm&return=<current url>
 *   create:  {base}/person?action=new&platform=yawm&return=<current url>
 * Without a mother id (person not in the mother yet) edit/disable still open
 * the mother person page carrying action/platform/return, just without id.
 * returnTo defaults to the current page so the mother sends the user back
 * to the origin screen. The mother shows the person's name and its own
 * edit/disable controls there; nothing is edited/disabled locally.
 */
export function motherPersonUrls(
  baseUrl: string,
  personId?: string | null,
  returnTo?: string,
): MotherPersonUrls {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const rt = returnTo ?? (typeof window !== 'undefined' ? window.location.href : '');
  const suffix = `platform=${MOTHER_REGISTER_PLATFORM}&return=${encodeURIComponent(rt)}`;
  const id = personId ? `id=${encodeURIComponent(personId)}&` : '';
  return {
    create: `${base}/person?action=new&${suffix}`,
    edit: `${base}/person?${id}action=edit&${suffix}`,
    disable: `${base}/person?${id}action=disable&${suffix}`,
  };
}

export const YAWM_PUBLIC_URL = 'https://aiyom-al-quraany.ai.studio';

/**
 * Public mother registration page (open, no login needed):
 *   {VITE_MOTHER_PLATFORM_URL}/register?platform=yawm&return=<url>
 * People are registered ONLY there; this platform has no local
 * add/create/register person form. returnTo defaults to the current page.
 */
export function motherRegisterUrl(baseUrl: string, returnTo?: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const rt = returnTo ?? (typeof window !== 'undefined' ? window.location.href : YAWM_PUBLIC_URL);
  return `${base}/register?platform=${MOTHER_REGISTER_PLATFORM}&return=${encodeURIComponent(rt)}`;
}

/** Shareable open registration link (رابط التسجيل): returns to Yawm home. */
export function motherOpenRegisterUrl(baseUrl: string): string {
  return motherRegisterUrl(baseUrl, YAWM_PUBLIC_URL);
}

/** Mother secure people page (identity edit/disable lives there only). */
export function motherPeopleUrl(baseUrl: string, returnTo?: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const rt = returnTo ?? (typeof window !== 'undefined' ? window.location.href : YAWM_PUBLIC_URL);
  return `${base}/person?platform=${MOTHER_REGISTER_PLATFORM}&return=${encodeURIComponent(rt)}`;
}

/* ------------------------------------------------------------------ */
/* Fetch adapter + polling (stub against the mother's events endpoint) */
/* ------------------------------------------------------------------ */

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface FetchMotherEventsOptions {
  sinceSeq: number;
  config?: MotherSyncConfig;
  fetchFn?: FetchFn;
  /** Platform identifier sent to the mother for event filtering/audit. */
  platform?: string;
}

/**
 * GET {VITE_MOTHER_SYNC_EVENTS_URL}?since=<seq>&platform=aiyom-al-quraany
 * with header x-mother-sync-key. The events endpoint is the mother Edge
 * Function (https://mtqiiaxrtitbhcxbltic.supabase.co/functions/v1/sync-events), NOT a path on the mother frontend; VITE_MOTHER_PLATFORM_URL
 * is only for person-page links. Fallback when VITE_MOTHER_SYNC_EVENTS_URL
 * is absent: {VITE_MOTHER_PLATFORM_URL}/sync/events (see getMotherSyncConfig).
 * Response: { events: [...] } (a bare array is also accepted defensively).
 */
export async function fetchMotherEvents(options: FetchMotherEventsOptions): Promise<MotherSyncEvent[]> {
  const config = options.config ?? getMotherSyncConfig();
  if (!config.syncEventsUrl) return [];
  const fetchFn = options.fetchFn ?? fetch;
  const platform = options.platform ?? 'aiyom-al-quraany';
  const url = `${config.syncEventsUrl}?since=${encodeURIComponent(String(options.sinceSeq))}&platform=${encodeURIComponent(platform)}`;
  const response = await fetchFn(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      ...(config.syncKey ? { 'x-mother-sync-key': config.syncKey } : {}),
    },
  });
  if (!response.ok) throw new Error(`mother sync fetch failed: HTTP ${response.status}`);
  const body: unknown = await response.json();
  const events = Array.isArray(body)
    ? body
    : Array.isArray((body as { events?: unknown })?.events)
      ? (body as { events: unknown[] }).events
      : [];
  return events.filter(
    (e): e is MotherSyncEvent =>
      Boolean(e) && typeof (e as MotherSyncEvent).seq === 'number' && typeof (e as MotherSyncEvent).type === 'string',
  );
}

/** One catch-up round: fetch everything after lastAppliedSeq and apply in order. */
export async function syncOnce(
  state: MotherSyncState,
  options: Omit<FetchMotherEventsOptions, 'sinceSeq'> = {},
): Promise<MotherSyncState> {
  const events = await fetchMotherEvents({ ...options, sinceSeq: state.lastAppliedSeq });
  return applyEvents(state, events);
}

/** Live-sync polling cadence while logged in and the tab is visible. */
export const MOTHER_SYNC_POLL_MS = 20_000;

export interface PollMotherSyncOptions extends Omit<FetchMotherEventsOptions, 'sinceSeq'> {
  intervalMs?: number;
  onState: (state: MotherSyncState) => void;
  onError?: (error: unknown) => void;
}

/**
 * Poll the mother for new events, applying each batch onto the latest state.
 * Returns a stop function. Errors are reported via onError and polling
 * continues, so a mother outage is healed by the next successful catch-up.
 */
export function pollMotherSync(
  initialState: MotherSyncState,
  options: PollMotherSyncOptions,
): () => void {
  let state = initialState;
  let stopped = false;
  let inFlight = false;
  const intervalMs = options.intervalMs ?? MOTHER_SYNC_POLL_MS;

  const tick = async () => {
    if (stopped || inFlight) return;
    // Pause while the tab is hidden; the visibility/focus runner catches up
    // immediately on return.
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    inFlight = true;
    try {
      const next = await syncOnce(state, options);
      if (!stopped && next !== state) {
        state = next;
        options.onState(state);
      }
    } catch (error) {
      options.onError?.(error);
    } finally {
      inFlight = false;
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}

/* ------------------------------------------------------------------ */
/* Mother people -> UI views, role mapping, merge with local rows      */
/* ------------------------------------------------------------------ */

/** Yawm roles (mirrors UserRole in src/types.ts; kept local to stay standalone). */
export type YawmRole =
  | 'system_admin' | 'complex_manager' | 'edu_supervisor' | 'admin_supervisor'
  | 'edu_coordinator' | 'admin_staff' | 'display' | 'teacher' | 'parent'
  | 'student' | 'supervisor' | 'coordinator'
  | 'financial_officer' | 'equipment_officer' | 'media_officer';

/**
 * Judges are teachers/supervisors, never a separate role (Mohammed's
 * correction): judging-committee membership/chair is an assignment given
 * to an existing teacher or supervisor. A legacy judge role arriving via
 * sync therefore normalizes to teacher — or stays supervisor when the
 * person's assignments also say supervisor (see motherPeopleViews).
 */
export const LEGACY_JUDGE_ROLES = new Set(['judge', 'chief_judge', 'committee_head']);
export function isLegacyJudgeRole(role?: string | null): boolean {
  if (!role) return false;
  return LEGACY_JUDGE_ROLES.has(String(role).trim().toLowerCase().replace(/[\s-]+/g, '_'));
}

const MOTHER_ROLE_MAP: Record<string, YawmRole> = {
  student: 'student',
  teacher: 'teacher',
  coordinator: 'coordinator',
  edu_coordinator: 'edu_coordinator',
  educational_coordinator: 'edu_coordinator',
  complex_coordinator: 'coordinator',
  supervisor: 'supervisor',
  edu_supervisor: 'edu_supervisor',
  educational_supervisor: 'edu_supervisor',
  admin_supervisor: 'admin_supervisor',
  edu_admin: 'admin_supervisor',
  general_supervisor: 'supervisor',
  admin: 'admin_staff',
  admin_staff: 'admin_staff',
  administrator: 'admin_staff',
  // «إداري» only: a legacy mosque-admin value is the same admin
  // (same function/interface on his mosque), never a separate role.
  mosque_admin: 'admin_staff',
  mosque_manager: 'admin_staff',
  financial_officer: 'financial_officer',
  finance: 'financial_officer',
  financial: 'financial_officer',
  equipment_officer: 'equipment_officer',
  equipment: 'equipment_officer',
  supplies_officer: 'equipment_officer',
  media_officer: 'media_officer',
  media: 'media_officer',
  system_admin: 'system_admin',
  platform_admin: 'system_admin',
  platform_manager: 'system_admin',
  super_admin: 'system_admin',
  complex_manager: 'complex_manager',
  complex_admin: 'complex_manager',
  // Legacy judge = teacher (committee duty, not a role of its own).
  judge: 'teacher',
  chief_judge: 'teacher',
  committee_head: 'teacher',
  parent: 'parent',
  guardian: 'parent',
  display: 'display',
  display_screen: 'display',
};

/** Map a mother canonical role to the Yawm role whose list shows the person. */
export function mapMotherRole(role?: string | null): YawmRole | null {
  if (!role) return null;
  const raw = String(role).trim();
  // Arabic platform-manager titles arriving as the role value itself:
  // «مدير منصة» / «مدير المنصة» / legacy «مدير النظام» are ONE role.
  if (raw === 'مدير منصة' || raw === 'مدير المنصة' || raw === 'مدير النظام') return 'system_admin';
  if (raw === 'مدير مجمع' || raw === 'مدير المجمع') return 'complex_manager';
  if (raw === 'منسق تعليمي') return 'edu_coordinator';
  if (raw === 'إداري') return 'admin_staff';
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
  return MOTHER_ROLE_MAP[key] ?? null;
}

/**
 * Is this role value / Arabic title the platform manager (مدير منصة)?
 * Yawm stores him as system_admin, القاعدة الأساسية as platform_admin,
 * and old rows may carry «مدير النظام» — all normalize to the same
 * login-capable platform manager, never a separate/lesser account.
 */
export function isPlatformManagerRoleValue(
  role?: string | null,
  roleTitle?: string | null,
): boolean {
  if (mapMotherRole(role) === 'system_admin') return true;
  const title = String(roleTitle ?? '').trim();
  return title === 'مدير منصة' || title === 'مدير المنصة' || title === 'مدير النظام';
}

export type MotherPersonStatus = 'pending' | 'active' | 'disabled';

const LINKED_STUDENT_KEYS = [
  'linked_student_id', 'linkedStudentId', 'linked_student_ids', 'linkedStudentIds',
  'student_id', 'studentId', 'student_ids', 'studentIds',
  'child_id', 'childId', 'children_ids', 'childrenIds', 'child_student_id',
];
const PARENT_PHONE_KEYS = [
  'parent_phone', 'parentPhone', 'guardian_phone', 'guardianPhone',
  'father_phone', 'fatherPhone', 'parent_mobile', 'parentMobile',
];

function collectIds(value: unknown, out: Set<string>): void {
  if (Array.isArray(value)) { for (const v of value) collectIds(v, out); return; }
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const id = str(o.id) ?? str(o.person_id) ?? str(o.student_id);
    if (id) out.add(id);
    return;
  }
  const t = str(value);
  if (!t) return;
  for (const part of t.split(/[،,;\s]+/)) if (part.trim()) out.add(part.trim());
}

function answersObject(source: Record<string, unknown>): Record<string, unknown> | null {
  const raw = source.answers ?? source.answer ?? source.extra ?? source.metadata;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string' && raw.trim().startsWith('{')) {
    try { const p = JSON.parse(raw); if (p && typeof p === 'object') return p; } catch { /* ignore */ }
  }
  return null;
}

/**
 * Mother student person_ids linked to a parent person, tolerant of every
 * field-name variant the mother may send (linked_student_id /
 * linkedStudentId / answers.{...} / assignment fields). Siblings share
 * one parent: every linked id is kept.
 */
export function extractLinkedStudentIds(
  person: MotherPerson,
  assignments: MotherAssignment[] = [],
): string[] {
  const out = new Set<string>();
  const sources: Array<Record<string, unknown>> = [
    person as Record<string, unknown>,
    ...assignments.map((a) => a as Record<string, unknown>),
  ];
  for (const src of sources) {
    for (const k of LINKED_STUDENT_KEYS) collectIds(src[k], out);
    const ans = answersObject(src);
    if (ans) for (const k of LINKED_STUDENT_KEYS) collectIds(ans[k], out);
  }
  out.delete(person.id);
  return [...out];
}

/** Parent phone carried on a student (or parent) payload, any variant. */
export function extractParentPhone(
  person: MotherPerson,
  assignments: MotherAssignment[] = [],
): string | null {
  const sources: Array<Record<string, unknown>> = [
    person as Record<string, unknown>,
    ...assignments.map((a) => a as Record<string, unknown>),
  ];
  for (const src of sources) {
    for (const k of PARENT_PHONE_KEYS) { const v = str(src[k]); if (v) return v; }
    const ans = answersObject(src);
    if (ans) for (const k of PARENT_PHONE_KEYS) { const v = str(ans[k]); if (v) return v; }
  }
  return null;
}

export interface MotherPersonView {
  motherId: string;
  name: string;
  nationalId: string;
  phone: string;
  birthDate?: string | null;
  gender?: string | null;
  status: MotherPersonStatus;
  pending: boolean;
  /** Every mapped Yawm role (person may hold several assignments). */
  roles: YawmRole[];
  primaryRole: YawmRole;
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  halqaId?: string | null;
  halqaName?: string | null;
  /** Parent views: mother person_ids of his linked student(s) (siblings share one parent). */
  linkedStudentIds: string[];
  /** Student views: his parent's phone when the payload carries it. */
  parentPhone?: string | null;
  assignments: MotherAssignment[];
  /** Second-role requests locked «في انتظار موافقة المشرف» (no access). */
  pendingApprovalAssignments: MotherAssignment[];
  /** Rejected second-role requests (owner is informed in UI). */
  rejectedAssignments: MotherAssignment[];
}

const PENDING_STATUSES = new Set(['pending', 'awaiting_approval', 'under_review', 'new']);

/**
 * A COMPLETE account (name + national id or phone + known role + the
 * scope that role needs) is ACTIVE directly — no pending badge, no
 * review step — even when a stale person/assignment copy still says
 * pending. «بانتظار الاعتماد» remains only for legacy/incomplete
 * records that are missing part of that data. Disabled/withdrawn
 * always wins over completeness (checked by the caller).
 */
export function isCompleteMotherAccount(
  person: MotherPerson,
  assignments: MotherAssignment[],
  roles: YawmRole[],
): boolean {
  // An auto-created parent may arrive nameless (named «ولي أمر الطالب
  // <name>» from his student); phone + linked student completes him.
  const namelessAutoParent =
    roles.includes('parent') &&
    normalizePhone(person.phone).length >= 9 &&
    extractLinkedStudentIds(person, assignments).length > 0;
  if (!String(person.full_name ?? '').trim() && !namelessAutoParent) return false;
  const hasNational = normalizeDigits(person.national_id).length === 10;
  const hasPhone = normalizePhone(person.phone).length >= 9;
  if (!hasNational && !hasPhone) return false;
  if (!roles.length) return false;
  const hasComplex = Boolean(
    str(person.complex_id) || str(person.complex_name) ||
    assignments.some((a) => str(a.complex_id) || str(a.complex_name)),
  );
  const hasMosque = Boolean(
    str(person.mosque_id) || str(person.mosque_name) ||
    assignments.some((a) => str(a.mosque_id) || str(a.mosque_name)),
  );
  const hasCircle = Boolean(
    str(person.halaqa_id) || str(person.circle_id) || str(person.halaqa_name) || str(person.circle_name) ||
    assignments.some((a) => str(a.halaqa_id) || str(a.circle_id) || str(a.halaqa_name) || str(a.circle_name)),
  );
  return roles.every((role) => {
    switch (role) {
      case 'system_admin':
        return true; // platform manager: no complex/mosque scope at all
      case 'complex_manager':
      case 'display':
      case 'financial_officer':
      case 'equipment_officer':
      case 'media_officer':
        return hasComplex;
      case 'student':
        return hasComplex && hasMosque && hasCircle;
      case 'parent':
        // Auto-created with his student: phone + linked student is
        // complete (complex/mosque come from the student); scope alone
        // also counts for legacy parent records.
        return hasPhone && (extractLinkedStudentIds(person, assignments).length > 0 || hasComplex || hasMosque);
      default:
        // teacher / coordinator / supervisors / admin: complex + mosque
        return hasComplex && hasMosque;
    }
  });
}

/**
 * Join people + assignments from the light copy into UI-ready views.
 * Status: disabled/withdrawn wins; a complete account is active
 * directly (no pending badge/review); pending remains only for
 * legacy/incomplete records flagged pending; otherwise active. Role comes from assignments first,
 * then a role/roles field on the person payload; a person with no known
 * role yet (assignment event not arrived) defaults to student so they are
 * visible as «بانتظار الاعتماد» instead of invisible — the exact bug this
 * fixes. Disabled people are returned with status 'disabled'; list merge
 * excludes them from active lists.
 */
export function motherPeopleViews(state: MotherSyncState): MotherPersonView[] {
  const byPerson = new Map<string, MotherAssignment[]>();
  for (const a of Object.values(state.assignments)) {
    const list = byPerson.get(a.person_id) ?? [];
    list.push(a);
    byPerson.set(a.person_id, list);
  }
  const views: MotherPersonView[] = Object.values(state.people)
    // person.deleted removed the record; tombstone filter is defensive so
    // a stale copy can never resurrect a deleted person as a ghost view.
    .filter((person) => state.deletedPersonIds?.[person.id] === undefined)
    .map((person) => {
    const allAssignments = byPerson.get(person.id) ?? [];
    const pendingApprovalAssignments = allAssignments.filter(
      (a) => String(a.approval_status ?? '').toLowerCase() === 'pending',
    );
    const rejectedAssignments = allAssignments.filter(
      (a) => String(a.approval_status ?? '').toLowerCase() === 'rejected',
    );
    // Pending/rejected second roles grant NOTHING: excluded from roles,
    // lists and the switcher until approval arrives via sync.
    const assignments = allAssignments.filter(
      (a) =>
        String(a.approval_status ?? '').toLowerCase() !== 'pending' &&
        String(a.approval_status ?? '').toLowerCase() !== 'rejected' &&
        String(a.status ?? 'active').toLowerCase() !== 'removed' &&
        !INACTIVE_STATUSES.has(String(a.status ?? 'active').toLowerCase()),
    );
    const roles: YawmRole[] = [];
    let legacyJudge = false;
    const pushRole = (r?: string | null) => {
      if (isLegacyJudgeRole(r)) {
        legacyJudge = true;
        return;
      }
      const mapped = mapMotherRole(r);
      if (mapped && !roles.includes(mapped)) roles.push(mapped);
    };
    for (const a of assignments) pushRole(a.role);
    pushRole(str(person.role));
    if (Array.isArray(person.roles)) for (const r of person.roles) pushRole(str(r));
    // Legacy judge: displayed as supervisor when an assignment says so,
    // otherwise as teacher — never as a separate judge category.
    if (legacyJudge && !roles.some((r) => r === 'teacher' || r === 'edu_supervisor' || r === 'admin_supervisor' || r === 'supervisor')) {
      roles.unshift('teacher');
    }

    const personStatusRaw = String(person.status ?? '').toLowerCase();
    const personStatus = personStatusRaw || 'active';
    // Disabled when the person is disabled OR every assignment is
    // disabled/removed (assignment-only disable must hide them too).
    const disabled =
      person.disabled ||
      INACTIVE_STATUSES.has(personStatus) ||
      (allAssignments.length > 0 && assignments.length === 0);
    // Approval is authoritative on the PERSON record: once the mother marks
    // the person active, a still-pending assignment copy must not keep the
    // «بانتظار الاعتماد» badge alive (stale-badge bug). Assignment-pending
    // only counts while the person status itself is pending or not yet known.
    const pendingFlagged =
      personStatusRaw !== 'active' &&
      (PENDING_STATUSES.has(personStatus) ||
        assignments.some((a) => PENDING_STATUSES.has(String(a.status ?? '').toLowerCase())));
    // Complete new accounts are active immediately in merged lists;
    // only incomplete legacy records keep the pending badge.
    const pending =
      !disabled && pendingFlagged && !isCompleteMotherAccount(person, assignments, roles);
    const first = assignments[0];
    const complexId = str(first?.complex_id) ?? str(person.complex_id);
    const mosqueId = str(first?.mosque_id) ?? str(person.mosque_id);
    return {
      motherId: person.id,
      name: str(person.full_name) ?? '',
      nationalId: str(person.national_id) ?? '',
      phone: str(person.phone) ?? '',
      birthDate: str(person.birth_date),
      gender: str(person.gender),
      status: disabled ? 'disabled' : pending ? 'pending' : 'active',
      pending,
      roles,
      primaryRole: roles[0] ?? 'student',
      complexId,
      complexName:
        str(first?.complex_name) ?? str(person.complex_name) ??
        (complexId ? str(state.complexes[complexId]?.name) : null),
      mosqueId,
      mosqueName:
        str(first?.mosque_name) ?? str(person.mosque_name) ??
        (mosqueId ? str(state.mosques[mosqueId]?.name) : null),
      halqaId: str(first?.halaqa_id) ?? str(first?.circle_id) ?? str(person.halaqa_id) ?? str(person.circle_id),
      halqaName:
        str(first?.halaqa_name) ?? str(first?.circle_name) ??
        str(person.halaqa_name) ?? str(person.circle_name),
      linkedStudentIds: extractLinkedStudentIds(person, assignments),
      parentPhone: extractParentPhone(person, assignments),
      assignments,
      pendingApprovalAssignments,
      rejectedAssignments,
    };
  });
  // Parent <-> student cross-fill (auto-created parents): a parent's
  // linked students inherit his phone as parentPhone (phone login +
  // واجهة أولياء الأمور filtering), siblings on one phone share ONE
  // parent view set (union of linked ids), and a nameless auto parent
  // is «ولي أمر الطالب <name>».
  const byMotherId = new Map(views.map((v) => [v.motherId, v]));
  const phoneKey = (v: MotherPersonView) => normalizePhone(v.phone);
  const linkedByPhone = new Map<string, Set<string>>();
  for (const v of views) {
    if (v.primaryRole !== 'parent') continue;
    const k = phoneKey(v);
    if (k.length < 9) continue;
    const set = linkedByPhone.get(k) ?? new Set<string>();
    for (const id of v.linkedStudentIds) set.add(id);
    linkedByPhone.set(k, set);
  }
  for (const v of views) {
    if (v.primaryRole !== 'parent') continue;
    const k = phoneKey(v);
    const union = k.length >= 9 ? linkedByPhone.get(k) : undefined;
    if (union) v.linkedStudentIds = [...union];
    const linkedStudents = v.linkedStudentIds
      .map((id) => byMotherId.get(id))
      .filter((x): x is MotherPersonView => Boolean(x));
    for (const stu of linkedStudents) {
      if (!stu.parentPhone && v.phone) stu.parentPhone = v.phone;
      if (!v.complexId && stu.complexId) { v.complexId = stu.complexId; v.complexName = stu.complexName; }
      if (!v.mosqueId && stu.mosqueId) { v.mosqueId = stu.mosqueId; v.mosqueName = stu.mosqueName; }
    }
    if (!v.name.trim() && linkedStudents[0]?.name) {
      v.name = linkedStudents.length > 1
        ? `ولي أمر الطالب ${linkedStudents[0].name} وإخوته`
        : `ولي أمر الطالب ${linkedStudents[0].name}`;
    }
  }
  return views;
}

export interface MyRoleApprovalState {
  pending: MotherAssignment[];
  rejected: MotherAssignment[];
  /** Approved/active mother assignments (switcher roles + scope). */
  active: MotherAssignment[];
}

/**
 * The logged-in person's own second-role state from the mother light
 * copy, matched by mother id, national id, or phone. Pending entries
 * render locked «في انتظار موافقة المشرف»; once approval syncs in
 * (20s poll / mother-sync-updated) they move to active with no re-login.
 */
export function myRoleApprovalState(
  state: MotherSyncState,
  me: { motherPersonId?: string | null; nationalId?: string | null; phone?: string | null },
): MyRoleApprovalState {
  const views = motherPeopleViews(state);
  const nid = normalizeDigits(me.nationalId);
  const phone = normalizePhone(me.phone);
  const view = views.find(
    (v) =>
      (me.motherPersonId && v.motherId === me.motherPersonId) ||
      (nid.length === 10 && normalizeDigits(v.nationalId) === nid) ||
      (phone.length >= 9 && normalizePhone(v.phone) === phone),
  );
  if (!view) return { pending: [], rejected: [], active: [] };
  return {
    pending: view.pendingApprovalAssignments,
    rejected: view.rejectedAssignments,
    active: view.assignments,
  };
}

/** Arabic label for a mother assignment role (switcher/locked chip). */
export function motherAssignmentRoleLabel(a: MotherAssignment): string {
  const label = str(a.role_label);
  if (label) return label;
  const mapped = mapMotherRole(a.role);
  return mapped ?? String(a.role ?? '');
}

export interface LocalPersonLike {
  id: string;
  motherPersonId?: string | null;
  nationalId?: string | null;
  phone?: string | null;
  name?: string | null;
  complexId?: string | null;
  mosqueId?: string | null;
}

export interface MotherMergeScope {
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  circleId?: string | null;
  circleName?: string | null;
  circles?: Array<{ id: string; name?: string | null }>;
  /** Local complexes/mosques for mother-id -> local-id translation by name. */
  complexes?: Array<{ id: string; name?: string | null }>;
  mosques?: Array<{ id: string; name?: string | null; complexId?: string | null }>;
  /**
   * Mother person_ids deleted in القاعدة الأساسية (person.deleted
   * tombstones). Local rows matched by mother id (motherPersonId or the
   * synthetic mother:<id> row id) are REMOVED from the merged list —
   * not hidden as disabled, not left as ordinary local ghosts.
   */
  deletedMotherIds?: Iterable<string>;
}

export interface MotherMergeResult<T> {
  /** Local rows (annotated when matched) + synthetic mother-only rows. */
  rows: T[];
  /** Views with no local row, already scope-filtered, for row synthesis. */
  motherOnly: MotherPersonView[];
  /** motherId -> matched local row id. */
  matchedLocalId: Map<string, string>;
  /** Translated local complex/mosque id per motherId (when resolvable). */
  localComplexId: Map<string, string>;
  localMosqueId: Map<string, string>;
}

function scopeDecision(
  view: MotherPersonView,
  scope: MotherMergeScope,
  translatedComplexId?: string,
  translatedMosqueId?: string,
  translatedCircleId?: string,
): boolean {
  // Exclude only on a POSITIVE mismatch (known name/id that is another
  // complex/mosque). Untranslatable mother ids (complex/mosque upsert not
  // emitted yet) stay visible in the scoped list rather than invisible —
  // visibility of a pending person is the bug being fixed; the badge marks
  // them as mother-sourced, and global accounts always show everyone.
  if (scope.complexId || scope.complexName) {
    if (translatedComplexId && scope.complexId && translatedComplexId !== scope.complexId) return false;
    if (
      view.complexName && scope.complexName &&
      normalizePersonName(view.complexName) !== normalizePersonName(scope.complexName)
    ) return false;
  }
  if (scope.mosqueId || scope.mosqueName) {
    if (translatedMosqueId && scope.mosqueId && translatedMosqueId !== scope.mosqueId) return false;
    if (
      view.mosqueName && scope.mosqueName &&
      normalizePersonName(view.mosqueName) !== normalizePersonName(scope.mosqueName)
    ) return false;
  }
  if (scope.circleId || scope.circleName) {
    if (translatedCircleId && scope.circleId && translatedCircleId !== scope.circleId) return false;
    if (
      view.halqaName && scope.circleName &&
      normalizePersonName(view.halqaName) !== normalizePersonName(scope.circleName)
    ) return false;
    // Known mother circle id that is not the scoped local circle and could
    // not be translated by name: only exclude when circles list proves the
    // scoped circle exists locally under a different id AND view has a name
    // mismatch (handled above); untranslatable ids stay visible (pending
    // visibility rule), matching complex/mosque behaviour.
  }
  return true;
}

/**
 * Merge mother views into a local people list.
 * Dedupe: mother id (row.motherPersonId / synthetic id), then national_id,
 * then phone+name. Matched local rows keep every local operational field;
 * `annotate` only stamps mother identity/status. Mother-only people are
 * returned for the caller to synthesize rows (disabled excluded).
 */
export function mergeMotherViews<T extends LocalPersonLike>(
  localRows: T[],
  views: MotherPersonView[],
  scope: MotherMergeScope = {},
  annotate?: (row: T, view: MotherPersonView) => T,
): MotherMergeResult<T> {
  const deletedIds = new Set(scope.deletedMotherIds ?? []);
  const isDeletedRow = (row: T): boolean =>
    Boolean(row.motherPersonId && deletedIds.has(row.motherPersonId)) ||
    (row.id.startsWith('mother:') && deletedIds.has(row.id.slice(7)));
  if (deletedIds.size) {
    localRows = localRows.filter((row) => !isDeletedRow(row));
    views = views.filter((view) => !deletedIds.has(view.motherId));
  }
  const byMotherId = new Map<string, T>();
  const byNational = new Map<string, T>();
  const byPhoneName = new Map<string, T>();
  for (const row of localRows) {
    if (row.motherPersonId) byMotherId.set(row.motherPersonId, row);
    if (row.id.startsWith('mother:')) byMotherId.set(row.id.slice(7), row);
    const nid = normalizeDigits(row.nationalId);
    if (nid && !byNational.has(nid)) byNational.set(nid, row);
    const phone = normalizePhone(row.phone);
    const name = normalizePersonName(row.name);
    if (phone && name && !byPhoneName.has(`${phone}|${name}`)) byPhoneName.set(`${phone}|${name}`, row);
  }
  const matchOf = (view: MotherPersonView): T | undefined =>
    byMotherId.get(view.motherId) ??
    (normalizeDigits(view.nationalId) ? byNational.get(normalizeDigits(view.nationalId)) : undefined) ??
    (normalizePhone(view.phone) && normalizePersonName(view.name)
      ? byPhoneName.get(`${normalizePhone(view.phone)}|${normalizePersonName(view.name)}`)
      : undefined);

  // Infer mother->local complex/mosque translation from matched peers and
  // from name equality with local records.
  const complexByMother = new Map<string, string>();
  const mosqueByMother = new Map<string, string>();
  for (const c of scope.complexes ?? []) {
    if (c.name) complexByMother.set(`name:${normalizePersonName(c.name)}`, c.id);
  }
  for (const m of scope.mosques ?? []) {
    if (m.name) mosqueByMother.set(`name:${normalizePersonName(m.name)}`, m.id);
  }
  const matchedLocalId = new Map<string, string>();
  const annotation = new Map<string, MotherPersonView>();
  for (const view of views) {
    const local = matchOf(view);
    if (!local) continue;
    matchedLocalId.set(view.motherId, local.id);
    annotation.set(local.id, view);
    if (view.complexId && local.complexId) complexByMother.set(view.complexId, local.complexId);
    if (view.mosqueId && local.mosqueId) mosqueByMother.set(view.mosqueId, local.mosqueId);
  }
  const translate = (
    motherId: string | null | undefined,
    name: string | null | undefined,
    map: Map<string, string>,
    locals?: Array<{ id: string }>,
  ): string | undefined => {
    if (motherId && locals?.some((l) => l.id === motherId)) return motherId;
    if (motherId && map.has(motherId)) return map.get(motherId);
    if (name) return map.get(`name:${normalizePersonName(name)}`);
    return undefined;
  };

  // Disable hides the person even when a local row exists; reactivation
  // (status active again) brings the same local row back.
  const rows = localRows
    .filter((row) => annotation.get(row.id)?.status !== 'disabled')
    .map((row) => {
      const view = annotation.get(row.id);
      return view && annotate ? annotate(row, view) : row;
    });
  const circleByMother = new Map<string, string>();
  for (const c of scope.circles ?? []) {
    if (c.name) circleByMother.set(`name:${normalizePersonName(c.name)}`, c.id);
  }
  const motherOnly: MotherPersonView[] = [];
  const localComplexId = new Map<string, string>();
  const localMosqueId = new Map<string, string>();
  for (const view of views) {
    const cId = translate(view.complexId, view.complexName, complexByMother, scope.complexes);
    const mId = translate(view.mosqueId, view.mosqueName, mosqueByMother, scope.mosques);
    if (cId) localComplexId.set(view.motherId, cId);
    if (mId) localMosqueId.set(view.motherId, mId);
    if (matchedLocalId.has(view.motherId)) continue;
    if (view.status === 'disabled') continue; // hidden from active lists
    const circleId = translate(view.halqaId, view.halqaName, circleByMother, scope.circles);
    if (!scopeDecision(view, scope, cId, mId, circleId)) continue;
    motherOnly.push(view);
  }
  return { rows, motherOnly, matchedLocalId, localComplexId, localMosqueId };
}

/**
 * Stamp a matched local row with the mother's identity fields so an edit
 * event (name/phone/national id) is reflected in the list immediately,
 * while local operational fields (track, halqa, grades…) are preserved.
 */
export function applyMotherViewToLocalRow<T extends LocalPersonLike & Record<string, unknown>>(
  row: T,
  view: MotherPersonView,
): T {
  return {
    ...row,
    motherPersonId: row.motherPersonId || view.motherId,
    motherStatus: view.status,
    fromMother: true,
    ...(view.name ? { name: view.name } : {}),
    ...(view.phone ? { phone: view.phone } : {}),
    ...(view.nationalId ? { nationalId: view.nationalId } : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Scoped registration invite (رابط التسجيل المقيّد بالمستخدم)        */
/* ------------------------------------------------------------------ */

export interface MotherInviteCreator {
  /** Local Yawm account id of the logged-in user. */
  id?: string | null;
  /** Mother person_id when this account is synced from القاعدة الأساسية. */
  motherPersonId?: string | null;
  name?: string | null;
  phone?: string | null;
  /** Same as phone; the contract field name sent to القاعدة الأساسية. */
  mobile?: string | null;
  nationalId?: string | null;
  /** Yawm role of the logged-in user (active role when switched). */
  role?: string | null;
  /** Primary account role before any role-view switching. */
  primaryRole?: string | null;
  /** Arabic role title as shown in Yawm (e.g. «مدير النظام»). */
  roleTitle?: string | null;
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  /** Every mosque the creator is assigned to (>1 = mosque NOT known). */
  mosqueIds?: string[] | null;
  circleId?: string | null;
  circleName?: string | null;
}

/**
 * Fixed-role registration invite (رابط مباشر لدور واحد): the register page
 * offers NO role choice — fixed_role + scope are enforced server-side by
 * القاعدة الأساسية, capped by the creator's role there.
 */
/**
 * Roles offered as direct links in the «روابط التسجيل» panel — exactly
 * these eight. Financial / equipment / media / parent / judge / viewer
 * links were deleted for good: a parent is auto-created with his student
 * (never a registration link), and «العارض» is the original display
 * screen, not a registrable account.
 */
/** Legacy mosque-admin values: the same «إداري» (admin_staff), not a role. */
export function isLegacyMosqueAdminFixedRole(role?: string | null): boolean {
  if (!role) return false;
  const key = String(role).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return key === 'mosque_admin' || key === 'mosque_manager' || String(role).trim() === 'إداري مسجد';
}

export type RegistrationFixedRole =
  | 'student'
  | 'teacher'
  | 'admin_staff'
  | 'edu_coordinator'
  | 'edu_supervisor'
  | 'edu_admin'
  | 'complex_manager'
  | 'system_admin';

/** Fixed roles deleted from the panel: never sent to registration-invites. */
export const DELETED_REGISTRATION_ROLES: ReadonlySet<string> = new Set([
  'financial_officer', 'equipment_officer', 'media_officer', 'parent', 'viewer',
]);

export type RegistrationScopeField = 'complex' | 'mosque' | 'circle';

export interface RegistrationRoleOption {
  fixedRole: RegistrationFixedRole;
  /** Short role label (طالب/معلم/…). */
  label: string;
  /** Direct-link label (رابط الطلاب/رابط المعلمين/…). */
  linkLabel: string;
  /**
   * Smart scope fields for this target role — the link-generation UI shows
   * exactly these, and the invite request strips everything else:
   * student complex+mosque+circle; teacher complex+mosque(+circle);
   * admin complex+mosque, NO circle; coordinator/supervisor
   * complex(+mosque), no circle; complex manager complex only; platform
   * manager (system_admin) NO complex/mosque/circle fields at all.
   */
  scopeFields: RegistrationScopeField[];
  /** Fields shown but optional (teacher circle, coordinator mosque…). */
  optionalScopeFields?: RegistrationScopeField[];
}

export const REGISTRATION_ROLE_OPTIONS: RegistrationRoleOption[] = [
  { fixedRole: 'student', label: 'طالب', linkLabel: 'رابط الطلاب', scopeFields: ['complex', 'mosque', 'circle'] },
  { fixedRole: 'teacher', label: 'معلم', linkLabel: 'رابط المعلمين', scopeFields: ['complex', 'mosque', 'circle'], optionalScopeFields: ['circle'] },
  { fixedRole: 'admin_staff', label: 'إداري', linkLabel: 'رابط الإداريين', scopeFields: ['complex', 'mosque'] },
  { fixedRole: 'edu_coordinator', label: 'منسق تعليمي', linkLabel: 'رابط المنسقين', scopeFields: ['complex', 'mosque'] },
  { fixedRole: 'edu_supervisor', label: 'مشرف تعليمي', linkLabel: 'رابط المشرفين التعليميين', scopeFields: ['complex', 'mosque'], optionalScopeFields: ['mosque'] },
  { fixedRole: 'edu_admin', label: 'مشرف إداري', linkLabel: 'رابط المشرفين الإداريين', scopeFields: ['complex', 'mosque'], optionalScopeFields: ['mosque'] },
  { fixedRole: 'complex_manager', label: 'مدير مجمع', linkLabel: 'رابط مدراء المجمعات', scopeFields: ['complex'] },
  { fixedRole: 'system_admin', label: 'مدير منصة', linkLabel: 'رابط مدراء المنصة', scopeFields: [] },
];

/** Smart scope fields for a target role (unknown role: complex+mosque). */
export function registrationScopeFields(
  fixedRole?: string | null,
): RegistrationScopeField[] {
  // A stale mosque-admin fixed role is the admin link (complex+mosque).
  const normalized = isLegacyMosqueAdminFixedRole(fixedRole) ? 'admin_staff' : fixedRole;
  const option = REGISTRATION_ROLE_OPTIONS.find((o) => o.fixedRole === normalized);
  if (option) return [...option.scopeFields];
  return ['complex', 'mosque'];
}

/** Roles whose link MUST carry both a complex AND a mosque. */
export const MANDATORY_COMPLEX_MOSQUE_ROLES: ReadonlySet<string> = new Set([
  'edu_coordinator', 'coordinator', 'admin_staff', 'admin',
]);

/**
 * UI/request validation for link generation: a coordinator
 * (منسق تعليمي) or admin (إداري) link is never generated without BOTH
 * a chosen complex and a chosen mosque — neither is optional.
 * Returns an Arabic error message, or null when generation may proceed.
 */
export function validateRegistrationScope(
  fixedRole: string | null | undefined,
  scope: {
    complexId?: string | null; complexName?: string | null;
    mosqueId?: string | null; mosqueName?: string | null;
    circleId?: string | null; circleName?: string | null;
  },
  options: { circlesAvailable?: boolean } = {},
): string | null {
  const normalized = isLegacyMosqueAdminFixedRole(fixedRole) ? 'admin_staff' : fixedRole;
  if (!normalized) return null;
  const has = (f: RegistrationScopeField) =>
    Boolean(f === 'complex' ? scope.complexId?.trim() || scope.complexName?.trim()
      : f === 'mosque' ? scope.mosqueId?.trim() || scope.mosqueName?.trim()
      : scope.circleId?.trim() || scope.circleName?.trim());
  const label =
    normalized === 'student' ? 'الطالب'
    : normalized === 'teacher' ? 'المعلم'
    : normalized === 'admin_staff' || normalized === 'admin' ? 'الإداري'
    : normalized === 'edu_coordinator' || normalized === 'coordinator' ? 'المنسق التعليمي'
    : normalized === 'edu_supervisor' || normalized === 'edu_admin' ? 'المشرف'
    : normalized === 'complex_manager' ? 'مدير المجمع'
    : null;
  if (!label) return null;
  if (normalized === 'complex_manager') {
    return has('complex') ? null : 'اختيار المجمع إلزامي لإنشاء رابط مدير المجمع — لا يمكن توليد الرابط بدونه.';
  }
  if (normalized === 'edu_supervisor' || normalized === 'edu_admin') {
    return has('complex') ? null : `اختيار المجمع إلزامي لإنشاء رابط ${label} — لا يمكن توليد الرابط بدونه.`;
  }
  if (!has('complex') && !has('mosque')) return `اختيار المجمع والمسجد إلزامي لإنشاء رابط ${label} — لا يمكن توليد الرابط بدونهما.`;
  if (!has('complex')) return `اختيار المجمع إلزامي لإنشاء رابط ${label} — لا يمكن توليد الرابط بدونه.`;
  if (!has('mosque')) return `اختيار المسجد إلزامي لإنشاء رابط ${label} — لا يمكن توليد الرابط بدونه.`;
  // Student/teacher: circle is part of the scope whenever the chosen
  // mosque HAS circles; a mosque with no circles skips the step.
  if ((normalized === 'student' || normalized === 'teacher') &&
      options.circlesAvailable === true && !has('circle')) {
    return `اختيار الحلقة إلزامي لإنشاء رابط ${label} — حدد الحلقة للذين سيسجلون من هذا الرابط.`;
  }
  return null;
}

/**
 * Roles the logged-in user may hand out direct links for (client mirror of
 * the server caps in القاعدة الأساسية, which stay authoritative):
 * platform manager all; complex manager his complex's people (not another
 * complex manager); supervisor +coordinator over student/teacher;
 * coordinator / admin student+teacher; teacher students;
 * everyone else (student/parent/financial/equipment/media/display)
 * creates no links. The panel itself offers only the eight roles in
 * REGISTRATION_ROLE_OPTIONS for every creator.
 */
export function allowedRegistrationRoles(
  creatorRole?: string | null,
): RegistrationRoleOption[] {
  const rawRole = String(creatorRole ?? '').trim().toLowerCase();
  // A legacy judge account is a teacher for link caps too, and a legacy
  // mosque-admin account is simply an admin (student+teacher ceiling).
  const role = isLegacyJudgeRole(rawRole)
    ? 'teacher'
    : isLegacyMosqueAdminFixedRole(rawRole) || rawRole === 'admin'
      ? 'admin_staff'
      : rawRole;
  const pick = (roles: RegistrationFixedRole[]) =>
    REGISTRATION_ROLE_OPTIONS.filter((o) => roles.includes(o.fixedRole));
  switch (role) {
    case 'system_admin':
    case 'platform_admin':
    case 'super_admin':
      return [...REGISTRATION_ROLE_OPTIONS];
    case 'complex_manager':
      // His complex's people only: never another complex manager and
      // never a platform manager (system_admin is platform-manager-only).
      return REGISTRATION_ROLE_OPTIONS.filter(
        (o) => o.fixedRole !== 'complex_manager' && o.fixedRole !== 'system_admin',
      );
    case 'edu_supervisor':
    case 'admin_supervisor':
    case 'edu_admin':
    case 'supervisor':
      return pick(['student', 'teacher', 'edu_coordinator']);
    case 'edu_coordinator':
    case 'coordinator':
    case 'admin_staff':
      return pick(['student', 'teacher']);
    case 'teacher':
      return pick(['student']);
    default:
      return [];
  }
}

/* ------------------------------------------------------------------ */
/* Section-only registration links (روابط حسب القسم فقط)               */
/* ------------------------------------------------------------------ */

/**
 * Which screen section a registration-links panel sits in. Mohammed's
 * rule: a section shows ONLY its own links — students section the
 * student link, teachers section the teacher link, staff/supervisors
 * section the staff links (edu/admin supervisors + coordinators +
 * admins). The full all-links panel exists ONLY on the accounts/links
 * management page and ONLY for the platform manager.
 */
export type RegistrationLinkSection = 'students' | 'teachers' | 'staff' | 'accounts';

export const SECTION_REGISTRATION_ROLES: Record<RegistrationLinkSection, RegistrationFixedRole[]> = {
  students: ['student'],
  teachers: ['teacher'],
  staff: ['edu_supervisor', 'edu_admin', 'edu_coordinator', 'admin_staff'],
  accounts: REGISTRATION_ROLE_OPTIONS.map((o) => o.fixedRole),
};

/** True only for the platform manager (مدير المنصة), every alias. */
export function isPlatformManagerCreatorRole(creatorRole?: string | null): boolean {
  return allowedRegistrationRoles(creatorRole).length === REGISTRATION_ROLE_OPTIONS.length;
}

/**
 * Links visible in a section: the section's roles intersected with the
 * creator's caps (teacher: student only; coordinator/admin:
 * student+teacher in their sections; supervisors: +coordinator in the
 * staff section; complex manager: all his allowed per section;
 * platform manager: all). The accounts section (full panel) is
 * platform-manager-only — everyone else gets no panel there.
 */
export function registrationRolesForSection(
  creatorRole: string | null | undefined,
  section: RegistrationLinkSection,
  restrict?: RegistrationFixedRole[] | null,
): RegistrationRoleOption[] {
  if (section === 'accounts' && !isPlatformManagerCreatorRole(creatorRole)) return [];
  const sectionRoles = SECTION_REGISTRATION_ROLES[section];
  // Section order (staff: supervisors, then coordinators, then admins).
  return sectionRoles
    .map((role) => allowedRegistrationRoles(creatorRole).find((o) => o.fixedRole === role))
    .filter(
      (o): o is RegistrationRoleOption =>
        Boolean(o) && (!restrict || restrict.includes(o!.fixedRole)),
    );
}

/**
 * Scope fields that MUST be specified before a link is generated
 * (pressing فتح/نسخ asks for them in a themed dialog when missing):
 * student/teacher/admin/coordinator need complex+mosque, supervisors
 * and complex manager need the complex (supervisor mosque optional),
 * platform manager needs nothing.
 */
export function requiredRegistrationScopeFields(
  fixedRole?: string | null,
): RegistrationScopeField[] {
  const normalized = isLegacyMosqueAdminFixedRole(fixedRole) ? 'admin_staff' : fixedRole;
  switch (normalized) {
    case 'student':
    case 'teacher':
    case 'admin_staff':
    case 'edu_coordinator':
      return ['complex', 'mosque'];
    case 'edu_supervisor':
    case 'edu_admin':
    case 'complex_manager':
      return ['complex'];
    case 'system_admin':
    case 'platform_admin':
      return [];
    default:
      return normalized ? ['complex', 'mosque'] : [];
  }
}

export interface RegistrationScopeValues {
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  circleId?: string | null;
  circleName?: string | null;
}

const scopeFieldSpecified = (
  field: RegistrationScopeField,
  scope: RegistrationScopeValues,
): boolean =>
  Boolean(
    (field === 'complex'
      ? scope.complexId?.trim() || scope.complexName?.trim()
      : field === 'mosque'
        ? scope.mosqueId?.trim() || scope.mosqueName?.trim()
        : scope.circleId?.trim() || scope.circleName?.trim()),
  );

/**
 * Fields the scope dialog must ask for before generating this link:
 * every required field not yet specified, plus optional fields of the
 * role (student/teacher circle, supervisor mosque) when a dialog is
 * already needed — so one dialog settles the whole scope. Empty array
 * = generate immediately, no dialog.
 *
 * Circle rule (student/teacher links, ANY creator — admin included):
 * when the chosen mosque HAS circles (`circlesAvailable: true`) and no
 * circle is specified yet, the dialog opens for the circle alone
 * («حدد الحلقة للذين سيسجلون من هذا الرابط») even when complex+mosque
 * are already locked by the screen/creator — previously that case
 * generated immediately and the circle was never asked. When the
 * mosque has NO circles (`circlesAvailable: false`) the circle is
 * never asked/shown. `undefined` = mosque not chosen yet, availability
 * unknown: the circle rides along with the mosque dialog and the UI
 * hides it if the picked mosque turns out to have no circles.
 */
export function registrationScopeDialogFields(
  fixedRole: string | null | undefined,
  scope: RegistrationScopeValues,
  options: { circlesAvailable?: boolean } = {},
): RegistrationScopeField[] {
  const fields = registrationScopeFields(fixedRole).filter(
    (f) => f !== 'circle' || options.circlesAvailable !== false,
  );
  const required = requiredRegistrationScopeFields(fixedRole);
  const missingRequired = required.filter((f) => !scopeFieldSpecified(f, scope));
  if (!missingRequired.length) {
    return options.circlesAvailable === true &&
      fields.includes('circle') &&
      !scopeFieldSpecified('circle', scope)
      ? ['circle']
      : [];
  }
  return fields.filter(
    (f) => missingRequired.includes(f) || !scopeFieldSpecified(f, scope),
  );
}

/**
 * Scope already KNOWN from the creator's own account — auto-filled and
 * locked, never asked: his complex, his mosque ONLY when it is unique
 * (a multi-mosque supervisor/coordinator/admin must choose which of
 * HIS mosques the link is for; his first mosque is never silently
 * used), and his circle (teacher). Unknown fields stay null.
 */
export function knownCreatorScope(creator: MotherInviteCreator): RegistrationScopeValues {
  const mosqueIds = [...new Set((creator.mosqueIds ?? []).filter(Boolean))];
  const uniqueMosqueId =
    mosqueIds.length > 1 ? null : creator.mosqueId ?? mosqueIds[0] ?? null;
  return {
    complexId: creator.complexId ?? null,
    complexName: creator.complexName ?? null,
    mosqueId: uniqueMosqueId,
    mosqueName: uniqueMosqueId ? creator.mosqueName ?? null : null,
    circleId: creator.circleId ?? null,
    circleName: creator.circleName ?? null,
  };
}

export interface RegistrationScopeOptionLike {
  id: string;
  name: string;
  complexId?: string | null;
  mosqueId?: string | null;
}

const dedupeOptions = <T extends RegistrationScopeOptionLike>(options: T[]): T[] => {
  const seen = new Set<string>();
  return options.filter((o) => o?.id && o?.name && !seen.has(o.id) && seen.add(o.id));
};

/** Cascading lists: mosques of the chosen complex only. */
export function mosquesForComplex<T extends RegistrationScopeOptionLike>(
  mosques: T[] | undefined,
  complexId?: string | null,
): T[] {
  // Strict once a complex is chosen: a mosque whose complex is unknown
  // or different is NOT a mosque of the chosen complex (listing it was
  // the «wrong mosques in the admin dialog» bug). Callers fill the
  // parent from the scope-list nesting / synced structure first.
  return dedupeOptions(mosques ?? []).filter(
    (m) => !complexId || m.complexId === complexId,
  );
}

/** Cascading lists: circles of the chosen mosque (and complex) only. */
export function circlesForMosque<T extends RegistrationScopeOptionLike>(
  circles: T[] | undefined,
  mosqueId?: string | null,
  complexId?: string | null,
): T[] {
  return dedupeOptions(circles ?? []).filter(
    (c) =>
      (!mosqueId || c.mosqueId === mosqueId) &&
      (!complexId || !c.complexId || c.complexId === complexId),
  );
}

/**
 * Does the chosen mosque have circles? true/false when the mosque is
 * chosen; undefined while it is not (the circle step then rides along
 * and is skipped if the picked mosque turns out to have none). No
 * circle list passed at all = false (never ask an empty step).
 */
export function circlesAvailableForScope(
  fixedRole: string | null | undefined,
  scope: RegistrationScopeValues,
  circles: RegistrationScopeOptionLike[] | undefined,
): boolean | undefined {
  if (!registrationScopeFields(fixedRole).includes('circle')) return undefined;
  if (!circles?.length) return false;
  if (!scope.mosqueId) return undefined;
  return circlesForMosque(circles, scope.mosqueId, scope.complexId).length > 0;
}

/**
 * Single-option preselection, cascading: when a dialog field has
 * exactly ONE possible option it is preselected (and still shown in
 * the dialog) — complex first, then that complex's only mosque, then
 * that mosque's only circle. Already-chosen values are never replaced.
 */
export function preselectSingleScopeOptions(
  scope: RegistrationScopeValues,
  fields: RegistrationScopeField[],
  lists: {
    complexes?: RegistrationScopeOptionLike[];
    mosques?: RegistrationScopeOptionLike[];
    circles?: RegistrationScopeOptionLike[];
  },
): RegistrationScopeValues {
  const next: RegistrationScopeValues = { ...scope };
  if (fields.includes('complex') && !next.complexId) {
    const complexes = dedupeOptions(lists.complexes ?? []);
    if (complexes.length === 1) {
      next.complexId = complexes[0].id;
      next.complexName = complexes[0].name;
    }
  }
  if (fields.includes('mosque') && !next.mosqueId && next.complexId) {
    const mosques = mosquesForComplex(lists.mosques, next.complexId);
    if (mosques.length === 1) {
      next.mosqueId = mosques[0].id;
      next.mosqueName = mosques[0].name;
    }
  }
  if (fields.includes('circle') && !next.circleId && next.mosqueId) {
    const circles = circlesForMosque(lists.circles, next.mosqueId, next.complexId);
    if (circles.length === 1) {
      next.circleId = circles[0].id;
      next.circleName = circles[0].name;
    }
  }
  return next;
}

/**
 * May the scope dialog confirm? Every required field shown is filled,
 * and the student/teacher circle is filled whenever the chosen
 * mosque has circles (skipped entirely when it has none).
 */
export function registrationScopeDialogReady(
  fixedRole: string | null | undefined,
  draft: RegistrationScopeValues,
  fields: RegistrationScopeField[],
  circles: RegistrationScopeOptionLike[] | undefined,
): boolean {
  const circlesAvailable = circlesAvailableForScope(fixedRole, draft, circles);
  if (validateRegistrationScope(fixedRole, draft, { circlesAvailable })) return false;
  return fields.every(
    (f) => f !== 'circle' || circlesAvailable !== true || scopeFieldSpecified('circle', draft),
  );
}

/**
 * Merge the screen/dialog scope into the creator snapshot so the
 * creator payload always sends complex/mosque/circle NAMES + IDS
 * together (server auto-resolution): a complete creator pair wins
 * (his own identity); an incomplete pair (id without name, or name
 * without id) is replaced by the screen pair when that pair is
 * complete, and a missing half is filled from a matching screen pair.
 */
export function mergeCreatorScope(
  creator: MotherInviteCreator,
  scope: RegistrationScopeValues,
): MotherInviteCreator {
  const pair = (
    creatorId: string | null | undefined,
    creatorName: string | null | undefined,
    scopeId: string | null | undefined,
    scopeName: string | null | undefined,
  ): { id: string | null; name: string | null } => {
    if (creatorId && creatorName) return { id: creatorId, name: creatorName };
    if (scopeId && scopeName) {
      // Same place: keep the creator id, take the known name.
      if (creatorId && creatorId === scopeId) return { id: creatorId, name: scopeName };
      if (creatorName && creatorName === scopeName) return { id: scopeId, name: creatorName };
      if (!creatorId && !creatorName) return { id: scopeId, name: scopeName };
      // Creator pair is half-known and points elsewhere: the explicit
      // screen/dialog choice is the resolvable one.
      return { id: scopeId, name: scopeName };
    }
    return { id: creatorId ?? scopeId ?? null, name: creatorName ?? scopeName ?? null };
  };
  const complex = pair(creator.complexId, creator.complexName, scope.complexId, scope.complexName);
  const mosque = pair(creator.mosqueId, creator.mosqueName, scope.mosqueId, scope.mosqueName);
  const circle = pair(creator.circleId, creator.circleName, scope.circleId, scope.circleName);
  return {
    ...creator,
    complexId: complex.id,
    complexName: complex.name,
    mosqueId: mosque.id,
    mosqueName: mosque.name,
    circleId: circle.id,
    circleName: circle.name,
  };
}

/** Fixed role + scope sent to registration-invites (all optional). */
export interface FixedRoleInviteScope {
  fixedRole?: RegistrationFixedRole | string | null;
  scopeComplexId?: string | null;
  scopeComplexName?: string | null;
  scopeMosqueId?: string | null;
  scopeMosqueName?: string | null;
  /** Circle (حلقة) scope — students/teachers. */
  scopeCircleId?: string | null;
  scopeCircleName?: string | null;
  /** Full current Yawm URL (incl. ?tab=…) to return to after registering. */
  returnUrl?: string | null;
}

/** Canonical creator role the mother enforces scope by. */
export function canonicalCreatorRole(creator: MotherInviteCreator): string {
  const role = String(creator.role ?? '').trim().toLowerCase();
  // «مدير النظام» in Yawm (system_admin) IS the platform manager:
  // القاعدة الأساسية knows him only as platform_admin. Sending the raw
  // Yawm name left the creator unidentified there and invite creation
  // failed (then the UI silently opened the generic register page).
  if (
    role === 'system_admin' || role === 'platform_admin' || role === 'platform_manager' || role === 'super_admin' ||
    role === 'مدير النظام' || role === 'مدير المنصة' || role === 'مدير منصة' ||
    (isPlatformManagerRoleValue(null, creator.roleTitle) && !role)
  ) return 'platform_admin';
  // «إداري» is the only admin role, mosque-bound or not: the creator is
  // sent as admin_staff and القاعدة الأساسية restricts his link to
  // student+teacher in his mosque/complex scope automatically. A legacy
  // mosque-admin creator value normalizes to the same admin.
  if (role === 'admin_staff' || role === 'admin' || isLegacyMosqueAdminFixedRole(role)) return 'admin_staff';
  if (role === 'display' || role === 'display_screen') return 'display';
  if (role === 'edu_coordinator' || role === 'coordinator') return 'edu_coordinator';
  if (role === 'edu_supervisor' || role === 'supervisor') return 'edu_supervisor';
  // مشرف إداري is edu_admin in القاعدة الأساسية — NOT edu_supervisor.
  if (role === 'edu_admin' || role === 'admin_supervisor') return 'edu_admin';
  if (isLegacyJudgeRole(role)) return 'teacher';
  return role || 'display';
}

/**
 * Full creator payload sent to القاعدة الأساسية edge functions
 * (registration-invites / person-action / structure-action): contract
 * fields + the flat aliases the mother already reads, complex/mosque/
 * circle as name+id pairs. One shape everywhere so the mother resolves
 * the creator the same way for every action.
 */
export function buildMotherCreatorPayload(
  creator: MotherInviteCreator,
): Record<string, unknown> {
  const creatorRole = canonicalCreatorRole(creator);
  const mosqueIds = [...new Set((creator.mosqueIds ?? []).filter(Boolean))];
  return {
    id: creator.id ?? '',
    mother_person_id: creator.motherPersonId ?? '',
    motherPersonId: creator.motherPersonId ?? '',
    name: creator.name ?? '',
    mobile: creator.mobile ?? creator.phone ?? '',
    phone: creator.phone ?? creator.mobile ?? '',
    nationalId: creator.nationalId ?? '',
    national_id: creator.nationalId ?? '',
    role: creatorRole,
    yawm_role: creator.role ?? '',
    primary_role: creator.primaryRole ?? creator.role ?? '',
    role_title: creator.roleTitle ?? '',
    is_platform_manager: creatorRole === 'platform_admin',
    complex: { id: creator.complexId ?? '', name: creator.complexName ?? '' },
    mosque: { id: creator.mosqueId ?? '', name: creator.mosqueName ?? '' },
    circle: { id: creator.circleId ?? '', name: creator.circleName ?? '' },
    complex_id: creator.complexId ?? '',
    complex_name: creator.complexName ?? '',
    mosque_id: creator.mosqueId ?? '',
    mosque_name: creator.mosqueName ?? '',
    circle_id: creator.circleId ?? '',
    circle_name: creator.circleName ?? '',
    ...(mosqueIds.length ? { mosque_ids: mosqueIds } : {}),
  };
}

/** Canonical fixed_role sent to registration-invites (system_admin -> platform_admin). */
export function canonicalFixedRole(fixedRole?: string | null): string | null {
  if (!fixedRole) return null;
  if (isLegacyJudgeRole(fixedRole)) return 'teacher';
  // Stale mosque-admin link = admin link (same role, complex+mosque).
  if (isLegacyMosqueAdminFixedRole(fixedRole)) return 'admin_staff';
  if (fixedRole === 'system_admin' || fixedRole === 'super_admin') return 'platform_admin';
  if (fixedRole === 'admin_supervisor') return 'edu_admin';
  return fixedRole;
}

/**
 * Derive the registration-invites Edge Function from the sync-events one:
 * …/functions/v1/sync-events -> …/functions/v1/registration-invites.
 * Legacy same-host fallback URLs yield '' (caller shows the real error;
 * there is NO generic-register fallback).
 */
export function registrationInvitesUrl(config: MotherSyncConfig = getMotherSyncConfig()): string {
  const url = config.syncEventsUrl.trim().replace(/\/+$/, '');
  if (!url.includes('/functions/v1/')) return '';
  return url.replace(/\/[^/]+$/, '/registration-invites');
}

export interface ScopedInviteRequest {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** Build the POST to the mother registration-invites function (pure). */
export function buildScopedInviteRequest(
  creator: MotherInviteCreator,
  config: MotherSyncConfig = getMotherSyncConfig(),
  invite: FixedRoleInviteScope = {},
): ScopedInviteRequest | null {
  const url = registrationInvitesUrl(config);
  if (!url || !config.syncKey) return null;
  // Deleted panel roles are never requested, even from a stale UI.
  if (invite.fixedRole && DELETED_REGISTRATION_ROLES.has(String(invite.fixedRole))) {
    return null;
  }
  const creatorRole = canonicalCreatorRole(creator);
  // Creator payload always carries complex/mosque name+id pairs: an
  // incomplete creator pair is completed from the chosen invite scope
  // so القاعدة الأساسية can auto-resolve the creator's place. The
  // creator's CIRCLE is never overwritten by the chosen link circle:
  // an admin (no circle of his own) creating a student/teacher link
  // for a circle must not look circle-bound himself — the chosen
  // circle travels ONLY in the invite scope below (scope_circle_* /
  // circle_*), with the circle's own name, never the mosque's.
  const mergedCreator = mergeCreatorScope(creator, {
    complexId: invite.scopeComplexId,
    complexName: invite.scopeComplexName,
    mosqueId: invite.scopeMosqueId,
    mosqueName: invite.scopeMosqueName,
  });
  // A multi-mosque creator with no chosen link mosque has NO single
  // mosque to claim — never send his first mosque as if it were the
  // scope; his full mosque list travels as mosque_ids instead.
  const creatorMosqueIds = [...new Set((creator.mosqueIds ?? []).filter(Boolean))];
  const effectiveCreator =
    creatorMosqueIds.length > 1 && !invite.scopeMosqueId && !invite.scopeMosqueName
      ? { ...mergedCreator, mosqueId: null, mosqueName: null }
      : mergedCreator;
  const body: Record<string, unknown> = {
    platform: MOTHER_REGISTER_PLATFORM,
    creator: {
      // FULL creator identity for EVERY account type (admin, coordinator,
      // supervisors, complex manager, teacher, platform manager) and every
      // target role, so القاعدة الأساسية auto-links the creator instead of
      // rejecting the link (403 when an admin created a student link):
      // {name, mobile, nationalId, role, complex, mosque, circle} plus the
      // legacy flat aliases the mother already reads.
      id: creator.id ?? '',
      mother_person_id: creator.motherPersonId ?? '',
      motherPersonId: creator.motherPersonId ?? '',
      name: creator.name ?? '',
      mobile: creator.mobile ?? creator.phone ?? '',
      phone: creator.phone ?? creator.mobile ?? '',
      nationalId: creator.nationalId ?? '',
      national_id: creator.nationalId ?? '',
      role: creatorRole,
      yawm_role: creator.role ?? '',
      primary_role: creator.primaryRole ?? creator.role ?? '',
      role_title: creator.roleTitle ?? '',
      is_platform_manager: creatorRole === 'platform_admin',
      complex: { id: effectiveCreator.complexId ?? '', name: effectiveCreator.complexName ?? '' },
      mosque: { id: effectiveCreator.mosqueId ?? '', name: effectiveCreator.mosqueName ?? '' },
      circle: { id: effectiveCreator.circleId ?? '', name: effectiveCreator.circleName ?? '' },
      complex_id: effectiveCreator.complexId ?? '',
      complex_name: effectiveCreator.complexName ?? '',
      mosque_id: effectiveCreator.mosqueId ?? '',
      mosque_name: effectiveCreator.mosqueName ?? '',
      circle_id: effectiveCreator.circleId ?? '',
      circle_name: effectiveCreator.circleName ?? '',
      ...(creatorMosqueIds.length ? { mosque_ids: creatorMosqueIds } : {}),
    },
  };
  // Fixed-role direct link: single role, no choice on the register page.
  // Judge is not registrable (committee duty for teachers/supervisors);
  // a stale judge fixed role registers a teacher instead.
  const fixedRole = canonicalFixedRole(invite.fixedRole);
  if (fixedRole) body.fixed_role = fixedRole;
  // Fallback is the creator's KNOWN scope only: his complex, his
  // mosque when unique, his circle (teacher) — a multi-mosque
  // creator's first mosque is never silently the link scope.
  const known = knownCreatorScope(creator);
  const scopeComplexId = invite.scopeComplexId ?? known.complexId;
  const scopeComplexName = invite.scopeComplexName ?? known.complexName;
  const scopeMosqueId = invite.scopeMosqueId ?? known.mosqueId;
  const scopeMosqueName = invite.scopeMosqueName ?? known.mosqueName;
  // Circle fallback only for a teacher creator (his own circle is the
  // known scope); an admin/supervisor's stale circle never leaks in.
  const creatorIsTeacher = ['teacher', 'judge'].includes(
    String(creator.role ?? '').trim().toLowerCase(),
  );
  const scopeCircleId = invite.scopeCircleId ?? (creatorIsTeacher ? known.circleId : null);
  const scopeCircleName = invite.scopeCircleName ?? (creatorIsTeacher ? known.circleName : null);
  // A platform-manager link carries NO scope at all — not even the
  // creator's own complex/mosque as fallback fields. Otherwise the
  // top-level complex/mosque are the CHOSEN link scope (falling back
  // to the creator's place), never the creator's place when a
  // different mosque was picked for the link.
  const topFields = fixedRole
    ? registrationScopeFields(fixedRole === 'platform_admin' ? 'system_admin' : fixedRole)
    : null;
  if (fixedRole !== 'platform_admin') {
    const topComplexId = scopeComplexId ?? effectiveCreator.complexId;
    const topComplexName = scopeComplexName ?? effectiveCreator.complexName;
    const topMosqueId = scopeMosqueId ?? effectiveCreator.mosqueId;
    const topMosqueName = scopeMosqueName ?? effectiveCreator.mosqueName;
    if ((!topFields || topFields.includes('complex')) && topComplexId) body.complex_id = topComplexId;
    if ((!topFields || topFields.includes('complex')) && topComplexName) body.complex_name = topComplexName;
    // A complex-manager link carries the complex ONLY — no mosque at
    // the top level either, even when the creator has one.
    if ((!topFields || topFields.includes('mosque')) && topMosqueId) body.mosque_id = topMosqueId;
    if ((!topFields || topFields.includes('mosque')) && topMosqueName) body.mosque_name = topMosqueName;
  }
  // Smart scope: a fixed-role link carries ONLY that role's fields
  // (e.g. an admin link never carries a circle, a parent link carries the
  // mosque only, a complex-manager link the complex only) even when the
  // panel/creator scope has more. No fixed role = creator's full scope.
  const fields = fixedRole
    ? registrationScopeFields(fixedRole === 'platform_admin' ? 'system_admin' : fixedRole)
    : null;
  if ((!fields || fields.includes('complex')) && scopeComplexId) body.scope_complex_id = scopeComplexId;
  if ((!fields || fields.includes('complex')) && scopeComplexName) body.scope_complex_name = scopeComplexName;
  if ((!fields || fields.includes('mosque')) && scopeMosqueId) body.scope_mosque_id = scopeMosqueId;
  if ((!fields || fields.includes('mosque')) && scopeMosqueName) body.scope_mosque_name = scopeMosqueName;
  if ((!fields || fields.includes('circle')) && scopeCircleId) body.scope_circle_id = scopeCircleId;
  if ((!fields || fields.includes('circle')) && scopeCircleName) body.scope_circle_name = scopeCircleName;
  // Same chosen scope under the plain circle_id/circle_name names and
  // as one nested scope object — the circle's OWN id+name pair (never
  // the mosque name), stripped for roles that carry no circle.
  if (fixedRole !== 'platform_admin') {
    if ((!fields || fields.includes('circle')) && scopeCircleId) body.circle_id = scopeCircleId;
    if ((!fields || fields.includes('circle')) && scopeCircleName) body.circle_name = scopeCircleName;
    const scope: Record<string, unknown> = {};
    if ((!fields || fields.includes('complex')) && scopeComplexId) scope.complex_id = scopeComplexId;
    if ((!fields || fields.includes('complex')) && scopeComplexName) scope.complex_name = scopeComplexName;
    if ((!fields || fields.includes('mosque')) && scopeMosqueId) scope.mosque_id = scopeMosqueId;
    if ((!fields || fields.includes('mosque')) && scopeMosqueName) scope.mosque_name = scopeMosqueName;
    if ((!fields || fields.includes('circle')) && scopeCircleId) scope.circle_id = scopeCircleId;
    if ((!fields || fields.includes('circle')) && scopeCircleName) scope.circle_name = scopeCircleName;
    if (Object.keys(scope).length) body.scope = scope;
  }
  // Exact return screen: full current URL incl. tab/state query params.
  if (invite.returnUrl) {
    body.returnUrl = invite.returnUrl;
    body.return_url = invite.returnUrl;
    body.return = invite.returnUrl;
  }
  return {
    url,
    body,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'x-mother-sync-key': config.syncKey,
      },
      body: JSON.stringify(body),
    },
  };
}

/** Ask the mother for the logged-in user's scoped registration link. */
export interface RegistrationInviteResult {
  url: string;
  token?: string | null;
  fixedRole?: string | null;
  scope?: Record<string, unknown> | null;
}

/** Ask القاعدة الأساسية for a (fixed-role) scoped registration invite. */
export async function fetchRegistrationInvite(
  creator: MotherInviteCreator,
  options: { config?: MotherSyncConfig; fetchFn?: FetchFn; invite?: FixedRoleInviteScope } = {},
): Promise<RegistrationInviteResult> {
  // Coordinator/admin links require BOTH complex and mosque (chosen in
  // the panel or locked by the creator's own scope) — never optional.
  const inviteScope = options.invite ?? {};
  const knownScope = knownCreatorScope(creator);
  const scopeError = MANDATORY_COMPLEX_MOSQUE_ROLES.has(
    String(isLegacyMosqueAdminFixedRole(inviteScope.fixedRole) ? 'admin_staff' : inviteScope.fixedRole ?? ''),
  )
    ? validateRegistrationScope(inviteScope.fixedRole, {
        complexId: inviteScope.scopeComplexId ?? knownScope.complexId,
        complexName: inviteScope.scopeComplexName ?? knownScope.complexName,
        mosqueId: inviteScope.scopeMosqueId ?? knownScope.mosqueId,
        mosqueName: inviteScope.scopeMosqueName ?? knownScope.mosqueName,
      })
    : null;
  if (scopeError) throw new Error(scopeError);
  const request = buildScopedInviteRequest(
    creator,
    options.config ?? getMotherSyncConfig(),
    inviteScope,
  );
  // No silent generic fallback anywhere: every failure throws the REAL
  // reason so the UI shows it instead of opening the generic register page.
  if (!request) {
    throw new Error(
      options.invite?.fixedRole && DELETED_REGISTRATION_ROLES.has(String(options.invite.fixedRole))
        ? 'هذا الرابط محذوف من روابط التسجيل ولا يمكن إنشاؤه.'
        : 'لم تُضبط إعدادات الربط مع القاعدة الأساسية (رابط الأحداث أو مفتاح المزامنة) فلا يمكن إنشاء رابط التسجيل.',
    );
  }
  const fetchFn = options.fetchFn ?? fetch;
  const response = await fetchFn(request.url, request.init);
  const body = (await response.json().catch(() => null)) as {
    url?: unknown;
    token?: unknown;
    fixed_role?: unknown;
    scope?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok) {
    const serverError = typeof body?.error === 'string' && body.error ? body.error : '';
    throw new Error(
      serverError
        ? `${serverError} (HTTP ${response.status})`
        : `تعذّر إنشاء رابط التسجيل من القاعدة الأساسية (HTTP ${response.status}).`,
    );
  }
  const url = typeof body?.url === 'string' && body.url ? body.url : null;
  if (!url) {
    throw new Error('ردّت القاعدة الأساسية دون رابط تسجيل، فلم يُفتح أي رابط عام بديل.');
  }
  return {
    url,
    token: typeof body?.token === 'string' ? body.token : null,
    fixedRole: typeof body?.fixed_role === 'string' ? body.fixed_role : null,
    scope:
      body?.scope && typeof body.scope === 'object'
        ? (body.scope as Record<string, unknown>)
        : null,
  };
}

/** Ask the mother for the logged-in user's scoped registration link. */
export async function fetchScopedRegistrationUrl(
  creator: MotherInviteCreator,
  options: { config?: MotherSyncConfig; fetchFn?: FetchFn; invite?: FixedRoleInviteScope } = {},
): Promise<string> {
  const result = await fetchRegistrationInvite(creator, options);
  return result.url;
}

/**
 * Turn a scoped invite URL into the register URL to open: ALWAYS the
 * mother /register page directly (never an intermediate Yawm page),
 * preserving its invite token, forcing platform=yawm and
 * return=<full current URL incl. tab>. Creator-attribution params are stripped — no creator name is
 * ever shown on a registration link.
 */
const ATTRIBUTION_PARAMS = [
  'creator', 'creator_name', 'creatorName', 'invited_by', 'invitedBy',
  'by', 'from', 'referrer', 'ref_name',
];
export function scopedRegisterUrl(inviteUrl: string, baseUrl: string, returnTo?: string): string {
  const rt = returnTo ?? (typeof window !== 'undefined' ? window.location.href : YAWM_PUBLIC_URL);
  const base = baseUrl.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(inviteUrl);
    const token = parsed.searchParams.get('invite') || parsed.searchParams.get('token');
    if (base) {
      const target = new URL(`${base}/register`);
      if (token) {
        target.searchParams.set('invite', token);
      } else {
        parsed.searchParams.forEach((value, key) => {
          if (!ATTRIBUTION_PARAMS.includes(key)) target.searchParams.set(key, value);
        });
      }
      target.searchParams.set('platform', MOTHER_REGISTER_PLATFORM);
      target.searchParams.set('return', rt);
      return target.toString();
    }
    ATTRIBUTION_PARAMS.forEach((key) => parsed.searchParams.delete(key));
    parsed.searchParams.set('platform', MOTHER_REGISTER_PLATFORM);
    parsed.searchParams.set('return', rt);
    return parsed.toString();
  } catch {
    return inviteUrl;
  }
}

/* ------------------------------------------------------------------ */
/* Signed person-action links (edit / disable without mother login)    */
/* ------------------------------------------------------------------ */

export type MotherPersonAction = 'edit' | 'disable';

export interface MotherPersonActionInput {
  /** Mother person id when known (personId/motherId are the same id). */
  personId?: string | null;
  motherId?: string | null;
  nationalId?: string | null;
  mobile?: string | null;
  phone?: string | null;
  name?: string | null;
  forAction: MotherPersonAction;
  /** Full current Yawm URL incl. tab/state — the exact return screen. */
  returnUrl?: string | null;
}

/**
 * Derive the person-action Edge Function from the sync-events one:
 * …/functions/v1/sync-events -> …/functions/v1/person-action.
 */
export function personActionUrl(config: MotherSyncConfig = getMotherSyncConfig()): string {
  const url = config.syncEventsUrl.trim().replace(/\/+$/, '');
  if (!url.includes('/functions/v1/')) return '';
  return url.replace(/\/[^/]+$/, '/person-action');
}

export interface PersonActionRequest {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** Build the POST {action:'create',…} to the mother person-action fn (pure). */
export function buildPersonActionRequest(
  input: MotherPersonActionInput,
  config: MotherSyncConfig = getMotherSyncConfig(),
): PersonActionRequest | null {
  const url = personActionUrl(config);
  if (!url || !config.syncKey) return null;
  const personId = (input.personId ?? input.motherId ?? '').trim();
  const body: Record<string, unknown> = {
    action: 'create',
    forAction: input.forAction,
    platform: MOTHER_REGISTER_PLATFORM,
    returnUrl:
      input.returnUrl ??
      (typeof window !== 'undefined' ? window.location.href : YAWM_PUBLIC_URL),
  };
  if (personId) {
    body.personId = personId;
    body.motherId = personId;
  }
  if (input.nationalId) body.nationalId = input.nationalId;
  const mobile = input.mobile ?? input.phone;
  if (mobile) body.mobile = mobile;
  if (input.name) body.name = input.name;
  return {
    url,
    body,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        // Same platform sync key header as the registration-invites calls.
        'x-mother-sync-key': config.syncKey,
      },
      body: JSON.stringify(body),
    },
  };
}

/**
 * Ask القاعدة الأساسية for a signed edit/disable URL for ONE person and
 * return it to open directly (no mother login). On ANY failure this
 * throws the REAL error — the caller shows it and opens nothing; the
 * mother login page is never opened silently as a fallback. A person
 * who is not in القاعدة الأساسية gets a clear message saying so.
 */
export async function fetchPersonActionUrl(
  input: MotherPersonActionInput,
  options: { config?: MotherSyncConfig; fetchFn?: FetchFn } = {},
): Promise<string> {
  const personId = (input.personId ?? input.motherId ?? '').trim();
  if (!personId && !input.nationalId && !(input.mobile ?? input.phone) && !input.name) {
    throw new Error(
      'هذا الشخص غير موجود في القاعدة الأساسية بعد (لا معرّف ولا هوية ولا جوال)، فلا يمكن فتح التعديل أو التعطيل.',
    );
  }
  const request = buildPersonActionRequest(
    input,
    options.config ?? getMotherSyncConfig(),
  );
  if (!request) {
    throw new Error(
      'لم تُضبط إعدادات الربط مع القاعدة الأساسية (رابط الأحداث أو مفتاح المزامنة) فلا يمكن إنشاء رابط التعديل أو التعطيل.',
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
    const notInMother =
      response.status === 404 ||
      /غير موجود|not found|no such person/i.test(serverError);
    if (notInMother) {
      throw new Error(
        `هذا الشخص غير موجود في القاعدة الأساسية، فلا يمكن ${input.forAction === 'disable' ? 'تعطيله' : 'تعديله'} منها.${serverError ? ` (${serverError})` : ''} (HTTP ${response.status})`,
      );
    }
    throw new Error(
      serverError
        ? `${serverError} (HTTP ${response.status})`
        : `تعذّر إنشاء رابط ${input.forAction === 'disable' ? 'التعطيل' : 'التعديل'} من القاعدة الأساسية (HTTP ${response.status}).`,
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
    throw new Error('ردّت القاعدة الأساسية دون رابط موقّع، فلم تُفتح صفحة تسجيل دخول بديلة.');
  }
  return url;
}

/* ------------------------------------------------------------------ */
/* Bulk disable («تعطيل المحدد») — mother is the source of truth      */
/* ------------------------------------------------------------------ */

/**
 * Bulk-disable contract with القاعدة الأساسية: Yawm does NOT disable
 * in-platform any more. «تعطيل المحدد» requests a link and opens the
 * mother's themed disable page listing the selected individuals:
 *   POST {mother}/functions/v1/person-action  (x-mother-sync-key header,
 *   same as the signed person-action create calls above)
 *   body { action:'bulk-disable-link', creator:{…}, person_ids:[…],
 *          platform:'yawm', return_url }
 *   -> { url }
 * Pressing «تعطيل» on that page disables in القاعدة الأساسية; sync
 * then removes the accounts from Yawm for good (they remain only in
 * the mother) and return_url returns to the exact tab. On link
 * failure the REAL error shows and nothing is disabled locally.
 */
export interface BulkDisableAccount {
  id?: string | null;
  motherPersonId?: string | null;
  nationalId?: string | null;
  phone?: string | null;
  mobile?: string | null;
  name?: string | null;
  role?: string | null;
  roleAssignments?: Array<{ role?: string | null }> | null;
  motherStatus?: string | null;
  isActive?: boolean | null;
  complexId?: string | null;
  mosqueId?: string | null;
  mosqueIds?: string[] | null;
}

export interface BulkDisableEligibility {
  /** Logged-in user's Yawm role (active role when switched). */
  creatorRole?: string | null;
  currentUserId?: string | null;
  currentMotherPersonId?: string | null;
  currentNationalId?: string | null;
  /** Roles this screen manages (intersected with the creator ceiling). */
  allowedRoles?: string[] | null;
  /** Screen scope: accounts of another complex/mosque are not selectable. */
  complexId?: string | null;
  mosqueId?: string | null;
}

/** Canonical mother role value for any Yawm/legacy role spelling. */
export function canonicalBulkRole(role?: string | null): string {
  const raw = String(role ?? '').trim().toLowerCase();
  if (!raw) return '';
  if (raw === 'supervisor') return 'edu_supervisor';
  if (raw === 'coordinator') return 'edu_coordinator';
  if (raw === 'admin' || isLegacyMosqueAdminFixedRole(raw)) return 'admin_staff';
  if (isLegacyJudgeRole(raw)) return 'teacher';
  return canonicalFixedRole(raw) ?? raw;
}

/**
 * Cancelled/legacy roles («هذا الدور ملغى»): viewer and the display
 * screen carry no management privilege of their own, and judge /
 * mosque-admin are not roles at all any more (judge = teacher,
 * mosque_admin = «إداري» admin_staff — canonicalBulkRole already maps
 * them onto the real role whose ceiling applies). A cancelled role
 * must never make an account un-disableable for an authorized manager:
 * it is sent to القاعدة الأساسية bulk-disable-link like everyone else
 * (the mother disables the PERSON, whatever legacy role row remains),
 * and single-disable (MotherLinkButtons) likewise shows «تعطيل» for
 * such accounts with no role gate. What still blocks selection is a
 * REAL role above the creator's ceiling, another complex/mosque, the
 * creator himself, or an already-disabled account.
 */
export function isCancelledBulkRole(role?: string | null): boolean {
  if (!role) return false;
  const key = String(role).trim().toLowerCase().replace(/[\s-]+/g, '_');
  return (
    key === 'viewer' ||
    key === 'display' ||
    key === 'display_screen' ||
    isLegacyJudgeRole(key) ||
    isLegacyMosqueAdminFixedRole(key)
  );
}

/**
 * May the logged-in user bulk-disable this account? Client mirror of the
 * mother ceilings (the server stays authoritative and reports per-target
 * skipped/failed): never oneself, never an already-disabled account,
 * platform manager manages everyone, everyone else only accounts whose
 * EVERY real role sits within his registration ceiling (disabling a
 * person disables all his roles, so one out-of-ceiling real role blocks
 * selection), intersected with the screen's managed roles and
 * complex/mosque scope. Cancelled roles (viewer/display, and the
 * judge/mosque-admin aliases via their canonical real role) never block
 * an authorized manager by themselves: an account whose only roles are
 * cancelled is selectable by anyone who manages teachers in that scope
 * (complex manager / supervisors / coordinator / admin), so it can be
 * cleaned up instead of coming back «تم تخطي … هذا الدور ملغى».
 */
export function canBulkDisableAccount(
  account: BulkDisableAccount,
  opts: BulkDisableEligibility,
): boolean {
  if (!account) return false;
  if (account.motherStatus === 'disabled' || account.isActive === false) return false;
  const same = (a?: string | null, b?: string | null) =>
    Boolean(a && b && String(a).trim() === String(b).trim());
  if (same(account.id, opts.currentUserId)) return false;
  if (same(account.motherPersonId, opts.currentMotherPersonId)) return false;
  if (same(account.nationalId, opts.currentNationalId)) return false;
  if (opts.complexId && account.complexId && account.complexId !== opts.complexId) return false;
  if (opts.mosqueId) {
    const mosqueIds = [
      ...(account.mosqueId ? [account.mosqueId] : []),
      ...(account.mosqueIds ?? []),
    ];
    if (mosqueIds.length > 0 && !mosqueIds.includes(opts.mosqueId)) return false;
  }
  if (isPlatformManagerCreatorRole(opts.creatorRole)) return true;
  const ceiling = new Set(
    allowedRegistrationRoles(opts.creatorRole).map((o) => canonicalBulkRole(o.fixedRole)),
  );
  if (ceiling.size === 0) return false;
  const rawRoles = [
    account.role,
    ...(account.roleAssignments ?? []).map((a) => a?.role),
  ].filter((r): r is string => Boolean(r && String(r).trim()));
  if (rawRoles.length === 0) return false;
  // Cancelled roles with no real role behind them (viewer/display)
  // grant nothing, so they neither need a ceiling slot nor a screen
  // slot. Judge/mosque-admin are NOT dropped here: they canonicalize
  // to teacher/admin_staff and that real role's ceiling still applies.
  const realRoles = rawRoles
    .filter((r) => {
      const key = String(r).trim().toLowerCase().replace(/[\s-]+/g, '_');
      return key !== 'viewer' && key !== 'display' && key !== 'display_screen';
    })
    .map((r) => canonicalBulkRole(r))
    .filter(Boolean);
  if (realRoles.length === 0) {
    // Pure cancelled-role account: cleanup is for whoever manages
    // teachers in this scope (scope/self/disabled already checked
    // above); a teacher (students-only ceiling) or below cannot.
    // The screen safeguard stays: when the screen declares its roles,
    // the cancelled role must be one it actually shows (e.g. the
    // supervisor screen lists «العارض», a students-only screen does not).
    if (!ceiling.has('teacher')) return false;
    if (opts.allowedRoles && opts.allowedRoles.length > 0) {
      const screen = new Set(
        opts.allowedRoles.map((r) =>
          String(r).trim().toLowerCase().replace(/[\s-]+/g, '_'),
        ),
      );
      const shown = rawRoles.some((r) =>
        screen.has(String(r).trim().toLowerCase().replace(/[\s-]+/g, '_')),
      );
      if (!shown) return false;
    }
    return true;
  }
  if (opts.allowedRoles && opts.allowedRoles.length > 0) {
    const screen = new Set(opts.allowedRoles.map((r) => canonicalBulkRole(r)));
    for (const role of [...ceiling]) if (!screen.has(role)) ceiling.delete(role);
  }
  return realRoles.every((r) => ceiling.has(r));
}

/** Ids of the accounts in `accounts` the user may bulk-disable. */
export function bulkDisableEligibleIds(
  accounts: BulkDisableAccount[],
  opts: BulkDisableEligibility,
): string[] {
  // One entry per person, however many roles/lists he appears in.
  return [
    ...new Set(
      accounts
        .filter((a) => a.id && canBulkDisableAccount(a, opts))
        .map((a) => String(a.id)),
    ),
  ];
}

/** Toggle one id in a selection set (pure; returns a new set). */
export function toggleBulkSelection(
  selected: ReadonlySet<string>,
  id: string,
  checked: boolean,
): Set<string> {
  const next = new Set(selected);
  if (checked) next.add(id);
  else next.delete(id);
  return next;
}

/**
 * Select-all over the VISIBLE (filtered) eligible ids only: checking adds
 * them to the selection, unchecking removes just those — selections made
 * under another filter are preserved.
 */
export function selectAllVisibleBulk(
  selected: ReadonlySet<string>,
  visibleEligibleIds: string[],
  checked: boolean,
): Set<string> {
  const next = new Set(selected);
  for (const id of visibleEligibleIds) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  return next;
}

export interface BulkDisableTarget {
  personId?: string;
  nationalId?: string;
  mobile?: string;
  name?: string;
}

/**
 * One bulk-disable target: mother personId when known, otherwise the
 * local identity (nationalId/mobile/name) for the mother to resolve.
 * A parent's phone-login "nationalId" (05…) is sent as mobile, never as
 * a national id.
 */
export function buildBulkDisableTarget(account: BulkDisableAccount): BulkDisableTarget {
  const target: BulkDisableTarget = {};
  const personId = String(account.motherPersonId ?? '').trim();
  if (personId) target.personId = personId;
  const nationalId = String(account.nationalId ?? '').trim();
  let mobile = String(account.mobile ?? account.phone ?? '').trim();
  if (/^[12]\d{9}$/.test(nationalId)) target.nationalId = nationalId;
  else if (!mobile && /^05\d{8}$/.test(nationalId)) mobile = nationalId;
  if (mobile) target.mobile = mobile;
  const name = String(account.name ?? '').trim();
  if (name) target.name = name;
  return target;
}

export interface BulkDisableLinkRequest {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

/** Mother person ids for the selected accounts (local id as fallback). */
export function bulkDisablePersonIds(accounts: BulkDisableAccount[]): string[] {
  const ids = accounts
    .map((a) => String(a.motherPersonId ?? '').trim() || String(a.id ?? '').trim())
    .filter(Boolean);
  return [...new Set(ids)];
}

/**
 * Build the POST {action:'bulk-disable-link',…} to person-action
 * (pure). Contract with القاعدة الأساسية:
 *   { action:'bulk-disable-link', creator:{…full creator shape, same
 *     as the other person-action/invite requests from Yawm},
 *     person_ids:[…], platform:'yawm', return_url }
 *   -> { url }
 * `targets` rides along only as identity detail (nationalId/mobile/
 * name) so a local-only account in person_ids can still be resolved
 * and listed by name on the mother page; `returnUrl` mirrors
 * `return_url` like the other Yawm payloads.
 */
export function buildBulkDisableLinkRequest(
  creator: MotherInviteCreator,
  accounts: BulkDisableAccount[],
  config: MotherSyncConfig = getMotherSyncConfig(),
  returnUrl?: string | null,
): BulkDisableLinkRequest | null {
  const url = personActionUrl(config);
  if (!url || !config.syncKey || accounts.length === 0) return null;
  const personIds = bulkDisablePersonIds(accounts);
  if (personIds.length === 0) return null;
  const creatorRole = canonicalCreatorRole(creator);
  const rt =
    returnUrl ??
    (typeof window !== 'undefined' ? window.location.href : YAWM_PUBLIC_URL);
  const body: Record<string, unknown> = {
    action: 'bulk-disable-link',
    platform: MOTHER_REGISTER_PLATFORM,
    creator: {
      // Logged-in user in full, same creator shape the mother already
      // reads for registration invites (contract fields + flat aliases).
      id: creator.id ?? '',
      mother_person_id: creator.motherPersonId ?? '',
      motherPersonId: creator.motherPersonId ?? '',
      name: creator.name ?? '',
      mobile: creator.mobile ?? creator.phone ?? '',
      phone: creator.phone ?? creator.mobile ?? '',
      nationalId: creator.nationalId ?? '',
      national_id: creator.nationalId ?? '',
      role: creatorRole,
      yawm_role: creator.role ?? '',
      primary_role: creator.primaryRole ?? creator.role ?? '',
      role_title: creator.roleTitle ?? '',
      is_platform_manager: creatorRole === 'platform_admin',
      complex: { id: creator.complexId ?? '', name: creator.complexName ?? '' },
      mosque: { id: creator.mosqueId ?? '', name: creator.mosqueName ?? '' },
      circle: { id: creator.circleId ?? '', name: creator.circleName ?? '' },
      complex_id: creator.complexId ?? '',
      complex_name: creator.complexName ?? '',
      mosque_id: creator.mosqueId ?? '',
      mosque_name: creator.mosqueName ?? '',
      circle_id: creator.circleId ?? '',
      circle_name: creator.circleName ?? '',
    },
    person_ids: personIds,
    targets: accounts.map((a) => buildBulkDisableTarget(a)),
    return_url: rt,
    returnUrl: rt,
  };
  return {
    url,
    body,
    init: {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        // Same platform sync key header as the person-action create calls.
        'x-mother-sync-key': config.syncKey,
      },
      body: JSON.stringify(body),
    },
  };
}

/**
 * Ask القاعدة الأساسية for the themed bulk-disable page URL listing
 * the selected people; pressing «تعطيل» THERE disables them in
 * القاعدة الأساسية, sync then removes them from Yawm for good (they
 * remain only in the mother), and return_url brings the user back to
 * the exact tab. Yawm itself disables NOTHING here. On ANY failure
 * this throws the REAL error — no silent in-platform fallback.
 */
export async function fetchBulkDisableLinkUrl(
  creator: MotherInviteCreator,
  accounts: BulkDisableAccount[],
  options: {
    config?: MotherSyncConfig;
    fetchFn?: FetchFn;
    returnUrl?: string | null;
  } = {},
): Promise<string> {
  if (accounts.length === 0) {
    throw new Error('لم يتم تحديد أي حساب للتعطيل.');
  }
  const request = buildBulkDisableLinkRequest(
    creator,
    accounts,
    options.config ?? getMotherSyncConfig(),
    options.returnUrl,
  );
  if (!request) {
    throw new Error(
      'لم تُضبط إعدادات الربط مع القاعدة الأساسية (رابط الأحداث أو مفتاح المزامنة) فلا يمكن فتح صفحة التعطيل منها.',
    );
  }
  const fetchFn = options.fetchFn ?? fetch;
  // First press must open the mother bulk-disable interface directly:
  // validate the returned URL really is the signed bulk-disable page
  // (action + token) and retry ONCE on a transient failure/invalid
  // reply instead of ever landing on an identity-search page.
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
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
            : `تعذّر إنشاء رابط تعطيل الحسابات المحددة من القاعدة الأساسية (HTTP ${response.status}).`,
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
        throw new Error('ردّت القاعدة الأساسية دون رابط تعطيل، فلم يُعطَّل أي حساب هنا.');
      }
      let parsed: URL | null = null;
      try { parsed = new URL(url); } catch { parsed = null; }
      if (
        !parsed ||
        parsed.searchParams.get('action') !== 'bulk-disable' ||
        !parsed.searchParams.get('token')
      ) {
        throw new Error('رابط التعطيل الجماعي غير مكتمل من القاعدة الأساسية، فلم يُفتح أي صفحة بحث بالهوية.');
      }
      return url;
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
      if (attempt === 0) continue;
    }
  }
  throw lastError ?? new Error('تعذّر إنشاء رابط تعطيل الحسابات المحددة من القاعدة الأساسية.');
}

/** Confirm-dialog text: the count, plus the names when there are ≤5. */
export function bulkDisableConfirmText(accounts: BulkDisableAccount[]): string {
  const names = accounts.map((a) => String(a.name ?? '').trim()).filter(Boolean);
  const who =
    accounts.length <= 5 && names.length === accounts.length
      ? `: ${names.map((n) => `«${n}»`).join('، ')}`
      : '';
  return `ستُفتح صفحة القاعدة الأساسية لتعطيل ${accounts.length} حساب${who}، وبالضغط على «تعطيل» هناك يُعطَّلون فيها ويختفون من اليوم القرآني نهائيًا ويبقون في القاعدة الأساسية فقط. هل تريد المتابعة؟`;
}
