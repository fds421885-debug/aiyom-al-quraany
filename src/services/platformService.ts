import { supabase } from '../lib/supabase';
import {
  AttendanceStatus,
  CommitteeStatus,
  ComplexRecord,
  HalqaDeleteDisposition,
  HalqaRecord,
  LivePlatformStats,
  MosqueRecord,
  MosqueType,
  QuranCommitteeRecord,
  RecitationStatus,
  ROLE_TO_LABEL,
  SUPERVISOR_CATEGORY_TO_ROLE,
  SupervisorCategory,
  UserProfile,
  UserRole,
} from '../types';

export interface AuthResult {
  user?: UserProfile;
  errorTitle?: string;
  errorMessage?: string;
  schemaMissing?: boolean;
}

export interface ServiceResult<T = void> {
  data?: T;
  error?: string;
  schemaMissing?: boolean;
}

interface DbUserRow {
  id: string;
  national_id: string;
  name: string;
  role: UserRole;
  role_title: string;
  assigned_complex: string | null;
  assigned_committee: string | null;
  complex_id: string | null;
  mosque_id: string | null;
  halqa_id: string | null;
  quran_committee_id: string | null;
  halqa_name: string | null;
  track: string | null;
  parent_national_id: string | null;
  children_names: string | null;
  attendance_status: AttendanceStatus | null;
  arrival_method: string | null;
  recitation_status: RecitationStatus | null;
  has_tested: boolean | null;
  exam_score: number | string | null;
  exam_questions: unknown;
  direct_token: string | null;
  is_online: boolean | null;
  last_seen_at: string | null;
  is_trial: boolean;
  is_active: boolean;
  last_login_at: string | null;
}

interface DbComplexRow {
  id: string;
  name: string;
  manager_id: string | null;
  created_at: string;
}

interface DbMosqueRow {
  id: string;
  complex_id: string;
  name: string;
  location: string;
  mosque_type: MosqueType;
  branch_name: string;
  created_at: string;
}

interface DbHalqaRow {
  id: string;
  complex_id: string;
  mosque_id: string;
  name: string;
  teacher_id: string | null;
  created_at: string;
}

interface DbCommitteeRow {
  id: string;
  complex_id: string;
  mosque_id: string | null;
  name: string;
  sheikh_names: string;
  lead_teacher_id: string | null;
  currently_reciting_student_id: string | null;
  status: CommitteeStatus;
  created_at: string;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

export function generateDirectToken(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'qd_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  }
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  }
  return (
    'qd_' +
    Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 16)
  );
}

function isSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    error.code === '42703' ||
    (error.message?.includes('column') ?? false) ||
    (error.message?.includes('relation') ?? false)
  );
}

function formatDbError(error: { code?: string; message?: string } | null, fallback: string): string {
  if (!error) return fallback;
  if (error.code === '23505') {
    return 'البيانات المدخلة (مثل رقم الهوية أو اسم المجمع) مسجلة مسبقًا.';
  }
  if (isSchemaError(error)) {
    return 'بنية جداول قاعدة البيانات غير محدثة. يرجى نسخ سكربت SQL Editor المحدث وتشغيله في Supabase.';
  }
  return error.message || fallback;
}

function isRowOnline(row: Pick<DbUserRow, 'is_online' | 'last_seen_at'>): boolean {
  if (!row.is_online) return false;
  if (!row.last_seen_at) return true;
  const diff = Date.now() - new Date(row.last_seen_at).getTime();
  return diff <= ONLINE_WINDOW_MS;
}

function roleRedirectMessage(role: UserRole): string {
  if (role === 'system_admin') {
    return 'تم التحقق من هويتك كمدير للنظام بنجاح. جاري نقلك للوحة التحكم.';
  }
  if (role === 'complex_manager') {
    return 'تم التحقق من هويتك كمدير مجمع بنجاح.';
  }
  if (role === 'supervisor' || role === 'edu_supervisor' || role === 'admin_supervisor') {
    return 'تم التحقق من هويتك كمشرف في قاعدة البيانات بنجاح.';
  }
  if (role === 'judge') {
    return 'تم التحقق من هويتك كرئيس لجنة تحكيم في قاعدة البيانات بنجاح.';
  }
  if (role === 'teacher') {
    return 'تم التحقق من هويتك كمعلم حلقة بنجاح.';
  }
  if (role === 'student') {
    return 'تم التحقق من هويتك كطالب بنجاح.';
  }
  if (role === 'parent') {
    return 'تم التحقق من هويتك كولي أمر بنجاح.';
  }
  return 'تم التحقق من هويتك في قاعدة البيانات بنجاح.';
}

function parseQuestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function parseNumericScore(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : null;
}

