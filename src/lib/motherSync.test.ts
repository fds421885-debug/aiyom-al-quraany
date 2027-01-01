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
  motherPeopleViews,
  myRoleApprovalState,
  motherAssignmentRoleLabel,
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
  myRoleApprovalState,
  motherAssignmentRoleLabel,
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
    ['parent', 'parent'], ['display', 'display'], ['display_screen', 'display'],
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
    scope: {
      complex_id: 'local-c1', complex_name: 'مجمع وهمي',
      mosque_id: 'local-m1', mosque_name: 'مسجد وهمي',
    },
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
  assert.equal(roles('system_admin').length, 8);
  assert.ok(!roles('complex_manager').includes('complex_manager'));
  assert.equal(roles('complex_manager').length, 6);
  assert.deepEqual(roles('edu_supervisor'), ['student', 'teacher', 'edu_coordinator']);
  assert.deepEqual(roles('admin_supervisor'), ['student', 'teacher', 'edu_coordinator']);
  assert.deepEqual(roles('edu_coordinator'), ['student', 'teacher']);
  assert.deepEqual(roles('admin_staff'), ['student', 'teacher']);
  assert.deepEqual(roles('mosque_admin'), ['student', 'teacher']);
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
    system_admin: [],
  };
  assert.equal(REGISTRATION_ROLE_OPTIONS.length, 8);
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
  // parent/viewer links are deleted: never generated
  assert.equal(buildScopedInviteRequest(creator, config, { ...full, fixedRole: 'parent' as never }), null);
  assert.equal(buildScopedInviteRequest(creator, config, { ...full, fixedRole: 'viewer' as never }), null);
  // student/teacher: all three
  for (const role of ['student', 'teacher']) {
    body = bodyFor(role);
    assert.equal(body.scope_circle_id, 'local-h1', role);
    assert.equal(body.scope_mosque_id, 'local-m1', role);
  }
});

