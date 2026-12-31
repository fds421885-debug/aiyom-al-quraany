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
  getMotherSyncConfig,
  motherOpenRegisterUrl,
  motherPeopleUrl,
  motherPersonUrls,
  motherRegisterUrl,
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

test('mother person URLs use the /?mother=person contract route', () => {
  const rt = 'https://aiyom.example.test/students?x=1';
  const enc = encodeURIComponent(rt);
  const urls = motherPersonUrls('https://mother.example.test/', 'fake-person-1', rt);
  assert.equal(urls.create, `https://mother.example.test/?mother=person&return_to=${enc}&action=new`);
  assert.equal(urls.edit, `https://mother.example.test/?mother=person&return_to=${enc}&person_id=fake-person-1&action=edit`);
  assert.equal(urls.disable, `https://mother.example.test/?mother=person&return_to=${enc}&person_id=fake-person-1&action=disable`);
  const noPerson = motherPersonUrls('https://mother.example.test', null, rt);
  assert.equal(noPerson.edit, null);
  assert.equal(noPerson.disable, null);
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
    `https://mother.example.test/?mother=person&return_to=${encodeURIComponent(rt)}`,
  );
});