function mapDbUser(row: DbUserRow): UserProfile {
  return {
    id: row.id,
    nationalId: row.national_id.trim(),
    name: row.name,
    role: row.role,
    roleTitle: row.role_title || ROLE_TO_LABEL[row.role] || row.role,
    assignedComplex: row.assigned_complex ?? undefined,
    assignedCommittee: row.assigned_committee ?? undefined,
    complexId: row.complex_id ?? undefined,
    mosqueId: row.mosque_id ?? undefined,
    halqaId: row.halqa_id ?? undefined,
    quranCommitteeId: row.quran_committee_id ?? undefined,
    halqaName: row.halqa_name ?? undefined,
    track: row.track ?? undefined,
    parentNationalId: row.parent_national_id ?? undefined,
    childrenNames: row.children_names ?? undefined,
    attendanceStatus: row.attendance_status === 'حاضر' ? 'حاضر' : 'غائب',
    arrivalMethod: row.arrival_method || 'لم يحضر بعد',
    recitationStatus:
      row.recitation_status === 'قيد التسميع' || row.recitation_status === 'سمّع كاملاً'
        ? row.recitation_status
        : 'لم يبدأ',
    hasTested: Boolean(row.has_tested),
    examScore: parseNumericScore(row.exam_score),
    examQuestions: parseQuestions(row.exam_questions),
    directToken: row.direct_token ?? undefined,
    isOnline: isRowOnline(row),
    lastSeenAt: row.last_seen_at ?? undefined,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at ?? undefined,
    redirectMessage: roleRedirectMessage(row.role),
  };
}

export async function authenticateByNationalId(nationalId: string): Promise<AuthResult> {
  const cleanId = nationalId.trim();
  if (!/^\d{10}$/.test(cleanId)) {
    return {
      errorTitle: 'رقم الهوية غير مكتمل',
      errorMessage: 'يرجى إدخال رقم هوية صحيح مكون من 10 أرقام دون مسافات.',
    };
  }

  if (!supabase) {
    return {
      errorTitle: 'قاعدة البيانات غير مهيأة',
      errorMessage: 'يرجى التأكد من إعدادات الاتصال بـ Supabase.',
    };
  }

  const { data: existingRow, error: lookupError } = await supabase
    .from('platform_users')
    .select('*')
    .eq('national_id', cleanId)
    .maybeSingle<DbUserRow>();

  if (lookupError) {
    return {
      errorTitle: 'تعذر التحقق من الهوية',
      errorMessage: formatDbError(lookupError, 'حدث خطأ أثناء الاتصال بقاعدة البيانات.'),
      schemaMissing: isSchemaError(lookupError),
    };
  }

  if (!existingRow || existingRow.is_trial) {
    return {
      errorTitle: 'الهوية غير مسجلة في المنصة',
      errorMessage: `لم يُعثر على رقم الهوية ${cleanId} ضمن قوائم المستخدمين المسجلين. تواصل مع مدير النظام.`,
    };
  }

  if (!existingRow.is_active) {
    return {
      errorTitle: 'الحساب موقوف',
      errorMessage: 'تم إيقاف صلاحية الدخول لهذا الرقم من قِبل مدير النظام.',
    };
  }

  const nowIso = new Date().toISOString();
  const token = existingRow.direct_token || generateDirectToken();

  await supabase
    .from('platform_users')
    .update({
      last_login_at: nowIso,
      last_seen_at: nowIso,
      is_online: true,
      direct_token: token,
    })
    .eq('id', existingRow.id);

  return {
    user: mapDbUser({
      ...existingRow,
      last_login_at: nowIso,
      last_seen_at: nowIso,
      is_online: true,
      direct_token: token,
    }),
  };
}

