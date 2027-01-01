import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  countPeopleInRole,
  currentListRole,
  dedupePeopleByPerson,
  getPersonRoles,
  normalizePersonRole,
  otherRolesNote,
  peopleInRole,
  personHasAnyRole,
} from './mosqueHelpers';
import type { UserProfile } from '../types';

// Fake people only — never personal data.
const fake = (patch: Partial<UserProfile>): UserProfile =>
  ({
    id: 'fake-1',
    name: 'شخص وهمي',
    nationalId: '',
    role: 'teacher',
    roleTitle: 'معلم',
    attendanceStatus: 'غائب',
    arrivalMethod: '',
    recitationStatus: 'لم يبدأ',
    hasTested: false,
    examQuestions: [],
    examMistakes: [],
    examEvaluations: [],
    isOnline: false,
    isActive: true,
    redirectMessage: '',
    ...patch,
  }) as UserProfile;

// Mohammed's example: one person who is teacher + admin.
const teacherAdmin = fake({
  id: 'fake-multi',
  role: 'teacher',
  roleAssignments: [{ role: 'admin_staff' }],
});
const plainTeacher = fake({ id: 'fake-teacher', role: 'teacher' });
const plainAdmin = fake({ id: 'fake-admin', role: 'admin_staff' });
const everyone = [teacherAdmin, plainTeacher, plainAdmin];

describe('multi-role person in each role list', () => {
  it('appears in BOTH the teachers list and the admins list', () => {
    const teachers = peopleInRole(everyone, 'teacher');
    const admins = peopleInRole(everyone, 'admin_staff');
    assert.deepEqual(teachers.map((u) => u.id), ['fake-multi', 'fake-teacher']);
    assert.deepEqual(admins.map((u) => u.id), ['fake-multi', 'fake-admin']);
  });

  it('note under name: viewing admins «وأيضًا: معلم», viewing teachers «وأيضًا: إداري»', () => {
    assert.equal(otherRolesNote(teacherAdmin, 'admin_staff'), 'وأيضًا: معلم');
    assert.equal(otherRolesNote(teacherAdmin, 'teacher'), 'وأيضًا: إداري');
  });

  it('generalizes: student/teacher/coordinator/supervisor/manager lists', () => {
    const multi = fake({
      id: 'fake-many',
      role: 'complex_manager',
      roleAssignments: [
        { role: 'edu_coordinator' },
        { role: 'teacher' },
        { role: 'edu_supervisor' },
        { role: 'student' },
      ],
    });
    for (const role of [
      'complex_manager',
      'edu_coordinator',
      'teacher',
      'edu_supervisor',
      'student',
    ] as const) {
      assert.deepEqual(peopleInRole([multi], role).map((u) => u.id), ['fake-many'], role);
    }
    assert.equal(
      otherRolesNote(multi, 'teacher'),
      'وأيضًا: مدير مجمع، مشرف تعليمي، منسق تعليمي، طالب',
    );
    assert.equal(currentListRole(multi, ['teacher']), 'teacher');
    assert.equal(currentListRole(multi, ['admin_staff', 'teacher']), 'teacher');
  });

  it('single-role person has no note and only his own list', () => {
    assert.equal(otherRolesNote(plainTeacher, 'teacher'), '');
    assert.deepEqual(peopleInRole(everyone, 'student'), []);
    assert.equal(personHasAnyRole(plainAdmin, ['teacher', 'student']), false);
  });

  it('counts match the lists (person counted in each of his roles)', () => {
    assert.equal(countPeopleInRole(everyone, 'teacher'), 2);
    assert.equal(countPeopleInRole(everyone, 'admin_staff'), 2);
    assert.equal(
      countPeopleInRole(everyone, ['teacher', 'admin_staff']),
      3,
      'composite list counts the person once',
    );
  });

  it('no duplicates within one list, even with duplicate rows', () => {
    const dupRows = [
      teacherAdmin,
      fake({ id: 'fake-multi', role: 'admin_staff' }),
      fake({
        id: 'mother:fake-m1',
        motherPersonId: 'fake-m1',
        role: 'teacher',
      }),
      fake({
        id: 'fake-local-copy',
        motherPersonId: 'fake-m1',
        role: 'edu_coordinator',
      }),
    ];
    const teachers = peopleInRole(dupRows, 'teacher');
    assert.equal(teachers.length, 2);
    const deduped = dedupePeopleByPerson(dupRows);
    assert.equal(deduped.length, 2, 'bulk selection keeps one entry per person');
    // Merged duplicate rows keep every role for the note.
    const merged = deduped.find((u) => u.motherPersonId === 'fake-m1')!;
    assert.equal(otherRolesNote(merged, 'teacher'), 'وأيضًا: منسق تعليمي');
    assert.deepEqual(getPersonRoles(deduped[0]), ['admin_staff', 'teacher']);
  });

  it('legacy/variant spellings normalize (إداري واحد, judge = teacher)', () => {
    assert.equal(normalizePersonRole('mosque_admin'), 'admin_staff');
    assert.equal(normalizePersonRole('platform_admin'), 'system_admin');
    assert.equal(normalizePersonRole('complex_admin'), 'complex_manager');
    assert.equal(normalizePersonRole('judge'), 'teacher');
    assert.equal(normalizePersonRole('viewer'), null);
    const legacy = fake({
      id: 'fake-legacy',
      role: 'admin_staff',
      roleAssignments: [{ role: 'teacher' }, { role: 'admin_staff' }],
    });
    assert.equal(otherRolesNote(legacy, 'admin_staff'), 'وأيضًا: معلم');
  });

  it('teaching a halqa counts as the teacher role', () => {
    const halaqat = [{ id: 'fake-h1', mosqueId: 'fake-mq1', teacherId: 'fake-admin' }];
    assert.deepEqual(
      peopleInRole(everyone, 'teacher', halaqat).map((u) => u.id),
      ['fake-multi', 'fake-teacher', 'fake-admin'],
    );
    assert.equal(otherRolesNote(plainAdmin, 'admin_staff', halaqat), 'وأيضًا: معلم');
  });
});
