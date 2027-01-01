import { ROLE_TO_LABEL, UserProfile, UserRole } from '../types';

export const HIERARCHY_ROLE_ORDER: readonly UserRole[] = [
  'system_admin',
  'complex_manager',
  'edu_supervisor',
  'supervisor',
  'admin_supervisor',
  'edu_coordinator',
  'coordinator',
  'admin_staff',
  'teacher',
  'student',
  'parent',
  'display',
];

export const DATA_SHEET_DISPLAY_ROLE_ORDER: readonly UserRole[] = [
  'complex_manager',
  'edu_supervisor',
  'supervisor',
  'admin_supervisor',
  'edu_coordinator',
  'coordinator',
  'admin_staff',
  'teacher',
  'student',
  'parent',
  'display',
];

export function getRoleHierarchyRank(role: UserRole): number {
  const idx = HIERARCHY_ROLE_ORDER.indexOf(role);
  return idx === -1 ? 99 : idx;
}

export function getManageableRolesForViewer(viewerRole: UserRole): UserRole[] {
  switch (viewerRole) {
    case 'system_admin':
      return [
        'complex_manager',
        'edu_supervisor',
        'admin_supervisor',
        'edu_coordinator',
        'admin_staff',
        'teacher',
        'student',
        'parent',
        'display',
      ];
    case 'complex_manager':
      return [
        'edu_supervisor',
        'admin_supervisor',
        'edu_coordinator',
        'admin_staff',
        'teacher',
        'student',
        'parent',
        'display',
      ];
    case 'edu_supervisor':
    case 'supervisor':
      return ['edu_coordinator', 'teacher', 'student', 'parent'];
    case 'admin_supervisor':
      return ['admin_staff', 'edu_coordinator', 'teacher', 'student', 'parent'];
    case 'edu_coordinator':
    case 'coordinator':
    case 'admin_staff':
      return ['teacher', 'student', 'parent'];
    default:
      return [];
  }
}

export function canViewerCreateMosque(viewerRole: UserRole): boolean {
  return (
    viewerRole === 'system_admin' ||
    viewerRole === 'complex_manager' ||
    viewerRole === 'admin_supervisor'
  );
}

export function canViewerCreateHalqa(viewerRole: UserRole): boolean {
  return (
    viewerRole === 'system_admin' ||
    viewerRole === 'complex_manager' ||
    viewerRole === 'edu_supervisor' ||
    viewerRole === 'supervisor' ||
    viewerRole === 'admin_supervisor' ||
    viewerRole === 'edu_coordinator' ||
    viewerRole === 'coordinator' ||
    viewerRole === 'admin_staff'
  );
}

export function isMosqueScopedViewerRole(role: UserRole): boolean {
  return role === 'edu_coordinator' || role === 'coordinator' || role === 'admin_staff';
}

export function isMosqueRequiredForAccountRole(role: UserRole): boolean {
  return (
    role === 'edu_coordinator' ||
    role === 'coordinator' ||
    role === 'admin_staff' ||
    role === 'teacher' ||
    role === 'student' ||
    role === 'display'
  );
}

export function isMultiMosqueAccountRole(role: UserRole): boolean {
  return (
    role === 'teacher' ||
    role === 'edu_coordinator' ||
    role === 'coordinator' ||
    role === 'admin_staff'
  );
}

export interface RoleSheetFieldSpec {
  needsNationalId: boolean;
  phoneMode: 'required' | 'optional' | 'not_needed';
  mosqueMode: 'select' | 'complex_wide' | 'not_needed';
  needsHalqa: boolean;
  needsAge: boolean;
  needsParentPhone: boolean;
  needsTrack: boolean;
}

export function getRoleSheetFieldSpec(role: UserRole): RoleSheetFieldSpec {
  const isComplexWide =
    role === 'complex_manager' ||
    role === 'edu_supervisor' ||
    role === 'admin_supervisor' ||
    role === 'supervisor';

  return {
    needsNationalId: role !== 'parent',
    phoneMode: role === 'display' ? 'not_needed' : role === 'student' ? 'optional' : 'required',
    mosqueMode: isComplexWide
      ? 'complex_wide'
      : isMosqueRequiredForAccountRole(role)
        ? 'select'
        : 'not_needed',
    needsHalqa: role === 'teacher' || role === 'student',
    needsAge: role === 'student',
    needsParentPhone: role === 'student',
    needsTrack: role === 'student',
  };
}

