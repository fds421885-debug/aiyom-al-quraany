/**
 * Fake-data tests for the mother sync consumer. No real people, no network.
 * Run: npm run test:mother-sync   (tsx --test, tsx is already a devDependency)
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activeAssignments,
  activePeople,
  applyEvent,
  applyEvents,
  createMotherSyncState,
  fetchMotherEvents,
  findMotherPersonId,
  getMotherSyncConfig,
  motherOpenRegisterUrl,
  motherPeopleUrl,
  motherPersonUrls,
  motherRegisterUrl,
  MOTHER_SYNC_STORAGE_KEY,
  syncOnce,
  type MotherSyncEvent,
} from './motherSync.ts';

// Clearly fake fixtures only.
const FAKE_PERSON = {
  id: 'fake-person-1',
  full_name: 'طالب وهمي للاختبار',
  national_id: '0000000000',
  phone: '0500000000',
  birth_date: '2012-01-01',
  gender: 'male',
  status: 'active',
  complex_id: 'fake-complex-1',
  mosque_id: 'fake-mosque-1',
};

function ev(seq: number, type: string, payload: Record<string, unknown>, person_id: string | null = FAKE_PERSON.id): MotherSyncEvent {
  return { seq, id: `fake-event-${seq}`, type, person_id, payload, occurred_at: '2026-12-31T00:00:00.000Z' };
}

test('person.created appears in the active list', () => {
  const state = applyEvent(createMotherSyncState(), ev(1, 'person.created', FAKE_PERSON));
  assert.equal(state.lastAppliedSeq, 1);
  assert.deepEqual(activePeople(state).map((p) => p.id), ['fake-person-1']);
  assert.equal(state.people['fake-person-1'].full_name, FAKE_PERSON.full_name);
});

test('person.updated edit reflects, partial payload keeps other fields', () => {
  let state = applyEvent(createMotherSyncState(), ev(1, 'person.created', FAKE_PERSON));
  state = applyEvent(state, ev(2, 'person.updated', { id: FAKE_PERSON.id, phone: '0511111111' }));
  assert.equal(state.people['fake-person-1'].phone, '0511111111');
  assert.equal(state.people['fake-person-1'].full_name, FAKE_PERSON.full_name);
});

test('person.disabled disappears from active but record is retained (soft)', () => {
  let state = applyEvent(createMotherSyncState(), ev(1, 'person.created', FAKE_PERSON));
  state = applyEvent(state, ev(2, 'person.disabled', { id: FAKE_PERSON.id, status: 'disabled' }));
  assert.deepEqual(activePeople(state), []);
  assert.ok(state.people['fake-person-1'], 'record retained');
  assert.equal(state.people['fake-person-1'].disabled, true);
});

test('person.reactivated returns to the active list', () => {
  let state = applyEvents(createMotherSyncState(), [
    ev(1, 'person.created', FAKE_PERSON),
    ev(2, 'person.disabled', { id: FAKE_PERSON.id, status: 'disabled' }),
    ev(3, 'person.reactivated', { id: FAKE_PERSON.id, status: 'active' }),
  ]);
  assert.deepEqual(activePeople(state).map((p) => p.id), ['fake-person-1']);
  assert.equal(state.people['fake-person-1'].disabled, false);
});

test('duplicate delivery and full replay are idempotent', () => {
  const events = [
    ev(1, 'person.created', FAKE_PERSON),
    ev(2, 'person.updated', { id: FAKE_PERSON.id, phone: '0522222222' }),
  ];
  const once = applyEvents(createMotherSyncState(), events);
  const replayed = applyEvents(once, events);
  assert.equal(replayed, once, 'replay returns the same state reference');
  assert.equal(applyEvent(once, events[1]), once, 'duplicate seq ignored');
  assert.deepEqual(replayed.people, once.people);
  assert.equal(replayed.lastAppliedSeq, 2);
});

test('downtime catch-up: apply seq 1, miss 2-4, later apply 2-5 in order', () => {
  let state = applyEvent(createMotherSyncState(), ev(1, 'person.created', FAKE_PERSON));
  // Platform was down while the mother emitted 2-4; next poll returns 2-5.
  state = applyEvents(state, [
    ev(2, 'person.updated', { id: FAKE_PERSON.id, phone: '0533333333' }),
    ev(3, 'assignment.changed', { id: 'fake-assignment-1', person_id: FAKE_PERSON.id, role: 'student', mosque_id: 'fake-mosque-1', status: 'active' }),
    ev(4, 'complex.upserted', { id: 'fake-complex-1', name: 'مجمع وهمي' }, null),
    ev(5, 'mosque.upserted', { id: 'fake-mosque-1', name: 'مسجد وهمي', complex_id: 'fake-complex-1' }, null),
  ]);
  assert.equal(state.lastAppliedSeq, 5);
  assert.equal(state.people['fake-person-1'].phone, '0533333333');
  assert.equal(activeAssignments(state, FAKE_PERSON.id).length, 1);
  assert.equal(state.complexes['fake-complex-1'].name, 'مجمع وهمي');
  assert.equal(state.mosques['fake-mosque-1'].name, 'مسجد وهمي');
});

test('out-of-order input is sorted by seq before applying', () => {
  const state = applyEvents(createMotherSyncState(), [
    ev(3, 'person.updated', { id: FAKE_PERSON.id, phone: '0544444444' }),
    ev(1, 'person.created', FAKE_PERSON),
    ev(2, 'person.disabled', { id: FAKE_PERSON.id, status: 'disabled' }),
  ]);
  // Sorted order 1,2,3: created -> disabled -> phone edit (still disabled).
  assert.equal(state.lastAppliedSeq, 3);
  assert.equal(state.people['fake-person-1'].phone, '0544444444');
  assert.deepEqual(activePeople(state), []);
});

test('mother person URLs are direct /person links with platform=yawm + return', () => {
  const rt = 'https://aiyom.example.test/students?x=1';
  const enc = encodeURIComponent(rt);
  const urls = motherPersonUrls('https://mother.example.test/', 'fake-person-1', rt);
  assert.equal(urls.create, `https://mother.example.test/person?action=new&platform=yawm&return=${enc}`);
  assert.equal(urls.edit, `https://mother.example.test/person?id=fake-person-1&action=edit&platform=yawm&return=${enc}`);
  assert.equal(urls.disable, `https://mother.example.test/person?id=fake-person-1&action=disable&platform=yawm&return=${enc}`);
  // Unresolved (not in the mother yet): still the mother person page with
  // action/platform/return, just no id — never a local edit/disable.
  const noPerson = motherPersonUrls('https://mother.example.test', null, rt);
  assert.equal(noPerson.edit, `https://mother.example.test/person?action=edit&platform=yawm&return=${enc}`);
  assert.equal(noPerson.disable, `https://mother.example.test/person?action=disable&platform=yawm&return=${enc}`);
});

test('fetch adapter + syncOnce catch up from lastAppliedSeq (fake fetch)', async () => {
  const seenUrls: string[] = [];
  const seenInits: (RequestInit | undefined)[] = [];
  const fakeFetch = async (input: string, init?: RequestInit) => {
    seenUrls.push(input);
    seenInits.push(init);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        events: [
          ev(2, 'person.updated', { id: FAKE_PERSON.id, phone: '0555555555' }),
          ev(1, 'person.created', FAKE_PERSON),
        ],
      }),
    } as Response;
  };
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://mother.example.test/sync/events',
    syncKey: 'fake-test-key',
  };
  const events = await fetchMotherEvents({ sinceSeq: 0, config, fetchFn: fakeFetch });
  assert.equal(events.length, 2);
  assert.match(seenUrls[0], /\/sync\/events\?since=0&platform=aiyom-al-quraany/);
  assert.equal(
    (seenInits[0]?.headers as Record<string, string>)['x-mother-sync-key'],
    'fake-test-key',
  );

  const state = await syncOnce(createMotherSyncState(), { config, fetchFn: fakeFetch });
  assert.equal(state.lastAppliedSeq, 2);
  assert.equal(state.people['fake-person-1'].phone, '0555555555');
});

test('sync-events URL: explicit env wins, platform URL is only a fallback', async () => {
  // Explicit full endpoint (mother Edge Function shape) is used as-is.
  const explicit = getMotherSyncConfig({
    VITE_MOTHER_PLATFORM_URL: 'https://mother.example.test',
    VITE_MOTHER_SYNC_EVENTS_URL: 'https://fn.example.test/functions/v1/sync-events/',
    VITE_MOTHER_SYNC_KEY: 'fake-test-key',
  });
  assert.equal(explicit.baseUrl, 'https://mother.example.test');
  assert.equal(explicit.syncEventsUrl, 'https://fn.example.test/functions/v1/sync-events');

  const seen: string[] = [];
  await fetchMotherEvents({
    sinceSeq: 7,
    config: explicit,
    fetchFn: async (input: string) => {
      seen.push(input);
      return { ok: true, status: 200, json: async () => ({ events: [] }) } as Response;
    },
  });
  assert.equal(
    seen[0],
    'https://fn.example.test/functions/v1/sync-events?since=7&platform=aiyom-al-quraany',
  );

  // Absent explicit var: documented fallback derives from the platform URL.
  const fallback = getMotherSyncConfig({
    VITE_MOTHER_PLATFORM_URL: 'https://mother.example.test/',
    VITE_MOTHER_SYNC_KEY: 'fake-test-key',
  });
  assert.equal(fallback.syncEventsUrl, 'https://mother.example.test/sync/events');

  // Neither var: no endpoint, fetch is a no-op.
  const none = getMotherSyncConfig({ VITE_MOTHER_SYNC_KEY: 'fake-test-key' });
  assert.equal(none.syncEventsUrl, '');
  assert.deepEqual(await fetchMotherEvents({ sinceSeq: 0, config: none }), []);
});

test('mother public register urls: platform=yawm + return (open link returns home)', () => {
  const rt = 'https://aiyom-al-quraany.ai.studio/students?x=1';
  assert.equal(
    motherRegisterUrl('https://mother.example.test/', rt),
    `https://mother.example.test/register?platform=yawm&return=${encodeURIComponent(rt)}`,
  );
  assert.equal(
    motherOpenRegisterUrl('https://mother.example.test'),
    'https://mother.example.test/register?platform=yawm&return=https%3A%2F%2Faiyom-al-quraany.ai.studio',
  );
  assert.equal(
    motherPeopleUrl('https://mother.example.test/', rt),
    `https://mother.example.test/person?platform=yawm&return=${encodeURIComponent(rt)}`,
  );
});

/* ---------------- findMotherPersonId (fake data only) ---------------- */

function syncStateWith(people: Record<string, Record<string, unknown>>) {
  const state = createMotherSyncState();
  for (const [id, fields] of Object.entries(people)) {
    state.people[id] = { id, disabled: false, updated_seq: 1, ...fields };
  }
  return state;
}

