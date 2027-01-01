import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLEXIBLE_JSON_GUIDE_NOTES,
  getAccountMissingFields,
  getRoleSheetFieldSpec,
  isAccountDataIncomplete,
} from './spreadsheetHelpers';
import type { UserProfile } from '../types';

function student(over: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'draft_fake',
    nationalId: '1000000001',
    name: 'طالب وهمي',
    age: 12,
    phone: '',
    parentPhone: '0500000001',
    role: 'student',
    roleTitle: 'طالب',
    assignedComplex: 'مجمع وهمي',
    complexId: 'fake-complex',
    mosqueId: 'fake-mosque',
    halqaId: 'fake-halqa',
    attendanceStatus: 'غائب',
    isActive: true,
    ...over,
  } as UserProfile;
}

test('student mobile optional, parent mobile mandatory in sheet spec', () => {
  const spec = getRoleSheetFieldSpec('student');
  assert.equal(spec.phoneMode, 'optional');
  assert.equal(spec.needsParentPhone, true);
});

test('complete student without own phone is not incomplete', () => {
  assert.equal(isAccountDataIncomplete(student({ phone: '' })), false);
});

test('student row missing parent phone stays incomplete (staged, no account)', () => {
  const row = student({ parentPhone: '' });
  assert.equal(isAccountDataIncomplete(row), true);
  assert.ok(getAccountMissingFields(row).includes('جوال ولي الأمر'));
  assert.equal(isAccountDataIncomplete(student({ parentPhone: '123' })), true);
});

test('student role assignment also requires parent phone', () => {
  const row = student({
    role: 'teacher',
    parentPhone: '',
    roleAssignments: [{ role: 'student', mosqueId: 'fake-mosque', halqaId: 'fake-halqa' }],
  });
  assert.ok(getAccountMissingFields(row).includes('جوال ولي الأمر'));
});

test('guide notes say parent phone mandatory / student phone optional', () => {
  const notes = FLEXIBLE_JSON_GUIDE_NOTES.join('\n');
  assert.ok(notes.includes('جوال ولي الأمر إلزامي لكل طالب'));
  assert.ok(notes.includes('جوال الطالب نفسه اختياري'));
  assert.ok(!notes.includes('أو جوال ولي الأمر فارغاً'));
});