export async function authenticateByDirectLink(
  nationalId: string,
  token: string
): Promise<AuthResult> {
  const cleanId = nationalId.trim();
  const cleanToken = token.trim();

  if (!/^\d{10}$/.test(cleanId) || !cleanToken || cleanToken.length < 4) {
    return {
      errorTitle: 'رابط الدخول المباشر غير صالح',
      errorMessage: 'يرجى التحقق من اكتمال رابط الدخول أو تسجيل الدخول برقم الهوية.',
    };
  }

  if (!supabase) {
    return {
      errorTitle: 'قاعدة البيانات غير مهيأة',
      errorMessage: 'يرجى التأكد من إعدادات الاتصال بـ Supabase.',
    };
  }

  const { data: row, error } = await supabase
    .from('platform_users')
    .select('*')
    .eq('national_id', cleanId)
    .eq('direct_token', cleanToken)
    .maybeSingle<DbUserRow>();

  if (error) {
    return {
      errorTitle: 'تعذر التحقق من الرابط المباشر',
      errorMessage: formatDbError(error, 'حدث خطأ أثناء الاتصال بقاعدة البيانات.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (!row || row.is_trial || !row.is_active) {
    return {
      errorTitle: 'رابط غير مفعل أو منتهي',
      errorMessage: 'لم يتم العثور على حساب نشط مطابق لرابط الدخول المباشر هذا.',
    };
  }

  const nowIso = new Date().toISOString();
  await supabase
    .from('platform_users')
    .update({
      last_login_at: nowIso,
      last_seen_at: nowIso,
      is_online: true,
    })
    .eq('id', row.id);

  return {
    user: mapDbUser({
      ...row,
      last_login_at: nowIso,
      last_seen_at: nowIso,
      is_online: true,
    }),
  };
}

export async function sendPresenceHeartbeat(userId: string): Promise<void> {
  if (!supabase || !userId) return;
  await supabase
    .from('platform_users')
    .update({ is_online: true, last_seen_at: new Date().toISOString() })
    .eq('id', userId);
}

export async function markUserOffline(userId: string): Promise<void> {
  if (!supabase || !userId) return;
  await supabase.from('platform_users').update({ is_online: false }).eq('id', userId);
}

export async function fetchLivePlatformStats(): Promise<ServiceResult<LivePlatformStats>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [usersRes, complexesRes] = await Promise.all([
    supabase
      .from('platform_users')
      .select('id, role, is_online, last_seen_at, is_active, is_trial')
      .eq('is_trial', false)
      .eq('is_active', true),
    supabase.from('complexes').select('id', { count: 'exact', head: true }),
  ]);

  if (usersRes.error) {
    return {
      error: formatDbError(usersRes.error, 'تعذر تحميل إحصائيات المستخدمين.'),
      schemaMissing: isSchemaError(usersRes.error),
    };
  }

  if (complexesRes.error && !isSchemaError(complexesRes.error)) {
    return { error: formatDbError(complexesRes.error, 'تعذر تحميل عدد المجمعات.') };
  }

  const rows = (usersRes.data || []) as Array<
    Pick<DbUserRow, 'id' | 'role' | 'is_online' | 'last_seen_at'>
  >;
  const supervisorRoles = new Set<UserRole>([
    'edu_supervisor',
    'admin_supervisor',
    'edu_coordinator',
    'admin_staff',
    'supervisor',
    'coordinator',
  ]);

  let studentsTotal = 0;
  let studentsOnline = 0;
  let teachersTotal = 0;
  let teachersOnline = 0;
  let supervisorsTotal = 0;
  let supervisorsOnline = 0;
  let managersTotal = 0;
  let managersOnline = 0;

  for (const r of rows) {
    const online = isRowOnline(r);
    if (r.role === 'student') {
      studentsTotal++;
      if (online) studentsOnline++;
    } else if (r.role === 'teacher') {
      teachersTotal++;
      if (online) teachersOnline++;
    } else if (supervisorRoles.has(r.role)) {
      supervisorsTotal++;
      if (online) supervisorsOnline++;
    } else if (r.role === 'complex_manager') {
      managersTotal++;
      if (online) managersOnline++;
    }
  }

  return {
    data: {
      studentsTotal,
      studentsOnline,
      teachersTotal,
      teachersOnline,
      supervisorsTotal,
      supervisorsOnline,
      managersTotal,
      managersOnline,
      complexesCount: complexesRes.count || 0,
    },
  };
}

export async function fetchComplexes(): Promise<ServiceResult<ComplexRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [complexesRes, mosquesRes, usersRes] = await Promise.all([
    supabase.from('complexes').select('*').order('created_at', { ascending: false }),
    supabase.from('mosques').select('id, complex_id'),
    supabase
      .from('platform_users')
      .select('id, name, national_id, role, complex_id')
      .eq('is_trial', false),
  ]);

  if (complexesRes.error) {
    return {
      error: formatDbError(complexesRes.error, 'تعذر تحميل المجمعات.'),
      schemaMissing: isSchemaError(complexesRes.error),
    };
  }

  const complexes = (complexesRes.data || []) as DbComplexRow[];
  const mosques = (mosquesRes.data || []) as Array<{ id: string; complex_id: string }>;
  const users = (usersRes.data || []) as Array<{
    id: string;
    name: string;
    national_id: string;
    role: UserRole;
    complex_id: string | null;
  }>;

  const userById = new Map(users.map((u) => [u.id, u]));
  const supervisorRoles = new Set<UserRole>([
    'edu_supervisor',
    'admin_supervisor',
    'edu_coordinator',
    'admin_staff',
  ]);

  const records: ComplexRecord[] = complexes.map((c) => {
    const mgr = c.manager_id ? userById.get(c.manager_id) : undefined;
    const cMosques = mosques.filter((m) => m.complex_id === c.id).length;
    const cUsers = users.filter((u) => u.complex_id === c.id);

    return {
      id: c.id,
      name: c.name,
      managerId: c.manager_id,
      managerName: mgr?.name,
      managerNationalId: mgr?.national_id?.trim(),
      mosquesCount: cMosques,
      supervisorsCount: cUsers.filter((u) => supervisorRoles.has(u.role)).length,
      teachersCount: cUsers.filter((u) => u.role === 'teacher').length,
      parentsCount: cUsers.filter((u) => u.role === 'parent').length,
      studentsCount: cUsers.filter((u) => u.role === 'student').length,
      createdAt: c.created_at,
    };
  });

  return { data: records };
}

export async function createComplex(
  name: string,
  managerId?: string | null
): Promise<ServiceResult<ComplexRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = name.trim();
  if (!cleanName) return { error: 'يرجى كتابة اسم المجمع.' };

  const { data, error } = await supabase
    .from('complexes')
    .insert({ name: cleanName, manager_id: managerId || null })
    .select('*')
    .single<DbComplexRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إنشاء المجمع.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (managerId) {
    await supabase
      .from('platform_users')
      .update({ complex_id: data.id, assigned_complex: cleanName })
      .eq('id', managerId);
  }

  return {
    data: {
      id: data.id,
      name: data.name,
      managerId: data.manager_id,
      mosquesCount: 0,
      supervisorsCount: 0,
      teachersCount: 0,
      parentsCount: 0,
      studentsCount: 0,
      createdAt: data.created_at,
    },
  };
}