const RESOLVER_STATE = syncStateWith({
  'fake-mother-1': { full_name: 'طالب وهمي أول', national_id: '1000000001', phone: '0500000001' },
  'fake-mother-2': { full_name: 'طالب وهمي ثانٍ', national_id: '1000000002', phone: '0500000002' },
  'fake-mother-3': { full_name: 'أحمد وهمي', national_id: null, phone: '+966500000003' },
});

test('resolver: national id wins, digits normalized (spaces/Arabic digits)', () => {
  assert.equal(findMotherPersonId({ nationalId: '1000000002' }, RESOLVER_STATE), 'fake-mother-2');
  assert.equal(findMotherPersonId({ nationalId: ' 1000 0000-01 ' }, RESOLVER_STATE), 'fake-mother-1');
  assert.equal(findMotherPersonId({ nationalId: '١٠٠٠٠٠٠٠٠١' }, RESOLVER_STATE), 'fake-mother-1');
  // National id beats a conflicting phone+name.
  assert.equal(
    findMotherPersonId(
      { nationalId: '1000000001', phone: '0500000002', name: 'طالب وهمي ثانٍ' },
      RESOLVER_STATE,
    ),
    'fake-mother-1',
  );
});

test('resolver: phone+name fallback when national id missing/unmatched', () => {
  assert.equal(
    findMotherPersonId({ phone: '0500000003', name: 'احمد وهمي' }, RESOLVER_STATE),
    'fake-mother-3',
  );
  assert.equal(
    findMotherPersonId(
      { nationalId: '1999999999', phone: '00966500000002', name: 'طالب وهمي ثان' },
      RESOLVER_STATE,
    ),
    'fake-mother-2',
  );
  // Phone alone or name alone never resolves (siblings share phones).
  assert.equal(findMotherPersonId({ phone: '0500000001' }, RESOLVER_STATE), null);
  assert.equal(findMotherPersonId({ name: 'طالب وهمي أول' }, RESOLVER_STATE), null);
  assert.equal(
    findMotherPersonId({ phone: '0500000001', name: 'اسم مختلف' }, RESOLVER_STATE),
    null,
  );
});

test('resolver: unknown/empty/ambiguous return null (not synced yet)', () => {
  assert.equal(findMotherPersonId({ nationalId: '1999999999' }, RESOLVER_STATE), null);
  assert.equal(findMotherPersonId({}, RESOLVER_STATE), null);
  assert.equal(findMotherPersonId({ nationalId: '1000000001' }, createMotherSyncState()), null);
  const dup = syncStateWith({
    'fake-dup-a': { full_name: 'مكرر وهمي', national_id: '1000000009', phone: '0500000009' },
    'fake-dup-b': { full_name: 'مكرر وهمي', national_id: '1000000009', phone: '0500000009' },
  });
  assert.equal(findMotherPersonId({ nationalId: '1000000009' }, dup), null, 'ambiguous national id');
  assert.equal(
    findMotherPersonId({ phone: '0500000009', name: 'مكرر وهمي' }, dup),
    null,
    'ambiguous phone+name',
  );
});

test('resolver: default source is the localStorage sync copy', () => {
  const store = new Map<string, string>();
  const fakeStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const g = globalThis as { localStorage?: unknown };
  const previous = g.localStorage;
  g.localStorage = fakeStorage;
  try {
    assert.equal(findMotherPersonId({ nationalId: '1000000001' }), null, 'empty copy');
    store.set(MOTHER_SYNC_STORAGE_KEY, JSON.stringify(RESOLVER_STATE));
    assert.equal(findMotherPersonId({ nationalId: '1000000001' }), 'fake-mother-1');
    store.set(MOTHER_SYNC_STORAGE_KEY, '{broken json');
    assert.equal(findMotherPersonId({ nationalId: '1000000001' }), null, 'corrupt copy is graceful');
  } finally {
    if (previous === undefined) delete g.localStorage;
    else g.localStorage = previous;
  }
});

/* ------------- UI merge: pending, roles, dedupe, scoped invite ------------- */
import {
  buildScopedInviteRequest,
  canonicalCreatorRole,
  fetchRegistrationInvite,
  isCompleteMotherAccount,
  isPlatformManagerRoleValue,
  mapMotherRole,
  mergeMotherViews,
  motherPeopleViews,
  registrationInvitesUrl,
  scopedRegisterUrl,
  fetchScopedRegistrationUrl,
  validateRegistrationScope,
} from './motherSync.ts';

function stateWithPeople(entries: Array<[string, Record<string, unknown>, Record<string, unknown>?]>) {
  const state = createMotherSyncState();
  for (const [id, person, assignment] of entries) {
    state.people[id] = { id, disabled: false, updated_seq: 1, ...person };
    if (assignment) {
      state.assignments[`a-${id}`] = { id: `a-${id}`, person_id: id, updated_seq: 1, ...assignment };
    }
  }
  return state;
}

test('pending public-register student appears in merge (not invisible)', () => {
  const state = stateWithPeople([
    ['fake-pending-1', { full_name: 'طالب معلق وهمي', national_id: '1000000011', phone: '0500000011', status: 'pending', complex_id: 'mc1', mosque_id: 'mm1' },
      { role: 'student', status: 'pending', complex_id: 'mc1', mosque_id: 'mm1' }],
  ]);
  const views = motherPeopleViews(state);
  assert.equal(views[0].status, 'pending');
  assert.equal(views[0].primaryRole, 'student');
  const merged = mergeMotherViews([], views, { complexId: 'local-c1', complexName: 'مجمع وهمي', mosqueId: 'local-m1', mosqueName: 'مسجد وهمي' });
  assert.equal(merged.motherOnly.length, 1, 'untranslatable mother scope still visible');
  assert.equal(merged.motherOnly[0].pending, true);
});

test('every non-student mother role maps to its Yawm list role', () => {
  const cases: Array<[string, string]> = [
    ['teacher', 'teacher'], ['coordinator', 'coordinator'],
    ['edu_coordinator', 'edu_coordinator'], ['supervisor', 'supervisor'],
    ['edu_supervisor', 'edu_supervisor'], ['admin_supervisor', 'admin_supervisor'],
    ['admin', 'admin_staff'], ['mosque_admin', 'admin_staff'], ['mosque_manager', 'admin_staff'],
    ['financial_officer', 'financial_officer'], ['equipment_officer', 'equipment_officer'],
    ['media_officer', 'media_officer'], ['finance', 'financial_officer'],
    ['equipment', 'equipment_officer'], ['media', 'media_officer'],
    ['complex_manager', 'complex_manager'], ['system_admin', 'system_admin'],
    ['judge', 'teacher'], ['chief_judge', 'teacher'], ['committee_head', 'teacher'],
    ['parent', 'parent'], ['viewer', 'display'],
  ];
  for (const [mother, yawm] of cases) assert.equal(mapMotherRole(mother), yawm, mother);
  assert.equal(mapMotherRole('unknown_role'), null);

  const state = stateWithPeople(cases.map(([role], i) => [
    `fake-role-${i}`,
    { full_name: `شخص وهمي ${i}`, national_id: `10000001${String(i).padStart(2, '0')}`, status: 'pending' },
    { role, status: 'pending' },
  ] as [string, Record<string, unknown>, Record<string, unknown>]));
  const merged = mergeMotherViews([], motherPeopleViews(state), {});
  assert.equal(merged.motherOnly.length, cases.length, 'all roles appear, pending included');
  assert.deepEqual(
    merged.motherOnly.map((v) => v.primaryRole).sort(),
    cases.map(([, y]) => y).sort(),
  );
});

test('merge dedupes by national_id/phone and preserves local operational fields', () => {
  const local = [{
    id: 'local-1', nationalId: '1000000021', phone: '0500000021', name: 'طالب وهمي محلي',
    complexId: 'local-c1', mosqueId: 'local-m1', halqaId: 'halqa-9', track: 'مسار وهمي',
  }];
  const state = stateWithPeople([
    ['fake-mother-21', { full_name: 'طالب وهمي محلي', national_id: '1000000021', phone: '0500000021', status: 'active', complex_id: 'mc1', mosque_id: 'mm1' },
      { role: 'student', status: 'active', complex_id: 'mc1', mosque_id: 'mm1' }],
    ['fake-mother-22', { full_name: 'معلم وهمي جديد', national_id: '1000000022', phone: '0500000022', status: 'active', complex_id: 'mc1' },
      { role: 'teacher', status: 'active', complex_id: 'mc1' }],
    ['fake-mother-23', { full_name: 'معطل وهمي', national_id: '1000000023', status: 'disabled' },
      { role: 'supervisor', status: 'active' }],
  ]);
  const merged = mergeMotherViews(local, motherPeopleViews(state), { complexId: 'local-c1' },
    (row, view) => ({ ...row, motherPersonId: view.motherId, motherStatus: view.status }));
  assert.equal(merged.rows.length, 1);
  assert.equal(merged.rows[0].halqaId, 'halqa-9', 'local operational field preserved');
  assert.equal((merged.rows[0] as { motherPersonId?: string }).motherPersonId, 'fake-mother-21');
  assert.deepEqual(merged.motherOnly.map((v) => v.motherId), ['fake-mother-22'],
    'new teacher appears; disabled supervisor hidden from active lists');
  assert.equal(merged.localComplexId.get('fake-mother-22'), 'local-c1',
    'complex translation inferred from matched peer');
});

test('positive complex-name mismatch excludes from scoped list only', () => {
  const state = stateWithPeople([
    ['fake-other-1', { full_name: 'طالب مجمع آخر وهمي', national_id: '1000000031', status: 'pending', complex_id: 'mc2' },
      { role: 'student', status: 'pending', complex_id: 'mc2', complex_name: 'مجمع آخر وهمي' }],
  ]);
  const views = motherPeopleViews(state);
  assert.equal(mergeMotherViews([], views, { complexName: 'مجمعنا الوهمي' }).motherOnly.length, 0);
  assert.equal(mergeMotherViews([], views, {}).motherOnly.length, 1, 'global accounts still show');
});

