/**
 * واجهة أولياء الأمور scoping: a parent sees ONLY his own linked
 * student(s) — matched by linked student id (local id or mother
 * person_id), by parent phone, or by parent national id. Siblings on
 * the same phone are all his. A disabled (معطّل) student is hidden.
 * Everyone else's students never pass this filter.
 */
import type { UserProfile } from '../types';

export function parentPhoneKey(value?: string | null): string {
  let digits = String(value ?? '')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/\D/g, '');
  if (digits.startsWith('00966')) digits = digits.slice(5);
  else if (digits.startsWith('966') && digits.length > 9) digits = digits.slice(3);
  return digits.replace(/^0+/, '');
}

export function isStudentVisibleToParent(
  parent: Pick<UserProfile, 'phone' | 'nationalId' | 'linkedStudentIds'>,
  student: UserProfile,
): boolean {
  if (student.role !== 'student') return false;
  // Disabled student is hidden from his parent (تعطيل).
  if (student.isActive === false || student.motherStatus === 'disabled') return false;
  const linked = new Set(parent.linkedStudentIds ?? []);
  if (linked.has(student.id)) return true;
  if (student.motherPersonId && linked.has(student.motherPersonId)) return true;
  if (student.id.startsWith('mother:') && linked.has(student.id.slice('mother:'.length))) return true;
  const parentNid = String(parent.nationalId ?? '').trim();
  if (parentNid && student.parentNationalId?.trim() === parentNid) return true;
  const key = parentPhoneKey(parent.phone);
  if (key.length >= 7 && parentPhoneKey(student.parentPhone) === key) return true;
  return false;
}

export function parentVisibleStudents(
  parent: Pick<UserProfile, 'phone' | 'nationalId' | 'linkedStudentIds'>,
  users: UserProfile[],
): UserProfile[] {
  return users.filter((u) => isStudentVisibleToParent(parent, u));
}

/** Auto-created parent display name: «ولي أمر الطالب <name>». */
export function autoParentName(studentNames: string[]): string {
  const names = studentNames.map((n) => n.trim()).filter(Boolean);
  if (!names.length) return 'ولي أمر';
  return names.length > 1
    ? `ولي أمر الطالب ${names[0]} وإخوته`
    : `ولي أمر الطالب ${names[0]}`;
}