export interface ShareableRoleMeta {
  role: UserRole;
  label: string;
  scopeSummary: string;
  needsMosqueScope: boolean;
}

export const SHAREABLE_SUPERVISORY_ROLES: ShareableRoleMeta[] = [
  {
    role: 'complex_manager',
    label: 'مدير مجمع',
    scopeSummary: 'يرى ويعدل المشرفين والمنسقين والإداريين والمعلمين والطلاب، ويمكنه إضافة مساجد وحلقات',
    needsMosqueScope: false,
  },
  {
    role: 'edu_supervisor',
    label: 'مشرف تعليمي',
    scopeSummary: 'يرى ويعدل المنسقين التعليميين والمعلمين والطلاب وأولياء الأمور في المجمع، ويمكنه إضافة حلقات',
    needsMosqueScope: false,
  },
  {
    role: 'admin_supervisor',
    label: 'مشرف إداري',
    scopeSummary: 'يرى ويعدل الإداريين والمنسقين والمعلمين والطلاب في المجمع، ويمكنه إضافة مساجد وحلقات',
    needsMosqueScope: false,
  },
  {
    role: 'edu_coordinator',
    label: 'منسق تعليمي',
    scopeSummary: 'مقيد بالمساجد المحددة له فقط، يرى ويعدل المعلمين والطلاب وأولياء الأمور ويضيف حلقات فيها',
    needsMosqueScope: true,
  },
  {
    role: 'admin_staff',
    label: 'إداري',
    scopeSummary: 'مقيد بالمساجد المحددة له فقط، يرى ويعدل المعلمين والطلاب وأولياء الأمور ويضيف حلقات فيها',
    needsMosqueScope: true,
  },
];

export function isPlaceholderNationalId(nid?: string | null, role?: UserRole): boolean {
  const clean = String(nid || '').trim();
  if (!clean) return true;
  if (/^00\d{8}$/.test(clean)) return true;
  if (role === 'parent' && /^99\d{8}$/.test(clean)) return true;
  return !/^\d{10}$/.test(clean);
}

function hasValidClientPhone(raw?: string | null): boolean {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 9;
}

export function getAccountMissingFields(u: UserProfile): string[] {
  const missing: string[] = [];
  if (!u.name?.trim()) missing.push('الاسم');

  if (u.role !== 'parent' && isPlaceholderNationalId(u.nationalId, u.role)) {
    missing.push('رقم الهوية');
  }

  const needsPhone =
    u.role === 'complex_manager' ||
    u.role === 'edu_supervisor' ||
    u.role === 'admin_supervisor' ||
    u.role === 'supervisor' ||
    u.role === 'edu_coordinator' ||
    u.role === 'coordinator' ||
    u.role === 'admin_staff' ||
    u.role === 'teacher' ||
    u.role === 'parent';

  if (needsPhone && !hasValidClientPhone(u.phone)) {
    missing.push('رقم الجوال');
  }

  // Parent mobile is MANDATORY for every student (primary role or a
  // student role assignment); the student's own mobile is optional.
  // A row missing it stays a staged draft — never a platform account.
  const hasStudentRole =
    u.role === 'student' || (u.roleAssignments ?? []).some((a) => a.role === 'student');
  if (hasStudentRole && !hasValidClientPhone(u.parentPhone)) {
    missing.push('جوال ولي الأمر');
  }

  if (u.role === 'student') {
    if (!u.age || u.age < 4 || u.age > 80) missing.push('العمر');
    if (!u.mosqueId) missing.push('المسجد');
    if (!u.halqaId) missing.push('الحلقة');
  } else if (u.role === 'teacher') {
    const hasMosque = Boolean(u.mosqueId) || (u.mosqueIds && u.mosqueIds.length > 0);
    if (!hasMosque) missing.push('المسجد');
    if (!u.halqaId) missing.push('الحلقة');
  } else if (
    u.role === 'edu_coordinator' ||
    u.role === 'coordinator' ||
    u.role === 'admin_staff' ||
    u.role === 'display'
  ) {
    const hasMosque = Boolean(u.mosqueId) || (u.mosqueIds && u.mosqueIds.length > 0);
    if (!hasMosque) missing.push('المسجد');
  }

  return missing;
}