test('scoped invite request: derived URL, header, admin canonical role', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  assert.equal(registrationInvitesUrl(config), 'https://fn.example.test/functions/v1/registration-invites');
  assert.equal(registrationInvitesUrl({ ...config, syncEventsUrl: 'https://mother.example.test/sync/events' }), '');

  const creator = {
    name: 'إداري وهمي', phone: '0500000041', role: 'admin_staff',
    complexId: 'local-c1', complexName: 'مجمع وهمي', mosqueId: 'local-m1', mosqueName: 'مسجد وهمي',
  };
  assert.equal(canonicalCreatorRole(creator), 'admin_staff');
  assert.equal(canonicalCreatorRole({ ...creator, role: 'mosque_admin' }), 'admin_staff');
  const req = buildScopedInviteRequest(creator, config);
  assert.ok(req);
  assert.equal(req.url, 'https://fn.example.test/functions/v1/registration-invites');
  assert.equal((req.init.headers as Record<string, string>)['x-mother-sync-key'], 'fake-test-key');
  assert.deepEqual(req.body, {
    platform: 'yawm',
    creator: {
      id: '', mother_person_id: '', motherPersonId: '', name: 'إداري وهمي',
      mobile: '0500000041', phone: '0500000041', nationalId: '', national_id: '',
      role: 'admin_staff', yawm_role: 'admin_staff',
      primary_role: 'admin_staff', role_title: '', is_platform_manager: false,
      complex: { id: 'local-c1', name: 'مجمع وهمي' },
      mosque: { id: 'local-m1', name: 'مسجد وهمي' },
      circle: { id: '', name: '' },
      complex_id: 'local-c1', complex_name: 'مجمع وهمي',
      mosque_id: 'local-m1', mosque_name: 'مسجد وهمي',
      circle_id: '', circle_name: '',
    },
    complex_id: 'local-c1', complex_name: 'مجمع وهمي',
    mosque_id: 'local-m1', mosque_name: 'مسجد وهمي',
    scope_complex_id: 'local-c1', scope_complex_name: 'مجمع وهمي',
    scope_mosque_id: 'local-m1', scope_mosque_name: 'مسجد وهمي',
  });

  const url = await fetchScopedRegistrationUrl(creator, {
    config,
    fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ url: 'https://mother.example.test/register?invite=fake-token-1' }) }) as Response,
  });
  assert.equal(url, 'https://mother.example.test/register?invite=fake-token-1');
  assert.equal(
    scopedRegisterUrl(url!, 'https://mother.example.test', 'https://aiyom.example.test/students'),
    'https://mother.example.test/register?invite=fake-token-1&platform=yawm&return=https%3A%2F%2Faiyom.example.test%2Fstudents',
  );
});

/* ------- live transitions, fixed-role links, role caps (fake data) ------- */
import {
  allowedRegistrationRoles,
  MOTHER_SYNC_POLL_MS,
} from './motherSync.ts';

test('pending -> active -> disabled transitions reach views and merged rows', () => {
  const local = [{
    id: 'local-9', nationalId: '1000000091', phone: '0500000091', name: 'طالب وهمي انتقال',
    complexId: 'local-c1', mosqueId: 'local-m1', motherStatus: 'pending' as string,
  }];
  const annotate = (row: typeof local[number], view: { motherId: string; status: string }) =>
    ({ ...row, motherPersonId: view.motherId, motherStatus: view.status });
  const person = { ...FAKE_PERSON, id: 'fake-trans-1', national_id: '1000000091', phone: '0500000091', full_name: 'طالب وهمي انتقال', status: 'pending' };

  let state = applyEvents(createMotherSyncState(), [
    ev(1, 'person.created', person, person.id),
    ev(2, 'assignment.changed', { id: 'a-trans', person_id: person.id, role: 'student', status: 'pending', complex_id: 'mc1', mosque_id: 'mm1' }, person.id),
  ]);
  let views = motherPeopleViews(state);
  assert.equal(views[0].status, 'pending');
  assert.equal(mergeMotherViews(local, views, {}, annotate).rows[0].motherStatus, 'pending');

  // Approval marks the PERSON active; the assignment copy is still pending
  // in this event batch — the badge must still drop (no stale pending).
  state = applyEvent(state, ev(3, 'person.updated', { id: person.id, status: 'active' }, person.id));
  views = motherPeopleViews(state);
  assert.equal(views[0].status, 'active', 'person approval wins over pending assignment');
  assert.equal(views[0].pending, false);
  assert.equal(mergeMotherViews(local, views, {}, annotate).rows[0].motherStatus, 'active');

  // Disable: view disabled, mother-only row hidden from active lists.
  state = applyEvent(state, ev(4, 'person.disabled', { id: person.id, status: 'disabled' }, person.id));
  views = motherPeopleViews(state);
  assert.equal(views[0].status, 'disabled');
  assert.equal(mergeMotherViews([], views, {}).motherOnly.length, 0);
  assert.equal(mergeMotherViews(local, views, {}, annotate).rows.length, 0, 'disabled hidden even with local row');

  // Reactivation returns to active.
  state = applyEvent(state, ev(5, 'person.reactivated', { id: person.id, status: 'active' }, person.id));
  assert.equal(motherPeopleViews(state)[0].status, 'active');
});

test('live polling cadence is 20 seconds', () => {
  assert.equal(MOTHER_SYNC_POLL_MS, 20_000);
});

test('registration link roles are capped by creator role', () => {
  const roles = (r: string) => allowedRegistrationRoles(r).map((o) => o.fixedRole);
  assert.equal(roles('system_admin').length, 9);
  assert.ok(!roles('complex_manager').includes('complex_manager'));
  assert.equal(roles('complex_manager').length, 7);
  assert.deepEqual(roles('edu_supervisor'), ['student', 'teacher', 'edu_coordinator', 'viewer']);
  assert.deepEqual(roles('admin_supervisor'), ['student', 'teacher', 'edu_coordinator', 'viewer']);
  assert.deepEqual(roles('edu_coordinator'), ['student', 'teacher', 'viewer']);
  assert.deepEqual(roles('admin_staff'), ['student', 'teacher', 'viewer']);
  assert.deepEqual(roles('mosque_admin'), ['student', 'teacher', 'viewer']);
  assert.deepEqual(roles('teacher'), ['student']);
  assert.deepEqual(roles('student'), []);
  assert.deepEqual(roles('display'), []);
  assert.equal(allowedRegistrationRoles('system_admin')[0].linkLabel, 'رابط الطلاب');
});

test('fixed-role invite request carries fixed_role + complex/mosque/circle scope', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = {
    name: 'مدير مجمع وهمي', phone: '0500000092', role: 'complex_manager',
    complexId: 'local-c1', complexName: 'مجمع وهمي',
  };
  const invite = {
    fixedRole: 'student' as const,
    scopeComplexId: 'local-c1', scopeComplexName: 'مجمع وهمي',
    scopeMosqueId: 'local-m1', scopeMosqueName: 'مسجد وهمي',
    scopeCircleId: 'local-h1', scopeCircleName: 'حلقة وهمية',
  };
  const req = buildScopedInviteRequest(creator, config, invite);
  assert.ok(req);
  assert.equal(req.body.fixed_role, 'student');
  assert.equal(req.body.scope_complex_id, 'local-c1');
  assert.equal(req.body.scope_mosque_name, 'مسجد وهمي');
  assert.equal(req.body.scope_circle_id, 'local-h1');
  assert.equal(req.body.scope_circle_name, 'حلقة وهمية');

  const result = await fetchRegistrationInvite(creator, {
    config,
    invite,
    fetchFn: async () => ({
      ok: true, status: 200,
      json: async () => ({
        url: 'https://mother.example.test/register?invite=fake-token-2',
        token: 'fake-token-2',
        fixed_role: 'student',
        scope: { complex_id: 'local-c1', mosque_id: 'local-m1', circle_id: 'local-h1' },
      }),
    }) as Response,
  });
  assert.equal(result?.fixedRole, 'student');
  assert.equal(result?.token, 'fake-token-2');
  assert.deepEqual(result?.scope, { complex_id: 'local-c1', mosque_id: 'local-m1', circle_id: 'local-h1' });
});

/* ------- QA matrix: every role, transitions, smart scope (fake) ------- */
import {
  applyMotherViewToLocalRow,
  registrationScopeFields,
  REGISTRATION_ROLE_OPTIONS,
} from './motherSync.ts';

const QA_ROLES: Array<[string, string, string]> = [
  // [mother fixed_role, yawm role, Arabic label]
  ['student', 'student', 'طالب'],
  ['teacher', 'teacher', 'معلم'],
  ['admin_staff', 'admin_staff', 'إداري'],
  ['mosque_admin', 'admin_staff', 'إداري'],
  ['edu_coordinator', 'edu_coordinator', 'منسق تعليمي'],
  ['edu_supervisor', 'edu_supervisor', 'مشرف تعليمي'],
  ['edu_admin', 'admin_supervisor', 'مشرف إداري'],
  ['complex_manager', 'complex_manager', 'مدير مجمع'],
  ['financial_officer', 'financial_officer', 'مالي'],
  ['equipment_officer', 'equipment_officer', 'تجهيزات'],
  ['media_officer', 'media_officer', 'إعلام'],
  ['parent', 'parent', 'ولي أمر'],
  ['system_admin', 'system_admin', 'مدير منصة'],
];

