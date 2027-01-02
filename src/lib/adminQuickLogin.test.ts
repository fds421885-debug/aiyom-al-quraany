/** Fake-data tests for «إداري» quick-login local-row repair planning. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  adminLoginInsertPayload,
  adminLoginRepairPatch,
  adminQuickLoginBlocked,
  isAdminStaffRole,
  resolveAdminLocalScope,
  userIsAdminStaff,
} from './adminQuickLogin.ts';

const COMPLEXES = [
  { id: 'local-complex-1', name: 'مجمع وهمي' },
  { id: 'local-complex-2', name: 'مجمع آخر وهمي' },
];
const MOSQUES = [
  { id: 'local-mosque-1', name: 'مسجد وهمي أول', complexId: 'local-complex-1' },
  { id: 'local-mosque-2', name: 'مسجد وهمي أول', complexId: 'local-complex-2' },
];

test('admin role variants recognized; multi-role admin recognized', () => {
  for (const role of ['admin_staff', 'admin', 'mosque_admin', 'mosque_manager', 'إداري', 'إداري مسجد']) {
    assert.equal(isAdminStaffRole(role), true, role);
  }
  assert.equal(isAdminStaffRole('teacher', 'معلم'), false);
  assert.equal(
    userIsAdminStaff({ role: 'teacher', roleAssignments: [{ role: 'teacher' }, { role: 'admin_staff' }] }),
    true,
  );
});

test('pending/disabled mother admin is blocked from a quick link', () => {
  assert.equal(adminQuickLoginBlocked({ motherStatus: 'pending' }), true);
  assert.equal(adminQuickLoginBlocked({ motherStatus: 'disabled' }), true);
  assert.equal(adminQuickLoginBlocked({ motherStatus: 'active' }), false);
  assert.equal(adminQuickLoginBlocked({}), false);
});

test('scope resolution: local ids win, mother ids never written blind, unique name match only', () => {
  assert.deepEqual(
    resolveAdminLocalScope(
      { complexId: 'local-complex-1', mosqueId: 'local-mosque-1' },
      COMPLEXES,
      MOSQUES,
    ),
    { complexId: 'local-complex-1', mosqueIds: ['local-mosque-1'] },
  );
  // Mother ids + names: complex by assignedComplex name, mosque by mother
  // mosque name within that complex (same mosque name exists elsewhere).
  assert.deepEqual(
    resolveAdminLocalScope(
      { complexId: 'mother-complex-9', mosqueId: 'mother-mosque-9', assignedComplex: 'مجمع وهمي' },
      COMPLEXES,
      MOSQUES,
      'مسجد وهمي أول',
    ),
    { complexId: 'local-complex-1', mosqueIds: ['local-mosque-1'] },
  );
  // Ambiguous mosque name with no complex known: no guess.
  assert.deepEqual(
    resolveAdminLocalScope({ mosqueId: 'mother-mosque-9' }, COMPLEXES, MOSQUES, 'مسجد وهمي أول'),
    { complexId: null, mosqueIds: [] },
  );
  // Complex derived from the resolved mosque.
  assert.deepEqual(
    resolveAdminLocalScope({ mosqueId: 'local-mosque-2' }, COMPLEXES, MOSQUES),
    { complexId: 'local-complex-2', mosqueIds: ['local-mosque-2'] },
  );
});

test('repair patch: legacy mosque-admin normalized, missing fields backfilled, existing kept', () => {
  const patch = adminLoginRepairPatch(
    { role: 'admin_staff' },
    { role: 'mosque_admin', role_title: 'إداري مسجد', phone: null, complex_id: null, mosque_id: null, is_active: false },
    { complexId: 'local-complex-1', mosqueIds: ['local-mosque-1'] },
    '0500000000',
  );
  assert.deepEqual(patch, {
    is_active: true,
    role: 'admin_staff',
    role_title: 'إداري',
    phone: '0500000000',
    complex_id: 'local-complex-1',
    mosque_id: 'local-mosque-1',
    mosque_ids: ['local-mosque-1'],
  });
  // Multi-role: primary teacher role untouched, existing scope/phone kept.
  const kept = adminLoginRepairPatch(
    { role: 'teacher', roleAssignments: [{ role: 'admin_staff' }] },
    {
      role: 'teacher',
      role_title: 'معلم',
      phone: '0511111111',
      complex_id: 'local-complex-2',
      mosque_id: 'local-mosque-2',
      is_active: true,
    },
    { complexId: 'local-complex-1', mosqueIds: ['local-mosque-1'] },
    '0500000000',
  );
  assert.deepEqual(kept, { is_active: true });
});

test('insert payload: mother-only admin gets a minimal active admin_staff login row', () => {
  const payload = adminLoginInsertPayload(
    { name: 'إداري وهمي', assignedComplex: 'مجمع وهمي' },
    '1000000000',
    '0500000000',
    { complexId: 'local-complex-1', mosqueIds: ['local-mosque-1'] },
    'fake-token',
  );
  assert.equal(payload.role, 'admin_staff');
  assert.equal(payload.role_title, 'إداري');
  assert.equal(payload.national_id, '1000000000');
  assert.equal(payload.complex_id, 'local-complex-1');
  assert.equal(payload.mosque_id, 'local-mosque-1');
  assert.equal(payload.is_active, true);
  assert.equal(payload.is_trial, false);
  assert.equal(payload.direct_token, 'fake-token');
});
