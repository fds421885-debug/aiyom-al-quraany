import {
  MosqueRecord,
  MosqueType,
  ROLE_TO_LABEL,
  UserProfile,
  UserRole,
} from '../types';
import {
  isValidInternationalPhone,
  toLatinDigits,
} from './phoneUtils';

export type JsonImportScope =
  | 'full_complex'
  | 'mosques'
  | 'supervisors'
  | 'teachers'
  | 'parents'
  | 'students';

export type JsonIssueKind = 'missing_fields' | 'duplicate_conflict' | 'link_error';

export type JsonIssueSection =
  | 'complex'
  | 'manager'
  | 'mosques'
  | 'supervisors'
  | 'teachers'
  | 'parents'
  | 'students';

export interface JsonIssueItem {
  id: string;
  section: JsonIssueSection;
  sectionLabel: string;
  name: string;
  issueKind: JsonIssueKind;
  reason: string;
  availableFields: Array<{ label: string; value: string }>;
  missingFields: string[];
  rawIndex: number;
}

export interface JsonImportReport {
  scope: JsonImportScope;
  complexId: string;
  complexName: string;
  createdComplex?: boolean;
  importedCounts: {
    manager: number;
    mosques: number;
    supervisors: number;
    teachers: number;
    parents: number;
    students: number;
  };
  exactDuplicatesRemoved: number;
  autoCreatedHalaqat: number;
  issues: JsonIssueItem[];
}

export const JSON_SCOPE_META: Record<
  JsonImportScope,
  {
    id: JsonImportScope;
    label: string;
    shortLabel: string;
    icon: string;
    description: string;
  }
> = {
  full_complex: {
    id: 'full_complex',
    label: 'نسخة كاملة للمجمع',
    shortLabel: 'المجمع كاملاً',
    icon: 'domain',
    description:
      'تشمل اسم المجمع (ومديره اختيارياً) مع المساجد والمشرفين والمعلمين وأولياء الأمور والطلاب دفعة واحدة.',
  },
  mosques: {
    id: 'mosques',
    label: 'المساجد فقط',
    shortLabel: 'المساجد',
    icon: 'mosque',
    description: 'قائمة مساجد المجمع (مصفوفة [...] أو كائن { "mosques": [...] }).',
  },
  supervisors: {
    id: 'supervisors',
    label: 'المشرفون والمنسقون فقط',
    shortLabel: 'المشرفون',
    icon: 'supervisor_account',
    description:
      'المشرف التعليمي، المشرف الإداري، المنسق التعليمي، والإداري (مصفوفة [...] أو { "supervisors": [...] }).',
  },
  teachers: {
    id: 'teachers',
    label: 'المعلمون فقط',
    shortLabel: 'المعلمون',
    icon: 'co_present',
    description:
      'معلمو الحلقات مرتبطين بالمسجد والحلقة (مصفوفة [...] أو { "teachers": [...] }).',
  },
  parents: {
    id: 'parents',
    label: 'أولياء الأمور فقط',
    shortLabel: 'أولياء الأمور',
    icon: 'family_restroom',
    description:
      'أولياء الأمور بأرقام جوالاتهم وأسماء الأبناء (مصفوفة [...] أو { "parents": [...] }).',
  },
  students: {
    id: 'students',
    label: 'الطلاب فقط',
    shortLabel: 'الطلاب',
    icon: 'school',
    description:
      'بيانات الطلاب متضمنة العمر الإلزامي ورقم الهوية والمسجد والحلقة (مصفوفة [...] أو { "students": [...] }).',
  },
};