export function isAccountDataIncomplete(u: UserProfile): boolean {
  return getAccountMissingFields(u).length > 0;
}

export function getRoleGroupBadgeTone(role: UserRole): string {
  switch (role) {
    case 'complex_manager':
      return 'bg-light-primary text-light-on-primary';
    case 'edu_supervisor':
    case 'supervisor':
    case 'admin_supervisor':
      return 'bg-warning-container text-on-warning-container';
    case 'edu_coordinator':
    case 'coordinator':
    case 'admin_staff':
      return 'bg-info-container text-on-info-container';
    case 'teacher':
      return 'bg-light-secondary-container text-light-on-secondary-container';
    case 'student':
      return 'bg-success-container text-on-success-container';
    case 'parent':
      return 'bg-light-surface-container-high text-light-on-surface';
    default:
      return 'bg-light-surface-container text-light-on-surface-variant';
  }
}

export function getRoleShortLabel(role: UserRole): string {
  return ROLE_TO_LABEL[role] || role;
}

export const FLEXIBLE_JSON_TEMPLATE = `{
  "records": [
    {
      "name": "الشيخ عبدالله بن سالم الحربي",
      "role": "مدير مجمع",
      "nationalId": "1012345678",
      "phone": "0550112233"
    },
    {
      "name": "أحمد محمد الغامدي",
      "role": "مشرف تعليمي",
      "nationalId": "1023456789",
      "phone": "0550223344"
    },
    {
      "name": "سعد خالد الدوسري",
      "role": "منسق تعليمي",
      "nationalId": "1034567890",
      "phone": "0550334455",
      "mosque": "جامع الراجحي"
    },
    {
      "name": "ناصر فهد القحطاني",
      "role": "إداري",
      "nationalId": "1045678901",
      "phone": "0550445566",
      "mosque": "جامع الراجحي"
    },
    {
      "name": "يوسف إبراهيم الشهري",
      "role": "معلم",
      "nationalId": "1056789012",
      "phone": "0550556677",
      "mosque": "جامع الراجحي",
      "halqa": "حلقة أبي بكر الصديق"
    },
    {
      "name": "عمر عبدالعزيز الحربي",
      "role": "طالب",
      "nationalId": "1067890123",
      "mosque": "جامع الراجحي",
      "halqa": "حلقة أبي بكر الصديق",
      "age": 12,
      "parentPhone": "0551234567",
      "track": "5 أجزاء"
    },
    {
      "name": "محمد سالم الشمري",
      "role": "طالب",
      "mosque": "مسجد النور"
    }
  ]
}`;

export const FLEXIBLE_JSON_GUIDE_NOTES = [
  'الحد الأدنى المطلوب لكل سجل: الاسم (name) + التصنيف/الرتبة (role)، مع اسم المسجد (mosque) لتصنيف الأشخاص داخل مساجدهم.',
  'حقل رقم الهوية: يُكتب باسم "nationalId" كنص مكوّن من 10 أرقام فقط بدون مسافات أو شرطات (مثال: "1012345678") ولا يتكرر بين شخصين (ويُقبل أيضاً: "national_id" أو "nid" أو "الهوية" أو "رقم الهوية").',
  'جوال ولي الأمر إلزامي لكل طالب، وجوال الطالب نفسه اختياري. يمكنك ترك رقم الهوية أو العمر أو الحلقة فارغة الآن، لكن صف الطالب بلا جوال ولي أمر صحيح يبقى باللون الأبيض داخل الجدول فقط ولا يُنشأ له حساب في المنصة حتى يكتمل ويتحول تلقائياً للأخضر وينزل في المنصة للجميع.',
  'إن لم يكن المسجد أو الحلقة موجوداً في المجمع بعد، سيتم إنشاؤه تلقائياً عند الرفع وربط السجلات به.',
  'التكرارات المتطابقة 100% أو الأسماء المكررة بنفس التصنيف والمسجد تُحذف تلقائياً أثناء الرفع.',
  'يُقبل أيضاً لصق مصفوفة مباشرة [...] أو كائن مقسم: supervisors, coordinators, admins, teachers, students, parents.',
];