test('QA: every role complete=active directly->edit->disable(hidden w/ local)->reactivate', () => {
  for (const [motherRole, yawmRole, label] of QA_ROLES) {
    const id = `fake-qa-${motherRole}`;
    const nid = `100000${String(QA_ROLES.findIndex((r) => r[0] === motherRole)).padStart(4, '0')}`;
    const local = [{
      id: `local-${motherRole}`, nationalId: nid, phone: '0500000100',
      name: `${label} وهمي`, complexId: 'local-c1', mosqueId: 'local-m1',
      motherStatus: '' as string, track: 'مسار وهمي',
    }];
    const annotate = (row: typeof local[number], view: never) =>
      applyMotherViewToLocalRow(row as never, view) as typeof local[number];
    const scope = {
      complexId: 'local-c1', complexName: 'مجمع وهمي',
      mosqueId: 'local-m1', mosqueName: 'مسجد وهمي',
      circleId: 'local-h1', circleName: 'حلقة وهمية',
      complexes: [{ id: 'local-c1', name: 'مجمع وهمي' }],
      mosques: [{ id: 'local-m1', name: 'مسجد وهمي' }],
      circles: [{ id: 'local-h1', name: 'حلقة وهمية' }],
    };
    // 1) complete account from sync (even flagged pending): ACTIVE
    // directly, no pending badge/review, deduped vs local
    let state = applyEvents(createMotherSyncState(), [
      ev(1, 'person.created', {
        id, full_name: `${label} وهمي`, national_id: nid, phone: '0500000100',
        status: 'pending', complex_id: 'mc1', mosque_id: 'mm1',
        assignments: [{ id: `a-${id}`, person_id: id, role: motherRole, status: 'pending', complex_id: 'mc1', complex_name: 'مجمع وهمي', mosque_id: 'mm1', mosque_name: 'مسجد وهمي', halaqa_id: 'mh1', halaqa_name: 'حلقة وهمية' }],
      }, id),
    ]);
    let views = motherPeopleViews(state);
    assert.equal(views[0].primaryRole, yawmRole, `${label} role`);
    assert.equal(views[0].status, 'active', `${label} complete = active directly`);
    assert.equal(views[0].pending, false, `${label} no pending badge`);
    let merged = mergeMotherViews(local, views, scope, annotate as never);
    assert.equal(merged.rows.length, 1, `${label} dedupe vs local`);
    assert.equal(merged.motherOnly.length, 0, `${label} no duplicate synthetic`);
    assert.equal((merged.rows[0] as { motherStatus?: string }).motherStatus, 'active');
    // mother-only (no local row) also appears in scope
    assert.equal(mergeMotherViews([], views, scope).motherOnly.length, 1, `${label} mother-only in scope`);
    // wrong complex name excludes mother-only
    assert.equal(
      mergeMotherViews([], views, { complexName: 'مجمع آخر وهمي' }).motherOnly.length, 0,
      `${label} scope filtering`,
    );
    // 2) explicit approval events: still active (assignment + person)
    state = applyEvents(state, [
      ev(2, 'assignment.changed', { id: `a-${id}`, person_id: id, role: motherRole, status: 'active', complex_id: 'mc1', complex_name: 'مجمع وهمي', mosque_id: 'mm1', mosque_name: 'مسجد وهمي', halaqa_id: 'mh1', halaqa_name: 'حلقة وهمية' }, id),
      ev(3, 'person.updated', { id, status: 'active' }, id),
    ]);
    views = motherPeopleViews(state);
    assert.equal(views[0].status, 'active', `${label} approved`);
    assert.equal(views[0].pending, false, `${label} badge gone`);
    // 3) edit reflected on matched local row, operational field preserved
    state = applyEvent(state, ev(4, 'person.updated', { id, full_name: `${label} وهمي معدّل`, phone: '0500000199' }, id));
    views = motherPeopleViews(state);
    merged = mergeMotherViews(local, views, scope, annotate as never);
    assert.equal(merged.rows[0].name, `${label} وهمي معدّل`, `${label} edit name`);
    assert.equal(merged.rows[0].phone, '0500000199', `${label} edit phone`);
    assert.equal(merged.rows[0].track, 'مسار وهمي', `${label} local field kept`);
    // 4) disable: hidden even with a local row
    state = applyEvents(state, [
      ev(5, 'assignment.changed', { id: `a-${id}`, person_id: id, role: motherRole, status: 'disabled' }, id),
      ev(6, 'person.disabled', { id, status: 'disabled' }, id),
    ]);
    views = motherPeopleViews(state);
    assert.equal(views[0].status, 'disabled', `${label} disabled`);
    assert.equal(mergeMotherViews(local, views, scope, annotate as never).rows.length, 0, `${label} hidden w/ local`);
    assert.equal(mergeMotherViews([], views, scope).motherOnly.length, 0, `${label} hidden mother-only`);
    // 5) reactivate: visible again
    state = applyEvents(state, [
      ev(7, 'assignment.changed', { id: `a-${id}`, person_id: id, role: motherRole, status: 'active', complex_id: 'mc1', complex_name: 'مجمع وهمي', mosque_id: 'mm1', mosque_name: 'مسجد وهمي', halaqa_id: 'mh1', halaqa_name: 'حلقة وهمية' }, id),
      ev(8, 'person.reactivated', { id, status: 'active' }, id),
    ]);
    views = motherPeopleViews(state);
    assert.equal(views[0].status, 'active', `${label} reactivated`);
    assert.equal(mergeMotherViews(local, views, scope, annotate as never).rows.length, 1, `${label} visible again`);
    // direct edit/disable links per person with return (back works)
    const urls = motherPersonUrls('https://mother.example.test', id, 'https://aiyom.example.test/list');
    assert.match(urls.edit, new RegExp(`id=${id}&action=edit&platform=yawm&return=`));
    assert.match(urls.disable, new RegExp(`id=${id}&action=disable&platform=yawm&return=`));
  }
});

test('QA: assignment-only disable hides; embedded assignments carry role', () => {
  let state = applyEvent(createMotherSyncState(), ev(1, 'person.created', {
    id: 'fake-qa-assign', full_name: 'معلم وهمي تعيين', national_id: '1000000200',
    status: 'active',
    assignments: [{ id: 'a-qa', person_id: 'fake-qa-assign', role: 'teacher', status: 'active', mosque_id: 'mm1' }],
  }, 'fake-qa-assign'));
  assert.equal(motherPeopleViews(state)[0].primaryRole, 'teacher');
  state = applyEvent(state, ev(2, 'assignment.changed',
    { id: 'a-qa', person_id: 'fake-qa-assign', role: 'teacher', status: 'disabled' }, 'fake-qa-assign'));
  assert.equal(motherPeopleViews(state)[0].status, 'disabled');
  assert.equal(mergeMotherViews([], motherPeopleViews(state), {}).motherOnly.length, 0);
});

test('QA: circle scope excludes a student of another circle (by name)', () => {
  const state = stateWithPeople([
    ['fake-qa-circle', { full_name: 'طالب حلقة أخرى وهمي', national_id: '1000000201', status: 'pending' },
      { role: 'student', status: 'pending', halaqa_id: 'mh2', halaqa_name: 'حلقة أخرى وهمية' }],
  ]);
  const views = motherPeopleViews(state);
  assert.equal(mergeMotherViews([], views, {
    circleId: 'local-h1', circleName: 'حلقة وهمية',
    circles: [{ id: 'local-h1', name: 'حلقة وهمية' }, { id: 'local-h2', name: 'حلقة أخرى وهمية' }],
  }).motherOnly.length, 0);
  assert.equal(mergeMotherViews([], views, {
    circleId: 'local-h2', circleName: 'حلقة أخرى وهمية',
    circles: [{ id: 'local-h2', name: 'حلقة أخرى وهمية' }],
  }).motherOnly.length, 1);
});

test('QA: smart scope fields per target role', () => {
  const expected: Record<string, string[]> = {
    student: ['complex', 'mosque', 'circle'],
    teacher: ['complex', 'mosque', 'circle'],
    admin_staff: ['complex', 'mosque'],
    edu_coordinator: ['complex', 'mosque'],
    edu_supervisor: ['complex', 'mosque'],
    edu_admin: ['complex', 'mosque'],
    complex_manager: ['complex'],
    viewer: ['complex', 'mosque'],
    display: ['complex', 'mosque'],
    parent: ['mosque'],
    system_admin: [],
  };
  assert.equal(REGISTRATION_ROLE_OPTIONS.length, 9);
  for (const [role, fields] of Object.entries(expected)) {
    assert.deepEqual(registrationScopeFields(role), fields, role);
  }
  const teacher = REGISTRATION_ROLE_OPTIONS.find((o) => o.fixedRole === 'teacher');
  assert.deepEqual(teacher?.optionalScopeFields, ['circle'], 'teacher circle optional');
});

test('QA: invite request strips scope fields the target role does not carry', () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = {
    name: 'مدير منصة وهمي', phone: '0500000202', role: 'system_admin',
    complexId: 'local-c1', complexName: 'مجمع وهمي',
    mosqueId: 'local-m1', mosqueName: 'مسجد وهمي',
  };
  const full = {
    scopeComplexId: 'local-c1', scopeComplexName: 'مجمع وهمي',
    scopeMosqueId: 'local-m1', scopeMosqueName: 'مسجد وهمي',
    scopeCircleId: 'local-h1', scopeCircleName: 'حلقة وهمية',
  };
  const bodyFor = (fixedRole: string) =>
    buildScopedInviteRequest(creator, config, { ...full, fixedRole })!.body;
  // admin: complex+mosque, NO circle
  let body = bodyFor('admin_staff');
  assert.equal(body.scope_complex_id, 'local-c1');
  assert.equal(body.scope_mosque_id, 'local-m1');
  assert.equal(body.scope_circle_id, undefined);
  // coordinator/supervisor: no circle
  assert.equal(bodyFor('edu_coordinator').scope_circle_id, undefined);
  assert.equal(bodyFor('edu_supervisor').scope_circle_id, undefined);
  // complex manager: complex only
  for (const role of ['complex_manager']) {
    body = bodyFor(role);
    assert.equal(body.scope_complex_id, 'local-c1', role);
    assert.equal(body.scope_mosque_id, undefined, role);
    assert.equal(body.scope_circle_id, undefined, role);
  }
  // parent: mosque only
  body = bodyFor('parent');
  assert.equal(body.scope_mosque_id, 'local-m1');
  assert.equal(body.scope_complex_id, undefined);
  assert.equal(body.scope_circle_id, undefined);
  // student/teacher: all three
  for (const role of ['student', 'teacher']) {
    body = bodyFor(role);
    assert.equal(body.scope_circle_id, 'local-h1', role);
    assert.equal(body.scope_mosque_id, 'local-m1', role);
  }
});

test('QA: creator caps for every creator role', () => {
  const roles = (r: string) => allowedRegistrationRoles(r).map((o) => o.fixedRole);
  assert.equal(roles('system_admin').length, 9, 'platform manager: the nine panel links');
  assert.deepEqual(roles('complex_manager'), [
    'student', 'teacher', 'admin_staff', 'edu_coordinator',
    'edu_supervisor', 'edu_admin', 'viewer',
  ], 'complex manager: his complex, no other complex manager');
  for (const r of ['edu_supervisor', 'admin_supervisor', 'supervisor']) {
    assert.deepEqual(roles(r), ['student', 'teacher', 'edu_coordinator', 'viewer'], r);
  }
  for (const r of ['edu_coordinator', 'coordinator', 'admin_staff', 'mosque_admin']) {
    assert.deepEqual(roles(r), ['student', 'teacher', 'viewer'], r);
  }
  assert.deepEqual(roles('teacher'), ['student']);
  for (const r of ['student', 'parent', 'financial_officer', 'equipment_officer', 'media_officer', 'display', 'viewer']) {
    assert.deepEqual(roles(r), [], `${r} creates no links`);
  }
  // Legacy judge creator is a teacher: student links only.
  assert.deepEqual(roles('judge'), ['student']);
});

test('QA phase2: fake creator accounts offer targets only within ceiling', () => {
  // Fake creator accounts only (unit state, discarded with the test —
  // no live accounts are created and nothing persists to delete).
  const fakeCreators: Array<[string, string, string[]]> = [
    ['مدير منصة وهمي', 'system_admin',
      ['student', 'teacher', 'admin_staff', 'edu_coordinator',
       'edu_supervisor', 'edu_admin', 'viewer', 'complex_manager', 'system_admin']],
    ['إداري وهمي', 'admin_staff', ['student', 'teacher', 'viewer']],
    ['منسق وهمي', 'edu_coordinator', ['student', 'teacher', 'viewer']],
    ['مشرف تعليمي وهمي', 'edu_supervisor', ['student', 'teacher', 'edu_coordinator', 'viewer']],
    ['مشرف إداري وهمي', 'admin_supervisor', ['student', 'teacher', 'edu_coordinator', 'viewer']],
    ['مدير مجمع وهمي', 'complex_manager',
      ['student', 'teacher', 'admin_staff', 'edu_coordinator',
       'edu_supervisor', 'edu_admin', 'viewer']],
  ];
  for (const [name, creatorRole, expected] of fakeCreators) {
    const offered = allowedRegistrationRoles(creatorRole).map((o) => o.fixedRole);
    assert.deepEqual(offered, expected, `${name} (${creatorRole}) ceiling`);
    // Platform-manager target ONLY by a platform manager.
    assert.equal(
      offered.includes('system_admin'),
      creatorRole === 'system_admin',
      `${name}: system_admin target gating`,
    );
    // Complex-manager target only by platform manager.
    assert.equal(
      offered.includes('complex_manager'),
      creatorRole === 'system_admin',
      `${name}: complex_manager target gating`,
    );
  }
});