export async function updateComplex(
  id: string,
  name: string,
  managerId?: string | null
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = name.trim();
  if (!cleanName) return { error: 'يرجى كتابة اسم المجمع.' };

  const { error } = await supabase
    .from('complexes')
    .update({ name: cleanName, manager_id: managerId || null })
    .eq('id', id);

  if (error) {
    return { error: formatDbError(error, 'تعذر تعديل بيانات المجمع.') };
  }

  if (managerId) {
    await supabase
      .from('platform_users')
      .update({ complex_id: id, assigned_complex: cleanName })
      .eq('id', managerId);
  }

  return {};
}

export async function deleteComplex(id: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { error } = await supabase.from('complexes').delete().eq('id', id);
  if (error) return { error: formatDbError(error, 'تعذر حذف المجمع.') };
  return {};
}

export async function fetchComplexMosques(complexId: string): Promise<ServiceResult<MosqueRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('mosques')
    .select('*')
    .eq('complex_id', complexId)
    .order('created_at', { ascending: true });

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحميل المساجد.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const rows = (data || []) as DbMosqueRow[];
  return {
    data: rows.map((m) => ({
      id: m.id,
      complexId: m.complex_id,
      name: m.name,
      location: m.location,
      mosqueType: m.mosque_type,
      branchName: m.branch_name || '—',
      createdAt: m.created_at,
    })),
  };
}

export async function createMosque(input: {
  complexId: string;
  name: string;
  location: string;
  mosqueType: MosqueType;
  branchName: string;
}): Promise<ServiceResult<MosqueRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const name = input.name.trim();
  const location = input.location.trim();
  if (!name || !location) return { error: 'يرجى كتابة اسم المسجد وموقعه.' };

  const { data, error } = await supabase
    .from('mosques')
    .insert({
      complex_id: input.complexId,
      name,
      location,
      mosque_type: input.mosqueType,
      branch_name: input.branchName.trim() || '—',
    })
    .select('*')
    .single<DbMosqueRow>();

  if (error || !data) {
    return { error: formatDbError(error, 'تعذر إضافة المسجد.') };
  }

  return {
    data: {
      id: data.id,
      complexId: data.complex_id,
      name: data.name,
      location: data.location,
      mosqueType: data.mosque_type,
      branchName: data.branch_name,
      createdAt: data.created_at,
    },
  };
}

export async function updateMosque(
  id: string,
  input: { name: string; location: string; mosqueType: MosqueType; branchName: string }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const name = input.name.trim();
  const location = input.location.trim();
  if (!name || !location) return { error: 'يرجى كتابة اسم المسجد وموقعه.' };

  const { error } = await supabase
    .from('mosques')
    .update({
      name,
      location,
      mosque_type: input.mosqueType,
      branch_name: input.branchName.trim() || '—',
    })
    .eq('id', id);

  if (error) return { error: formatDbError(error, 'تعذر تعديل بيانات المسجد.') };
  return {};
}

export async function deleteMosque(id: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { error } = await supabase.from('mosques').delete().eq('id', id);
  if (error) return { error: formatDbError(error, 'تعذر حذف المسجد.') };
  return {};
}

export async function fetchAllAccounts(): Promise<ServiceResult<UserProfile[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('platform_users')
    .select('*')
    .eq('is_trial', false)
    .order('created_at', { ascending: false });

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحميل الحسابات.'),
      schemaMissing: isSchemaError(error),
    };
  }

  return { data: ((data || []) as DbUserRow[]).map(mapDbUser) };
}

export async function fetchComplexUsers(complexId: string): Promise<ServiceResult<UserProfile[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('platform_users')
    .select('*')
    .eq('complex_id', complexId)
    .eq('is_trial', false)
    .order('created_at', { ascending: false });

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحميل أعضاء المجمع.'),
      schemaMissing: isSchemaError(error),
    };
  }

  return { data: ((data || []) as DbUserRow[]).map(mapDbUser) };
}

export interface UpsertAccountInput {
  name: string;
  nationalId: string;
  role: UserRole;
  roleTitle?: string;
  complexId?: string | null;
  mosqueId?: string | null;
  halqaId?: string | null;
  quranCommitteeId?: string | null;
  assignedComplex?: string | null;
  halqaName?: string | null;
  track?: string | null;
  parentNationalId?: string | null;
  childrenNames?: string | null;
  attendanceStatus?: AttendanceStatus;
  arrivalMethod?: string | null;
  recitationStatus?: RecitationStatus;
  hasTested?: boolean;
  examScore?: number | null;
  examQuestions?: string[];
  isActive?: boolean;
}

