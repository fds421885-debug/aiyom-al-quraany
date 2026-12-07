import { MosqueRecord, MosqueType, ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import { categoryToRole } from '../services/platformService';

export function downloadJsonFile(filename: string, payload: unknown): void {
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const COMPLEX_JSON_SCHEMA = JSON.stringify(
  {
    complexName: 'اسم المجمع',
    mosques: [
      {
        name: 'جامع أبي بكر الصديق',
        location: 'الرياض — حي النرجس',
        type: 'مسجد رئيسي',
        branch: 'المقر الرئيسي',
      },
    ],
    supervisors: [
      {
        name: 'الاسم الكامل',
        nationalId: '1000000000',
        category: 'مشرف تعليمي',
      },
    ],
    teachers: [
      {
        name: 'اسم المعلم',
        nationalId: '1000000001',
        mosqueHalqa: 'جامع أبي بكر — حلقة الإتقان',
      },
    ],
    parents: [
      {
        name: 'اسم ولي الأمر',
        nationalId: '1000000002',
        childrenNames: 'عبد الله، عمر',
      },
    ],
    students: [
      {
        name: 'اسم الطالب',
        nationalId: '1000000003',
        mosqueHalqa: 'جامع أبي بكر — حلقة الإتقان',
        track: '10 أجزاء',
        parentNationalId: '1000000002',
      },
    ],
  },
  null,
  2
);

export const SECTION_JSON_SCHEMAS = {
  mosques: JSON.stringify(
    [
      {
        name: 'اسم المسجد',
        location: 'المدينة — الحي',
        type: 'مسجد رئيسي | تابع للمسجد الرئيسي',
        branch: 'اسم الفرع أو الحي',
      },
    ],
    null,
    2
  ),
  supervisors: JSON.stringify(
    [
      {
        name: 'الاسم الكامل',
        nationalId: '1000000000',
        category: 'مشرف تعليمي | مشرف إداري | منسق تعليمي | إداري',
      },
    ],
    null,
    2
  ),
  teachers: JSON.stringify(
    [
      {
        name: 'اسم المعلم',
        nationalId: '1000000000',
        mosqueHalqa: 'اسم المسجد — اسم الحلقة',
      },
    ],
    null,
    2
  ),
  parents: JSON.stringify(
    [
      {
        name: 'اسم ولي الأمر',
        nationalId: '1000000000',
        childrenNames: 'عبد الله، عمر',
      },
    ],
    null,
    2
  ),
  students: JSON.stringify(
    [
      {
        name: 'اسم الطالب',
        nationalId: '1000000000',
        mosqueHalqa: 'المسجد — الحلقة',
        track: '10 أجزاء',
        parentNationalId: '1000000001',
      },
    ],
    null,
    2
  ),
};

export function exportComplexBackupPayload(
  complexName: string,
  mosques: MosqueRecord[],
  members: UserProfile[]
) {
  const supervisorRoles = new Set<UserRole>([
    'edu_supervisor',
    'admin_supervisor',
    'edu_coordinator',
    'admin_staff',
  ]);
  return {
    complexName,
    exportedAt: new Date().toISOString(),
    mosques: mosques.map((m) => ({
      name: m.name,
      location: m.location,
      type: m.mosqueType,
      branch: m.branchName,
    })),
    supervisors: members
      .filter((u) => supervisorRoles.has(u.role))
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        category: ROLE_TO_LABEL[u.role],
      })),
    teachers: members
      .filter((u) => u.role === 'teacher')
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        mosqueHalqa: u.halqaName || '',
      })),
    parents: members
      .filter((u) => u.role === 'parent')
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        childrenNames: u.childrenNames || '',
      })),
    students: members
      .filter((u) => u.role === 'student')
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        mosqueHalqa: u.halqaName || '',
        track: u.track || '',
        parentNationalId: u.parentNationalId || '',
      })),
  };
}

export function parseMosquesJson(raw: unknown): Array<{
  name: string;
  location: string;
  mosqueType: MosqueType;
  branchName: string;
}> {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => {
      const rawType = String(item.type || item.mosqueType || 'تابع للمسجد الرئيسي');
      const mosqueType: MosqueType =
        rawType.includes('رئيسي') && !rawType.includes('تابع')
          ? 'مسجد رئيسي'
          : 'تابع للمسجد الرئيسي';
      return {
        name: String(item.name || '').trim(),
        location: String(item.location || item.loc || '').trim(),
        mosqueType,
        branchName: String(item.branch || item.branchName || '—').trim(),
      };
    })
    .filter((m) => m.name && m.location);
}

export function parseSupervisorsJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: String(item.nationalId || item.nid || '').trim(),
      role: categoryToRole(String(item.category || item.cat || 'مشرف تعليمي')),
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}

export function parseTeachersJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: String(item.nationalId || item.nid || '').trim(),
      role: 'teacher' as UserRole,
      halqaName: String(item.mosqueHalqa || item.halqa || item.mosque || '').trim(),
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}

export function parseParentsJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: String(item.nationalId || item.nid || '').trim(),
      role: 'parent' as UserRole,
      childrenNames: String(item.childrenNames || item.kids || '').trim(),
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}

export function parseStudentsJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: String(item.nationalId || item.nid || '').trim(),
      role: 'student' as UserRole,
      halqaName: String(item.mosqueHalqa || item.halqa || item.mosque || '').trim(),
      track: String(item.track || '').trim(),
      parentNationalId: String(item.parentNationalId || '').trim(),
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}