test('QA phase2: platform-manager link has NO complex/mosque/circle fields', () => {
  assert.deepEqual(registrationScopeFields('system_admin'), []);
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = {
    name: 'مدير منصة وهمي', phone: '0500000203', role: 'system_admin',
    complexId: 'local-c1', complexName: 'مجمع وهمي',
    mosqueId: 'local-m1', mosqueName: 'مسجد وهمي',
  };
  const req = buildScopedInviteRequest(creator, config, {
    fixedRole: 'system_admin',
    scopeComplexId: 'local-c1', scopeComplexName: 'مجمع وهمي',
    scopeMosqueId: 'local-m1', scopeMosqueName: 'مسجد وهمي',
    scopeCircleId: 'local-h1', scopeCircleName: 'حلقة وهمية',
  });
  assert.ok(req);
  assert.equal(req.body.fixed_role, 'platform_admin');
  assert.equal(req.body.complex_id, undefined);
  assert.equal(req.body.mosque_id, undefined);
  assert.equal(req.body.scope_complex_id, undefined);
  assert.equal(req.body.scope_complex_name, undefined);
  assert.equal(req.body.scope_mosque_id, undefined);
  assert.equal(req.body.scope_mosque_name, undefined);
  assert.equal(req.body.scope_circle_id, undefined);
  assert.equal(req.body.scope_circle_name, undefined);
});

test('QA phase2: synced platform manager complete=active->disable->reactivate', () => {
  // Fake person only; state is local to this test and discarded.
  const id = 'fake-qa-platform-manager';
  let state = applyEvents(createMotherSyncState(), [
    ev(1, 'person.created', {
      id, full_name: 'مدير منصة وهمي', national_id: '1000000204',
      phone: '0500000204', status: 'pending',
      assignments: [{ id: 'a-pm', person_id: id, role: 'system_admin', status: 'pending' }],
    }, id),
  ]);
  let views = motherPeopleViews(state);
  assert.equal(views[0].primaryRole, 'system_admin', 'lands in admin/accounts list role');
  assert.equal(views[0].status, 'active', 'complete مدير منصة is active directly, no review');
  assert.equal(views[0].pending, false);
  assert.equal(mergeMotherViews([], views, {}).motherOnly.length, 1, 'global accounts list');
  state = applyEvents(state, [
    ev(2, 'assignment.changed', { id: 'a-pm', person_id: id, role: 'system_admin', status: 'active' }, id),
    ev(3, 'person.updated', { id, status: 'active' }, id),
  ]);
  views = motherPeopleViews(state);
  assert.equal(views[0].status, 'active');
  assert.equal(views[0].pending, false, 'no badge');
  state = applyEvent(state, ev(4, 'person.disabled', { id, status: 'disabled' }, id));
  views = motherPeopleViews(state);
  assert.equal(views[0].status, 'disabled');
  assert.equal(mergeMotherViews([], views, {}).motherOnly.length, 0, 'hidden after disable');
  state = applyEvent(state, ev(5, 'person.reactivated', { id, status: 'active' }, id));
  assert.equal(motherPeopleViews(state)[0].status, 'active');
  assert.equal(mapMotherRole('platform_admin'), 'system_admin');
  assert.equal(mapMotherRole('super_admin'), 'system_admin');
});


test('legacy judge is teacher/supervisor, never a separate category', () => {
  // Judge alone -> teacher.
  let state = stateWithPeople([
    ['fake-judge-1', { full_name: 'محكّم وهمي قديم', national_id: '1000000301', status: 'active' },
      { role: 'judge', status: 'active' }],
  ]);
  let view = motherPeopleViews(state)[0];
  assert.equal(view.primaryRole, 'teacher');
  assert.deepEqual(view.roles, ['teacher']);
  // Judge + supervisor assignment -> supervisor (assignment says so).
  state = stateWithPeople([
    ['fake-judge-2', { full_name: 'مشرف وهمي محكّم', national_id: '1000000302', status: 'active' },
      { role: 'judge', status: 'active' }],
  ]);
  // add a second assignment for the same person
  state.assignments['a-judge-2b'] = {
    id: 'a-judge-2b', person_id: 'fake-judge-2', role: 'edu_supervisor', status: 'active',
  } as never;
  view = motherPeopleViews(state)[0];
  assert.equal(view.primaryRole, 'edu_supervisor');
  assert.deepEqual(view.roles, ['edu_supervisor']);
  // Judge + teacher assignment -> teacher once.
  state = stateWithPeople([
    ['fake-judge-3', { full_name: 'معلم وهمي محكّم', national_id: '1000000303', status: 'active' },
      { role: 'committee_head', status: 'active' }],
  ]);
  state.assignments['a-judge-3b'] = {
    id: 'a-judge-3b', person_id: 'fake-judge-3', role: 'teacher', status: 'active',
  } as never;
  view = motherPeopleViews(state)[0];
  assert.deepEqual(view.roles, ['teacher']);
  // Not registrable: no judge link option, stale fixed judge -> teacher.
  assert.equal(
    REGISTRATION_ROLE_OPTIONS.some((o) => (o.fixedRole as string) === 'judge'),
    false,
  );
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = { name: 'مدير وهمي', phone: '0500000304', role: 'system_admin', complexId: 'local-c1' };
  const body = buildScopedInviteRequest(creator, config, {
    fixedRole: 'judge', scopeComplexId: 'local-c1', scopeMosqueId: 'local-m1',
  })!.body;
  assert.equal(body.fixed_role, 'teacher');
});

test('panel offers exactly the nine kept links incl. رابط العارضين; mosque-admin and deleted five are gone', () => {
  assert.deepEqual(
    REGISTRATION_ROLE_OPTIONS.map((o) => o.linkLabel),
    [
      'رابط الطلاب', 'رابط المعلمين', 'رابط الإداريين',
      'رابط المنسقين', 'رابط المشرفين التعليميين', 'رابط المشرفين الإداريين',
      'رابط العارضين', 'رابط مدراء المجمعات', 'رابط مدراء المنصة',
    ],
  );
  for (const gone of ['mosque_admin', 'financial_officer', 'equipment_officer', 'media_officer', 'parent', 'judge']) {
    assert.equal(REGISTRATION_ROLE_OPTIONS.some((o) => (o.fixedRole as string) === gone), false, gone);
    assert.equal(allowedRegistrationRoles('system_admin').some((o) => (o.fixedRole as string) === gone), false, gone);
  }
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = { id: 'local-pm', name: 'مدير وهمي', phone: '0500000401', role: 'system_admin' };
  for (const gone of ['financial_officer', 'equipment_officer', 'media_officer']) {
    assert.equal(buildScopedInviteRequest(creator, config, { fixedRole: gone }), null, gone);
  }
});

test('creator payload identifies مدير النظام as platform_admin with id+name', () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = {
    id: 'local-pm-1', motherPersonId: 'mother-pm-1',
    name: 'مدير نظام وهمي', phone: '0500000402',
    role: 'system_admin', primaryRole: 'system_admin', roleTitle: 'مدير النظام',
    complexId: 'local-c1', complexName: 'مجمع وهمي',
  };
  assert.equal(canonicalCreatorRole(creator), 'platform_admin');
  assert.equal(canonicalCreatorRole({ role: 'مدير النظام' }), 'platform_admin');
  assert.equal(canonicalCreatorRole({ role: '', roleTitle: 'مدير النظام' }), 'platform_admin');
  assert.equal(canonicalCreatorRole({ role: 'admin_supervisor' }), 'edu_admin');
  assert.equal(canonicalCreatorRole({ role: 'edu_coordinator' }), 'edu_coordinator');
  assert.equal(canonicalCreatorRole({ role: 'edu_supervisor' }), 'edu_supervisor');
  const req = buildScopedInviteRequest(creator, config, { fixedRole: 'teacher' });
  assert.ok(req);
  assert.deepEqual(req.body.creator, {
    id: 'local-pm-1', mother_person_id: 'mother-pm-1', motherPersonId: 'mother-pm-1',
    name: 'مدير نظام وهمي', mobile: '0500000402', phone: '0500000402',
    nationalId: '', national_id: '',
    role: 'platform_admin', yawm_role: 'system_admin',
    primary_role: 'system_admin', role_title: 'مدير النظام',
    is_platform_manager: true,
    complex: { id: 'local-c1', name: 'مجمع وهمي' },
    mosque: { id: '', name: '' },
    circle: { id: '', name: '' },
    complex_id: 'local-c1', complex_name: 'مجمع وهمي',
    mosque_id: '', mosque_name: '', circle_id: '', circle_name: '',
  });
});

test('invite failure throws the REAL server error (no generic fallback)', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = { id: 'local-pm', name: 'مدير وهمي', phone: '0500000403', role: 'system_admin' };
  await assert.rejects(
    fetchRegistrationInvite(creator, {
      config,
      invite: { fixedRole: 'teacher' },
      fetchFn: async () => ({
        ok: false, status: 403,
        json: async () => ({ ok: false, error: 'منشئ الرابط غير موجود في القاعدة الأساسية.' }),
      }) as Response,
    }),
    /منشئ الرابط غير موجود في القاعدة الأساسية.*HTTP 403/,
  );
  await assert.rejects(
    fetchScopedRegistrationUrl(creator, {
      config: { baseUrl: 'https://mother.example.test', syncEventsUrl: '', syncKey: '' },
      invite: { fixedRole: 'teacher' },
    }),
    /لم تُضبط إعدادات الربط مع القاعدة الأساسية/,
  );
  await assert.rejects(
    fetchRegistrationInvite(creator, {
      config,
      invite: { fixedRole: 'teacher' },
      fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }) as Response,
    }),
    /دون رابط تسجيل/,
  );
});