test('QA: creator caps for every creator role', () => {
  const roles = (r: string) => allowedRegistrationRoles(r).map((o) => o.fixedRole);
  assert.equal(roles('system_admin').length, 8, 'platform manager: the eight panel links');
  assert.deepEqual(roles('complex_manager'), [
    'student', 'teacher', 'admin_staff', 'edu_coordinator',
    'edu_supervisor', 'edu_admin',
  ], 'complex manager: his complex, no other complex manager');
  for (const r of ['edu_supervisor', 'admin_supervisor', 'supervisor']) {
    assert.deepEqual(roles(r), ['student', 'teacher', 'edu_coordinator'], r);
  }
  for (const r of ['edu_coordinator', 'coordinator', 'admin_staff', 'mosque_admin']) {
    assert.deepEqual(roles(r), ['student', 'teacher'], r);
  }
  assert.deepEqual(roles('teacher'), ['student']);
  for (const r of ['student', 'parent', 'financial_officer', 'equipment_officer', 'media_officer', 'display']) {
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
       'edu_supervisor', 'edu_admin', 'complex_manager', 'system_admin']],
    ['إداري وهمي', 'admin_staff', ['student', 'teacher']],
    ['منسق وهمي', 'edu_coordinator', ['student', 'teacher']],
    ['مشرف تعليمي وهمي', 'edu_supervisor', ['student', 'teacher', 'edu_coordinator']],
    ['مشرف إداري وهمي', 'admin_supervisor', ['student', 'teacher', 'edu_coordinator']],
    ['مدير مجمع وهمي', 'complex_manager',
      ['student', 'teacher', 'admin_staff', 'edu_coordinator',
       'edu_supervisor', 'edu_admin']],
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

test('panel offers exactly the eight kept links; mosque-admin and deleted five are gone', () => {
  assert.deepEqual(
    REGISTRATION_ROLE_OPTIONS.map((o) => o.linkLabel),
    [
      'رابط الطلاب', 'رابط المعلمين', 'رابط الإداريين',
      'رابط المنسقين', 'رابط المشرفين التعليميين', 'رابط المشرفين الإداريين',
      'رابط مدراء المجمعات', 'رابط مدراء المنصة',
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
  // Panel: 8 links, no mosque-admin; admin scope complex+mosque, no circle.
  assert.equal(REGISTRATION_ROLE_OPTIONS.length, 8);
  assert.equal(REGISTRATION_ROLE_OPTIONS.some((o) => (o.fixedRole as string) === 'mosque_admin'), false);
  assert.deepEqual(registrationScopeFields('admin_staff'), ['complex', 'mosque']);
  assert.deepEqual(registrationScopeFields('mosque_admin'), ['complex', 'mosque']);
  // Stale fixed role / legacy creator both become the admin link/creator,
  // and the admin ceiling stays student+teacher.
  assert.equal(canonicalFixedRole('mosque_admin'), 'admin_staff');
  assert.equal(canonicalCreatorRole({ role: 'mosque_manager', mosqueId: 'local-m1' }), 'admin_staff');
  assert.deepEqual(allowedRegistrationRoles('mosque_admin').map((o) => o.fixedRole), ['student', 'teacher']);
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
  // Coordinator / admin: student+teacher in their respective sections.
  for (const creator of ['edu_coordinator', 'coordinator', 'admin_staff', 'mosque_admin']) {
    assert.deepEqual(roles(creator, 'students'), ['student'], creator);
    assert.deepEqual(roles(creator, 'teachers'), ['teacher'], creator);
    assert.deepEqual(roles(creator, 'staff'), [], creator);
    assert.deepEqual(roles(creator, 'accounts'), [], creator);
  }
  // Supervisors: student/teacher + coordinator in the staff section.
  for (const creator of ['edu_supervisor', 'admin_supervisor', 'supervisor']) {
    assert.deepEqual(roles(creator, 'students'), ['student'], creator);
    assert.deepEqual(roles(creator, 'teachers'), ['teacher'], creator);
    assert.deepEqual(roles(creator, 'staff'), ['edu_coordinator'], creator);
    assert.deepEqual(roles(creator, 'accounts'), [], creator);
  }
  // Complex manager: all his allowed, split by section (no other
  // complex manager / platform manager link anywhere).
  assert.deepEqual(roles('complex_manager', 'students'), ['student']);
  assert.deepEqual(roles('complex_manager', 'teachers'), ['teacher']);
  assert.deepEqual(roles('complex_manager', 'staff'), [
    'edu_supervisor', 'edu_admin', 'edu_coordinator', 'admin_staff',
  ]);
  assert.deepEqual(roles('complex_manager', 'accounts'), []);
  // Platform manager: section links everywhere + full panel on accounts.
  assert.deepEqual(roles('system_admin', 'students'), ['student']);
  assert.deepEqual(roles('system_admin', 'teachers'), ['teacher']);
  assert.deepEqual(roles('system_admin', 'staff'), [
    'edu_supervisor', 'edu_admin', 'edu_coordinator', 'admin_staff',
  ]);
  assert.equal(roles('system_admin', 'accounts').length, 8);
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

/* ------- viewer deleted; parent auto-created with his student ------- */
import { autoParentName, parentVisibleStudents } from './parentStudents.ts';

test('viewer account deleted: no mapping, no link; display screen stays', () => {
  assert.equal(mapMotherRole('viewer'), null, 'synced viewer never becomes an account');
  assert.equal(mapMotherRole('display'), 'display');
  assert.equal(mapMotherRole('display_screen'), 'display');
  assert.equal(REGISTRATION_ROLE_OPTIONS.length, 8);
  assert.ok(!REGISTRATION_ROLE_OPTIONS.some((o) => (o.fixedRole as string) === 'viewer'));
  assert.ok(!REGISTRATION_ROLE_OPTIONS.some((o) => (o.fixedRole as string) === 'parent'));
  const config = { baseUrl: 'https://mother.example.test', syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events', syncKey: 'fake-test-key' };
  const creator = { name: 'مدير وهمي', role: 'system_admin' };
  for (const fixedRole of ['viewer', 'parent'] as const) {
    assert.equal(
      buildScopedInviteRequest(creator, config, { fixedRole: fixedRole as never }),
      null,
      `${fixedRole} link is never generated`,
    );
  }
});

test('synced parent: linked student variants, siblings one phone, auto name, active', () => {
  const state = stateWithPeople([
    ['fake-stu-1', { full_name: 'طالب وهمي أول', national_id: '1000000701', status: 'active', complex_id: 'mc1', mosque_id: 'mm1' },
      { role: 'student', status: 'active', complex_id: 'mc1', mosque_id: 'mm1', halaqa_id: 'mh1' }],
    ['fake-stu-2', { full_name: 'طالب وهمي ثانٍ', national_id: '1000000702', status: 'active', complex_id: 'mc1', mosque_id: 'mm1', parentPhone: '0500000777' },
      { role: 'student', status: 'active', complex_id: 'mc1', mosque_id: 'mm1', halaqa_id: 'mh1' }],
    ['fake-stu-3', { full_name: 'طالب وهمي آخر', national_id: '1000000703', status: 'active', complex_id: 'mc1', mosque_id: 'mm1' },
      { role: 'student', status: 'active', complex_id: 'mc1', mosque_id: 'mm1', halaqa_id: 'mh1' }],
    // Parent auto-created on the mother: phone + linked_student_id, no name yet.
    ['fake-parent-1', { full_name: '', phone: '0500000777', status: 'pending', linked_student_id: 'fake-stu-1' },
      { role: 'parent', status: 'pending' }],
    // Same phone, second sibling via answers.linkedStudentId variant.
    ['fake-parent-1b', { full_name: '', phone: '+966500000777', status: 'active', answers: { linkedStudentId: 'fake-stu-2' } },
      { role: 'parent', status: 'active' }],
  ]);
  const views = motherPeopleViews(state);
  const parents = views.filter((v) => v.primaryRole === 'parent');
  assert.equal(parents.length, 2);
  for (const p of parents) {
    assert.deepEqual([...p.linkedStudentIds].sort(), ['fake-stu-1', 'fake-stu-2'], 'siblings union on one phone');
    assert.equal(p.name, 'ولي أمر الطالب طالب وهمي أول وإخوته');
    assert.equal(p.complexId, 'mc1', 'scope inherited from student');
  }
  assert.equal(parents[0].status, 'active', 'complete parent (phone+linked) is active directly');
  const stu1 = views.find((v) => v.motherId === 'fake-stu-1')!;
  assert.equal(stu1.parentPhone, '0500000777', 'student inherits parent phone');
  assert.equal(autoParentName(['طالب وهمي أول']), 'ولي أمر الطالب طالب وهمي أول');
});

test('parent sees ONLY his student(s); disabled student hidden', () => {
  const mk = (id: string, extra: Record<string, unknown>) => ({
    id, nationalId: '1000000800', name: id, role: 'student', roleTitle: 'طالب',
    attendanceStatus: 'حاضر', arrivalMethod: '', recitationStatus: 'لم يبدأ',
    hasTested: false, examQuestions: [], examMistakes: [], examEvaluations: [],
    isOnline: false, isActive: true, redirectMessage: '', ...extra,
  }) as never;
  const users = [
    mk('stu-mine', { motherPersonId: 'fake-stu-1', parentPhone: '0500000777' }),
    mk('stu-sibling', { parentPhone: '+966 50 000 0777' }),
    mk('stu-other', { motherPersonId: 'fake-stu-3', parentPhone: '0500000888' }),
    mk('stu-disabled', { motherPersonId: 'fake-stu-9', parentPhone: '0500000777', isActive: false }),
    mk('stu-mother-disabled', { parentPhone: '0500000777', motherStatus: 'disabled' }),
  ];
  const visible = parentVisibleStudents(
    { phone: '0500000777', nationalId: '', linkedStudentIds: ['fake-stu-1', 'fake-stu-9'] },
    users,
  ).map((u: { id: string }) => u.id);
  assert.deepEqual(visible.sort(), ['stu-mine', 'stu-sibling']);
});

/* ---- bulk disable «تعطيل المحدد» (fake accounts only) ---- */
import {
  buildBulkDisableLinkRequest,
  buildBulkDisableTarget,
  bulkDisableConfirmText,
  bulkDisableEligibleIds,
  bulkDisablePersonIds,
  canBulkDisableAccount,
  fetchBulkDisableLinkUrl,
  isCancelledBulkRole,
  selectAllVisibleBulk,
  toggleBulkSelection,
} from './motherSync.ts';

test('bulk-disable eligibility: ceilings, scope, never self/disabled', () => {
  const pm = { creatorRole: 'system_admin', currentUserId: 'fake-pm' };
  assert.equal(canBulkDisableAccount({ id: 'fake-1', role: 'complex_manager' }, pm), true);
  assert.equal(canBulkDisableAccount({ id: 'fake-2', role: 'parent' }, pm), true);
  assert.equal(canBulkDisableAccount({ id: 'fake-pm', role: 'system_admin' }, pm), false, 'not self');
  assert.equal(
    canBulkDisableAccount(
      { id: 'fake-3', role: 'teacher', motherPersonId: 'fake-mother-self' },
      { ...pm, currentMotherPersonId: 'fake-mother-self' },
    ),
    false,
    'not self by mother id',
  );
  assert.equal(
    canBulkDisableAccount({ id: 'fake-4', role: 'teacher', motherStatus: 'disabled' }, pm),
    false,
    'already disabled hidden/not selectable',
  );

  const cm = { creatorRole: 'complex_manager', currentUserId: 'fake-cm', complexId: 'fake-c1' };
  assert.equal(canBulkDisableAccount({ id: 'a', role: 'edu_supervisor', complexId: 'fake-c1' }, cm), true);
  assert.equal(canBulkDisableAccount({ id: 'b', role: 'admin_supervisor', complexId: 'fake-c1' }, cm), true);
  assert.equal(canBulkDisableAccount({ id: 'c', role: 'complex_manager', complexId: 'fake-c1' }, cm), false);
  assert.equal(canBulkDisableAccount({ id: 'd', role: 'system_admin', complexId: 'fake-c1' }, cm), false);
  // Cancelled-role cleanup: «العارض» in his complex is selectable for
  // the complex manager (sent to bulk-disable like everyone else).
  assert.equal(canBulkDisableAccount({ id: 'e', role: 'display', complexId: 'fake-c1' }, cm), true);
  assert.equal(canBulkDisableAccount({ id: 'f', role: 'financial_officer', complexId: 'fake-c1' }, cm), false);
  assert.equal(canBulkDisableAccount({ id: 'g', role: 'teacher', complexId: 'fake-c2' }, cm), false, 'other complex');
  assert.equal(
    canBulkDisableAccount(
      { id: 'h', role: 'teacher', complexId: 'fake-c1', roleAssignments: [{ role: 'complex_manager' }] },
      cm,
    ),
    false,
    'one out-of-ceiling role blocks (disable hits every role)',
  );

  const admin = {
    creatorRole: 'admin_staff', currentUserId: 'fake-admin',
    allowedRoles: ['student', 'teacher'], complexId: 'fake-c1', mosqueId: 'fake-m1',
  };
  assert.equal(canBulkDisableAccount({ id: 's', role: 'student', complexId: 'fake-c1', mosqueId: 'fake-m1' }, admin), true);
  assert.equal(canBulkDisableAccount({ id: 't', role: 'teacher', complexId: 'fake-c1', mosqueIds: ['fake-m2'] }, admin), false, 'other mosque');
  assert.equal(canBulkDisableAccount({ id: 'u', role: 'edu_coordinator', complexId: 'fake-c1', mosqueId: 'fake-m1' }, admin), false);

  const sup = {
    creatorRole: 'edu_supervisor', currentUserId: 'fake-sup',
    allowedRoles: ['student', 'teacher', 'admin_staff', 'edu_coordinator', 'display'],
    complexId: 'fake-c1',
  };
  assert.equal(canBulkDisableAccount({ id: 'v', role: 'edu_coordinator', complexId: 'fake-c1' }, sup), true);
  assert.equal(canBulkDisableAccount({ id: 'w', role: 'admin_staff', complexId: 'fake-c1' }, sup), false, 'screen role above ceiling');
  assert.equal(canBulkDisableAccount({ id: 'x', role: 'display', complexId: 'fake-c1' }, sup), true, 'display shown on supervisor screen is disableable');
  assert.deepEqual(
    bulkDisableEligibleIds(
      [
        { id: 'v', role: 'edu_coordinator', complexId: 'fake-c1' },
        { id: 'w', role: 'admin_staff', complexId: 'fake-c1' },
        { id: 'fake-sup', role: 'edu_supervisor', complexId: 'fake-c1' },
      ],
      sup,
    ),
    ['v'],
  );
});

test('bulk-disable selection: toggle + select-all visible/filtered only', () => {
  let selected = toggleBulkSelection(new Set<string>(), 'fake-1', true);
  selected = toggleBulkSelection(selected, 'fake-2', true);
  selected = toggleBulkSelection(selected, 'fake-1', false);
  assert.deepEqual([...selected], ['fake-2']);
  // Select-all adds the visible eligible ids, keeps other-filter picks.
  selected = selectAllVisibleBulk(selected, ['fake-3', 'fake-4'], true);
  assert.deepEqual([...selected].sort(), ['fake-2', 'fake-3', 'fake-4']);
  // Unchecking select-all removes only the visible ones.
  selected = selectAllVisibleBulk(selected, ['fake-3', 'fake-4'], false);
  assert.deepEqual([...selected], ['fake-2']);
  // A multi-role person appearing in several lists is ONE bulk entry.
  assert.deepEqual(
    bulkDisableEligibleIds(
      [
        { id: 'fake-multi', role: 'teacher', roleAssignments: [{ role: 'admin_staff' }] },
        { id: 'fake-multi', role: 'admin_staff', roleAssignments: [{ role: 'teacher' }] },
      ],
      { creatorRole: 'system_admin', currentUserId: 'fake-pm' },
    ),
    ['fake-multi'],
  );
});

test('bulk-disable-link payload: contract, creator, person_ids, exact return', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = {
    id: 'fake-cm', name: 'مدير مجمع وهمي', phone: '0500000601',
    nationalId: '1000000601', role: 'complex_manager',
    complexId: 'fake-c1', complexName: 'مجمع وهمي',
    mosqueId: 'fake-m1', mosqueName: 'مسجد وهمي',
  };
  const accounts = [
    { id: 'fake-a', motherPersonId: 'fake-mother-a', nationalId: '1000000602', phone: '0500000602', name: 'معلم وهمي', role: 'teacher' },
    // Local-only: no mother id -> local id in person_ids + identity target.
    { id: 'fake-b', nationalId: '1000000603', phone: '0500000603', name: 'طالب وهمي', role: 'student' },
    // Parent phone-login: the 05… "nationalId" is sent as mobile.
    { id: 'fake-c', nationalId: '0500000604', name: 'ولي أمر وهمي', role: 'parent' },
  ];
  assert.deepEqual(buildBulkDisableTarget(accounts[2]), { mobile: '0500000604', name: 'ولي أمر وهمي' });
  assert.deepEqual(bulkDisablePersonIds(accounts), ['fake-mother-a', 'fake-b', 'fake-c']);

  const returnUrl = 'https://aiyom.example.test/?tab=accounts&sub=teachers';
  const req = buildBulkDisableLinkRequest(creator, accounts, config, returnUrl);
  assert.ok(req);
  assert.equal(req.url, 'https://fn.example.test/functions/v1/person-action');
  assert.equal((req.init.headers as Record<string, string>)['x-mother-sync-key'], 'fake-test-key');
  // Contract: bulk-disable-LINK (mother page), never a direct disable.
  assert.equal(req.body.action, 'bulk-disable-link');
  assert.equal(req.body.platform, 'yawm');
  assert.deepEqual(req.body.person_ids, ['fake-mother-a', 'fake-b', 'fake-c']);
  assert.equal(req.body.return_url, returnUrl);
  const sentCreator = req.body.creator as Record<string, unknown>;
  assert.equal(sentCreator.name, 'مدير مجمع وهمي');
  assert.equal(sentCreator.mobile, '0500000601');
  assert.equal(sentCreator.nationalId, '1000000601');
  assert.equal(sentCreator.role, 'complex_manager');
  assert.deepEqual(sentCreator.complex, { id: 'fake-c1', name: 'مجمع وهمي' });
  assert.deepEqual(sentCreator.mosque, { id: 'fake-m1', name: 'مسجد وهمي' });
  assert.equal(sentCreator.complex_id, 'fake-c1');
  assert.equal(sentCreator.mosque_id, 'fake-m1');
  assert.deepEqual(req.body.targets, [
    { personId: 'fake-mother-a', nationalId: '1000000602', mobile: '0500000602', name: 'معلم وهمي' },
    { nationalId: '1000000603', mobile: '0500000603', name: 'طالب وهمي' },
    { mobile: '0500000604', name: 'ولي أمر وهمي' },
  ]);
  assert.equal(buildBulkDisableLinkRequest(creator, [], config, returnUrl), null);
  assert.equal(
    buildBulkDisableLinkRequest(creator, accounts, { baseUrl: '', syncEventsUrl: '', syncKey: '' }, returnUrl),
    null,
  );

  // Platform manager creator canonicalizes to platform_admin.
  const pmReq = buildBulkDisableLinkRequest(
    { name: 'مدير منصة وهمي', phone: '0500000605', role: 'system_admin' },
    accounts.slice(0, 1),
    config,
    returnUrl,
  );
  assert.equal((pmReq!.body.creator as Record<string, unknown>).role, 'platform_admin');
});

test('bulk-disable-link fetch: returns mother url; failure is the real error, no fallback', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = { name: 'مدير وهمي', phone: '0500000606', role: 'system_admin' };
  const accounts = [
    { id: 'fake-a', motherPersonId: 'fake-mother-a', name: 'أ وهمي' },
    { id: 'fake-b', nationalId: '1000000607', name: 'ب وهمي' },
    { id: 'fake-c', name: 'ج وهمي' },
  ];
  let sentBody: Record<string, unknown> = {};
  const url = await fetchBulkDisableLinkUrl(creator, accounts, {
    config,
    returnUrl: 'https://aiyom.example.test/?tab=staff',
    fetchFn: async (_u, init) => {
      sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return {
        ok: true,
        status: 200,
        json: async () => ({ url: 'https://mother.example.test/person?action=bulk-disable&platform=yawm&token=fake-token' }),
      } as Response;
    },
  });
  assert.equal(url, 'https://mother.example.test/person?action=bulk-disable&platform=yawm&token=fake-token');
  assert.equal(sentBody.action, 'bulk-disable-link');
  assert.deepEqual(sentBody.person_ids, ['fake-mother-a', 'fake-b', 'fake-c']);
  assert.equal(sentBody.return_url, 'https://aiyom.example.test/?tab=staff');

  await assert.rejects(
    fetchBulkDisableLinkUrl(creator, accounts, {
      config,
      fetchFn: async () =>
        ({ ok: false, status: 403, json: async () => ({ error: 'غير مصرّح.' }) }) as Response,
    }),
    /غير مصرّح.*HTTP 403/,
  );
  await assert.rejects(
    fetchBulkDisableLinkUrl(creator, accounts, {
      config,
      fetchFn: async () =>
        ({ ok: true, status: 200, json: async () => ({}) }) as Response,
    }),
    /دون رابط تعطيل/,
  );
  await assert.rejects(fetchBulkDisableLinkUrl(creator, [], { config }), /لم يتم تحديد أي حساب/);

  assert.match(bulkDisableConfirmText(accounts), /صفحة القاعدة الأساسية لتعطيل 3 حساب: «أ وهمي»، «ب وهمي»، «ج وهمي»/);
  const six = Array.from({ length: 6 }, (_, i) => ({ id: `fake-${i}`, name: `وهمي ${i}` }));
  assert.match(bulkDisableConfirmText(six), /لتعطيل 6 حساب/);
  assert.doesNotMatch(bulkDisableConfirmText(six), /وهمي 0/);
});

test('bulk-disable cancelled roles: selectable for authorized managers, safeguards kept', () => {
  for (const r of ['viewer', 'display', 'display_screen', 'judge', 'chief_judge', 'mosque_admin', 'mosque_manager']) {
    assert.equal(isCancelledBulkRole(r), true, r);
  }
  for (const r of ['teacher', 'student', 'admin_staff', 'complex_manager', 'system_admin', 'parent']) {
    assert.equal(isCancelledBulkRole(r), false, r);
  }

  const pm = { creatorRole: 'system_admin', currentUserId: 'fake-pm' };
  // Platform manager: every cancelled role is sent like everyone else.
  for (const role of ['viewer', 'display', 'judge', 'mosque_admin']) {
    assert.equal(
      canBulkDisableAccount({ id: `fake-${role}`, role, complexId: 'fake-c9' }, pm),
      true,
      `platform manager can bulk-disable ${role}`,
    );
  }
  // …but never himself, even with a cancelled role.
  assert.equal(canBulkDisableAccount({ id: 'fake-pm', role: 'display' }, pm), false);

  const cm = { creatorRole: 'complex_manager', currentUserId: 'fake-cm', complexId: 'fake-c1' };
  assert.equal(canBulkDisableAccount({ id: 'v1', role: 'viewer', complexId: 'fake-c1' }, cm), true);
  assert.equal(canBulkDisableAccount({ id: 'v2', role: 'display', complexId: 'fake-c2' }, cm), false, 'other complex still blocked');
  assert.equal(canBulkDisableAccount({ id: 'v3', role: 'judge', complexId: 'fake-c1' }, cm), true, 'judge = teacher, in ceiling');
  assert.equal(canBulkDisableAccount({ id: 'v4', role: 'mosque_admin', complexId: 'fake-c1' }, cm), true, 'mosque_admin = إداري, in ceiling');
  // Mixed cancelled + real role above ceiling still blocks (disable hits every role).
  assert.equal(
    canBulkDisableAccount(
      { id: 'v5', role: 'display', complexId: 'fake-c1', roleAssignments: [{ role: 'complex_manager' }] },
      cm,
    ),
    false,
  );
  // Mixed cancelled + in-ceiling real role is fine.
  assert.equal(
    canBulkDisableAccount(
      { id: 'v6', role: 'display', complexId: 'fake-c1', roleAssignments: [{ role: 'teacher' }] },
      cm,
    ),
    true,
  );

  const sup = {
    creatorRole: 'edu_supervisor', currentUserId: 'fake-sup',
    allowedRoles: ['student', 'teacher', 'admin_staff', 'edu_coordinator', 'display'],
    complexId: 'fake-c1',
  };
  assert.equal(canBulkDisableAccount({ id: 's1', role: 'judge', complexId: 'fake-c1' }, sup), true, 'judge=teacher in supervisor ceiling');
  assert.equal(canBulkDisableAccount({ id: 's2', role: 'mosque_admin', complexId: 'fake-c1' }, sup), false, 'إداري above supervisor ceiling still blocks');
  assert.equal(canBulkDisableAccount({ id: 's3', role: 'viewer', complexId: 'fake-c1' }, sup), false, 'viewer not shown on this screen');

  const admin = {
    creatorRole: 'admin_staff', currentUserId: 'fake-admin',
    allowedRoles: ['student', 'teacher'], complexId: 'fake-c1', mosqueId: 'fake-m1',
  };
  assert.equal(
    canBulkDisableAccount({ id: 'a1', role: 'display', complexId: 'fake-c1', mosqueId: 'fake-m1' }, admin),
    false,
    'students/teachers screen does not offer display cleanup',
  );

  // A teacher (students-only ceiling) cannot clean up cancelled accounts.
  assert.equal(
    canBulkDisableAccount(
      { id: 't1', role: 'display', complexId: 'fake-c1' },
      { creatorRole: 'teacher', currentUserId: 'fake-teacher', complexId: 'fake-c1' },
    ),
    false,
  );
  // Already-disabled cancelled account stays unselectable.
  assert.equal(
    canBulkDisableAccount({ id: 'd1', role: 'display', complexId: 'fake-c1', motherStatus: 'disabled' }, cm),
    false,
  );

  // Cancelled-role accounts ride the same bulk-disable-link contract.
  const linkReq = buildBulkDisableLinkRequest(
    { name: 'مدير وهمي', phone: '0500000608', role: 'system_admin' },
    [{ id: 'fake-viewer', motherPersonId: 'fake-mother-viewer', role: 'viewer' }],
    {
      baseUrl: 'https://mother.example.test',
      syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
      syncKey: 'fake-test-key',
    },
    'https://aiyom.example.test/?tab=accounts',
  );
  assert.equal(linkReq!.body.action, 'bulk-disable-link');
  assert.deepEqual(linkReq!.body.person_ids, ['fake-mother-viewer']);
});

/* ---- circle dialog for student/teacher links + admin payload (fake) ---- */
test('circle dialog: asked when chosen mosque has circles, any creator; never when none', () => {
  const locked = {
    complexId: 'fake-c1', complexName: 'مجمع وهمي',
    mosqueId: 'fake-m1', mosqueName: 'مسجد وهمي',
  };
  // Admin's screen locks complex+mosque: circle still asked if the
  // mosque has circles (the old bug generated immediately).
  assert.deepEqual(
    registrationScopeDialogFields('student', locked, { circlesAvailable: true }),
    ['circle'],
  );
  assert.deepEqual(
    registrationScopeDialogFields('teacher', locked, { circlesAvailable: true }),
    ['circle'],
  );
  // No circles for that mosque: no dialog, nothing garbled.
  assert.deepEqual(
    registrationScopeDialogFields('student', locked, { circlesAvailable: false }),
    [],
  );
  // Circle already specified/locked (teacher's own circle): no dialog.
  assert.deepEqual(
    registrationScopeDialogFields(
      'student',
      { ...locked, circleId: 'fake-h1', circleName: 'حلقة وهمية' },
      { circlesAvailable: true },
    ),
    [],
  );
  // Mosque not chosen + no circles anywhere: mosque dialog, no circle.
  assert.deepEqual(
    registrationScopeDialogFields(
      'student',
      { complexId: 'fake-c1', complexName: 'مجمع وهمي' },
      { circlesAvailable: false },
    ),
    ['mosque'],
  );
  // Mosque not chosen, availability unknown: circle rides along.
  assert.deepEqual(
    registrationScopeDialogFields('student', { complexId: 'fake-c1' }),
    ['mosque', 'circle'],
  );
  // Non-circle roles never get a circle dialog.
  assert.deepEqual(
    registrationScopeDialogFields('admin_staff', locked, { circlesAvailable: true }),
    [],
  );
});

test('admin creator student/teacher link: chosen circle in scope, creator untouched', () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  // إداري bound to his complex+mosque, NO circle of his own.
  const admin = {
    id: 'fake-admin', name: 'إداري وهمي', phone: '0500000701',
    nationalId: '1000000701', role: 'admin_staff',
    complexId: 'fake-c1', complexName: 'مجمع وهمي',
    mosqueId: 'fake-m1', mosqueName: 'مسجد وهمي',
  };
  for (const fixedRole of ['student', 'teacher'] as const) {
    const req = buildScopedInviteRequest(admin, config, {
      fixedRole,
      scopeComplexId: 'fake-c1', scopeComplexName: 'مجمع وهمي',
      scopeMosqueId: 'fake-m1', scopeMosqueName: 'مسجد وهمي',
      scopeCircleId: 'fake-h1', scopeCircleName: 'حلقة الفجر الوهمية',
      returnUrl: 'https://aiyom.example.test/?tab=students',
    });
    assert.ok(req, fixedRole);
    const body = req.body;
    assert.equal(body.fixed_role, fixedRole);
    // Chosen circle: own id+name in every scope spelling, never the
    // mosque name.
    assert.equal(body.scope_circle_id, 'fake-h1');
    assert.equal(body.scope_circle_name, 'حلقة الفجر الوهمية');
    assert.equal(body.circle_id, 'fake-h1');
    assert.equal(body.circle_name, 'حلقة الفجر الوهمية');
    assert.deepEqual(body.scope, {
      complex_id: 'fake-c1', complex_name: 'مجمع وهمي',
      mosque_id: 'fake-m1', mosque_name: 'مسجد وهمي',
      circle_id: 'fake-h1', circle_name: 'حلقة الفجر الوهمية',
    });
    assert.equal(body.scope_mosque_id, 'fake-m1');
    assert.equal(body.scope_mosque_name, 'مسجد وهمي');
    assert.equal(body.mosque_id, 'fake-m1');
    assert.equal(body.mosque_name, 'مسجد وهمي');
    // Creator stays the admin himself: role admin_staff, his mosque,
    // and NO circle attributed to him.
    const creator = body.creator as Record<string, unknown>;
    assert.equal(creator.role, 'admin_staff');
    assert.deepEqual(creator.mosque, { id: 'fake-m1', name: 'مسجد وهمي' });
    assert.deepEqual(creator.circle, { id: '', name: '' });
    assert.equal(creator.circle_id, '');
    assert.equal(creator.circle_name, '');
  }
  // No circle chosen (mosque has none): no circle fields at all.
  const noCircle = buildScopedInviteRequest(admin, config, {
    fixedRole: 'student',
    scopeComplexId: 'fake-c1', scopeComplexName: 'مجمع وهمي',
    scopeMosqueId: 'fake-m1', scopeMosqueName: 'مسجد وهمي',
  })!.body;
  assert.equal(noCircle.scope_circle_id, undefined);
  assert.equal(noCircle.circle_id, undefined);
  assert.equal(noCircle.circle_name, undefined);
});

/* ------- link-creation scope flow: known locked, unknown asked ------- */
import {
  circlesAvailableForScope,
  knownCreatorScope,
  preselectSingleScopeOptions,
  registrationScopeDialogReady,
} from './motherSync.ts';

test('known creator scope: unique mosque locked, multi-mosque must choose', () => {
  const admin = knownCreatorScope({
    role: 'admin_staff', complexId: 'c1', complexName: 'مجمع وهمي',
    mosqueId: 'm1', mosqueName: 'مسجد وهمي', mosqueIds: ['m1'],
  });
  assert.equal(admin.mosqueId, 'm1');
  // Admin (complex+mosque known) creating a student link: circle only.
  assert.deepEqual(
    registrationScopeDialogFields('student', admin, { circlesAvailable: true }),
    ['circle'],
  );
  assert.deepEqual(
    registrationScopeDialogFields('student', admin, { circlesAvailable: false }),
    [],
  );
  const multi = knownCreatorScope({
    role: 'edu_supervisor', complexId: 'c1', complexName: 'مجمع وهمي',
    mosqueId: 'm1', mosqueIds: ['m1', 'm2'],
  });
  assert.equal(multi.complexId, 'c1');
  assert.equal(multi.mosqueId, null, 'first mosque never silently the scope');
  assert.deepEqual(
    registrationScopeDialogFields('edu_coordinator', multi),
    ['mosque'],
  );
  // Platform manager: complex→mosque→circle; complex manager: mosque→circle.
  assert.deepEqual(registrationScopeDialogFields('student', {}), ['complex', 'mosque', 'circle']);
  assert.deepEqual(
    registrationScopeDialogFields('student', { complexId: 'c1', complexName: 'مجمع وهمي' }),
    ['mosque', 'circle'],
  );
});

test('single option preselected cascading complex→mosque→circle, still shown', () => {
  const lists = {
    complexes: [{ id: 'c1', name: 'مجمع وهمي' }],
    mosques: [
      { id: 'm1', name: 'مسجد وهمي', complexId: 'c1' },
      { id: 'm9', name: 'مسجد آخر وهمي', complexId: 'c9' },
    ],
    circles: [
      { id: 'h1', name: 'حلقة وهمية', complexId: 'c1', mosqueId: 'm1' },
      { id: 'h9', name: 'حلقة أخرى وهمية', complexId: 'c1', mosqueId: 'm9' },
    ],
  };
  const draft = preselectSingleScopeOptions({}, ['complex', 'mosque', 'circle'], lists);
  assert.deepEqual(
    [draft.complexId, draft.mosqueId, draft.circleId],
    ['c1', 'm1', 'h1'],
  );
  // Two mosques in the complex: mosque not preselected, circle waits.
  const two = preselectSingleScopeOptions(
    { complexId: 'c1', complexName: 'مجمع وهمي' },
    ['mosque', 'circle'],
    { mosques: [...lists.mosques, { id: 'm2', name: 'مسجد ثانٍ وهمي', complexId: 'c1' }], circles: lists.circles },
  );
  assert.equal(two.mosqueId ?? null, null);
  assert.equal(two.circleId ?? null, null);
});

test('circle required when mosque has circles, skipped when it has none', () => {
  const circles = [{ id: 'h1', name: 'حلقة وهمية', complexId: 'c1', mosqueId: 'm1' }];
  const scope = { complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي' };
  assert.equal(circlesAvailableForScope('student', scope, circles), true);
  assert.equal(circlesAvailableForScope('student', { ...scope, mosqueId: 'm2' }, circles), false);
  assert.equal(circlesAvailableForScope('student', { complexId: 'c1' }, circles), undefined);
  assert.equal(circlesAvailableForScope('admin_staff', scope, circles), undefined);
  assert.match(
    validateRegistrationScope('teacher', scope, { circlesAvailable: true })!,
    /الحلقة إلزامي/,
  );
  assert.equal(validateRegistrationScope('teacher', scope, { circlesAvailable: false }), null);
  assert.equal(registrationScopeDialogReady('student', scope, ['circle'], circles), false);
  assert.equal(
    registrationScopeDialogReady('student', { ...scope, circleId: 'h1', circleName: 'حلقة وهمية' }, ['circle'], circles),
    true,
  );
  assert.equal(
    registrationScopeDialogReady('student', { ...scope, mosqueId: 'm2', mosqueName: 'مسجد بلا حلقات وهمي' }, ['circle'], circles),
    true,
  );
  assert.match(validateRegistrationScope('complex_manager', {})!, /المجمع إلزامي/);
  assert.match(validateRegistrationScope('edu_supervisor', {})!, /المجمع إلزامي/);
  assert.equal(validateRegistrationScope('edu_supervisor', { complexId: 'c1' }), null);
  assert.match(validateRegistrationScope('student', { complexId: 'c1' })!, /المسجد إلزامي/);
});

test('invite payload carries full chosen scope names+ids, stripped per role', () => {
  const cfg = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://mother.example.test/functions/v1/sync-events',
    syncKey: 'fake-sync-key',
  };
  // Complex-manager link: complex only — no mosque anywhere top-level.
  const cm = buildScopedInviteRequest(
    { name: 'مدير وهمي', phone: '0500000501', role: 'system_admin', mosqueId: 'mX', mosqueName: 'مسجد وهمي' },
    cfg,
    { fixedRole: 'complex_manager', scopeComplexId: 'c1', scopeComplexName: 'مجمع وهمي' },
  )!.body;
  assert.equal(cm.scope_complex_id, 'c1');
  assert.equal(cm.scope_complex_name, 'مجمع وهمي');
  assert.equal(cm.mosque_id, undefined);
  assert.equal(cm.scope_mosque_id, undefined);
  // Multi-mosque supervisor, mosque chosen in dialog: chosen pair sent,
  // creator mosque_ids listed; unchosen: no first-mosque scope claimed.
  const sup = { name: 'مشرف وهمي', phone: '0500000502', role: 'edu_supervisor',
    complexId: 'c1', complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueIds: ['m1', 'm2'] };
  const chosen = buildScopedInviteRequest(sup, cfg, {
    fixedRole: 'edu_coordinator', scopeComplexId: 'c1', scopeComplexName: 'مجمع وهمي',
    scopeMosqueId: 'm2', scopeMosqueName: 'مسجد ثانٍ وهمي',
  })!.body;
  assert.equal(chosen.scope_mosque_id, 'm2');
  assert.equal(chosen.scope_mosque_name, 'مسجد ثانٍ وهمي');
  assert.deepEqual((chosen.creator as Record<string, unknown>).mosque_ids, ['m1', 'm2']);
  const unchosen = buildScopedInviteRequest(sup, cfg, { fixedRole: 'edu_supervisor' })!.body;
  assert.equal(unchosen.scope_mosque_id, undefined);
  assert.equal(unchosen.mosque_id, undefined);
  assert.equal((unchosen.creator as Record<string, unknown>).mosque_id, '');
  // Teacher creator: his known circle rides the student link.
  const teacher = buildScopedInviteRequest(
    { name: 'معلم وهمي', phone: '0500000503', role: 'teacher', complexId: 'c1',
      complexName: 'مجمع وهمي', mosqueId: 'm1', mosqueName: 'مسجد وهمي',
      circleId: 'h1', circleName: 'حلقة وهمية' },
    cfg,
    { fixedRole: 'student' },
  )!.body;
  assert.equal(teacher.scope_circle_id, 'h1');
  assert.equal(teacher.scope_circle_name, 'حلقة وهمية');
  assert.equal(teacher.scope_mosque_id, 'm1');
});

test('second role pending approval grants nothing; approval opens it live', () => {
  let state = createMotherSyncState();
  state = applyEvents(state, [
    ev(1, 'person.created', {
      id: 'fake-teacher-1', full_name: 'معلم وهمي', national_id: '1000000999',
      phone: '0500000999', status: 'active', role: 'teacher',
      complex_id: 'fake-c1', mosque_id: 'fake-m1',
      assignments: [{
        person_id: 'fake-teacher-1', role: 'teacher', complex_id: 'fake-c1',
        mosque_id: 'fake-m1', halaqa_id: 'fake-h1', status: 'active',
      }],
    }, 'fake-teacher-1'),
    ev(2, 'assignment.changed', {
      person_id: 'fake-teacher-1', role: 'admin_staff', role_label: 'إداري',
      complex_id: 'fake-c2', complex_name: 'مجمع وهمي آخر',
      mosque_id: 'fake-m2', mosque_name: 'مسجد وهمي آخر',
      status: 'pending', approval_status: 'pending',
    }, 'fake-teacher-1'),
  ]);
  let view = motherPeopleViews(state).find((v) => v.motherId === 'fake-teacher-1')!;
  assert.deepEqual(view.roles, ['teacher']);
  assert.equal(view.pendingApprovalAssignments.length, 1);
  let mine = myRoleApprovalState(state, { nationalId: '1000000999' });
  assert.equal(mine.pending.length, 1);
  assert.equal(motherAssignmentRoleLabel(mine.pending[0]), 'إداري');

  state = applyEvent(state, ev(3, 'assignment.changed', {
    person_id: 'fake-teacher-1', role: 'admin_staff', role_label: 'إداري',
    complex_id: 'fake-c2', mosque_id: 'fake-m2',
    status: 'active', approval_status: 'approved',
  }, 'fake-teacher-1'));
  view = motherPeopleViews(state).find((v) => v.motherId === 'fake-teacher-1')!;
  assert.ok(view.roles.includes('admin_staff'));
  assert.equal(view.pendingApprovalAssignments.length, 0);
  mine = myRoleApprovalState(state, { nationalId: '1000000999' });
  assert.equal(mine.pending.length, 0);
  assert.ok(mine.active.some((a) => a.role === 'admin_staff'));

  state = applyEvent(state, ev(4, 'assignment.changed', {
    person_id: 'fake-teacher-1', role: 'edu_coordinator',
    complex_id: 'fake-c2', mosque_id: 'fake-m2',
    status: 'pending', approval_status: 'rejected',
  }, 'fake-teacher-1'));
  view = motherPeopleViews(state).find((v) => v.motherId === 'fake-teacher-1')!;
  assert.ok(!view.roles.includes('edu_coordinator'));
  assert.equal(view.rejectedAssignments.length, 1);
});

test('bulk-disable first press: transient failure retried, identity page never returned', async () => {
  const config = {
    baseUrl: 'https://mother.example.test',
    syncEventsUrl: 'https://fn.example.test/functions/v1/sync-events',
    syncKey: 'fake-test-key',
  };
  const creator = { name: 'مدير وهمي', phone: '0500000606', role: 'system_admin' };
  const accounts = [{ id: 'fake-a', motherPersonId: 'fake-mother-a', name: 'أ وهمي' }];
  let calls = 0;
  const url = await fetchBulkDisableLinkUrl(creator, accounts, {
    config,
    fetchFn: async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: true, status: 200,
          json: async () => ({ url: 'https://mother.example.test/person?action=disable' }) } as Response;
      }
      return { ok: true, status: 200,
        json: async () => ({ url: 'https://mother.example.test/person?action=bulk-disable&token=<redacted>' }) } as Response;
    },
  });
  assert.equal(calls, 2);
  assert.match(url, /action=bulk-disable/);
});
