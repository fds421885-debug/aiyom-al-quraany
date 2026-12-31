/**
 * Mother-platform (data-azm / قواعد عزم) sync consumer for اليوم القرآني.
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
 *          person.reactivated | assignment.changed |
 *          complex.upserted | mosque.upserted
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
  | 'assignment.changed'
  | 'complex.upserted'
  | 'mosque.upserted';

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
  updated_seq: number;
  [key: string]: unknown;
}

export interface MotherNamedRecord {
  id: string;
  name?: string | null;
  updated_seq: number;
  [key: string]: unknown;
}

export interface MotherSyncState {
  people: Record<string, MotherPerson>;
  assignments: Record<string, MotherAssignment>;
  complexes: Record<string, MotherNamedRecord>;
  mosques: Record<string, MotherNamedRecord>;
  /** Highest seq applied so far; events with seq <= this are ignored. */
  lastAppliedSeq: number;
}

export function createMotherSyncState(): MotherSyncState {
  return { people: {}, assignments: {}, complexes: {}, mosques: {}, lastAppliedSeq: 0 };
}

const INACTIVE_STATUSES = new Set(['disabled', 'inactive', 'archived', 'deleted', 'suspended']);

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

  switch (event.type) {
    case 'person.created':
    case 'person.updated': {
      const status = str(payload.status);
      const disabled = status ? INACTIVE_STATUSES.has(status.toLowerCase()) : undefined;
      next.people = upsertPerson(state, event, disabled === undefined ? {} : { disabled });
      break;
    }
    case 'person.disabled':
      // Soft-disable: keep the record (history/grades stay linked), drop from active lists.
      next.people = upsertPerson(state, event, { status: 'disabled', disabled: true });
      break;
    case 'person.reactivated':
      next.people = upsertPerson(state, event, {
        status: str(payload.status) ?? 'active',
        disabled: false,
      });
      break;
    case 'assignment.changed': {
      const personId = str(payload.person_id) ?? event.person_id;
      if (!personId) break;
      const assignmentId =
        str(payload.id) ??
        [personId, str(payload.role) ?? '', str(payload.complex_id) ?? '', str(payload.mosque_id) ?? '', str(payload.halaqa_id) ?? ''].join(':');
      const existing = state.assignments[assignmentId];
      next.assignments = {
        ...state.assignments,
        [assignmentId]: {
          ...existing,
          ...definedFields(payload),
          id: assignmentId,
          person_id: personId,
          updated_seq: event.seq,
        },
      };
      break;
    }
    case 'complex.upserted': {
      const id = str(payload.id);
      if (id) {
        next.complexes = {
          ...state.complexes,
          [id]: { ...state.complexes[id], ...definedFields(payload), id, updated_seq: event.seq },
        };
      }
      break;
    }
    case 'mosque.upserted': {
      const id = str(payload.id);
      if (id) {
        next.mosques = {
          ...state.mosques,
          [id]: { ...state.mosques[id], ...definedFields(payload), id, updated_seq: event.seq },
        };
      }
      break;
    }
    default:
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
/* Mother platform links (create / edit / disable live on the mother)  */
/* ------------------------------------------------------------------ */

export interface MotherSyncConfig {
  /** Mother frontend base URL — person-page links only (/?mother=person). */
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

export interface MotherPersonUrls {
  create: string;
  edit: string | null;
  disable: string | null;
}

/**
 * Mother person-page URLs (contract: docs/mother-sync.md).
 * The mother serves ONE person page at `/?mother=person`, not /people/*:
 *   create:  {base}/?mother=person&return_to=<current url>&action=new
 *   edit:    ...&person_id=<id>&action=edit
 *   disable: ...&person_id=<id>&action=disable
 * returnTo defaults to the current page so the mother can send the user back.
 */
export function motherPersonUrls(
  baseUrl: string,
  personId?: string | null,
  returnTo?: string,
): MotherPersonUrls {
  const base = baseUrl.trim().replace(/\/+$/, '');
  const rt = returnTo ?? (typeof window !== 'undefined' ? window.location.href : '');
  const page = `${base}/?mother=person&return_to=${encodeURIComponent(rt)}`;
  const id = personId ? encodeURIComponent(personId) : null;
  return {
    create: `${page}&action=new`,
    edit: id ? `${page}&person_id=${id}&action=edit` : null,
    disable: id ? `${page}&person_id=${id}&action=disable` : null,
  };
}

export const MOTHER_REGISTER_PLATFORM = 'yawm';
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
  return `${base}/?mother=person&return_to=${encodeURIComponent(rt)}`;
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
  const intervalMs = options.intervalMs ?? 30_000;

  const tick = async () => {
    if (stopped) return;
    try {
      const next = await syncOnce(state, options);
      if (!stopped && next !== state) {
        state = next;
        options.onState(state);
      }
    } catch (error) {
      options.onError?.(error);
    }
  };

  void tick();
  const timer = setInterval(() => void tick(), intervalMs);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