export const JSON_SCOPE_ORDER: JsonImportScope[] = [
  'full_complex',
  'mosques',
  'supervisors',
  'teachers',
  'parents',
  'students',
];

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
    complexName: 'مجمع البيان القرآني',
    manager: {
      name: 'عبد الرحمن السالم',
      nationalId: '1000000010',
      phone: '0500000010',
    },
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
      {
        name: 'مسجد النور',
        location: 'الرياض — حي الياسمين',
        type: 'تابع للمسجد الرئيسي',
        branch: 'فرع الشمال',
      },
    ],
    supervisors: [
      {
        name: 'سليمان الحربي',
        nationalId: '1000000001',
        phone: '0500000001',
        category: 'مشرف تعليمي',
      },
      {
        name: 'ناصر الدوسري',
        nationalId: '1000000002',
        phone: '0500000002',
        category: 'منسق تعليمي',
        mosque: 'جامع أبي بكر الصديق',
      },
    ],
    teachers: [
      {
        name: 'خالد الغامدي',
        nationalId: '1000000003',
        phone: '0500000003',
        mosqueHalqa: 'جامع أبي بكر الصديق — حلقة الإتقان',
      },
    ],
    parents: [
      {
        name: 'أحمد العتيبي',
        phone: '0500000004',
        childrenNames: 'عبد الله، عمر',
      },
    ],
    students: [
      {
        name: 'عبد الله أحمد العتيبي',
        nationalId: '1000000005',
        age: 13,
        phone: '0500000005',
        mosqueHalqa: 'جامع أبي بكر الصديق — حلقة الإتقان',
        track: '10 أجزاء',
        parentPhone: '0500000004',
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
        name: 'جامع أبي بكر الصديق',
        location: 'الرياض — حي النرجس',
        type: 'مسجد رئيسي',
        branch: 'المقر الرئيسي',
        latitude: 24.8235,
        longitude: 46.6382,
        address: 'حي النرجس، الرياض',
      },
      {
        name: 'مسجد النور',
        location: 'الرياض — حي الياسمين',
        type: 'تابع للمسجد الرئيسي',
        branch: 'فرع الشمال',
      },
    ],
    null,
    2
  ),
  supervisors: JSON.stringify(
    [
      {
        name: 'سليمان الحربي',
        nationalId: '1000000001',
        phone: '0500000001',
        category: 'مشرف تعليمي',
      },
      {
        name: 'فهد القحطاني',
        nationalId: '1000000002',
        phone: '0500000002',
        category: 'مشرف إداري',
      },
      {
        name: 'ناصر الدوسري',
        nationalId: '1000000003',
        phone: '0500000003',
        category: 'منسق تعليمي',
        mosque: 'جامع أبي بكر الصديق',
      },
      {
        name: 'سعد الشهري',
        nationalId: '1000000004',
        phone: '0500000004',
        category: 'إداري',
        mosque: 'جامع أبي بكر الصديق',
      },
    ],
    null,
    2
  ),
  teachers: JSON.stringify(
    [
      {
        name: 'خالد الغامدي',
        nationalId: '1000000005',
        phone: '0500000005',
        mosqueHalqa: 'جامع أبي بكر الصديق — حلقة الإتقان',
      },
    ],
    null,
    2
  ),
  parents: JSON.stringify(
    [
      {
        name: 'أحمد العتيبي',
        phone: '0500000006',
        childrenNames: 'عبد الله، عمر',
      },
    ],
    null,
    2
  ),
  students: JSON.stringify(
    [
      {
        name: 'عبد الله أحمد العتيبي',
        nationalId: '1000000007',
        age: 13,
        phone: '0500000007',
        mosqueHalqa: 'جامع أبي بكر الصديق — حلقة الإتقان',
        track: '10 أجزاء',
        parentPhone: '0500000006',
      },
    ],
    null,
    2
  ),
};

export const JSON_SCHEMA_TEMPLATES: Record<JsonImportScope, string> = {
  full_complex: COMPLEX_JSON_SCHEMA,
  mosques: SECTION_JSON_SCHEMAS.mosques,
  supervisors: SECTION_JSON_SCHEMAS.supervisors,
  teachers: SECTION_JSON_SCHEMAS.teachers,
  parents: SECTION_JSON_SCHEMAS.parents,
  students: SECTION_JSON_SCHEMAS.students,
};

export const JSON_SCHEMA_GUIDES: Record<
  JsonImportScope,
  {
    title: string;
    intro: string;
    steps: string[];
    rules: string[];
  }