test('person.deleted removes merged copy AND local row by mother id, no ghost', () => {
  const id = 'fake-deleted-1';
  let state = applyEvents(createMotherSyncState(), [
    ev(1, 'person.created', {
      id, full_name: 'معلم وهمي محذوف', national_id: '1000000401', phone: '0500000404',
      status: 'active', complex_id: 'mc1', mosque_id: 'mm1',
      assignments: [{ id: 'a-del-1', person_id: id, role: 'teacher', status: 'active', complex_id: 'mc1', mosque_id: 'mm1' }],
    }, id),
    ev(2, 'person.created', {
      id: 'fake-kept-1', full_name: 'معلم وهمي باقٍ', national_id: '1000000402', phone: '0500000405',
      status: 'active', complex_id: 'mc1', mosque_id: 'mm1',
      assignments: [{ id: 'a-kept-1', person_id: 'fake-kept-1', role: 'teacher', status: 'active', complex_id: 'mc1', mosque_id: 'mm1' }],
    }, 'fake-kept-1'),
  ]);
  const local = [
    { id: 'local-del', motherPersonId: id, nationalId: '1000000401', phone: '0500000404', name: 'معلم وهمي محذوف', complexId: 'local-c1', mosqueId: 'local-m1' },
    { id: `mother:${id}`, motherPersonId: id, nationalId: '1000000401', phone: '0500000404', name: 'معلم وهمي محذوف', complexId: 'local-c1', mosqueId: 'local-m1' },
    { id: 'local-kept', motherPersonId: 'fake-kept-1', nationalId: '1000000402', phone: '0500000405', name: 'معلم وهمي باقٍ', complexId: 'local-c1', mosqueId: 'local-m1' },
    { id: 'local-plain', nationalId: '1000000403', phone: '0500000406', name: 'محلي وهمي بلا أم', complexId: 'local-c1', mosqueId: 'local-m1' },
  ];
  let merged = mergeMotherViews(local, motherPeopleViews(state), {
    deletedMotherIds: Object.keys(state.deletedPersonIds ?? {}),
  });
  assert.ok(merged.rows.some((r) => r.id === 'local-del'));

  state = applyEvent(state, ev(3, 'person.deleted', { id }, id));
  assert.equal(state.people[id], undefined);
  assert.equal(Object.values(state.assignments).some((a) => a.person_id === id), false);
  assert.equal(state.deletedPersonIds?.[id], 3);
  assert.equal(motherPeopleViews(state).some((v) => v.motherId === id), false);
  assert.equal(activePeople(state).some((p) => p.id === id), false);

  merged = mergeMotherViews(local, motherPeopleViews(state), {
    deletedMotherIds: Object.keys(state.deletedPersonIds ?? {}),
  });
  assert.deepEqual(merged.rows.map((r) => r.id), ['local-kept', 'local-plain']);
  assert.equal(merged.motherOnly.length, 0);
  assert.equal(applyEvent(state, ev(3, 'person.deleted', { id }, id)), state);
  const recreated = applyEvent(state, ev(4, 'person.created', {
    id, full_name: 'معلم وهمي محذوف', national_id: '1000000401', phone: '0500000404', status: 'pending',
    assignments: [{ id: 'a-del-2', person_id: id, role: 'teacher', status: 'pending' }],
  }, id));
  assert.equal(recreated.deletedPersonIds?.[id], undefined);
  assert.equal(motherPeopleViews(recreated).some((v) => v.motherId === id), true);
});

/* ------- «إداري» only: legacy mosque-admin normalizes to admin ------- */
import { canonicalFixedRole } from './motherSync.ts';
import { normalizeLegacyAdminRole, ROLE_TO_LABEL } from '../types.ts';

test('legacy mosque-admin is «إداري» in sync merge/display, never a separate role', () => {
  // Synced person + assignment carrying the legacy values (both aliases).
  for (const legacy of ['mosque_admin', 'mosque_manager']) {
    const state = stateWithPeople([
      [`fake-legacy-${legacy}`, {
        full_name: 'إداري وهمي قديم', national_id: '1000000501', phone: '0500000501',
        status: 'active', role: legacy, complex_id: 'mc1', mosque_id: 'mm1',
      }, { role: legacy, status: 'active', complex_id: 'mc1', mosque_id: 'mm1' }],
    ]);
    const view = motherPeopleViews(state)[0];
    assert.equal(view.primaryRole, 'admin_staff', legacy);
    assert.deepEqual(view.roles, ['admin_staff'], legacy);
    // Merges onto the matching local row as admin; no duplicate synthetic.
    const local = [{
      id: 'local-legacy-admin', nationalId: '1000000501', phone: '0500000501',
      name: 'إداري وهمي قديم', complexId: 'local-c1', mosqueId: 'local-m1',
      role: legacy,
    }];
    const merged = mergeMotherViews(local, [view], {}, (row, v) => ({
      ...row, role: v.primaryRole, motherPersonId: v.motherId,
    }));
    assert.equal(merged.rows.length, 1);
    assert.equal(merged.rows[0].role, 'admin_staff');
    assert.equal(merged.motherOnly.length, 0);
    // Mother-only legacy admin also lands in the admin list role.
    assert.equal(mergeMotherViews([], [view], {}).motherOnly[0].primaryRole, 'admin_staff');
  }
  // Local record display normalization + label: «إداري», no separate label.
  assert.equal(normalizeLegacyAdminRole('mosque_admin'), 'admin_staff');
  assert.equal(normalizeLegacyAdminRole('mosque_manager'), 'admin_staff');
  assert.equal(normalizeLegacyAdminRole('إداري مسجد'), 'admin_staff');
  assert.equal(ROLE_TO_LABEL.admin_staff, 'إداري');
  assert.equal((ROLE_TO_LABEL as Record<string, string>).mosque_admin, undefined);
  // Panel: 9 links, no mosque-admin; admin scope complex+mosque, no circle.
  assert.equal(REGISTRATION_ROLE_OPTIONS.length, 9);
  assert.equal(REGISTRATION_ROLE_OPTIONS.some((o) => (o.fixedRole as string) === 'mosque_admin'), false);
  assert.deepEqual(registrationScopeFields('admin_staff'), ['complex', 'mosque']);
  assert.deepEqual(registrationScopeFields('mosque_admin'), ['complex', 'mosque']);
  // Stale fixed role / legacy creator both become the admin link/creator,
  // and the admin ceiling stays student+teacher.
  assert.equal(canonicalFixedRole('mosque_admin'), 'admin_staff');
  assert.equal(canonicalCreatorRole({ role: 'mosque_manager', mosqueId: 'local-m1' }), 'admin_staff');
  assert.deepEqual(allowedRegistrationRoles('mosque_admin').map((o) => o.fixedRole), ['student', 'teacher', 'viewer']);
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const body = buildScopedInviteRequest(
    { name: 'مدير منصة وهمي', phone: '0500000502', role: 'system_admin' },
    config,
    {
      fixedRole: 'mosque_admin', scopeComplexId: 'local-c1', scopeMosqueId: 'local-m1',
      scopeCircleId: 'local-h1',
    },
  )!.body;
  assert.equal(body.fixed_role, 'admin_staff');
  assert.equal(body.scope_complex_id, 'local-c1');
  assert.equal(body.scope_mosque_id, 'local-m1');
  assert.equal(body.scope_circle_id, undefined, 'admin link carries no circle');
});

/* ---- signed person-action + full creator + exact return (fake) ---- */
import {
  buildPersonActionRequest,
  fetchPersonActionUrl,
  personActionUrl,
} from './motherSync.ts';

test('person-action: signed edit/disable URL request contract', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  assert.equal(personActionUrl(config), 'https://fn.example.test/functions/v1/person-action');
  const returnUrl = 'https://aiyom.example.test/?tab=accounts&section=teachers';
  const req = buildPersonActionRequest(
    { personId: 'fake-mother-9', nationalId: '1000000009', mobile: '0500000009', name: 'شخص وهمي', forAction: 'disable', returnUrl },
    config,
  );
  assert.ok(req);
  assert.equal(req.url, 'https://fn.example.test/functions/v1/person-action');
  assert.equal((req.init.headers as Record<string, string>)['x-mother-sync-key'], 'fake-test-key');
  assert.deepEqual(req.body, {
    action: 'create', forAction: 'disable', platform: 'yawm', returnUrl,
    personId: 'fake-mother-9', motherId: 'fake-mother-9',
    nationalId: '1000000009', mobile: '0500000009', name: 'شخص وهمي',
  });
  // Identity-only lookup (no mother id yet) is still sent for matching.
  const byIdentity = buildPersonActionRequest(
    { nationalId: '1000000010', phone: '0500000010', name: 'وهمي آخر', forAction: 'edit', returnUrl },
    config,
  );
  assert.deepEqual(byIdentity!.body, {
    action: 'create', forAction: 'edit', platform: 'yawm', returnUrl,
    nationalId: '1000000010', mobile: '0500000010', name: 'وهمي آخر',
  });
  const url = await fetchPersonActionUrl(
    { personId: 'fake-mother-9', forAction: 'edit', returnUrl },
    { config, fetchFn: async () => ({ ok: true, status: 200, json: async () => ({ url: 'https://mother.example.test/person-action?token=fake-signed' }) }) as Response },
  );
  assert.equal(url, 'https://mother.example.test/person-action?token=fake-signed');
});

test('person-action failure: real error, clear not-in-mother, no login fallback', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  await assert.rejects(
    fetchPersonActionUrl(
      { nationalId: '1000000011', forAction: 'edit', returnUrl: 'https://aiyom.example.test/?tab=students' },
      { config, fetchFn: async () => ({ ok: false, status: 404, json: async () => ({ error: 'person not found' }) }) as Response },
    ),
    /غير موجود في القاعدة الأساسية/,
  );
  await assert.rejects(
    fetchPersonActionUrl(
      { personId: 'fake-1', forAction: 'disable', returnUrl: 'https://aiyom.example.test/?tab=students' },
      { config, fetchFn: async () => ({ ok: false, status: 403, json: async () => ({ error: 'غير مصرّح بهذا الإجراء.' }) }) as Response },
    ),
    /غير مصرّح بهذا الإجراء.*HTTP 403/,
  );
  await assert.rejects(
    fetchPersonActionUrl({ forAction: 'edit' }, { config }),
    /غير موجود في القاعدة الأساسية بعد/,
  );
  await assert.rejects(
    fetchPersonActionUrl(
      { personId: 'fake-1', forAction: 'edit' },
      { config: { baseUrl: '', syncEventsUrl: '', syncKey: '' } },
    ),
    /لم تُضبط إعدادات الربط مع القاعدة الأساسية/,
  );
});

