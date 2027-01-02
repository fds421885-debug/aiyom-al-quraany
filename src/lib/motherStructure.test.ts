/**
 * Fake-data tests for mother structure (scope-list, create-link,
 * structure.* sync events, live list merging). No real places, no network.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyEvents,
  createMotherSyncState,
  mosquesForComplex,
  type MotherSyncEvent,
} from './motherSync.ts';
import {
  buildScopeListRequest,
  buildStructureLinkRequest,
  fetchMotherScopeList,
  fetchStructureActionUrl,
  mergeMotherStructureIntoLocal,
  mergeScopeLists,
  parseScopeListResponse,
  syncedStructureLists,
} from './motherStructure.ts';
import type { HalqaRecord, MosqueRecord } from '../types.ts';

const CONFIG = {
  baseUrl: 'https://mother.example',
  syncEventsUrl: 'https://fake.supabase.co/functions/v1/sync-events',
  syncKey: 'fake-sync-key',
};
const CREATOR = {
  name: 'منشئ وهمي',
  mobile: '0500000000',
  role: 'admin_staff',
  complexId: 'local-complex-1',
  complexName: 'مجمع وهمي',
  mosqueId: 'local-mosque-1',
  mosqueName: 'مسجد وهمي أول',
};

const ev = (seq: number, type: string, payload: Record<string, unknown>): MotherSyncEvent => ({
  seq,
  id: `fake-${seq}`,
  type,
  person_id: null,
  payload,
  occurred_at: '2027-01-02T00:00:00.000Z',
});

test('scope-list request: POST structure-action {action:scope-list,platform:yawm,creator}', () => {
  const req = buildScopeListRequest(CREATOR, CONFIG);
  assert.ok(req);
  assert.equal(req.url, 'https://fake.supabase.co/functions/v1/structure-action');
  assert.equal(req.body.action, 'scope-list');
  assert.equal(req.body.platform, 'yawm');
  const creator = req.body.creator as Record<string, unknown>;
  assert.equal(creator.name, 'منشئ وهمي');
  assert.equal(creator.role, 'admin_staff');
  assert.equal((req.init.headers as Record<string, string>)['x-mother-sync-key'], 'fake-sync-key');
});

test('scope-list parse: nested complexes->mosques->circles, parents filled, disabled kept flagged', () => {
  const lists = parseScopeListResponse({
    complexes: [
      {
        id: 'mc1',
        name: 'مجمع وهمي',
        mosques: [
          {
            id: 'mm1',
            name: 'مسجد وهمي أول',
            circles: [{ id: 'mh1', name: 'حلقة وهمية' }],
          },
          { id: 'mm2', name: 'مسجد وهمي ثانٍ', status: 'disabled', circles: [] },
          { id: 'mm1', name: 'مسجد وهمي أول' },
        ],
      },
      {
        id: 'mc2',
        name: 'مجمع آخر وهمي',
        mosques: [{ id: 'mm3', name: 'مسجد مجمع آخر' }],
      },
    ],
  });
  assert.deepEqual(lists.complexes.map((c) => c.id), ['mc1', 'mc2']);
  assert.deepEqual(lists.mosques.map((m) => m.id), ['mm1', 'mm2', 'mm3']);
  assert.equal(lists.mosques[0].complexId, 'mc1');
  assert.equal(lists.mosques[1].disabled, true);
  assert.deepEqual(lists.circles, [
    { id: 'mh1', name: 'حلقة وهمية', complexId: 'mc1', mosqueId: 'mm1', disabled: false, aliases: [] },
  ]);
  // The admin dialog lists ONLY the chosen complex's real mosques.
  assert.deepEqual(
    mosquesForComplex(lists.mosques, 'mc1').map((m) => m.id),
    ['mm1', 'mm2'],
  );
  assert.deepEqual(mosquesForComplex(lists.mosques, 'local-complex-1'), []);
});

test('fetchMotherScopeList: mock fetch returns parsed lists; HTTP error throws the real error', async () => {
  const ok = await fetchMotherScopeList(CREATOR, {
    config: CONFIG,
    fetchFn: async () =>
      new Response(
        JSON.stringify({ complexes: [{ id: 'mc1', name: 'مجمع وهمي', mosques: [] }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
  });
  assert.equal(ok.complexes[0].id, 'mc1');
  await assert.rejects(
    fetchMotherScopeList(CREATOR, {
      config: CONFIG,
      fetchFn: async () =>
        new Response(JSON.stringify({ error: 'رفض وهمي' }), { status: 403 }),
    }),
    /رفض وهمي \(HTTP 403\)/,
  );
});

test('mergeScopeLists: mother list wins, fallback fills, disabled never reappears, dedupe by name+parent', () => {
  const primary = parseScopeListResponse({
    complexes: [
      {
        id: 'mc1',
        name: 'مجمع وهمي',
        mosques: [
          { id: 'mm1', name: 'مسجد وهمي أول', circles: [{ id: 'mh1', name: 'حلقة وهمية' }] },
          { id: 'mm2', name: 'مسجد معطّل وهمي', status: 'disabled' },
        ],
      },
    ],
  });
  const fallback = {
    complexes: [{ id: 'local-complex-1', name: 'مجمع وهمي' }],
    mosques: [
      { id: 'local-mosque-1', name: 'مسجد وهمي أول', complexId: 'local-complex-1' },
      { id: 'local-mosque-2', name: 'مسجد معطّل وهمي', complexId: 'local-complex-1' },
      { id: 'local-mosque-3', name: 'مسجد محلي فقط', complexId: 'local-complex-1' },
    ],
    circles: [
      { id: 'local-halqa-1', name: 'حلقة وهمية', complexId: 'local-complex-1', mosqueId: 'local-mosque-1' },
    ],
  };
  const merged = mergeScopeLists(primary, fallback);
  assert.deepEqual(merged.complexes.map((c) => c.id), ['mc1']);
  // mm1 (mother) + local-only mosque; disabled mm2 and its local twin gone.
  assert.deepEqual(merged.mosques.map((m) => m.id), ['mm1', 'local-mosque-3']);
  assert.deepEqual(merged.circles.map((c) => c.id), ['mh1']);
});

test('create-link request: exact contract fields + exact-tab return_url', () => {
  const req = buildStructureLinkRequest(
    CREATOR,
    {
      operation: 'disable-circle',
      complexId: 'mc1',
      complexName: 'مجمع وهمي',
      mosqueId: 'mm1',
      mosqueName: 'مسجد وهمي أول',
      circleId: 'mh1',
      circleName: 'حلقة وهمية',
      returnUrl: 'https://aiyom-al-quraany.ai.studio/?tab=halaqat&mosqueId=local-mosque-1',
    },
    CONFIG,
  );
  assert.ok(req);
  assert.equal(req.url, 'https://fake.supabase.co/functions/v1/structure-action');
  assert.equal(req.body.action, 'create-link');
  assert.equal(req.body.platform, 'yawm');
  assert.equal(req.body.operation, 'disable-circle');
  assert.equal(req.body.complex_id, 'mc1');
  assert.equal(req.body.mosque_id, 'mm1');
  assert.equal(req.body.circle_id, 'mh1');
  assert.equal(req.body.circle_name, 'حلقة وهمية');
  assert.equal(
    req.body.return_url,
    'https://aiyom-al-quraany.ai.studio/?tab=halaqat&mosqueId=local-mosque-1',
  );
});

test('fetchStructureActionUrl: returns {url}; failure throws, never a local fallback', async () => {
  const url = await fetchStructureActionUrl(
    CREATOR,
    { operation: 'add-mosque', complexId: 'mc1', returnUrl: 'https://yawm.example/?tab=mosques' },
    {
      config: CONFIG,
      fetchFn: async () =>
        new Response(JSON.stringify({ url: 'https://mother.example/structure?token=fake' }), {
          status: 200,
        }),
    },
  );
  assert.equal(url, 'https://mother.example/structure?token=fake');
  await assert.rejects(
    fetchStructureActionUrl(
      CREATOR,
      { operation: 'add-mosque', complexId: 'mc1' },
      {
        config: CONFIG,
        fetchFn: async () => new Response(JSON.stringify({}), { status: 200 }),
      },
    ),
    /دون رابط/,
  );
});

test('structure.* events: upsert rename + disabled retained in the light copy', () => {
  const state = applyEvents(createMotherSyncState(), [
    ev(1, 'structure.complex.upsert', { id: 'mc1', name: 'مجمع وهمي' }),
    ev(2, 'structure.mosque.upsert', { id: 'mm1', name: 'مسجد وهمي', complex_id: 'mc1' }),
    ev(3, 'structure.circle.upsert', {
      id: 'mh1', name: 'حلقة وهمية', complex_id: 'mc1', mosque_id: 'mm1',
    }),
    ev(4, 'structure.mosque.upsert', { id: 'mm1', name: 'مسجد وهمي مُعاد تسميته', complex_id: 'mc1' }),
    ev(5, 'structure.circle.disabled', { id: 'mh1' }),
  ]);
  assert.equal(state.mosques.mm1.name, 'مسجد وهمي مُعاد تسميته');
  assert.equal(state.circles?.mh1.disabled, true);
  assert.equal(state.circles?.mh1.name, 'حلقة وهمية', 'partial disabled event keeps the name');
  const lists = syncedStructureLists(state);
  assert.equal(lists.circles[0].disabled, true);
  assert.equal(lists.circles[0].mosqueId, 'mm1');
});

const localMosque = (id: string, name: string): MosqueRecord => ({
  id,
  complexId: 'local-complex-1',
  name,
  location: 'حي وهمي',
  mosqueType: 'مسجد رئيسي',
  branchName: '—',
  createdAt: '2027-01-01',
});
const localHalqa = (id: string, name: string, mosqueId: string): HalqaRecord => ({
  id,
  complexId: 'local-complex-1',
  mosqueId,
  name,
  teacherId: 'fake-teacher-1',
  createdAt: '2027-01-01',
});

test('merge into local lists: rename keeps local id + operational fields, disabled hides, new appears, dedupe', () => {
  const state = applyEvents(createMotherSyncState(), [
    ev(1, 'structure.complex.upsert', { id: 'mc1', name: 'مجمع وهمي' }),
    // Same mosque, mother id differs: matched by unique name, renamed.
    ev(2, 'structure.mosque.upsert', { id: 'mm1', name: 'مسجد وهمي أول', complex_id: 'mc1' }),
    ev(3, 'structure.mosque.upsert', { id: 'mm1', name: 'مسجد وهمي أول الجديد', complex_id: 'mc1' }),
    // Disabled mosque matched by name: hidden, local row untouched.
    ev(4, 'structure.mosque.disabled', { id: 'mm2', name: 'مسجد وهمي ثانٍ', complex_id: 'mc1' }),
    // Brand-new mosque from the mother: appears.
    ev(5, 'structure.mosque.upsert', { id: 'mm3', name: 'مسجد جديد وهمي', complex_id: 'mc1' }),
    // Circle renamed (matched by name under its mosque), teacher kept.
    ev(6, 'structure.circle.upsert', { id: 'mh1', name: 'حلقة وهمية', complex_id: 'mc1', mosque_id: 'mm1' }),
    ev(7, 'structure.circle.upsert', { id: 'mh1', name: 'حلقة وهمية جديدة', complex_id: 'mc1', mosque_id: 'mm1' }),
    // Disabled circle hidden; new circle added under the local mosque id.
    ev(8, 'structure.circle.disabled', { id: 'mh2', name: 'حلقة معطّلة وهمية', complex_id: 'mc1', mosque_id: 'mm1' }),
    ev(9, 'structure.circle.upsert', { id: 'mh3', name: 'حلقة جديدة وهمية', complex_id: 'mc1', mosque_id: 'mm1' }),
  ]);
  const merged = mergeMotherStructureIntoLocal(
    [localMosque('local-mosque-1', 'مسجد وهمي أول'), localMosque('local-mosque-2', 'مسجد وهمي ثانٍ')],
    [
      localHalqa('local-halqa-1', 'حلقة وهمية', 'local-mosque-1'),
      localHalqa('local-halqa-2', 'حلقة معطّلة وهمية', 'local-mosque-1'),
    ],
    syncedStructureLists(state),
    { complexId: 'local-complex-1', complexName: 'مجمع وهمي' },
  );
  assert.deepEqual(
    merged.mosques.map((m) => [m.id, m.name]),
    [
      ['local-mosque-1', 'مسجد وهمي أول الجديد'],
      ['mm3', 'مسجد جديد وهمي'],
    ],
  );
  assert.equal(merged.mosques[0].motherMosqueId, 'mm1');
  assert.equal(merged.mosques[0].location, 'حي وهمي', 'operational fields preserved');
  assert.deepEqual(
    merged.halaqat.map((h) => [h.id, h.name, h.mosqueId]),
    [
      ['local-halqa-1', 'حلقة وهمية جديدة', 'local-mosque-1'],
      ['mh3', 'حلقة جديدة وهمية', 'local-mosque-1'],
    ],
  );
  assert.equal(merged.halaqat[0].teacherId, 'fake-teacher-1', 'teacher link preserved');
});

test('merge: ambiguous same-name mosques never match by name; other-complex structure not pulled in', () => {
  const merged = mergeMotherStructureIntoLocal(
    [localMosque('local-a', 'مسجد مكرر وهمي'), localMosque('local-b', 'مسجد مكرر وهمي')],
    [],
    {
      complexes: [
        { id: 'mc1', name: 'مجمع وهمي' },
        { id: 'mc2', name: 'مجمع آخر وهمي' },
      ],
      mosques: [
        { id: 'mm9', name: 'مسجد مكرر وهمي', complexId: 'mc1', disabled: true },
        { id: 'mm10', name: 'مسجد المجمع الآخر', complexId: 'mc2' },
      ],
      circles: [],
    },
    { complexId: 'local-complex-1', complexName: 'مجمع وهمي' },
  );
  // Ambiguous disabled match hides NEITHER local mosque; mc2 mosque excluded.
  assert.deepEqual(merged.mosques.map((m) => m.id), ['local-a', 'local-b']);
});