> = {
  full_complex: {
    title: 'دليل إنشاء بيانات مجمع قرآني كامل من الصفر (JSON)',
    intro:
      'يُتيح هذا التنسيق إنشاء مجمع جديد بالكامل بضغطة واحدة (اسم المجمع، المدير، المساجد، المشرفون، المعلمون، أولياء الأمور، والطلاب).',
    steps: [
      '1. اسم المجمع ومديره: اكتب حقل "complexName" (إجباري لإنشاء مجمع جديد)، ويمكنك إضافة كائن "manager" اختياري يحتوي على ("name"، "nationalId" من 10 أرقام، "phone").',
      '2. المساجد ("mosques"): أضف قائمة المساجد أولاً؛ الحقول الإجبارية لكل مسجد هي "name" و"location"، وحقل "type" يقبل ("مسجد رئيسي" أو "تابع للمسجد الرئيسي")، والاختيارية: "branch" و"latitude" و"longitude" و"address".',
      '3. المشرفون والمنسقون ("supervisors"): الحقول الإجبارية ("name"، "nationalId" من 10 أرقام، "category"). القيم المسموحة لـ category هي فقط: ("مشرف تعليمي" | "مشرف إداري" | "منسق تعليمي" | "إداري"). إذا كانت الفئة "منسق تعليمي" أو "إداري" فيجب كتابة حقل "mosque" مطابقاً لاسم أحد المساجد.',
      '4. المعلمون ("teachers"): الحقول الإجبارية ("name"، "nationalId" من 10 أرقام، "mosqueHalqa" بصيغة "اسم المسجد — اسم الحلقة"). إذا لم تكن الحلقة موجودة تحت المسجد ستُنشأ تلقائياً باسمها وتُربط بالمعلم.',
      '5. أولياء الأمور ("parents"): الحقول الإجبارية ("name"، "phone" رقم جوال صحيح للدخول)، وحقل "childrenNames" اختياري، و"nationalId" اختياري.',
      '6. الطلاب ("students"): الحقول الإجبارية ("name"، "nationalId" من 10 أرقام، "age" رقم بين 4 و 80، "mosqueHalqa" بصيغة "اسم المسجد — اسم الحلقة"). الحقول الاختيارية: "track" (المسار)، "phone"، و"parentPhone" (جوال ولي الأمر للربط التلقائي).',
    ],
    rules: [
      'الأسماء المكررة بكل بياناتها المتطابقة 100% يتم حذف المكرر منها تلقائياً دون أي أخطاء.',
      'أي اسم مكرر ببيانات مختلفة، أو سجل تنقصه بيانات إجبارية، لا يضيع ولا يوقف استيراد البقية؛ بل يظهر لك في قائمة واضحة ببياناته المتوفرة مع زر نسخ.',
      'رقم الهوية يجب أن يتكون من 10 أرقام بالضبط ولا يتكرر بين أكثر من شخص.',
    ],
  },
  mosques: {
    title: 'دليل إنشاء بيانات المساجد فقط (JSON)',
    intro:
      'يُستخدم لإضافة مجموعة مساجد إلى المجمع دفعة واحدة. يقبل الملف مصفوفة [...] مباشرة أو كائن { "mosques": [...] }.',
    steps: [
      'الحقول الإجبارية لكل مسجد: "name" (اسم المسجد)، و"location" (المدينة والحي).',
      'حقل "type" يأخذ إحدى القيمتين: "مسجد رئيسي" أو "تابع للمسجد الرئيسي".',
      'الحقول الاختيارية: "branch" (اسم الفرع)، "address" (العنوان)، "latitude" و"longitude" (الإحداثيات).',
    ],
    rules: [
      'المساجد المتطابقة 100% مع سجل سابق تُحذف تلقائياً، والمكررة ببيانات مختلفة أو الناقصة تظهر في التقرير مع زر نسخ.',
    ],
  },
  supervisors: {
    title: 'دليل إنشاء بيانات المشرفين والمنسقين فقط (JSON)',
    intro:
      'يُستخدم لإضافة كادر الإشراف والإدارة للمجمع دفعة واحدة. يقبل مصفوفة [...] أو كائن { "supervisors": [...] }.',
    steps: [
      'الحقول الإجبارية: "name" (الاسم الكامل)، "nationalId" (10 أرقام)، و"category" (الفئة).',
      'القيم المقبولة لـ "category": "مشرف تعليمي" | "مشرف إداري" | "منسق تعليمي" | "إداري".',
      'تنبيه: لفئة "منسق تعليمي" أو "إداري" يجب إضافة حقل "mosque" مطابقاً لأحد مساجد المجمع.',
      'حقل "phone" اختياري بصيغة 05xxxxxxxx أو الصيغة الدولية.',
    ],
    rules: [
      'أرقام الهوية المكررة أو الفئات غير الصالحة أو السجلات الناقصة تظهر لك في قائمة المراجعة مع بياناتها المتوفرة وزر النسخ.',
    ],
  },
  teachers: {
    title: 'دليل إنشاء بيانات المعلمين فقط (JSON)',
    intro:
      'يُستخدم لإضافة المعلمين وربطهم بمساجدهم وحلقاتهم. يقبل مصفوفة [...] أو كائن { "teachers": [...] }.',
    steps: [
      'الحقول الإجبارية: "name" (اسم المعلم)، "nationalId" (10 أرقام)، و"mosqueHalqa" بصيغة "اسم المسجد — اسم الحلقة".',
      'يجب أن يكون اسم المسجد مطابقاً لأحد مساجد المجمع المسجلة؛ وإذا كانت الحلقة جديدة تحت المسجد فسيتم إنشاؤها تلقائياً.',
      'لا يمكن إسناد أكثر من معلم لنفس الحلقة داخل نفس المسجد.',
    ],
    rules: [
      'تُحذف التكرارات المتطابقة 100% تلقائياً، وتُعرض السجلات الناقصة أو التي حلقتها محجوزة في تقرير المراجعة.',
    ],
  },
  parents: {
    title: 'دليل إنشاء بيانات أولياء الأمور فقط (JSON)',
    intro:
      'يُستخدم لإضافة أولياء الأمور مع تفعيل دخولهم برقم الجوال. يقبل مصفوفة [...] أو كائن { "parents": [...] }.',
    steps: [
      'الحقول الإجبارية: "name" (اسم ولي الأمر)، و"phone" (رقم الجوال الصحيح لتسجيل الدخول).',
      'الحقول الاختيارية: "childrenNames" (أسماء الأبناء مفصولة بفاصلة)، و"nationalId" (10 أرقام).',
    ],
    rules: [
      'المكرر المتطابق 100% يُحذف تلقائياً، أما تعارض رقم الجوال أو نقص البيانات فيظهر في تقرير المراجعة مع زر نسخ.',
    ],
  },
  students: {
    title: 'دليل إنشاء بيانات الطلاب فقط (JSON)',
    intro:
      'يُستخدم لإضافة الطلاب وربطهم بحلقاتهم ومساراتهم وأولياء أمورهم. يقبل مصفوفة [...] أو كائن { "students": [...] }.',
    steps: [
      'الحقول الإجبارية: "name" (الاسم)، "nationalId" (10 أرقام)، "age" (العمر بين 4 و 80)، و"mosqueHalqa" بصيغة "اسم المسجد — اسم الحلقة".',
      'الحقول الاختيارية الموصى بها: "track" (مثال: "10 أجزاء")، "phone" (جوال الطالب)، و"parentPhone" (جوال ولي الأمر لربطه وتفعيل حسابه تلقائياً).',
    ],
    rules: [
      'أي طالب ينقصه العمر أو الهوية أو المسجد/الحلقة، أو يتكرر اسمه/هويته ببيانات مختلفة، يظهر في قائمة واضحة مع بياناته المتوفرة وزر نسخ.',
    ],
  },
};