test('full creator payload for ALL account types incl. admin student link (403 fix)', () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const returnUrl = 'https://aiyom.example.test/?tab=students&subTab=inside';
  const creators: Array<[string, string]> = [
    ['admin_staff', 'admin_staff'],
    ['edu_coordinator', 'edu_coordinator'],
    ['edu_supervisor', 'edu_supervisor'],
    ['edu_admin', 'edu_admin'],
    ['complex_manager', 'complex_manager'],
    ['teacher', 'teacher'],
    ['system_admin', 'platform_admin'],
  ];
  for (const [role, canonical] of creators) {
    const req = buildScopedInviteRequest(
      {
        id: `local-${role}`, name: 'منشئ وهمي', mobile: '0500000020',
        nationalId: '1000000020', role,
        complexId: 'local-c1', complexName: 'مجمع وهمي',
        mosqueId: 'local-m1', mosqueName: 'مسجد وهمي',
        circleId: 'local-h1', circleName: 'حلقة وهمية',
      },
      config,
      { fixedRole: 'student', scopeComplexId: 'local-c1', scopeMosqueId: 'local-m1', scopeCircleId: 'local-h1', returnUrl },
    );
    assert.ok(req, role);
    const creator = req.body.creator as Record<string, unknown>;
    assert.equal(creator.name, 'منشئ وهمي', role);
    assert.equal(creator.mobile, '0500000020', role);
    assert.equal(creator.nationalId, '1000000020', role);
    assert.equal(creator.role, canonical, role);
    assert.deepEqual(creator.complex, { id: 'local-c1', name: 'مجمع وهمي' }, role);
    assert.deepEqual(creator.mosque, { id: 'local-m1', name: 'مسجد وهمي' }, role);
    assert.deepEqual(creator.circle, { id: 'local-h1', name: 'حلقة وهمية' }, role);
    assert.equal(req.body.returnUrl, returnUrl, role);
    assert.equal(req.body.fixed_role, 'student', role);
  }
});

test('register url: mother /register directly, attribution stripped, exact return', () => {
  const rt = 'https://aiyom.example.test/?tab=accounts&mosqueTab=teachers';
  const url = scopedRegisterUrl(
    'https://aiyom.example.test/intermediate?invite=fake-token-2&creator_name=%D9%88%D9%87%D9%85%D9%8A&invited_by=fake',
    'https://mother.example.test',
    rt,
  );
  assert.equal(
    url,
    `https://mother.example.test/register?invite=fake-token-2&platform=yawm&return=${encodeURIComponent(rt)}`,
  );
  assert.ok(!url.includes('creator') && !url.includes('invited_by'));
});


/* ------- مدير منصة login-capable + multi-manager + mandatory scope ------- */

test('platform manager role variants normalize (مدير منصة/مدير النظام/platform_admin)', () => {
  for (const v of ['system_admin', 'platform_admin', 'platform_manager', 'super_admin', 'مدير منصة', 'مدير المنصة', 'مدير النظام']) {
    assert.equal(mapMotherRole(v), 'system_admin', v);
    assert.equal(isPlatformManagerRoleValue(v), true, v);
  }
  assert.equal(isPlatformManagerRoleValue(null, 'مدير النظام'), true);
  assert.equal(isPlatformManagerRoleValue('complex_manager', 'مدير مجمع'), false);
  assert.equal(canonicalCreatorRole({ role: 'مدير منصة' }), 'platform_admin');
  assert.equal(canonicalCreatorRole({ roleTitle: 'مدير منصة' }), 'platform_admin');
  // Link-created manager synced with an Arabic role value + phone only
  // (no national id) is still a complete, active, login-capable account.
  const state = stateWithPeople([
    ['fake-pm-ar', { full_name: 'مدير منصة وهمي رابط', phone: '0500000301', status: 'pending' },
      { role: 'مدير النظام', status: 'pending' }],
    ['fake-pm-withdrawn', { full_name: 'مدير منصة وهمي منسحب', national_id: '1000000302', phone: '0500000302', status: 'withdrawn' },
      { role: 'platform_admin', status: 'withdrawn' }],
  ]);
  const views = motherPeopleViews(state);
  const pm = views.find((v) => v.motherId === 'fake-pm-ar')!;
  assert.equal(pm.primaryRole, 'system_admin');
  assert.equal(pm.status, 'active');
  const withdrawn = views.find((v) => v.motherId === 'fake-pm-withdrawn')!;
  assert.equal(withdrawn.status, 'disabled', 'withdrawn wins over completeness');
  assert.equal(mergeMotherViews([], views, {}).motherOnly.length, 1, 'withdrawn hidden');
});

test('complete account active directly; legacy incomplete pending keeps badge', () => {
  const state = stateWithPeople([
    ['fake-complete-admin', { full_name: 'إداري وهمي مكتمل', national_id: '1000000311', phone: '0500000311', status: 'pending' },
      { role: 'admin_staff', status: 'pending', complex_id: 'mc1', mosque_id: 'mm1' }],
    ['fake-legacy-admin', { full_name: 'إداري وهمي قديم', status: 'pending' },
      { role: 'admin_staff', status: 'pending' }],
    ['fake-complete-coord', { full_name: 'منسق وهمي مكتمل', national_id: '1000000312', phone: '0500000312', status: 'pending' },
      { role: 'edu_coordinator', status: 'pending', complex_id: 'mc1', mosque_id: 'mm1' }],
  ]);
  const views = motherPeopleViews(state);
  const byId = new Map(views.map((v) => [v.motherId, v]));
  assert.equal(byId.get('fake-complete-admin')!.status, 'active');
  assert.equal(byId.get('fake-complete-coord')!.status, 'active');
  assert.equal(byId.get('fake-legacy-admin')!.status, 'pending', 'legacy incomplete only');
  assert.equal(isCompleteMotherAccount(
    { id: 'x', full_name: 'وهمي', phone: '0500000313', disabled: false, updated_seq: 1 },
    [], ['system_admin'],
  ), true);
});

test('more than one manager for the same complex (merged list)', () => {
  const state = stateWithPeople([
    ['fake-mgr-1', { full_name: 'مدير مجمع وهمي أول', national_id: '1000000321', phone: '0500000321', status: 'pending' },
      { role: 'complex_manager', status: 'pending', complex_id: 'mc1', complex_name: 'مجمع وهمي' }],
    ['fake-mgr-2', { full_name: 'مدير مجمع وهمي ثانٍ', national_id: '1000000322', phone: '0500000322', status: 'active' },
      { role: 'complex_admin', status: 'active', complex_id: 'mc1', complex_name: 'مجمع وهمي' }],
  ]);
  const views = motherPeopleViews(state);
  assert.equal(views.length, 2);
  assert.ok(views.every((v) => v.primaryRole === 'complex_manager' && v.status === 'active'));
  const merged = mergeMotherViews([], views, { complexName: 'مجمع وهمي' });
  assert.equal(merged.motherOnly.length, 2, 'both managers of one complex appear');
});

