import { MosqueRecord, MosqueType, ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import { categoryToRole, isValidPhoneInput } from '../services/platformService';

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
        latitude: 24.8235,
        longitude: 46.6382,
        address: 'حي النرجس، الرياض',
      },
    ],
    supervisors: [
      {
        name: 'الاسم الكامل',
        nationalId: '1000000000',
        phone: '0500000000',
        category: 'مشرف تعليمي',
      },
    ],
    teachers: [
      {
        name: 'اسم المعلم',
        nationalId: '1000000001',
        phone: '0500000001',
        mosqueHalqa: 'جامع أبي بكر — حلقة الإتقان',
      },
    ],
    parents: [
      {
        name: 'اسم ولي الأمر',
        phone: '0500000002',
        childrenNames: 'عبد الله، عمر',
      },
    ],
    students: [
      {
        name: 'اسم الطالب',
        nationalId: '1000000003',
        age: 13,
        phone: '0500000003',
        mosqueHalqa: 'جامع أبي بكر — حلقة الإتقان',
        track: '10 أجزاء',
        parentPhone: '0500000002',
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
        latitude: 24.7136,
        longitude: 46.6753,
        address: 'العنوان الوطني المختصر',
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
        phone: '0500000000',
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
        phone: '0500000000',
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
        phone: '0500000000',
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
        age: 13,
        phone: '0500000000',
        mosqueHalqa: 'المسجد — الحلقة',
        track: '10 أجزاء',
        parentPhone: '0500000001',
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
      latitude: m.latitude ?? null,
      longitude: m.longitude ?? null,
      address: m.address || '',
    })),
    supervisors: members
      .filter((u) => supervisorRoles.has(u.role))
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        phone: u.phone || '',
        category: ROLE_TO_LABEL[u.role],
      })),
    teachers: members
      .filter((u) => u.role === 'teacher')
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        phone: u.phone || '',
        mosqueHalqa: u.halqaName || '',
      })),
    parents: members
      .filter((u) => u.role === 'parent')
      .map((u) => ({
        name: u.name,
        phone: u.phone || '',
        childrenNames: u.childrenNames || '',
      })),
    students: members
      .filter((u) => u.role === 'student')
      .map((u) => ({
        name: u.name,
        nationalId: u.nationalId,
        age: u.age ?? undefined,
        phone: u.phone || '',
        mosqueHalqa: u.halqaName || '',
        track: u.track || '',
        parentPhone: u.parentPhone || '',
      })),
  };
}

function parseOptionalCoord(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? n : null;
}

export function parseMosquesJson(raw: unknown): Array<{
  name: string;
  location: string;
  mosqueType: MosqueType;
  branchName: string;
  latitude: number | null;
  longitude: number | null;
  address: string;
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
        latitude: parseOptionalCoord(item.latitude ?? item.lat),
        longitude: parseOptionalCoord(item.longitude ?? item.lng),
        address: String(item.address || '').trim(),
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
      phone: String(item.phone || item.mobile || '').trim(),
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
      phone: String(item.phone || item.mobile || '').trim(),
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
      phone: String(item.phone || item.mobile || '').trim(),
      role: 'parent' as UserRole,
      childrenNames: String(item.childrenNames || item.kids || '').trim(),
    }))
    .filter((u) => u.name && (/^\d{10}$/.test(u.nationalId) || isValidPhoneInput(u.phone)));
}

export function parseStudentsJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: String(item.nationalId || item.nid || '').trim(),
      age:
        item.age !== undefined && item.age !== null && Number.isFinite(Number(item.age))
          ? Math.round(Number(item.age))
          : undefined,
      phone: String(item.phone || item.mobile || '').trim(),
      parentPhone: String(item.parentPhone || item.parentMobile || '').trim(),
      role: 'student' as UserRole,
      halqaName: String(item.mosqueHalqa || item.halqa || item.mosque || '').trim(),
      track: String(item.track || '').trim(),
      parentNationalId: String(item.parentNationalId || '').trim(),
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}