export function getCopyableJsonGuide(scope: JsonImportScope): string {
  const meta = JSON_SCOPE_META[scope];
  const guide = JSON_SCHEMA_GUIDES[scope];
  const template = JSON_SCHEMA_TEMPLATES[scope];
  return [
    `=== ${guide.title} ===`,
    meta.description,
    '',
    'الخطوات والحقول المطلوبة بالتفصيل:',
    ...guide.steps.map((s) => `- ${s}`),
    '',
    'قواعد المعالجة التلقائية:',
    ...guide.rules.map((r) => `• ${r}`),
    '',
    'صيغة JSON المطلوبة (انسخ وعدّل القيم مع الحفاظ على أسماء المفاتيح كما هي):',
    template,
  ].join('\n');
}

export function formatIssuesForClipboard(
  issues: JsonIssueItem[],
  complexName?: string
): string {
  const header = complexName
    ? `قائمة الأسماء ذات البيانات الناقصة أو المكررة (${complexName}):`
    : 'قائمة الأسماء ذات البيانات الناقصة أو المكررة:';
  const lines = issues.map((item, idx) => {
    const avail =
      item.availableFields.length > 0
        ? item.availableFields.map((f) => `${f.label}: ${f.value}`).join('، ')
        : 'لا توجد بيانات إضافية متوفرة';
    return `${idx + 1}. ${item.name} [${item.sectionLabel}] — ${item.reason} | البيانات المتوفرة: ${avail}`;
  });
  return [header, ...lines].join('\n');
}

export function normalizeJsonDigits(val: unknown): string {
  return toLatinDigits(val === null || val === undefined ? '' : String(val)).trim();
}

export function normalizeArabicLookup(raw: unknown): string {
  return toLatinDigits(raw === null || raw === undefined ? '' : String(raw))
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ـ—–\-/|•,:،()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function parseSupervisorCategoryStrict(raw: unknown): UserRole | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  if (lower === 'edu_supervisor') return 'edu_supervisor';
  if (lower === 'admin_supervisor') return 'admin_supervisor';
  if (lower === 'edu_coordinator' || lower === 'coordinator') return 'edu_coordinator';
  if (lower === 'admin_staff') return 'admin_staff';

  const norm = normalizeArabicLookup(s);
  if (norm.includes('مشرف') && norm.includes('تعليمي')) return 'edu_supervisor';
  if (norm.includes('مشرف') && norm.includes('اداري')) return 'admin_supervisor';
  if (norm.includes('منسق')) return 'edu_coordinator';
  if (norm === 'اداري' || norm.includes('موظف اداري') || norm.includes('الاداري')) return 'admin_staff';
  return null;
}