test('coordinator + admin link: complex AND mosque mandatory, no optional', async () => {
  const coord = REGISTRATION_ROLE_OPTIONS.find((o) => o.fixedRole === 'edu_coordinator');
  assert.equal(coord?.optionalScopeFields, undefined, 'coordinator mosque not optional');
  for (const role of ['edu_coordinator', 'admin_staff']) {
    assert.match(validateRegistrationScope(role, {})!, /المجمع والمسجد إلزامي/, role);
    assert.match(validateRegistrationScope(role, { complexId: 'c1' })!, /المسجد إلزامي/, role);
    assert.match(validateRegistrationScope(role, { mosqueId: 'm1' })!, /المجمع إلزامي/, role);
    assert.equal(validateRegistrationScope(role, { complexId: 'c1', mosqueId: 'm1' }), null, role);
    assert.equal(validateRegistrationScope(role, { complexName: 'مجمع وهمي', mosqueName: 'مسجد وهمي' }), null, role);
  }
  assert.equal(validateRegistrationScope('system_admin', {}), null);
  // Generation is blocked before any request when scope is missing.
  let called = false;
  await assert.rejects(
    fetchRegistrationInvite(
      { name: 'مدير منصة وهمي', phone: '0500000331', role: 'system_admin' },
      {
        config: { baseUrl: 'https://mother.example.test', syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events', syncKey: 'fake-test-key' },
        invite: { fixedRole: 'edu_coordinator', scopeComplexId: 'c1' },
        fetchFn: async () => { called = true; throw new Error('must not be called'); },
      },
    ),
    /المسجد إلزامي/,
  );
  assert.equal(called, false);
});

/* ------- section-only links + mosque dialog + creator payload ------- */
import {
  mergeCreatorScope,
  registrationRolesForSection,
  registrationScopeDialogFields,
  requiredRegistrationScopeFields,
} from './motherSync.ts';

test('section-only links: each section shows only its own links, capped by creator', () => {
  const roles = (creator: string, section: 'students' | 'teachers' | 'staff' | 'accounts') =>
    registrationRolesForSection(creator, section).map((o) => o.fixedRole);
  // Teacher: student link only, in the students section only.
  assert.deepEqual(roles('teacher', 'students'), ['student']);
  assert.deepEqual(roles('teacher', 'teachers'), []);
  assert.deepEqual(roles('teacher', 'staff'), []);
  assert.deepEqual(roles('teacher', 'accounts'), []);
  // Coordinator / admin: student+teacher in their sections, viewer
  // link ONLY in accounts (الحسابات) — never students/teachers/staff.
  for (const creator of ['edu_coordinator', 'coordinator', 'admin_staff', 'mosque_admin']) {
    assert.deepEqual(roles(creator, 'students'), ['student'], creator);
    assert.deepEqual(roles(creator, 'teachers'), ['teacher'], creator);
    assert.deepEqual(roles(creator, 'staff'), [], creator);
    assert.deepEqual(roles(creator, 'accounts'), ['viewer'], creator);
  }
  // Supervisors: student/teacher + coordinator in staff, viewer in accounts.
  for (const creator of ['edu_supervisor', 'admin_supervisor', 'supervisor']) {
    assert.deepEqual(roles(creator, 'students'), ['student'], creator);
    assert.deepEqual(roles(creator, 'teachers'), ['teacher'], creator);
    assert.deepEqual(roles(creator, 'staff'), ['edu_coordinator'], creator);
    assert.deepEqual(roles(creator, 'accounts'), ['viewer'], creator);
  }
  // Viewer creator: read-only, no links in any section.
  for (const section of ['students', 'teachers', 'staff', 'accounts'] as const) {
    assert.deepEqual(roles('display', section), [], section);
    assert.deepEqual(roles('viewer', section), [], section);
  }
  // Complex manager: all his allowed, split by section (no other
  // complex manager / platform manager link anywhere).
  assert.deepEqual(roles('complex_manager', 'students'), ['student']);
  assert.deepEqual(roles('complex_manager', 'teachers'), ['teacher']);
  assert.deepEqual(roles('complex_manager', 'staff'), [
    'edu_supervisor', 'edu_admin', 'edu_coordinator', 'admin_staff',
  ]);
  assert.deepEqual(roles('complex_manager', 'accounts'), ['viewer']);
  // Platform manager: section links everywhere + full panel on accounts.
  assert.deepEqual(roles('system_admin', 'students'), ['student']);
  assert.deepEqual(roles('system_admin', 'teachers'), ['teacher']);
  assert.deepEqual(roles('system_admin', 'staff'), [
    'edu_supervisor', 'edu_admin', 'edu_coordinator', 'admin_staff',
  ]);
  assert.equal(roles('system_admin', 'accounts').length, 9);
  assert.ok(roles('system_admin', 'accounts').includes('viewer'));
  // Restrict still applies inside a section (mosque coord/admin tabs).
  assert.deepEqual(
    registrationRolesForSection('complex_manager', 'staff', ['edu_coordinator']).map((o) => o.fixedRole),
    ['edu_coordinator'],
  );
});

test('mosque dialog fields: asked only when the mosque/complex must be specified', () => {
  assert.deepEqual(requiredRegistrationScopeFields('student'), ['complex', 'mosque']);
  assert.deepEqual(requiredRegistrationScopeFields('edu_supervisor'), ['complex']);
  assert.deepEqual(requiredRegistrationScopeFields('system_admin'), []);
  // Student, nothing specified: dialog asks complex+mosque+circle(optional).
  assert.deepEqual(registrationScopeDialogFields('student', {}), ['complex', 'mosque', 'circle']);
  // Complex known, mosque missing: dialog asks mosque (+optional circle).
  assert.deepEqual(
    registrationScopeDialogFields('student', { complexId: 'c1', complexName: 'مجمع وهمي' }),
    ['mosque', 'circle'],
  );
  // Mosque specified: no dialog at all (circle stays optional).
  assert.deepEqual(
    registrationScopeDialogFields('student', {
      complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي',
    }),
    [],
  );
  // Coordinator/admin: mosque mandatory, no circle ever.
  assert.deepEqual(
    registrationScopeDialogFields('edu_coordinator', { complexId: 'c1' }),
    ['mosque'],
  );
  assert.deepEqual(registrationScopeDialogFields('admin_staff', {}), ['complex', 'mosque']);
  // Supervisor: complex only required; mosque optional rides along.
  assert.deepEqual(registrationScopeDialogFields('edu_supervisor', {}), ['complex', 'mosque']);
  assert.deepEqual(
    registrationScopeDialogFields('edu_supervisor', { complexId: 'c1', complexName: 'مجمع وهمي' }),
    [],
  );
  // Viewer link: complex+mosque mandatory dialog, no circle ever.
  assert.deepEqual(requiredRegistrationScopeFields('viewer'), ['complex', 'mosque']);
  assert.deepEqual(registrationScopeDialogFields('viewer', {}), ['complex', 'mosque']);
  assert.deepEqual(
    registrationScopeDialogFields('viewer', { complexId: 'c1', complexName: 'مجمع وهمي' }),
    ['mosque'],
  );
  assert.deepEqual(
    registrationScopeDialogFields('viewer', {
      complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي',
    }),
    [],
  );
  // Complex-manager link: complex dialog; platform-manager link: none.
  assert.deepEqual(registrationScopeDialogFields('complex_manager', {}), ['complex']);
  assert.deepEqual(registrationScopeDialogFields('system_admin', {}), []);
});

test('creator payload sends complex/mosque names+ids together', () => {
  // Mosque id without name (App snapshot) + chosen mosque pair: the
  // chosen pair wins whole — never id of one mosque with name of another.
  const merged = mergeCreatorScope(
    { role: 'edu_supervisor', complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm-old', mosqueName: null },
    { complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي' },
  );
  assert.equal(merged.mosqueId, 'm1');
  assert.equal(merged.mosqueName, 'مسجد وهمي');
  assert.equal(merged.complexId, 'c1');
  assert.equal(merged.complexName, 'مجمع وهمي');
  // Complete creator pair (his own place) is kept as identity.
  const kept = mergeCreatorScope(
    { complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي' },
    { complexId: 'c2', complexName: 'مجمع آخر وهمي', mosqueId: 'm2', mosqueName: 'مسجد آخر وهمي' },
  );
  assert.equal(kept.complexId, 'c1');
  assert.equal(kept.mosqueName, 'مسجد وهمي');
  // Request body: creator nested+flat pairs completed from chosen scope.
  const req = buildScopedInviteRequest(
    { name: 'مشرف وهمي', phone: '0500000441', role: 'edu_supervisor', complexId: 'c1', mosqueId: 'm-old' },
    { baseUrl: 'https://mother.example.test', syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events', syncKey: 'fake-test-key' },
    {
      fixedRole: 'edu_coordinator',
      scopeComplexId: 'c1', scopeComplexName: 'مجمع وهمي',
      scopeMosqueId: 'm1', scopeMosqueName: 'مسجد وهمي',
      returnUrl: 'https://aiyom.example.test/?tab=staff',
    },
  );
  assert.ok(req);
  const creator = req.body.creator as Record<string, unknown>;
  assert.deepEqual(creator.complex, { id: 'c1', name: 'مجمع وهمي' });
  assert.deepEqual(creator.mosque, { id: 'm1', name: 'مسجد وهمي' });
  assert.equal(creator.complex_name, 'مجمع وهمي');
  assert.equal(creator.mosque_id, 'm1');
  assert.equal(creator.mosque_name, 'مسجد وهمي');
  assert.equal(req.body.scope_mosque_id, 'm1');
  assert.equal(req.body.scope_mosque_name, 'مسجد وهمي');
  assert.equal(req.body.return, 'https://aiyom.example.test/?tab=staff');
});


/* ------- «عارض» viewer: read-only, accounts-only link, synced merge ------- */
import {
  canCreatorHandOutViewerLink,
  canRolePerformAction,
  isViewerCreatorRole,
} from './motherSync.ts';

test('viewer link: creators, mandatory complex+mosque, no circle, canonical fixed_role', () => {
  for (const r of ['system_admin', 'complex_manager', 'edu_supervisor', 'admin_supervisor', 'supervisor', 'edu_coordinator', 'coordinator', 'admin_staff']) {
    assert.equal(canCreatorHandOutViewerLink(r), true, r);
  }
  for (const r of ['teacher', 'display', 'viewer', 'student', 'parent']) {
    assert.equal(canCreatorHandOutViewerLink(r), false, r);
  }
  assert.ok(validateRegistrationScope('viewer', { complexId: 'c1' }));
  assert.ok(validateRegistrationScope('viewer', { mosqueId: 'm1' }));
  assert.equal(validateRegistrationScope('viewer', { complexId: 'c1', mosqueId: 'm1' }), null);
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const body = buildScopedInviteRequest(
    { name: 'إداري وهمي', phone: '0500000601', role: 'admin_staff', complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي' },
    config,
    {
      fixedRole: 'viewer',
      scopeComplexId: 'c1', scopeComplexName: 'مجمع وهمي',
      scopeMosqueId: 'm1', scopeMosqueName: 'مسجد وهمي',
      scopeCircleId: 'h1', scopeCircleName: 'حلقة وهمية',
      returnUrl: 'https://aiyom.example.test/?tab=accounts',
    },
  )!.body;
  assert.equal(body.fixed_role, 'viewer');
  assert.equal(body.scope_complex_id, 'c1');
  assert.equal(body.scope_mosque_id, 'm1');
  assert.equal(body.scope_circle_id, undefined, 'viewer carries no circle');
  assert.equal(body.return, 'https://aiyom.example.test/?tab=accounts');
  assert.equal(canonicalFixedRole('display'), 'viewer');
  const creator = body.creator as Record<string, unknown>;
  assert.equal(JSON.stringify(creator).includes('creator_name'), false, 'no creator-name attribution field');
});

test('viewer read-only enforcement: service layer throws before any request', async () => {
  assert.equal(isViewerCreatorRole('display'), true);
  assert.equal(isViewerCreatorRole('viewer'), true);
  assert.equal(isViewerCreatorRole('teacher'), false);
  for (const action of ['add', 'edit', 'disable', 'delete', 'create_link'] as const) {
    assert.equal(canRolePerformAction('display', action), false, action);
    assert.equal(canRolePerformAction('admin_staff', action), true, action);
  }
  assert.equal(canRolePerformAction('display', 'view'), true);
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  let called = false;
  const fetchFn = async () => {
    called = true;
    return { ok: true, status: 200, json: async () => ({ url: 'https://mother.example.test/register?invite=x' }) } as Response;
  };
  // Viewer creator: no link creation at all.
  await assert.rejects(
    fetchRegistrationInvite(
      { name: 'عارض وهمي', role: 'display', complexId: 'c1', mosqueId: 'm1' },
      { config, fetchFn, invite: { fixedRole: 'student', scopeComplexId: 'c1', scopeMosqueId: 'm1' } },
    ),
    /للقراءة فقط/,
  );
  // Teacher creator: never a viewer link.
  await assert.rejects(
    fetchRegistrationInvite(
      { name: 'معلم وهمي', role: 'teacher', complexId: 'c1', mosqueId: 'm1' },
      { config, fetchFn, invite: { fixedRole: 'viewer', scopeComplexId: 'c1', scopeMosqueId: 'm1' } },
    ),
    /رابط العارضين/,
  );
  assert.equal(called, false, 'no request was sent');
});

test('synced viewer merges into accounts, disabled hidden, complete=active, no circle', () => {
  let state = createMotherSyncState();
  state = applyEvent(state, ev(1, 'person.created', {
    id: 'mother-viewer-1', full_name: 'عارض وهمي', national_id: '1000000601',
    phone: '0500000601', status: 'pending',
    complex_id: 'mc1', complex_name: 'مجمع وهمي',
    mosque_id: 'mm1', mosque_name: 'مسجد وهمي',
    halaqa_id: 'mh1', halaqa_name: 'حلقة وهمية',
  }, 'mother-viewer-1'));
  state = applyEvent(state, ev(2, 'assignment.changed', {
    id: 'ma1', person_id: 'mother-viewer-1', role: 'viewer', status: 'pending',
    complex_id: 'mc1', complex_name: 'مجمع وهمي',
    mosque_id: 'mm1', mosque_name: 'مسجد وهمي', halaqa_id: 'mh1',
  }, 'mother-viewer-1'));
  const views = motherPeopleViews(state);
  assert.equal(views.length, 1);
  assert.equal(views[0].primaryRole, 'display');
  assert.equal(views[0].status, 'active', 'complete viewer (complex+mosque) is active directly');
  assert.equal(views[0].halqaId, null, 'viewer has no circle');
  assert.equal(views[0].mosqueName, 'مسجد وهمي');
  const merged = mergeMotherViews([], views, {
    complexId: 'c1', complexName: 'مجمع وهمي',
    mosques: [{ id: 'm1', name: 'مسجد وهمي', complexId: 'c1' }],
  });
  assert.equal(merged.motherOnly.length, 1);
  assert.equal(merged.localMosqueId.get('mother-viewer-1'), 'm1');
  // Disabled viewer is hidden from active lists.
  state = applyEvent(state, ev(3, 'person.disabled', {
    id: 'mother-viewer-1', full_name: 'عارض وهمي', status: 'disabled',
  }, 'mother-viewer-1'));
  const disabledViews = motherPeopleViews(state);
  assert.equal(disabledViews[0].status, 'disabled');
  assert.equal(mergeMotherViews([], disabledViews, {}).motherOnly.length, 0);
});