export async function createAccount(input: UpsertAccountInput): Promise<ServiceResult<UserProfile>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  const cleanId = input.nationalId.trim();

  if (!cleanName) return { error: 'يرجى كتابة الاسم الكامل.' };
  if (!/^\d{10}$/.test(cleanId)) {
    return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
  }

  const token = generateDirectToken();
  const roleTitle = input.roleTitle?.trim() || ROLE_TO_LABEL[input.role] || input.role;

  const { data, error } = await supabase
    .from('platform_users')
    .insert({
      name: cleanName,
      national_id: cleanId,
      role: input.role,
      role_title: roleTitle,
      complex_id: input.complexId || null,
      mosque_id: input.mosqueId || null,
      halqa_id: input.halqaId || null,
      quran_committee_id: input.quranCommitteeId || null,
      assigned_complex: input.assignedComplex?.trim() || null,
      halqa_name: input.halqaName?.trim() || null,
      track: input.track?.trim() || null,
      parent_national_id: input.parentNationalId?.trim() || null,
      children_names: input.childrenNames?.trim() || null,
      attendance_status: input.attendanceStatus || 'غائب',
      arrival_method: input.arrivalMethod?.trim() || 'لم يحضر بعد',
      recitation_status: input.recitationStatus || 'لم يبدأ',
      has_tested: input.hasTested ?? false,
      exam_score: input.examScore ?? null,
      exam_questions: input.examQuestions ?? [],
      direct_token: token,
      is_trial: false,
      is_active: input.isActive ?? true,
    })
    .select('*')
    .single<DbUserRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إنشاء الحساب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  return { data: mapDbUser(data) };
}

export async function updateAccount(
  id: string,
  input: Partial<UpsertAccountInput>
): Promise<ServiceResult<UserProfile>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const n = input.name.trim();
    if (!n) return { error: 'يرجى كتابة الاسم الكامل.' };
    patch.name = n;
  }
  if (input.nationalId !== undefined) {
    const nid = input.nationalId.trim();
    if (!/^\d{10}$/.test(nid)) {
      return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
    }
    patch.national_id = nid;
  }
  if (input.role !== undefined) {
    patch.role = input.role;
    patch.role_title = input.roleTitle?.trim() || ROLE_TO_LABEL[input.role] || input.role;
  }
  if (input.complexId !== undefined) patch.complex_id = input.complexId || null;
  if (input.mosqueId !== undefined) patch.mosque_id = input.mosqueId || null;
  if (input.halqaId !== undefined) patch.halqa_id = input.halqaId || null;
  if (input.quranCommitteeId !== undefined)
    patch.quran_committee_id = input.quranCommitteeId || null;
  if (input.assignedComplex !== undefined)
    patch.assigned_complex = input.assignedComplex?.trim() || null;
  if (input.halqaName !== undefined) patch.halqa_name = input.halqaName?.trim() || null;
  if (input.track !== undefined) patch.track = input.track?.trim() || null;
  if (input.parentNationalId !== undefined)
    patch.parent_national_id = input.parentNationalId?.trim() || null;
  if (input.childrenNames !== undefined) patch.children_names = input.childrenNames?.trim() || null;
  if (input.attendanceStatus !== undefined) patch.attendance_status = input.attendanceStatus;
  if (input.arrivalMethod !== undefined)
    patch.arrival_method = input.arrivalMethod?.trim() || 'لم يحضر بعد';
  if (input.recitationStatus !== undefined) patch.recitation_status = input.recitationStatus;
  if (input.hasTested !== undefined) patch.has_tested = input.hasTested;
  if (input.examScore !== undefined) patch.exam_score = input.examScore;
  if (input.examQuestions !== undefined) patch.exam_questions = input.examQuestions;
  if (input.isActive !== undefined) patch.is_active = input.isActive;

  const { data, error } = await supabase
    .from('platform_users')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single<DbUserRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر تعديل بيانات الحساب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  return { data: mapDbUser(data) };
}

export async function deleteAccount(id: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { error } = await supabase.from('platform_users').delete().eq('id', id);
  if (error) return { error: formatDbError(error, 'تعذر حذف الحساب.') };
  return {};
}

export async function ensureDirectTokensForUsers(
  users: UserProfile[]
): Promise<Map<string, string>> {
  const tokenMap = new Map<string, string>();
  if (!supabase) return tokenMap;

  for (const user of users) {
    if (user.directToken) {
      tokenMap.set(user.id, user.directToken);
    } else {
      const fresh = generateDirectToken();
      const { error } = await supabase
        .from('platform_users')
        .update({ direct_token: fresh })
        .eq('id', user.id);
      if (!error) {
        tokenMap.set(user.id, fresh);
      }
    }
  }
  return tokenMap;
}

export async function bulkImportMosques(
  complexId: string,
  items: Array<{ name: string; location: string; mosqueType?: MosqueType; branchName?: string }>
): Promise<ServiceResult<number>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const valid = items
    .filter((m) => m.name?.trim() && m.location?.trim())
    .map((m) => ({
      complex_id: complexId,
      name: m.name.trim(),
      location: m.location.trim(),
      mosque_type: (m.mosqueType === 'مسجد رئيسي'
        ? 'مسجد رئيسي'
        : 'تابع للمسجد الرئيسي') as MosqueType,
      branch_name: m.branchName?.trim() || '—',
    }));

  if (!valid.length) return { error: 'لم يتم العثور على سجلات مساجد صالحة في الملف.' };

  const { error } = await supabase.from('mosques').insert(valid);
  if (error) return { error: formatDbError(error, 'تعذر استيراد المساجد.') };
  return { data: valid.length };
}