export function extractMosqueAndHalqaParts(
  item: Record<string, unknown>
): {
  combinedText: string;
  explicitMosque: string;
  explicitHalqa: string;
} {
  const explicitMosque = String(item.mosque || item.mosqueName || '').trim();
  const explicitHalqa = String(item.halqa || item.halqaName || '').trim();
  const rawCombined = String(
    item.mosqueHalqa ||
      (explicitMosque && explicitHalqa ? `${explicitMosque} — ${explicitHalqa}` : '') ||
      explicitHalqa ||
      explicitMosque ||
      ''
  ).trim();
  return {
    combinedText: rawCombined,
    explicitMosque,
    explicitHalqa,
  };
}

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
  const mosqueById = new Map(mosques.map((m) => [m.id, m]));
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
        ...(u.mosqueId && mosqueById.get(u.mosqueId)
          ? { mosque: mosqueById.get(u.mosqueId)!.name }
          : {}),
      })),
    teachers: members
      .filter((u) => u.role === 'teacher')
      .map((u) => {
        const mName = u.mosqueId ? mosqueById.get(u.mosqueId)?.name : '';
        const hName = u.halqaName || '';
        const combined = mName && hName && !hName.includes(mName) ? `${mName} — ${hName}` : hName || mName;
        return {
          name: u.name,
          nationalId: u.nationalId,
          phone: u.phone || '',
          mosqueHalqa: combined,
        };
      }),
    parents: members
      .filter((u) => u.role === 'parent')
      .map((u) => ({
        name: u.name,
        phone: u.phone || '',
        childrenNames: u.childrenNames || '',
      })),
    students: members
      .filter((u) => u.role === 'student')
      .map((u) => {
        const mName = u.mosqueId ? mosqueById.get(u.mosqueId)?.name : '';
        const hName = u.halqaName || '';
        const combined = mName && hName && !hName.includes(mName) ? `${mName} — ${hName}` : hName || mName;
        return {
          name: u.name,
          nationalId: u.nationalId,
          age: u.age ?? undefined,
          phone: u.phone || '',
          mosqueHalqa: combined,
          track: u.track || '',
          parentPhone: u.parentPhone || '',
        };
      }),
  };
}

function parseOptionalCoord(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number(normalizeJsonDigits(val));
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
      nationalId: normalizeJsonDigits(item.nationalId || item.nid || '').replace(/\D/g, ''),
      phone: normalizeJsonDigits(item.phone || item.mobile || ''),
      role: parseSupervisorCategoryStrict(item.category || item.cat || item.role || 'مشرف تعليمي') || ('edu_supervisor' as UserRole),
      halqaName: String(item.mosque || item.mosqueName || item.mosqueHalqa || '').trim(),
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}

export function parseTeachersJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: normalizeJsonDigits(item.nationalId || item.nid || '').replace(/\D/g, ''),
      phone: normalizeJsonDigits(item.phone || item.mobile || ''),
      role: 'teacher' as UserRole,
      halqaName: extractMosqueAndHalqaParts(item).combinedText,
    }))
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}

export function parseParentsJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => ({
      name: String(item.name || '').trim(),
      nationalId: normalizeJsonDigits(item.nationalId || item.nid || '').replace(/\D/g, ''),
      phone: normalizeJsonDigits(item.phone || item.mobile || ''),
      role: 'parent' as UserRole,
      childrenNames: String(item.childrenNames || item.kids || '').trim(),
    }))
    .filter((u) => u.name && (/^\d{10}$/.test(u.nationalId) || isValidInternationalPhone(u.phone)));
}

export function parseStudentsJson(raw: unknown) {
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => {
      const ageNum = Number(normalizeJsonDigits(item.age));
      return {
        name: String(item.name || '').trim(),
        nationalId: normalizeJsonDigits(item.nationalId || item.nid || '').replace(/\D/g, ''),
        age: item.age !== undefined && item.age !== null && Number.isFinite(ageNum)
          ? Math.round(ageNum)
          : undefined,
        phone: normalizeJsonDigits(item.phone || item.mobile || ''),
        parentPhone: normalizeJsonDigits(item.parentPhone || item.parentMobile || ''),
        role: 'student' as UserRole,
        halqaName: extractMosqueAndHalqaParts(item).combinedText,
        track: String(item.track || '').trim(),
        parentNationalId: normalizeJsonDigits(item.parentNationalId || '').replace(/\D/g, ''),
      };
    })
    .filter((u) => u.name && /^\d{10}$/.test(u.nationalId));
}