export async function bulkImportComplexUsers(
  complexId: string,
  complexName: string,
  items: Array<{
    name: string;
    nationalId: string;
    role: UserRole;
    halqaName?: string;
    track?: string;
    parentNationalId?: string;
    childrenNames?: string;
  }>
): Promise<ServiceResult<number>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const validRows = items
    .filter((item) => item.name?.trim() && /^\d{10}$/.test((item.nationalId || '').trim()))
    .map((item) => ({
      name: item.name.trim(),
      national_id: item.nationalId.trim(),
      role: item.role,
      role_title: ROLE_TO_LABEL[item.role] || item.role,
      complex_id: complexId,
      assigned_complex: complexName,
      halqa_name: item.halqaName?.trim() || null,
      track: item.track?.trim() || null,
      parent_national_id: item.parentNationalId?.trim() || null,
      children_names: item.childrenNames?.trim() || null,
      direct_token: generateDirectToken(),
      is_trial: false,
      is_active: true,
    }));

  if (!validRows.length) {
    return { error: 'لم يتم العثور على حسابات صالحة (تأكد من الاسم ورقم الهوية من 10 أرقام).' };
  }

  const { error } = await supabase
    .from('platform_users')
    .upsert(validRows, { onConflict: 'national_id' });

  if (error) return { error: formatDbError(error, 'تعذر استيراد السجلات.') };
  return { data: validRows.length };
}

// ============================================================================
// Complex Manager Workspace Queries & Mutations (Real Supabase Data Only)
// ============================================================================

export interface ComplexWorkspaceSnapshot {
  complex: ComplexRecord | null;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
}

export async function resolveManagerComplex(user: UserProfile): Promise<ServiceResult<ComplexRecord | null>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  let row: DbComplexRow | null = null;

  if (user.complexId) {
    const { data, error } = await supabase
      .from('complexes')
      .select('*')
      .eq('id', user.complexId)
      .maybeSingle<DbComplexRow>();
    if (error) {
      return { error: formatDbError(error, 'تعذر تحديد المجمع.'), schemaMissing: isSchemaError(error) };
    }
    row = data || null;
  }

  if (!row) {
    const { data, error } = await supabase
      .from('complexes')
      .select('*')
      .eq('manager_id', user.id)
      .maybeSingle<DbComplexRow>();
    if (error) {
      return { error: formatDbError(error, 'تعذر تحديد المجمع.'), schemaMissing: isSchemaError(error) };
    }
    row = data || null;
  }

  if (!row && user.assignedComplex) {
    const { data } = await supabase
      .from('complexes')
      .select('*')
      .eq('name', user.assignedComplex)
      .maybeSingle<DbComplexRow>();
    row = data || null;
  }

  if (!row) return { data: null };

  return {
    data: {
      id: row.id,
      name: row.name,
      managerId: row.manager_id,
      managerName: user.name,
      managerNationalId: user.nationalId,
      mosquesCount: 0,
      supervisorsCount: 0,
      teachersCount: 0,
      parentsCount: 0,
      studentsCount: 0,
      createdAt: row.created_at,
    },
  };
}

export async function fetchComplexWorkspaceSnapshot(
  complexId: string
): Promise<ServiceResult<ComplexWorkspaceSnapshot>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [complexRes, mosquesRes, halaqatRes, committeesRes, usersRes] = await Promise.all([
    supabase.from('complexes').select('*').eq('id', complexId).maybeSingle<DbComplexRow>(),
    supabase.from('mosques').select('*').eq('complex_id', complexId).order('created_at', { ascending: true }),
    supabase.from('halaqat').select('*').eq('complex_id', complexId).order('created_at', { ascending: true }),
    supabase
      .from('quran_committees')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: true }),
    supabase
      .from('platform_users')
      .select('*')
      .eq('complex_id', complexId)
      .eq('is_trial', false)
      .order('created_at', { ascending: true }),
  ]);

  const firstSchemaErr =
    [complexRes.error, mosquesRes.error, halaqatRes.error, committeesRes.error, usersRes.error].find(
      (e) => isSchemaError(e)
    ) || null;

  if (firstSchemaErr) {
    return {
      error: formatDbError(firstSchemaErr, 'الجداول الجديدة غير مفعلة بعد.'),
      schemaMissing: true,
    };
  }

  const firstFatal = [complexRes.error, mosquesRes.error, halaqatRes.error, committeesRes.error, usersRes.error].find(
    Boolean
  );
  if (firstFatal) {
    return { error: formatDbError(firstFatal, 'تعذر تحميل بيانات المجمع.') };
  }

  const mosques = ((mosquesRes.data || []) as DbMosqueRow[]).map((m) => ({
    id: m.id,
    complexId: m.complex_id,
    name: m.name,
    location: m.location,
    mosqueType: m.mosque_type,
    branchName: m.branch_name || '—',
    createdAt: m.created_at,
  }));

  const halaqat = ((halaqatRes.data || []) as DbHalqaRow[]).map((h) => ({
    id: h.id,
    complexId: h.complex_id,
    mosqueId: h.mosque_id,
    name: h.name,
    teacherId: h.teacher_id,
    createdAt: h.created_at,
  }));

  const committees = ((committeesRes.data || []) as DbCommitteeRow[]).map((c) => ({
    id: c.id,
    complexId: c.complex_id,
    mosqueId: c.mosque_id,
    name: c.name,
    sheikhNames: c.sheikh_names || '',
    leadTeacherId: c.lead_teacher_id,
    currentlyRecitingStudentId: c.currently_reciting_student_id,
    status: c.status,
    createdAt: c.created_at,
  }));

  const users = ((usersRes.data || []) as DbUserRow[]).map(mapDbUser);
  const cRow = complexRes.data;

  return {
    data: {
      complex: cRow
        ? {
            id: cRow.id,
            name: cRow.name,
            managerId: cRow.manager_id,
            mosquesCount: mosques.length,
            supervisorsCount: users.filter((u) =>
              ['edu_supervisor', 'admin_supervisor', 'edu_coordinator', 'admin_staff'].includes(u.role)
            ).length,
            teachersCount: users.filter((u) => u.role === 'teacher').length,
            parentsCount: users.filter((u) => u.role === 'parent').length,
            studentsCount: users.filter((u) => u.role === 'student').length,
            createdAt: cRow.created_at,
          }
        : null,
      mosques,
      halaqat,
      committees,
      users,
    },
  };
}

export async function createHalqaWithMembers(input: {
  complexId: string;
  mosqueId: string;
  name: string;
  teacherId?: string | null;
  studentIds?: string[];
}): Promise<ServiceResult<HalqaRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const cleanName = input.name.trim();
  if (!cleanName || !input.mosqueId) {
    return { error: 'يرجى إدخال اسم الحلقة واختيار المسجد.' };
  }

  // Strictly enforce no duplicate halqa assignment across the entire system
  if (input.teacherId) {
    const { data: existingTeacherHalaqat } = await supabase
      .from('halaqat')
      .select('id, name')
      .eq('teacher_id', input.teacherId);
    if (existingTeacherHalaqat && existingTeacherHalaqat.length > 0) {
      return {
        error: `ممنوع: هذا المعلم مرفق بالفعل بحلقة أخرى («${existingTeacherHalaqat[0].name}»).`,
      };
    }

    const { data: teacherRow } = await supabase
      .from('platform_users')
      .select('halqa_id')
      .eq('id', input.teacherId)
      .maybeSingle<{ halqa_id: string | null }>();
    if (teacherRow?.halqa_id) {
      return { error: 'ممنوع: هذا المعلم مرتبط بالفعل بحلقة أساسية أخرى.' };
    }
  }

  const studentIds = input.studentIds || [];
  if (studentIds.length > 0) {
    const { data: assignedStudents } = await supabase
      .from('platform_users')
      .select('id, name, halqa_id')
      .in('id', studentIds)
      .not('halqa_id', 'is', null);

    if (assignedStudents && assignedStudents.length > 0) {
      return {
        error: `ممنوع: الطالب «${assignedStudents[0].name}» مسجل بالفعل في حلقة أخرى.`,
      };
    }
  }

  const { data: created, error } = await supabase
    .from('halaqat')
    .insert({
      complex_id: input.complexId,
      mosque_id: input.mosqueId,
      name: cleanName,
      teacher_id: input.teacherId || null,
    })
    .select('*')
    .single<DbHalqaRow>();

  if (error || !created) {
    return {
      error: formatDbError(error, 'تعذر إنشاء الحلقة.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const memberIds = [
    ...(input.teacherId ? [input.teacherId] : []),
    ...studentIds,
  ];
  if (memberIds.length > 0) {
    await supabase
      .from('platform_users')
      .update({
        halqa_id: created.id,
        mosque_id: input.mosqueId,
        halqa_name: cleanName,
      })
      .in('id', memberIds);
  }

  return {
    data: {
      id: created.id,
      complexId: created.complex_id,
      mosqueId: created.mosque_id,
      name: created.name,
      teacherId: created.teacher_id,
      createdAt: created.created_at,
    },
  };
}

export async function updateHalqaWithMembers(
  halqaId: string,
  input: {
    mosqueId: string;
    name: string;
    teacherId?: string | null;
    studentIds?: string[];
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const cleanName = input.name.trim();
  if (!cleanName || !input.mosqueId) {
    return { error: 'يرجى إدخال اسم الحلقة واختيار المسجد.' };
  }

  if (input.teacherId) {
    const { data: otherTeacherHalqa } = await supabase
      .from('halaqat')
      .select('id, name')
      .eq('teacher_id', input.teacherId)
      .neq('id', halqaId);

    if (otherTeacherHalqa && otherTeacherHalqa.length > 0) {
      return {
        error: `ممنوع: المعلم المختار مرفق بالفعل بحلقة «${otherTeacherHalqa[0].name}».`,
      };
    }
  }

  const studentIds = input.studentIds || [];
  if (studentIds.length > 0) {
    const { data: otherStudents } = await supabase
      .from('platform_users')
      .select('id, name, halqa_id')
      .in('id', studentIds)
      .not('halqa_id', 'is', null)
      .neq('halqa_id', halqaId);

    if (otherStudents && otherStudents.length > 0) {
      return {
        error: `ممنوع: الطالب «${otherStudents[0].name}» مرفق بالفعل بحلقة أخرى.`,
      };
    }
  }

  const { error } = await supabase
    .from('halaqat')
    .update({
      mosque_id: input.mosqueId,
      name: cleanName,
      teacher_id: input.teacherId || null,
    })
    .eq('id', halqaId);

  if (error) {
    return { error: formatDbError(error, 'تعذر تعديل الحلقة.') };
  }

  // Clear previous assignments pointing to this halqa, then apply current members
  await supabase
    .from('platform_users')
    .update({ halqa_id: null, halqa_name: null })
    .eq('halqa_id', halqaId);

  const memberIds = [
    ...(input.teacherId ? [input.teacherId] : []),
    ...studentIds,
  ];
  if (memberIds.length > 0) {
    await supabase
      .from('platform_users')
      .update({
        halqa_id: halqaId,
        mosque_id: input.mosqueId,
        halqa_name: cleanName,
      })
      .in('id', memberIds);
  }

  return {};
}

export async function deleteHalqaWithDisposition(
  halqaId: string,
  disposition: HalqaDeleteDisposition
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [{ data: halqa }, { data: linkedUsers }] = await Promise.all([
    supabase.from('halaqat').select('id, teacher_id').eq('id', halqaId).maybeSingle<{ id: string; teacher_id: string | null }>(),
    supabase.from('platform_users').select('id, role').eq('halqa_id', halqaId),
  ]);

  const members = (linkedUsers || []) as Array<{ id: string; role: UserRole }>;
  const studentIds = members.filter((u) => u.role === 'student').map((u) => u.id);
  const teacherIds = new Set(members.filter((u) => u.role === 'teacher').map((u) => u.id));
  if (halqa?.teacher_id) teacherIds.add(halqa.teacher_id);
  const teacherIdList = Array.from(teacherIds);

  if (disposition === 'students' || disposition === 'all') {
    if (studentIds.length > 0) {
      await supabase.from('platform_users').delete().in('id', studentIds);
    }
  } else if (studentIds.length > 0) {
    await supabase
      .from('platform_users')
      .update({ halqa_id: null, halqa_name: null })
      .in('id', studentIds);
  }

  if (disposition === 'teacher' || disposition === 'all') {
    if (teacherIdList.length > 0) {
      await supabase.from('platform_users').delete().in('id', teacherIdList);
    }
  } else if (teacherIdList.length > 0) {
    await supabase
      .from('platform_users')
      .update({ halqa_id: null, halqa_name: null })
      .in('id', teacherIdList);
  }

  const { error } = await supabase.from('halaqat').delete().eq('id', halqaId);
  if (error) return { error: formatDbError(error, 'تعذر حذف الحلقة.') };
  return {};
}

export async function createQuranCommittee(input: {
  complexId: string;
  mosqueId?: string | null;
  name: string;
  sheikhNames: string;
  leadTeacherId?: string | null;
  status?: CommitteeStatus;
}): Promise<ServiceResult<QuranCommitteeRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى إدخال اسم اللجنة.' };

  const { data, error } = await supabase
    .from('quran_committees')
    .insert({
      complex_id: input.complexId,
      mosque_id: input.mosqueId || null,
      name: cleanName,
      sheikh_names: input.sheikhNames.trim(),
      lead_teacher_id: input.leadTeacherId || null,
      status: input.status || 'نشطة',
    })
    .select('*')
    .single<DbCommitteeRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إنشاء لجنة اليوم القرآني.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (input.leadTeacherId) {
    await supabase
      .from('platform_users')
      .update({ quran_committee_id: data.id, assigned_committee: cleanName })
      .eq('id', input.leadTeacherId);
  }

  return {
    data: {
      id: data.id,
      complexId: data.complex_id,
      mosqueId: data.mosque_id,
      name: data.name,
      sheikhNames: data.sheikh_names,
      leadTeacherId: data.lead_teacher_id,
      currentlyRecitingStudentId: data.currently_reciting_student_id,
      status: data.status,
      createdAt: data.created_at,
    },
  };
}

export async function transferOrUpdateStudent(
  studentId: string,
  input: {
    name: string;
    halqaId?: string | null;
    mosqueId?: string | null;
    halqaName?: string | null;
    quranCommitteeId?: string | null;
    assignedCommittee?: string | null;
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى إدخال اسم الطالب.' };

  const { error } = await supabase
    .from('platform_users')
    .update({
      name: cleanName,
      halqa_id: input.halqaId || null,
      mosque_id: input.mosqueId || null,
      halqa_name: input.halqaName || null,
      quran_committee_id: input.quranCommitteeId || null,
      assigned_committee: input.assignedCommittee || null,
    })
    .eq('id', studentId);

  if (error) return { error: formatDbError(error, 'تعذر حفظ تعديل ونقل الطالب.') };
  return {};
}

export function categoryToRole(cat: string): UserRole {
  const key = cat.trim() as SupervisorCategory;
  return SUPERVISOR_CATEGORY_TO_ROLE[key] || 'edu_supervisor';
}

export function roleToSupervisorCategory(role: UserRole): SupervisorCategory | null {
  if (role === 'edu_supervisor') return 'مشرف تعليمي';
  if (role === 'admin_supervisor') return 'مشرف إداري';
  if (role === 'edu_coordinator') return 'منسق تعليمي';
  if (role === 'admin_staff') return 'إداري';
  return null;
}

export function buildDirectLoginUrl(nationalId: string, token: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quranday.app';
  return `${origin}/?id=${encodeURIComponent(nationalId)}&token=${encodeURIComponent(token)}`;
}
