import {
  FOUR_IMAMS_COMMITTEE_NAMES,
  SAHABA_HALQA_NAMES,
  parseJuzCount,
  pickNextImamCommitteeName,
} from '../data/sahabaNames';
import { supabase } from '../lib/supabase';
import { autoParentName } from '../lib/parentStudents';
import {
  adminLoginInsertPayload,
  adminLoginRepairPatch,
  adminQuickLoginBlocked,
  isAdminStaffRole,
  resolveAdminLocalScope,
  userIsAdminStaff,
  type LocalScopeOption,
} from '../lib/adminQuickLogin';
import {
  motherPeopleViews,
  MOTHER_SYNC_STORAGE_KEY,
  type MotherSyncState,
} from '../lib/motherSync';
import {
  buildPhoneLookupKey,
  buildTelHref,
  buildWhatsAppHref,
  isCanonicalE164Phone,
  isValidInternationalPhone,
  normalizeInternationalPhone,
  phonesMatch,
  toLatinDigits,
} from '../utils/phoneUtils';
import {
  extractMosqueAndHalqaParts,
  JsonImportReport,
  JsonImportScope,
  JsonIssueItem,
  normalizeArabicLookup,
  normalizeJsonDigits,
  parseSupervisorCategoryStrict,
} from '../utils/jsonHelpers';
import {
  countPeopleInRole,
  getPersonRoles,
  getUserMosqueIds,
  isComplexWideRole,
  isMultiMosqueRole,
  normalizeMosqueIds,
  normalizeRoleAssignments,
  peopleInRole,
} from '../utils/mosqueHelpers';
import {
  AdminIncidentRecord,
  AttendanceStatus,
  BusStatus,
  CommitteeLiveSession,
  CommitteeStatus,
  CommitteeSupervisorDecision,
  ComplexRecord,
  CriterionMode,
  DistributionStatus,
  EvaluationCriterionRecord,
  EvaluatorScoreEntry,
  HalqaDeleteDisposition,
  HalqaRecord,
  IncidentType,
  LivePlatformStats,
  MosqueRecord,
  MosqueType,
  isPlatformManagerRole,
  normalizeComplexManagerRole,
  normalizeLegacyAdminRole,
  normalizePlatformManagerRole,
  PHONE_LOGIN_ELIGIBLE_ROLES,
  QuestionEvaluation,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayArchiveSummary,
  QuranDayScheduleRecord,
  RecitationStatus,
  ROLE_TO_LABEL,
  SpreadsheetShareLinkRecord,
  StudentRecitationSession,
  StudentRecitationTelemetry,
  StudentTransferRecord,
  StudentTransferStatus,
  StudentTripStatus,
  SUPERVISOR_CATEGORY_TO_ROLE,
  SupervisorCategory,
  SupervisorTaskRecord,
  TaskFailureRecord,
  TaskStatus,
  TaskType,
  TransportAssignmentType,
  TransportBusRecord,
  TripDirection,
  UserProfile,
  UserRole,
  UserRoleAssignment,
} from '../types';
import {
  getAccountMissingFields,
  getManageableRolesForViewer,
  getRoleHierarchyRank,
  isAccountDataIncomplete,
  isMosqueScopedViewerRole,
  isPlaceholderNationalId,
} from '../utils/spreadsheetHelpers';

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

export function normalizeArabicDigits(raw: string | undefined | null): string {
  return toLatinDigits(raw);
}

export function normalizePhoneInput(raw: string | undefined | null, defaultCountryIso = 'SA'): string {
  return normalizeInternationalPhone(raw, defaultCountryIso);
}

export function normalizePhoneLookupKey(raw: string | undefined | null): string {
  return buildPhoneLookupKey(raw);
}

export function formatLocalPhoneDisplay(raw: string | undefined | null): string {
  return normalizeInternationalPhone(raw, 'SA');
}

export function isValidPhoneInput(raw: string | undefined | null): boolean {
  return isValidInternationalPhone(raw);
}

export function buildWhatsAppLink(phone: string | undefined | null): string {
  return buildWhatsAppHref(phone);
}

export function buildTelLink(phone: string | undefined | null): string {
  return buildTelHref(phone);
}

export { phonesMatch };

const backfilledUserPhoneIds = new Set<string>();
const backfilledBusPhoneIds = new Set<string>();
const backfilledIncidentPhoneIds = new Set<string>();

function scheduleLegacyPhoneBackfill(opts: {
  users?: DbUserRow[];
  buses?: DbBusRow[];
  incidents?: DbIncidentRow[];
}): void {
  const client = supabase;
  if (!client) return;

  const userPatches: Array<{ id: string; patch: Record<string, string> }> = [];
  for (const row of opts.users || []) {
    if (!row?.id || backfilledUserPhoneIds.has(row.id)) continue;
    backfilledUserPhoneIds.add(row.id);

    const patch: Record<string, string> = {};
    if (row.phone && row.phone.trim() && !isCanonicalE164Phone(row.phone)) {
      const norm = normalizePhoneInput(row.phone);
      if (norm && norm !== row.phone.trim()) patch.phone = norm;
    } else if (
      row.role === 'parent' &&
      (!row.phone || !row.phone.trim()) &&
      /^0?5\d{8}$/.test(normalizeArabicDigits(row.national_id))
    ) {
      const norm = normalizePhoneInput(row.national_id);
      if (norm) patch.phone = norm;
    }

    if (row.parent_phone && row.parent_phone.trim() && !isCanonicalE164Phone(row.parent_phone)) {
      const norm = normalizePhoneInput(row.parent_phone);
      if (norm && norm !== row.parent_phone.trim()) patch.parent_phone = norm;
    }

    if (
      row.companion_phone &&
      row.companion_phone.trim() &&
      !isCanonicalE164Phone(row.companion_phone)
    ) {
      const norm = normalizePhoneInput(row.companion_phone);
      if (norm && norm !== row.companion_phone.trim()) patch.companion_phone = norm;
    }

    if (Object.keys(patch).length > 0) {
      userPatches.push({ id: row.id, patch });
    }
  }

  const busPatches: Array<{ id: string; driver_phone: string }> = [];
  for (const bus of opts.buses || []) {
    if (!bus?.id || backfilledBusPhoneIds.has(bus.id)) continue;
    backfilledBusPhoneIds.add(bus.id);
    if (bus.driver_phone && bus.driver_phone.trim() && !isCanonicalE164Phone(bus.driver_phone)) {
      const norm = normalizePhoneInput(bus.driver_phone);
      if (norm && norm !== bus.driver_phone.trim()) {
        busPatches.push({ id: bus.id, driver_phone: norm });
      }
    }
  }

  const incidentPatches: Array<{ id: string; contact_phone: string }> = [];
  for (const inc of opts.incidents || []) {
    if (!inc?.id || backfilledIncidentPhoneIds.has(inc.id)) continue;
    backfilledIncidentPhoneIds.add(inc.id);
    if (
      inc.contact_phone &&
      inc.contact_phone.trim() &&
      !isCanonicalE164Phone(inc.contact_phone)
    ) {
      const norm = normalizePhoneInput(inc.contact_phone);
      if (norm && norm !== inc.contact_phone.trim()) {
        incidentPatches.push({ id: inc.id, contact_phone: norm });
      }
    }
  }

  if (userPatches.length === 0 && busPatches.length === 0 && incidentPatches.length === 0) {
    return;
  }

  void (async () => {
    for (const item of userPatches.slice(0, 40)) {
      await client.from('platform_users').update(item.patch).eq('id', item.id);
    }
    for (const item of busPatches.slice(0, 20)) {
      await client
        .from('transport_buses')
        .update({ driver_phone: item.driver_phone })
        .eq('id', item.id);
    }
    for (const item of incidentPatches.slice(0, 20)) {
      await client
        .from('admin_incidents')
        .update({ contact_phone: item.contact_phone })
        .eq('id', item.id);
    }
  })();
}

interface DbUserRow {
  id: string;
  national_id: string;
  name: string;
  age?: number | null;
  phone?: string | null;
  parent_phone?: string | null;
  role: UserRole;
  role_title: string;
  assigned_complex: string | null;
  assigned_committee: string | null;
  complex_id: string | null;
  mosque_id: string | null;
  mosque_ids?: unknown;
  halqa_id: string | null;
  quran_committee_id: string | null;
  halqa_name: string | null;
  track: string | null;
  plan_mode?: 'juz' | 'pages' | null;
  plan_approval_status?: 'pending' | 'approved' | 'rejected' | 'excluded' | null;
  plan_rejection_note?: string | null;
  plan_start_surah?: number | null;
  plan_start_ayah?: number | null;
  plan_end_surah?: number | null;
  plan_end_ayah?: number | null;
  plan_start_page?: number | null;
  plan_end_page?: number | null;
  plan_pages_count?: number | null;
  recitation_stop_surah?: number | null;
  recitation_stop_ayah?: number | null;
  recitation_stop_page?: number | null;
  active_reciting_student_id?: string | null;
  active_reciting_surah?: string | null;
  active_reciting_page?: number | null;
  recitation_telemetry?: unknown;
  recitation_started_at?: string | null;
  recitation_ended_at?: string | null;
  recitation_duration_seconds?: number | null;
  exam_started_at?: string | null;
  exam_ended_at?: string | null;
  exam_duration_seconds?: number | null;
  failed_parts?: unknown;
  committee_transfer_status?: 'idle' | 'transferring' | 'arrived' | 'returning' | null;
  parent_national_id: string | null;
  children_names: string | null;
  trip_approved?: boolean | null;
  transport_assignment?: TransportAssignmentType | null;
  companion_user_id?: string | null;
  companion_name?: string | null;
  companion_phone?: string | null;
  trip_status?: StudentTripStatus | null;
  delivery_verified_at?: string | null;
  returned_at?: string | null;
  returned_with?: string | null;
  return_recorded_by?: string | null;
  temporary_halqa_name?: string | null;
  temporary_teacher_id?: string | null;
  late_delivered?: boolean | null;
  attendance_status: AttendanceStatus | null;
  arrival_method: string | null;
  recitation_status: RecitationStatus | null;
  has_tested: boolean | null;
  exam_score: number | string | null;
  outside_exam_score?: number | string | null;
  exam_questions: unknown;
  exam_mistakes?: unknown;
  exam_evaluations?: unknown;
  exam_overall_note?: string | null;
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
  latitude?: number | null;
  longitude?: number | null;
  address?: string | null;
  attendance_finalized?: boolean | null;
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
  member_ids?: unknown;
  branch_mosque_ids?: unknown;
  lead_teacher_id: string | null;
  currently_reciting_student_id: string | null;
  current_asker_name?: string | null;
  current_question?: string | null;
  current_live_notes?: string | null;
  last_activity_at?: string | null;
  supervisor_decision?: CommitteeSupervisorDecision | null;
  avg_exam_seconds?: number | null;
  tested_count?: number | null;
  live_session?: unknown;
  status: CommitteeStatus;
  created_at: string;
}

interface DbCriterionRow {
  id: string;
  complex_id: string;
  name: string;
  mode: CriterionMode;
  max_value: number;
  sort_order: number | null;
  created_at: string;
}

interface DbTransferRow {
  id: string;
  complex_id: string;
  student_id: string;
  from_halqa_id: string | null;
  to_halqa_id: string | null;
  teacher_id: string | null;
  admin_staff_id: string | null;
  task_id: string | null;
  status: StudentTransferStatus;
  requested_at: string;
  completed_at: string | null;
}

interface DbScheduleRow {
  id: string;
  complex_id: string;
  host_mosque_id?: string | null;
  passing_percentage?: number | null;
  distribution_confirmed?: boolean | null;
  distribution_status?: DistributionStatus | null;
  starts_at: string;
  ends_at: string;
  updated_at: string;
}

interface DbBusRow {
  id: string;
  complex_id: string;
  mosque_id: string | null;
  name: string;
  driver_name: string;
  driver_national_id?: string | null;
  driver_phone?: string | null;
  trip_direction?: TripDirection | null;
  is_accompanied?: boolean | null;
  boarding_stage?: 'idle' | 'boarding' | 'ready' | null;
  driver_token?: string | null;
  driver_link_expires_at?: string | null;
  status: BusStatus;
  passenger_ids: unknown;
  status_updated_at?: string | null;
  filling_started_at?: string | null;
  departed_at?: string | null;
  created_at: string;
}

interface DbTaskRow {
  id: string;
  complex_id: string;
  title: string;
  description: string | null;
  task_type?: TaskType | null;
  target_halqa_name?: string | null;
  target_student_id?: string | null;
  assigned_to_id: string | null;
  status: TaskStatus;
  created_by_id: string | null;
  claimed_at: string | null;
  completed_at: string | null;
  duration_minutes?: number | null;
  due_at?: string | null;
  failed_attempts?: unknown;
  created_at: string;
}

interface DbIncidentRow {
  id: string;
  complex_id: string;
  type: IncidentType;
  severity_label: string | null;
  title: string;
  sub_label: string | null;
  description: string | null;
  contact_name: string | null;
  contact_phone: string | null;
  source_key: string | null;
  solved: boolean;
  assigned_admin_id: string | null;
  resolution_note: string | null;
  solved_at: string | null;
  created_at: string;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function generateSecureHex(byteLength: number): string {
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('Secure cryptographic randomness (Web Crypto API) is unavailable in this environment.');
  }
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function generateDirectToken(): string {
  return 'qd_' + generateSecureHex(16);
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

function isRowOnline(row: Pick<DbUserRow, 'is_online' | 'last_seen_at'>, nowMs = Date.now()): boolean {
  if (!row.is_online) return false;
  if (!row.last_seen_at) return true;
  const diff = nowMs - new Date(row.last_seen_at).getTime();
  return diff <= ONLINE_WINDOW_MS;
}

export function isUserOnlineAt(
  user: Pick<UserProfile, 'isOnline' | 'lastSeenAt'>,
  nowMs = Date.now()
): boolean {
  if (!user.isOnline) return false;
  if (!user.lastSeenAt) return true;
  const diff = nowMs - new Date(user.lastSeenAt).getTime();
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
  if (role === 'teacher') {
    return 'تم التحقق من هويتك كمعلم حلقة بنجاح.';
  }
  if (role === 'student') {
    return 'تم التحقق من هويتك كطالب بنجاح.';
  }
  if (role === 'parent') {
    return 'تم التحقق من هويتك كولي أمر بنجاح.';
  }
  if (role === 'display') {
    return 'تم التحقق من شاشة العارض بنجاح.';
  }
  return 'تم التحقق من هويتك في قاعدة البيانات بنجاح.';
}

function parseQuestions(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function parseNumericScore(raw: number | string | null | undefined): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(num) ? num : null;
}

function parseRecitationTelemetry(raw: unknown): StudentRecitationTelemetry | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.updatedAt !== 'string' || !obj.updatedAt.trim()) return null;
  const updatedMs = new Date(obj.updatedAt).getTime();
  if (!Number.isFinite(updatedMs)) return null;
  const visitedForwardPages = Array.isArray(obj.visitedForwardPages)
    ? Array.from(
        new Set(
          obj.visitedForwardPages
            .map((p) => Number(p))
            .filter((p) => Number.isFinite(p) && p >= 1 && p <= 604)
        )
      ).sort((a, b) => a - b)
    : [];
  const sessions: StudentRecitationSession[] = Array.isArray(obj.sessions)
    ? obj.sessions
        .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === 'object')
        .map((s, idx) => ({
          id: typeof s.id === 'string' ? s.id : `sess-${idx}`,
          teacherId: typeof s.teacherId === 'string' ? s.teacherId : '',
          startedAt: typeof s.startedAt === 'string' ? s.startedAt : new Date().toISOString(),
          endedAt: typeof s.endedAt === 'string' ? s.endedAt : null,
          durationSeconds: Math.max(0, Number(s.durationSeconds) || 0),
          pagesCount: Math.max(0, Number(s.pagesCount) || 0),
          startPage: Math.max(1, Number(s.startPage) || 1),
          maxPage: Math.max(1, Number(s.maxPage) || 1),
        }))
    : [];

  return {
    furthestPage:
      typeof obj.furthestPage === 'number' && Number.isFinite(obj.furthestPage)
        ? obj.furthestPage
        : null,
    visitedForwardPages,
    totalPagesRecited: Math.max(
      visitedForwardPages.length,
      Number(obj.totalPagesRecited) || 0
    ),
    totalDurationSeconds: Math.max(0, Number(obj.totalDurationSeconds) || 0),
    activeSessionStartedAt:
      typeof obj.activeSessionStartedAt === 'string' ? obj.activeSessionStartedAt : null,
    activeSessionStartPage:
      typeof obj.activeSessionStartPage === 'number' && Number.isFinite(obj.activeSessionStartPage)
        ? obj.activeSessionStartPage
        : null,
    lastSessionDurationSeconds:
      typeof obj.lastSessionDurationSeconds === 'number' &&
      Number.isFinite(obj.lastSessionDurationSeconds)
        ? Math.max(0, obj.lastSessionDurationSeconds)
        : null,
    lastSessionPagesCount:
      typeof obj.lastSessionPagesCount === 'number' &&
      Number.isFinite(obj.lastSessionPagesCount)
        ? Math.max(0, obj.lastSessionPagesCount)
        : null,
    lastSessionEndedAt:
      typeof obj.lastSessionEndedAt === 'string' ? obj.lastSessionEndedAt : null,
    avgMinutesPerPage:
      typeof obj.avgMinutesPerPage === 'number' && Number.isFinite(obj.avgMinutesPerPage)
        ? Number(obj.avgMinutesPerPage.toFixed(2))
        : null,
    sessions,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  };
}

function parseEvaluatorEntries(raw: unknown): EvaluatorScoreEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      criterionId: typeof item.criterionId === 'string' ? item.criterionId : undefined,
      criterionName: typeof item.criterionName === 'string' ? item.criterionName : 'معيار تقييم',
      mode: item.mode === 'stars' ? ('stars' as CriterionMode) : ('numbers' as CriterionMode),
      score: typeof item.score === 'number' ? item.score : Number(item.score) || 0,
      maxValue: typeof item.maxValue === 'number' ? item.maxValue : Number(item.maxValue) || 10,
    }));
}

function parseExamEvaluations(raw: unknown): QuestionEvaluation[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      questionLabel:
        typeof item.questionLabel === 'string' && item.questionLabel.trim()
          ? item.questionLabel
          : typeof item.questionText === 'string' && item.questionText.trim()
          ? item.questionText
          : `السؤال ${idx + 1}`,
      ayahPreview:
        typeof item.ayahPreview === 'string' && item.ayahPreview.trim()
          ? item.ayahPreview
          : undefined,
      evaluator1Id: typeof item.evaluator1Id === 'string' ? item.evaluator1Id : undefined,
      evaluator1Name:
        typeof item.evaluator1Name === 'string' ? item.evaluator1Name : undefined,
      evaluator1MosqueId:
        typeof item.evaluator1MosqueId === 'string' ? item.evaluator1MosqueId : undefined,
      evaluator1Scores: parseEvaluatorEntries(item.evaluator1Scores),
      evaluator2Id: typeof item.evaluator2Id === 'string' ? item.evaluator2Id : undefined,
      evaluator2Name:
        typeof item.evaluator2Name === 'string' ? item.evaluator2Name : undefined,
      evaluator2MosqueId:
        typeof item.evaluator2MosqueId === 'string' ? item.evaluator2MosqueId : undefined,
      evaluator2Scores: parseEvaluatorEntries(item.evaluator2Scores),
      note:
        typeof item.note === 'string'
          ? item.note
          : typeof item.evaluator1Note === 'string'
          ? item.evaluator1Note
          : undefined,
    }));
}

function mapDbCriterion(c: DbCriterionRow): EvaluationCriterionRecord {
  return {
    id: c.id,
    complexId: c.complex_id,
    name: c.name,
    mode: c.mode === 'stars' ? 'stars' : 'numbers',
    maxValue: Number(c.max_value) || 5,
    sortOrder: Number(c.sort_order) || 0,
    createdAt: c.created_at,
  };
}

function mapDbTransfer(t: DbTransferRow): StudentTransferRecord {
  return {
    id: t.id,
    complexId: t.complex_id,
    studentId: t.student_id,
    fromHalqaId: t.from_halqa_id,
    toHalqaId: t.to_halqa_id,
    teacherId: t.teacher_id,
    adminStaffId: t.admin_staff_id,
    taskId: t.task_id,
    status: t.status === 'completed' ? 'completed' : 'transferring',
    requestedAt: t.requested_at,
    completedAt: t.completed_at,
  };
}

function mapDbUser(row: DbUserRow): UserProfile {
  // Judges are teachers/supervisors (committee duty, not a role): a
  // legacy judge row displays as teacher unless its assignments carry a
  // supervisor role, which the assignment normalization then surfaces.
  const legacyJudge = (row.role as string) === 'judge';
  // «إداري» only: a stored legacy mosque-admin row displays, filters and
  // logs in as admin_staff (same interface/permissions); the stored
  // value is not rewritten here.
  // مدير منصة variants (platform_admin / «مدير النظام» / «مدير منصة»)
  // and مدير مجمع variants normalize to the canonical Yawm roles, so
  // old + synced-from-القاعدة الأساسية managers display, filter and
  // sign in as platform/complex managers. Stored values are not
  // rewritten here (link generation repairs them, see below).
  const normalizedRole = normalizeComplexManagerRole(
    normalizePlatformManagerRole(normalizeLegacyAdminRole(row.role), row.role_title),
  );
  const legacyMosqueAdmin = normalizeLegacyAdminRole(row.role) !== row.role;
  const platformManager = normalizedRole === 'system_admin';
  const rawPhone = row.phone?.trim()
    ? row.phone
    : row.role === 'parent' && /^0?5\d{8}$/.test(normalizeArabicDigits(row.national_id))
      ? row.national_id
      : '';
  return {
    id: row.id,
    nationalId: row.national_id.trim(),
    name: row.name,
    age: typeof row.age === 'number' && Number.isFinite(row.age) ? row.age : null,
    phone: rawPhone ? normalizePhoneInput(rawPhone) : '',
    parentPhone: row.parent_phone?.trim() ? normalizePhoneInput(row.parent_phone) : '',
    role: legacyJudge ? 'teacher' : normalizedRole,
    roleTitle: legacyJudge
      ? ROLE_TO_LABEL.teacher
      : platformManager
        ? ROLE_TO_LABEL.system_admin
        : legacyMosqueAdmin || row.role_title === 'إداري مسجد'
          ? ROLE_TO_LABEL.admin_staff
          : row.role_title || ROLE_TO_LABEL[normalizedRole] || normalizedRole,
    assignedComplex: row.assigned_complex ?? undefined,
    assignedCommittee: row.assigned_committee ?? undefined,
    complexId: row.complex_id ?? undefined,
    ...(() => {
      const ids = normalizeMosqueIds(row.mosque_id, parseStringArray(row.mosque_ids));
      return {
        mosqueId: ids[0] ?? undefined,
        mosqueIds: ids.length > 0 ? ids : undefined,
      };
    })(),
    halqaId: row.halqa_id ?? undefined,
    quranCommitteeId: row.quran_committee_id ?? undefined,
    halqaName: row.halqa_name ?? undefined,
    track: row.track ?? undefined,
    planMode: row.plan_mode === 'pages' ? 'pages' : 'juz',
    planApprovalStatus:
      row.plan_approval_status === 'pending' ||
      row.plan_approval_status === 'rejected' ||
      row.plan_approval_status === 'excluded'
        ? row.plan_approval_status
        : 'approved',
    planRejectionNote: row.plan_rejection_note ?? '',
    planStartSurah: typeof row.plan_start_surah === 'number' ? row.plan_start_surah : null,
    planStartAyah: typeof row.plan_start_ayah === 'number' ? row.plan_start_ayah : null,
    planEndSurah: typeof row.plan_end_surah === 'number' ? row.plan_end_surah : null,
    planEndAyah: typeof row.plan_end_ayah === 'number' ? row.plan_end_ayah : null,
    planStartPage: typeof row.plan_start_page === 'number' ? row.plan_start_page : null,
    planEndPage: typeof row.plan_end_page === 'number' ? row.plan_end_page : null,
    planPagesCount: typeof row.plan_pages_count === 'number' ? row.plan_pages_count : null,
    recitationStopSurah:
      typeof row.recitation_stop_surah === 'number' ? row.recitation_stop_surah : null,
    recitationStopAyah:
      typeof row.recitation_stop_ayah === 'number' ? row.recitation_stop_ayah : null,
    recitationStopPage:
      typeof row.recitation_stop_page === 'number' ? row.recitation_stop_page : null,
    activeRecitingStudentId: row.active_reciting_student_id ?? null,
    activeRecitingSurah: row.active_reciting_surah ?? '',
    activeRecitingPage:
      typeof row.active_reciting_page === 'number' ? row.active_reciting_page : null,
    recitationTelemetry: parseRecitationTelemetry(row.recitation_telemetry),
    recitationStartedAt: row.recitation_started_at ?? null,
    recitationEndedAt: row.recitation_ended_at ?? null,
    recitationDurationSeconds:
      typeof row.recitation_duration_seconds === 'number' &&
      Number.isFinite(row.recitation_duration_seconds)
        ? Math.max(0, Math.round(row.recitation_duration_seconds))
        : null,
    examStartedAt: row.exam_started_at ?? null,
    examEndedAt: row.exam_ended_at ?? null,
    examDurationSeconds:
      typeof row.exam_duration_seconds === 'number' &&
      Number.isFinite(row.exam_duration_seconds)
        ? Math.max(0, Math.round(row.exam_duration_seconds))
        : null,
    failedParts: parseStringArray(row.failed_parts),
    committeeTransferStatus:
      row.committee_transfer_status === 'transferring' ||
      row.committee_transfer_status === 'arrived' ||
      row.committee_transfer_status === 'returning'
        ? row.committee_transfer_status
        : 'idle',
    parentNationalId: row.parent_national_id ?? undefined,
    childrenNames: row.children_names ?? undefined,
    tripApproved: row.trip_approved ?? true,
    transportAssignment: row.transport_assignment || 'unassigned',
    companionUserId: row.companion_user_id ?? null,
    companionName: row.companion_name ?? '',
    companionPhone: row.companion_phone?.trim() ? normalizePhoneInput(row.companion_phone) : '',
    tripStatus: row.trip_status || 'بانتظار الانطلاق',
    deliveryVerifiedAt: row.delivery_verified_at ?? null,
    returnedAt: row.returned_at ?? null,
    returnedWith: row.returned_with ?? '',
    returnRecordedBy: row.return_recorded_by ?? '',
    temporaryHalqaName: row.temporary_halqa_name ?? undefined,
    temporaryTeacherId: row.temporary_teacher_id ?? null,
    lateDelivered: Boolean(row.late_delivered),
    attendanceStatus:
      row.attendance_status === 'حاضر' || row.attendance_status === 'متأخر'
        ? row.attendance_status
        : 'غائب',
    arrivalMethod: row.arrival_method || 'لم يحضر بعد',
    recitationStatus:
      row.recitation_status === 'قيد التسميع' || row.recitation_status === 'سمّع كاملاً'
        ? row.recitation_status
        : 'لم يبدأ',
    hasTested: Boolean(row.has_tested),
    examScore: parseNumericScore(row.exam_score),
    outsideExamScore: parseNumericScore(row.outside_exam_score),
    examQuestions: parseQuestions(row.exam_questions),
    examMistakes: parseStringArray(row.exam_mistakes),
    examEvaluations: parseExamEvaluations(row.exam_evaluations),
    examOverallNote: row.exam_overall_note ?? undefined,
    directToken: row.direct_token ?? undefined,
    isOnline: isRowOnline(row),
    lastSeenAt: row.last_seen_at ?? undefined,
    isActive: row.is_active,
    lastLoginAt: row.last_login_at ?? undefined,
    redirectMessage: roleRedirectMessage(normalizedRole),
  };
}

function mapDbMosque(m: DbMosqueRow): MosqueRecord {
  return {
    id: m.id,
    complexId: m.complex_id,
    name: m.name,
    location: m.location,
    mosqueType: m.mosque_type,
    branchName: m.branch_name || '—',
    latitude: m.latitude ?? null,
    longitude: m.longitude ?? null,
    address: m.address || '',
    attendanceFinalized: Boolean(m.attendance_finalized),
    createdAt: m.created_at,
  };
}

function mapDbBus(b: DbBusRow): TransportBusRecord {
  return {
    id: b.id,
    complexId: b.complex_id,
    mosqueId: b.mosque_id,
    name: b.name,
    driverName: b.driver_name || 'غير محدد',
    driverNationalId: b.driver_national_id || '',
    driverPhone: b.driver_phone?.trim() ? normalizePhoneInput(b.driver_phone) : '',
    tripDirection: b.trip_direction === 'return' ? 'return' : 'go',
    isAccompanied: b.is_accompanied ?? true,
    boardingStage:
      b.boarding_stage === 'boarding' || b.boarding_stage === 'ready'
        ? b.boarding_stage
        : 'idle',
    driverToken: b.driver_token ?? null,
    driverLinkExpiresAt: b.driver_link_expires_at ?? null,
    status: b.status,
    passengerIds: parseStringArray(b.passenger_ids),
    statusUpdatedAt: b.status_updated_at || b.created_at,
    fillingStartedAt: b.filling_started_at ?? null,
    departedAt: b.departed_at ?? null,
    createdAt: b.created_at,
  };
}

function mapDbHalqa(h: DbHalqaRow): HalqaRecord {
  return {
    id: h.id,
    complexId: h.complex_id,
    mosqueId: h.mosque_id,
    name: h.name,
    teacherId: h.teacher_id,
    createdAt: h.created_at,
  };
}

function resolveCommitteeLastActivityAt(c: Pick<DbCommitteeRow, 'last_activity_at' | 'live_session' | 'created_at'>): string {
  if (c.last_activity_at) return c.last_activity_at;
  if (c.live_session && typeof c.live_session === 'object') {
    const sess = c.live_session as { finishedAt?: unknown; startedAt?: unknown };
    if (typeof sess.finishedAt === 'string' && sess.finishedAt) return sess.finishedAt;
    if (typeof sess.startedAt === 'string' && sess.startedAt) return sess.startedAt;
  }
  return c.created_at;
}

async function updateQuranCommitteeWithActivityFallback(
  committeeId: string,
  patch: Record<string, unknown>
): Promise<{ data: DbCommitteeRow | null; error: { message?: string; code?: string; details?: string; hint?: string } | null; schemaMissing: boolean }> {
  if (!supabase) {
    return { data: null, error: { message: 'قاعدة البيانات غير مهيأة.' }, schemaMissing: false };
  }
  const primary = await supabase
    .from('quran_committees')
    .update(patch)
    .eq('id', committeeId)
    .select('*')
    .maybeSingle<DbCommitteeRow>();

  if (!primary.error) {
    return { data: primary.data || null, error: null, schemaMissing: false };
  }

  if (isSchemaError(primary.error) && 'last_activity_at' in patch) {
    const { last_activity_at: _omit, ...fallbackPatch } = patch;
    if (Object.keys(fallbackPatch).length > 0) {
      const retry = await supabase
        .from('quran_committees')
        .update(fallbackPatch)
        .eq('id', committeeId)
        .select('*')
        .maybeSingle<DbCommitteeRow>();
      return {
        data: retry.data || null,
        error: retry.error || null,
        schemaMissing: Boolean(retry.error && isSchemaError(retry.error)),
      };
    }
    return { data: null, error: null, schemaMissing: true };
  }

  return {
    data: null,
    error: primary.error,
    schemaMissing: isSchemaError(primary.error),
  };
}

async function touchCommitteeLastActivity(committeeId: string | null | undefined, nowIso = new Date().toISOString()): Promise<void> {
  if (!supabase || !committeeId) return;
  const res = await updateQuranCommitteeWithActivityFallback(committeeId, {
    last_activity_at: nowIso,
  });
  if (res.data) {
    const mapped = mapDbCommittee(res.data);
    broadcastComplexTableEvent(mapped.complexId, 'quran_committees', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
}

function mapDbCommittee(c: DbCommitteeRow): QuranCommitteeRecord {
  return {
    id: c.id,
    complexId: c.complex_id,
    mosqueId: c.mosque_id,
    name: c.name,
    sheikhNames: c.sheikh_names || '',
    memberIds: parseStringArray(c.member_ids),
    branchMosqueIds: parseStringArray(c.branch_mosque_ids),
    leadTeacherId: c.lead_teacher_id,
    currentlyRecitingStudentId: c.currently_reciting_student_id,
    currentAskerName: c.current_asker_name || undefined,
    currentQuestion: c.current_question || undefined,
    currentLiveNotes: c.current_live_notes || undefined,
    lastActivityAt: resolveCommitteeLastActivityAt(c),
    supervisorDecision: c.supervisor_decision ?? null,
    avgExamSeconds:
      typeof c.avg_exam_seconds === 'number' && c.avg_exam_seconds > 0
        ? c.avg_exam_seconds
        : 510,
    testedCount: typeof c.tested_count === 'number' ? c.tested_count : 0,
    liveSession:
      c.live_session && typeof c.live_session === 'object'
        ? (c.live_session as CommitteeLiveSession)
        : null,
    status: c.status,
    createdAt: c.created_at,
  };
}

function resolveSavedDistributionStatus(complexId: string): DistributionStatus {
  try {
    const v = localStorage.getItem(`qd_dist_status_${complexId}`);
    if (v === 'distributing' || v === 'ready') return v;
    return 'idle';
  } catch {
    return 'idle';
  }
}

function mapDbSchedule(s: DbScheduleRow): QuranDayScheduleRecord {
  const distConfirmed =
    typeof s.distribution_confirmed === 'boolean'
      ? s.distribution_confirmed
      : getSavedDistributionConfirmed(s.complex_id);
  const savedStatus = resolveSavedDistributionStatus(s.complex_id);
  const resolvedStatus: DistributionStatus =
    s.distribution_status === 'distributing' || s.distribution_status === 'ready'
      ? s.distribution_status
      : s.distribution_status === 'idle'
      ? savedStatus === 'distributing'
        ? 'distributing'
        : distConfirmed
        ? 'ready'
        : 'idle'
      : savedStatus !== 'idle'
      ? savedStatus
      : distConfirmed
      ? 'ready'
      : 'idle';

  return {
    id: s.id,
    complexId: s.complex_id,
    hostMosqueId: s.host_mosque_id ?? null,
    passingPercentage:
      typeof s.passing_percentage === 'number' && Number.isFinite(s.passing_percentage)
        ? s.passing_percentage
        : 50,
    distributionConfirmed: distConfirmed,
    distributionStatus: resolvedStatus,
    startsAt: s.starts_at,
    endsAt: s.ends_at,
    updatedAt: s.updated_at,
  };
}

function parseTaskFailureArray(raw: unknown): TaskFailureRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || `${item.taskId || ''}:${item.adminId || ''}:${item.claimedAt || item.failedAt || ''}`),
      complexId: String(item.complexId || ''),
      taskId: String(item.taskId || ''),
      taskTitle: String(item.taskTitle || ''),
      taskType: (item.taskType as TaskType) || 'general',
      targetStudentId: item.targetStudentId ? String(item.targetStudentId) : null,
      targetHalqaName: item.targetHalqaName ? String(item.targetHalqaName) : null,
      adminId: String(item.adminId || ''),
      adminName: String(item.adminName || 'إداري'),
      claimedAt: String(item.claimedAt || item.failedAt || new Date().toISOString()),
      failedAt: String(item.failedAt || new Date().toISOString()),
      durationSeconds: Number(item.durationSeconds) || 240,
      reason: String(item.reason || 'استغرق أكثر من 4 دقائق في نقل الطالب'),
    }))
    .filter((item) => Boolean(item.taskId && item.adminId));
}

function mergeTaskFailures(
  baseTasks: SupervisorTaskRecord[],
  extraFailures: TaskFailureRecord[]
): { tasks: SupervisorTaskRecord[]; taskFailures: TaskFailureRecord[] } {
  const byDedup = new Map<string, TaskFailureRecord>();
  const addFailure = (f: TaskFailureRecord) => {
    const key = `${f.taskId}::${f.adminId}::${f.claimedAt || f.failedAt}`;
    if (!byDedup.has(key)) {
      byDedup.set(key, f);
    }
  };
  for (const t of baseTasks) {
    for (const f of t.failedAttempts || []) {
      addFailure(f);
    }
  }
  for (const f of extraFailures) {
    addFailure(f);
  }

  const allFailures = Array.from(byDedup.values()).sort(
    (a, b) => new Date(b.failedAt).getTime() - new Date(a.failedAt).getTime()
  );

  const byTaskId = new Map<string, TaskFailureRecord[]>();
  for (const f of allFailures) {
    const arr = byTaskId.get(f.taskId) || [];
    arr.push(f);
    byTaskId.set(f.taskId, arr);
  }

  const enrichedTasks = baseTasks.map((t) => {
    const attached = byTaskId.get(t.id) || [];
    return attached.length > 0 || (t.failedAttempts && t.failedAttempts.length > 0)
      ? { ...t, failedAttempts: attached }
      : t;
  });

  return { tasks: enrichedTasks, taskFailures: allFailures };
}

function readLocalTaskDurations(complexId: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(`qd_task_durations_${complexId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = Math.round(n);
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalTaskDurations(complexId: string, map: Record<string, number>): void {
  try {
    localStorage.setItem(`qd_task_durations_${complexId}`, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

async function fetchComplexTaskDurationsOnly(complexId: string): Promise<Record<string, number>> {
  if (!supabase || !complexId) return readLocalTaskDurations(complexId);
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', `supervisor_task_durations:${complexId}`)
    .maybeSingle<{ value: string }>();

  if (error) return readLocalTaskDurations(complexId);
  if (!data?.value) {
    writeLocalTaskDurations(complexId, {});
    return {};
  }
  try {
    const parsed = JSON.parse(data.value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[k] = Math.round(n);
    }
    writeLocalTaskDurations(complexId, out);
    return out;
  } catch {
    return readLocalTaskDurations(complexId);
  }
}

async function saveTaskDurationEntry(
  complexId: string,
  taskId: string,
  durationMinutes: number | null | undefined
): Promise<void> {
  if (!complexId || !taskId) return;
  const current = await fetchComplexTaskDurationsOnly(complexId);
  const next = { ...current };
  if (durationMinutes && Number.isFinite(durationMinutes) && durationMinutes > 0) {
    next[taskId] = Math.round(durationMinutes);
  } else {
    delete next[taskId];
  }
  writeLocalTaskDurations(complexId, next);
  if (supabase) {
    await supabase.from('app_settings').upsert(
      {
        key: `supervisor_task_durations:${complexId}`,
        value: JSON.stringify(next),
        description: `Supervisor task durations for complex ${complexId}`,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  }
}

function computeTaskDueAt(claimedAt: string | null | undefined, durationMinutes: number | null | undefined): string | null {
  if (!claimedAt || !durationMinutes || !Number.isFinite(durationMinutes) || durationMinutes <= 0) {
    return null;
  }
  const claimedMs = new Date(claimedAt).getTime();
  if (!Number.isFinite(claimedMs)) return null;
  return new Date(claimedMs + Math.round(durationMinutes) * 60 * 1000).toISOString();
}

function mergeTaskDurations(
  tasks: SupervisorTaskRecord[],
  durationsMap: Record<string, number>
): SupervisorTaskRecord[] {
  return tasks.map((t) => {
    const resolvedDuration =
      typeof t.durationMinutes === 'number' && t.durationMinutes > 0
        ? t.durationMinutes
        : durationsMap[t.id] ?? null;
    const resolvedDueAt = t.dueAt || computeTaskDueAt(t.claimedAt, resolvedDuration);
    if (resolvedDuration === (t.durationMinutes ?? null) && resolvedDueAt === (t.dueAt ?? null)) {
      return t;
    }
    return {
      ...t,
      durationMinutes: resolvedDuration,
      dueAt: resolvedDueAt,
    };
  });
}

function mapDbTask(t: DbTaskRow): SupervisorTaskRecord {
  const localDur =
    typeof t.duration_minutes === 'number' && Number.isFinite(t.duration_minutes) && t.duration_minutes > 0
      ? Math.round(t.duration_minutes)
      : readLocalTaskDurations(t.complex_id)[t.id] ?? null;
  return {
    id: t.id,
    complexId: t.complex_id,
    title: t.title,
    description: t.description || '',
    taskType: t.task_type || 'general',
    targetHalqaName: t.target_halqa_name ?? undefined,
    targetStudentId: t.target_student_id ?? null,
    assignedToId: t.assigned_to_id,
    status: t.status,
    createdById: t.created_by_id,
    claimedAt: t.claimed_at,
    completedAt: t.completed_at,
    durationMinutes: localDur,
    dueAt: t.due_at || computeTaskDueAt(t.claimed_at, localDur),
    failedAttempts: parseTaskFailureArray(t.failed_attempts),
    createdAt: t.created_at,
  };
}

export function mapRealtimeTaskRow(raw: unknown): SupervisorTaskRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbTaskRow>;
  if (!r.id || !r.complex_id || !r.title) return null;
  return mapDbTask({
    id: String(r.id),
    complex_id: String(r.complex_id),
    title: String(r.title),
    description: typeof r.description === 'string' ? r.description : '',
    task_type: (r.task_type as TaskType) || 'general',
    target_halqa_name: r.target_halqa_name ?? null,
    target_student_id: r.target_student_id ?? null,
    assigned_to_id: r.assigned_to_id ?? null,
    status: (r.status as TaskStatus) || 'pending',
    created_by_id: r.created_by_id ?? null,
    claimed_at: r.claimed_at ?? null,
    completed_at: r.completed_at ?? null,
    duration_minutes: typeof r.duration_minutes === 'number' ? r.duration_minutes : null,
    due_at: r.due_at ?? null,
    failed_attempts: r.failed_attempts,
    created_at: r.created_at || new Date().toISOString(),
  });
}

export function mapRealtimeUserRow(raw: unknown): UserProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbUserRow>;
  if (!r.id || !r.national_id || !r.name || !r.role) return null;
  if (r.is_trial) return null;
  return mapDbUser({
    id: String(r.id),
    national_id: String(r.national_id),
    name: String(r.name),
    age: r.age ?? null,
    phone: r.phone ?? '',
    parent_phone: r.parent_phone ?? '',
    role: r.role,
    role_title: r.role_title || ROLE_TO_LABEL[r.role] || r.role,
    assigned_complex: r.assigned_complex ?? null,
    assigned_committee: r.assigned_committee ?? null,
    complex_id: r.complex_id ?? null,
    mosque_id: r.mosque_id ?? null,
    mosque_ids: r.mosque_ids ?? [],
    halqa_id: r.halqa_id ?? null,
    quran_committee_id: r.quran_committee_id ?? null,
    halqa_name: r.halqa_name ?? null,
    track: r.track ?? null,
    plan_mode: r.plan_mode ?? 'juz',
    plan_approval_status: r.plan_approval_status ?? 'approved',
    plan_rejection_note: r.plan_rejection_note ?? '',
    plan_start_surah: r.plan_start_surah ?? null,
    plan_start_ayah: r.plan_start_ayah ?? null,
    plan_end_surah: r.plan_end_surah ?? null,
    plan_end_ayah: r.plan_end_ayah ?? null,
    plan_start_page: r.plan_start_page ?? null,
    plan_end_page: r.plan_end_page ?? null,
    plan_pages_count: r.plan_pages_count ?? null,
    recitation_stop_surah: r.recitation_stop_surah ?? null,
    recitation_stop_ayah: r.recitation_stop_ayah ?? null,
    recitation_stop_page: r.recitation_stop_page ?? null,
    active_reciting_student_id: r.active_reciting_student_id ?? null,
    active_reciting_surah: r.active_reciting_surah ?? '',
    active_reciting_page: r.active_reciting_page ?? null,
    recitation_telemetry: r.recitation_telemetry ?? null,
    recitation_started_at: r.recitation_started_at ?? null,
    recitation_ended_at: r.recitation_ended_at ?? null,
    recitation_duration_seconds: r.recitation_duration_seconds ?? null,
    exam_started_at: r.exam_started_at ?? null,
    exam_ended_at: r.exam_ended_at ?? null,
    exam_duration_seconds: r.exam_duration_seconds ?? null,
    failed_parts: r.failed_parts ?? [],
    committee_transfer_status: r.committee_transfer_status ?? 'idle',
    parent_national_id: r.parent_national_id ?? null,
    children_names: r.children_names ?? null,
    trip_approved: r.trip_approved ?? true,
    transport_assignment: r.transport_assignment ?? 'unassigned',
    companion_user_id: r.companion_user_id ?? null,
    companion_name: r.companion_name ?? '',
    companion_phone: r.companion_phone ?? '',
    trip_status: r.trip_status ?? 'بانتظار الانطلاق',
    delivery_verified_at: r.delivery_verified_at ?? null,
    returned_at: r.returned_at ?? null,
    returned_with: r.returned_with ?? '',
    return_recorded_by: r.return_recorded_by ?? '',
    temporary_halqa_name: r.temporary_halqa_name ?? null,
    temporary_teacher_id: r.temporary_teacher_id ?? null,
    late_delivered: Boolean(r.late_delivered),
    attendance_status: r.attendance_status ?? 'غائب',
    arrival_method: r.arrival_method ?? 'لم يحضر بعد',
    recitation_status: r.recitation_status ?? 'لم يبدأ',
    has_tested: r.has_tested ?? false,
    exam_score: r.exam_score ?? null,
    outside_exam_score: r.outside_exam_score ?? null,
    exam_questions: r.exam_questions ?? [],
    exam_mistakes: r.exam_mistakes ?? [],
    exam_evaluations: r.exam_evaluations ?? [],
    exam_overall_note: r.exam_overall_note ?? null,
    direct_token: r.direct_token ?? null,
    is_online: r.is_online ?? false,
    last_seen_at: r.last_seen_at ?? null,
    is_trial: Boolean(r.is_trial),
    is_active: r.is_active ?? true,
    last_login_at: r.last_login_at ?? null,
  });
}

export function mapRealtimeBusRow(raw: unknown): TransportBusRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbBusRow>;
  if (!r.id || !r.complex_id || !r.name) return null;
  return mapDbBus({
    id: String(r.id),
    complex_id: String(r.complex_id),
    mosque_id: r.mosque_id ?? null,
    name: String(r.name),
    driver_name: r.driver_name || 'غير محدد',
    driver_national_id: r.driver_national_id ?? '',
    driver_phone: r.driver_phone ?? '',
    trip_direction: r.trip_direction ?? 'go',
    is_accompanied: r.is_accompanied ?? true,
    boarding_stage: r.boarding_stage ?? 'idle',
    driver_token: r.driver_token ?? null,
    driver_link_expires_at: r.driver_link_expires_at ?? null,
    status: r.status || 'في الطريق',
    passenger_ids: r.passenger_ids ?? [],
    status_updated_at: r.status_updated_at ?? null,
    filling_started_at: r.filling_started_at ?? null,
    departed_at: r.departed_at ?? null,
    created_at: r.created_at || new Date().toISOString(),
  });
}

export function mapRealtimeIncidentRow(raw: unknown): AdminIncidentRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbIncidentRow>;
  if (!r.id || !r.complex_id || !r.title) return null;
  return mapDbIncident({
    id: String(r.id),
    complex_id: String(r.complex_id),
    type: r.type || 'field_issues',
    severity_label: r.severity_label ?? 'متابعة',
    title: String(r.title),
    sub_label: r.sub_label ?? '',
    description: r.description ?? '',
    contact_name: r.contact_name ?? '',
    contact_phone: r.contact_phone ?? '',
    source_key: r.source_key ?? null,
    solved: Boolean(r.solved),
    assigned_admin_id: r.assigned_admin_id ?? null,
    resolution_note: r.resolution_note ?? '',
    solved_at: r.solved_at ?? null,
    created_at: r.created_at || new Date().toISOString(),
  });
}

export function mapRealtimeMosqueRow(raw: unknown): MosqueRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbMosqueRow>;
  if (!r.id || !r.complex_id || !r.name) return null;
  return mapDbMosque({
    id: String(r.id),
    complex_id: String(r.complex_id),
    name: String(r.name),
    location: r.location || '',
    mosque_type: r.mosque_type || 'تابع للمسجد الرئيسي',
    branch_name: r.branch_name || '—',
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    address: r.address ?? '',
    attendance_finalized: r.attendance_finalized ?? false,
    created_at: r.created_at || new Date().toISOString(),
  });
}

export function mapRealtimeHalqaRow(raw: unknown): HalqaRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbHalqaRow>;
  if (!r.id || !r.complex_id || !r.mosque_id || !r.name) return null;
  return mapDbHalqa({
    id: String(r.id),
    complex_id: String(r.complex_id),
    mosque_id: String(r.mosque_id),
    name: String(r.name),
    teacher_id: r.teacher_id ?? null,
    created_at: r.created_at || new Date().toISOString(),
  });
}

export function mapRealtimeCommitteeRow(raw: unknown): QuranCommitteeRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbCommitteeRow>;
  if (!r.id || !r.complex_id || !r.name) return null;
  return mapDbCommittee({
    id: String(r.id),
    complex_id: String(r.complex_id),
    mosque_id: r.mosque_id ?? null,
    name: String(r.name),
    sheikh_names: r.sheikh_names || '',
    member_ids: r.member_ids ?? [],
    branch_mosque_ids: r.branch_mosque_ids ?? [],
    lead_teacher_id: r.lead_teacher_id ?? null,
    currently_reciting_student_id: r.currently_reciting_student_id ?? null,
    current_asker_name: r.current_asker_name ?? '',
    current_question: r.current_question ?? '',
    current_live_notes: r.current_live_notes ?? '',
    last_activity_at:
      r.last_activity_at ??
      resolveCommitteeLastActivityAt({
        last_activity_at: r.last_activity_at ?? null,
        live_session: r.live_session ?? null,
        created_at: r.created_at || new Date().toISOString(),
      }),
    supervisor_decision: r.supervisor_decision ?? null,
    avg_exam_seconds: r.avg_exam_seconds ?? 510,
    tested_count: r.tested_count ?? 0,
    live_session: r.live_session ?? null,
    status: r.status || 'نشطة',
    created_at: r.created_at || new Date().toISOString(),
  });
}

export function mapRealtimeScheduleRow(raw: unknown): QuranDayScheduleRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbScheduleRow>;
  if (!r.id || !r.complex_id || !r.starts_at || !r.ends_at) return null;
  return mapDbSchedule({
    id: String(r.id),
    complex_id: String(r.complex_id),
    host_mosque_id: r.host_mosque_id ?? null,
    passing_percentage: r.passing_percentage ?? 50,
    distribution_confirmed: r.distribution_confirmed ?? null,
    distribution_status: r.distribution_status ?? null,
    starts_at: String(r.starts_at),
    ends_at: String(r.ends_at),
    updated_at: r.updated_at || new Date().toISOString(),
  });
}

export function mapRealtimeComplexRow(
  raw: unknown
): { id: string; name: string; managerId: string | null; createdAt: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbComplexRow>;
  if (!r.id || !r.name) return null;
  return {
    id: String(r.id),
    name: String(r.name),
    managerId: r.manager_id ?? null,
    createdAt: r.created_at || new Date().toISOString(),
  };
}

export function mapRealtimeTransferRow(raw: unknown): StudentTransferRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbTransferRow>;
  if (!r.id || !r.complex_id || !r.student_id) return null;
  return mapDbTransfer({
    id: String(r.id),
    complex_id: String(r.complex_id),
    student_id: String(r.student_id),
    from_halqa_id: r.from_halqa_id ?? null,
    to_halqa_id: r.to_halqa_id ?? null,
    teacher_id: r.teacher_id ?? null,
    admin_staff_id: r.admin_staff_id ?? null,
    task_id: r.task_id ?? null,
    status: r.status || 'transferring',
    requested_at: r.requested_at || new Date().toISOString(),
    completed_at: r.completed_at ?? null,
  });
}

export function mapRealtimeCriterionRow(raw: unknown): EvaluationCriterionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<DbCriterionRow>;
  if (!r.id || !r.complex_id || !r.name) return null;
  return mapDbCriterion({
    id: String(r.id),
    complex_id: String(r.complex_id),
    name: String(r.name),
    mode: r.mode === 'stars' ? 'stars' : 'numbers',
    max_value: typeof r.max_value === 'number' ? r.max_value : Number(r.max_value) || 5,
    sort_order: typeof r.sort_order === 'number' ? r.sort_order : Number(r.sort_order) || 0,
    created_at: r.created_at || new Date().toISOString(),
  });
}

export type SyncTableName =
  | 'supervisor_tasks'
  | 'platform_users'
  | 'transport_buses'
  | 'admin_incidents'
  | 'mosques'
  | 'halaqat'
  | 'quran_committees'
  | 'quran_day_schedules'
  | 'complexes'
  | 'student_transfers'
  | 'evaluation_criteria'
  | 'quran_day_archives'
  | 'spreadsheet_drafts';

export interface ComplexTableSyncPayload {
  complexId: string;
  table: SyncTableName;
  action: 'upsert' | 'delete' | 'refresh';
  id?: string;
  record?: unknown;
  label?: string;
  ts: number;
}

export function broadcastComplexTableEvent(
  complexId: string | null | undefined,
  table: SyncTableName,
  action: 'upsert' | 'delete' | 'refresh' = 'refresh',
  opts?: { id?: string; record?: unknown; label?: string }
): void {
  if (!supabase || !complexId) return;
  const topic = `complex-fast-sync-${complexId}`;
  const existing = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
  const ch = existing || supabase.channel(topic);
  const payload: ComplexTableSyncPayload = {
    complexId,
    table,
    action,
    id: opts?.id,
    record: opts?.record,
    label: opts?.label,
    ts: Date.now(),
  };
  void ch
    .httpSend('table_sync', payload)
    .catch(() => undefined)
    .finally(() => {
      if (!existing && supabase) {
        void supabase.removeChannel(ch);
      }
    });
}

function broadcastComplexTaskEvent(
  complexId: string | null | undefined,
  action: 'upsert' | 'delete',
  data: { task?: SupervisorTaskRecord; taskId?: string }
): void {
  if (!supabase || !complexId) return;
  const topic = `complex-fast-sync-${complexId}`;
  const existing = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
  const ch = existing || supabase.channel(topic);
  void ch
    .httpSend('task_sync', {
      complexId,
      action,
      task: data.task,
      taskId: data.taskId || data.task?.id,
      ts: Date.now(),
    })
    .catch(() => undefined)
    .finally(() => {
      if (!existing && supabase) {
        void supabase.removeChannel(ch);
      }
    });
}

function mapDbIncident(i: DbIncidentRow): AdminIncidentRecord {
  return {
    id: i.id,
    complexId: i.complex_id,
    type: i.type,
    severityLabel: i.severity_label || 'متابعة',
    title: i.title,
    subLabel: i.sub_label || '',
    description: i.description || '',
    contactName: i.contact_name || '',
    contactPhone: i.contact_phone?.trim() ? normalizePhoneInput(i.contact_phone) : '',
    sourceKey: i.source_key,
    solved: Boolean(i.solved),
    assignedAdminId: i.assigned_admin_id,
    resolutionNote: i.resolution_note || '',
    solvedAt: i.solved_at,
    createdAt: i.created_at,
  };
}

function allocateParentNationalId(
  phone: string,
  preferredNid: string | null | undefined,
  usedNids: Set<string>
): string {
  const pref = normalizeArabicDigits(preferredNid).replace(/\D/g, '');
  if (/^\d{10}$/.test(pref) && !usedNids.has(pref)) {
    usedNids.add(pref);
    return pref;
  }
  const localDigits = normalizePhoneInput(phone).replace(/\D/g, '').slice(-10);
  if (/^\d{10}$/.test(localDigits) && !usedNids.has(localDigits)) {
    usedNids.add(localDigits);
    return localDigits;
  }
  const key = normalizePhoneLookupKey(phone);
  if (key.length >= 9) {
    const padded = key.slice(-9).padStart(10, '0');
    if (/^\d{10}$/.test(padded) && !usedNids.has(padded)) {
      usedNids.add(padded);
      return padded;
    }
  }
  for (let i = 0; i < 200; i++) {
    const rnd = String(Math.floor(10000000 + Math.random() * 89999999));
    const cand = `99${rnd}`;
    if (!usedNids.has(cand)) {
      usedNids.add(cand);
      return cand;
    }
  }
  const fallback = `99${String(Date.now()).slice(-8)}`;
  usedNids.add(fallback);
  return fallback;
}

const syncMissingParentsInFlight = new Map<string, Promise<UserProfile[]>>();

async function executeSyncMissingParentAccounts(
  complexId?: string | null
): Promise<UserProfile[]> {
  if (!supabase) return [];

  let studentsQuery = supabase
    .from('platform_users')
    .select('*')
    .eq('role', 'student')
    .eq('is_active', true)
    .eq('is_trial', false);
  if (complexId) {
    studentsQuery = studentsQuery.eq('complex_id', complexId);
  }

  const [{ data: studentRows, error: stuErr }, { data: allUserRows, error: usrErr }] =
    await Promise.all([
      studentsQuery,
      supabase
        .from('platform_users')
        .select('id, name, national_id, phone, role, complex_id, assigned_complex, mosque_id, children_names, is_active, is_trial')
        .eq('is_trial', false),
    ]);

  if (stuErr || usrErr || !studentRows?.length) return [];

  const allUsers = (allUserRows || []) as Array<Pick<
    DbUserRow,
    | 'id'
    | 'name'
    | 'national_id'
    | 'phone'
    | 'role'
    | 'complex_id'
    | 'assigned_complex'
    | 'mosque_id'
    | 'children_names'
    | 'is_active'
    | 'is_trial'
  >>;

  const usedNids = new Set<string>(allUsers.map((u) => u.national_id));
  const parentByPhoneKey = new Map<string, (typeof allUsers)[number]>();
  const parentByNid = new Map<string, (typeof allUsers)[number]>();

  for (const u of allUsers) {
    if (u.role !== 'parent') continue;
    parentByNid.set(u.national_id, u);
    const pk = normalizePhoneLookupKey(u.phone);
    if (pk && !parentByPhoneKey.has(pk)) {
      parentByPhoneKey.set(pk, u);
    }
    if (!pk && u.national_id.startsWith('05')) {
      const nk = normalizePhoneLookupKey(u.national_id);
      if (nk && !parentByPhoneKey.has(nk)) {
        parentByPhoneKey.set(nk, u);
      }
    }
  }

  interface MissingParentGroup {
    phoneKey: string;
    displayPhone: string;
    preferredNid: string;
    complexId: string | null;
    assignedComplex: string | null;
    mosqueId: string | null;
    children: DbUserRow[];
  }

  const groups = new Map<string, MissingParentGroup>();
  const phoneBackfills: Array<{ id: string; phone: string }> = [];
  const childrenSyncByParentId = new Map<string, Set<string>>();
  const backfilledParentIds = new Set<string>();

  for (const stu of studentRows as DbUserRow[]) {
    const phoneKey = normalizePhoneLookupKey(stu.parent_phone);
    const preferredNid = normalizeArabicDigits(stu.parent_national_id).replace(/\D/g, '');
    const studentNameClean = stu.name.trim();

    // If an older parent account exists by parent_national_id without a phone number, backfill their phone so phone login works
    if (phoneKey && /^\d{10}$/.test(preferredNid)) {
      const existingByNid = parentByNid.get(preferredNid);
      if (
        existingByNid &&
        !normalizePhoneLookupKey(existingByNid.phone) &&
        !backfilledParentIds.has(existingByNid.id)
      ) {
        const displayPhone = normalizePhoneInput(stu.parent_phone);
        if (displayPhone) {
          backfilledParentIds.add(existingByNid.id);
          phoneBackfills.push({ id: existingByNid.id, phone: displayPhone });
          parentByPhoneKey.set(phoneKey, existingByNid);
        }
      }
    }

    if (phoneKey) {
      const matchedParentByPhone = parentByPhoneKey.get(phoneKey);
      if (matchedParentByPhone) {
        if (studentNameClean) {
          const set = childrenSyncByParentId.get(matchedParentByPhone.id) || new Set<string>();
          set.add(studentNameClean);
          childrenSyncByParentId.set(matchedParentByPhone.id, set);
        }
        continue;
      }
      if (/^\d{10}$/.test(preferredNid) && parentByNid.has(preferredNid)) {
        const matchedParentByNid = parentByNid.get(preferredNid)!;
        if (studentNameClean) {
          const set = childrenSyncByParentId.get(matchedParentByNid.id) || new Set<string>();
          set.add(studentNameClean);
          childrenSyncByParentId.set(matchedParentByNid.id, set);
        }
        continue;
      }

      const gKey = `phone:${phoneKey}`;
      const existingGroup = groups.get(gKey);
      if (existingGroup) {
        existingGroup.children.push(stu);
        if (!existingGroup.complexId && stu.complex_id) {
          existingGroup.complexId = stu.complex_id;
          existingGroup.assignedComplex = stu.assigned_complex || existingGroup.assignedComplex;
        }
        if (!existingGroup.mosqueId && stu.mosque_id) {
          existingGroup.mosqueId = stu.mosque_id;
        }
      } else {
        groups.set(gKey, {
          phoneKey,
          displayPhone: normalizePhoneInput(stu.parent_phone),
          preferredNid: /^\d{10}$/.test(preferredNid) ? preferredNid : '',
          complexId: stu.complex_id || null,
          assignedComplex: stu.assigned_complex || null,
          mosqueId: stu.mosque_id || null,
          children: [stu],
        });
      }
    } else if (/^\d{10}$/.test(preferredNid)) {
      if (parentByNid.has(preferredNid)) {
        const matchedParentByNid = parentByNid.get(preferredNid)!;
        if (studentNameClean) {
          const set = childrenSyncByParentId.get(matchedParentByNid.id) || new Set<string>();
          set.add(studentNameClean);
          childrenSyncByParentId.set(matchedParentByNid.id, set);
        }
        continue;
      }
      const gKey = `nid:${preferredNid}`;
      const existingGroup = groups.get(gKey);
      if (existingGroup) {
        existingGroup.children.push(stu);
      } else {
        groups.set(gKey, {
          phoneKey: '',
          displayPhone: preferredNid.startsWith('05') ? normalizePhoneInput(preferredNid) : '',
          preferredNid,
          complexId: stu.complex_id || null,
          assignedComplex: stu.assigned_complex || null,
          mosqueId: stu.mosque_id || null,
          children: [stu],
        });
      }
    }
  }

  for (const bf of phoneBackfills) {
    await supabase.from('platform_users').update({ phone: bf.phone }).eq('id', bf.id);
  }

  const parentRowById = new Map<string, DbUserRow>();
  for (const r of allUsers as DbUserRow[]) {
    if (r.role === 'parent') parentRowById.set(r.id, r);
  }
  for (const [parentId, childNamesSet] of childrenSyncByParentId.entries()) {
    const parentRow = parentRowById.get(parentId);
    if (!parentRow) continue;
    const existingList = (parentRow.children_names || '')
      .split(/[،,]/)
      .map((s) => s.trim())
      .filter((s) => s && s !== '—');
    const merged = Array.from(new Set([...existingList, ...childNamesSet]));
    const nextStr = merged.join('، ');
    if (nextStr && nextStr !== (parentRow.children_names || '').trim()) {
      await supabase
        .from('platform_users')
        .update({ children_names: nextStr })
        .eq('id', parentId);
    }
  }

  if (groups.size === 0) return [];

  const toInsert = Array.from(groups.values()).map((g) => {
    const childNamesList = g.children.map((c) => c.name.trim()).filter(Boolean);
    const parentName = autoParentName(childNamesList);
    const nid = allocateParentNationalId(g.displayPhone, g.preferredNid || null, usedNids);

    return {
      name: parentName,
      national_id: nid,
      phone: g.displayPhone,
      role: 'parent' as UserRole,
      role_title: ROLE_TO_LABEL.parent,
      complex_id: g.complexId,
      assigned_complex: g.assignedComplex,
      mosque_id: g.mosqueId,
      children_names: childNamesList.join('، ') || '—',
      attendance_status: 'غائب',
      arrival_method: 'لم يحضر بعد',
      recitation_status: 'لم يبدأ',
      has_tested: false,
      exam_questions: [],
      direct_token: generateDirectToken(),
      is_trial: false,
      is_active: true,
    };
  });

  const createdUsers: UserProfile[] = [];
  const batchRes = await supabase
    .from('platform_users')
    .insert(toInsert)
    .select('*');

  if (!batchRes.error && Array.isArray(batchRes.data)) {
    for (const row of batchRes.data as DbUserRow[]) {
      createdUsers.push(mapDbUser(row));
    }
  } else {
    // Fallback item-by-item in case of a race condition on unique national_id
    for (const payload of toInsert) {
      const singleRes = await supabase
        .from('platform_users')
        .insert(payload)
        .select('*')
        .maybeSingle<DbUserRow>();
      if (!singleRes.error && singleRes.data) {
        createdUsers.push(mapDbUser(singleRes.data));
      } else if (singleRes.error) {
        const retryNid = allocateParentNationalId(payload.phone, null, usedNids);
        const retryRes = await supabase
          .from('platform_users')
          .insert({ ...payload, national_id: retryNid })
          .select('*')
          .maybeSingle<DbUserRow>();
        if (!retryRes.error && retryRes.data) {
          createdUsers.push(mapDbUser(retryRes.data));
        }
      }
    }
  }

  if (createdUsers.length > 0) {
    const affectedComplexIds = new Set(
      createdUsers.map((u) => u.complexId).filter((c): c is string => Boolean(c))
    );
    for (const cid of affectedComplexIds) {
      broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
    }
  }

  return createdUsers;
}

export async function syncMissingParentAccounts(
  complexId?: string | null
): Promise<UserProfile[]> {
  const key = complexId || '__ALL__';
  const existing = syncMissingParentsInFlight.get(key);
  if (existing) return existing;

  const task = executeSyncMissingParentAccounts(complexId).finally(() => {
    syncMissingParentsInFlight.delete(key);
  });
  syncMissingParentsInFlight.set(key, task);
  return task;
}

export async function ensureParentAccountForStudent(
  student: Pick<
    UserProfile,
    'name' | 'parentPhone' | 'parentNationalId' | 'complexId' | 'assignedComplex' | 'mosqueId'
  >
): Promise<UserProfile | null> {
  if (!supabase) return null;
  const phoneKey = normalizePhoneLookupKey(student.parentPhone);
  const pNid = normalizeArabicDigits(student.parentNationalId).replace(/\D/g, '');
  if (!phoneKey && !/^\d{10}$/.test(pNid)) return null;

  const created = await syncMissingParentAccounts(student.complexId || undefined);
  const matched = created.find(
    (p) =>
      (phoneKey && normalizePhoneLookupKey(p.phone) === phoneKey) ||
      (pNid && p.nationalId === pNid)
  );
  return matched || null;
}

const LOCAL_USER_MOSQUES_PREFIX = 'qd_user_mosque_ids_';

function readLocalUserMosqueMap(complexId: string): Record<string, string[]> {
  if (!complexId || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${LOCAL_USER_MOSQUES_PREFIX}${complexId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [uid, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        const clean = normalizeMosqueIds(
          null,
          val.filter((x): x is string => typeof x === 'string')
        );
        if (clean.length > 0) out[uid] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeLocalUserMosqueMap(complexId: string, map: Record<string, string[]>): void {
  if (!complexId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${LOCAL_USER_MOSQUES_PREFIX}${complexId}`, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function parseUserMosqueMapJson(rawValue: string | null | undefined): Record<string, string[]> {
  if (!rawValue) return {};
  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string[]> = {};
    for (const [uid, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        const clean = normalizeMosqueIds(
          null,
          val.filter((x): x is string => typeof x === 'string')
        );
        if (clean.length > 0) out[uid] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function fetchComplexUserMosqueMap(complexId: string): Promise<Record<string, string[]>> {
  if (!complexId) return {};
  if (!supabase) return readLocalUserMosqueMap(complexId);
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', `user_mosque_ids:${complexId}`)
      .maybeSingle<{ value: string }>();
    if (!error && data?.value) {
      const parsed = parseUserMosqueMapJson(data.value);
      writeLocalUserMosqueMap(complexId, parsed);
      return parsed;
    }
    if (!error && !data) {
      writeLocalUserMosqueMap(complexId, {});
      return {};
    }
  } catch {
    // fallback below
  }
  return readLocalUserMosqueMap(complexId);
}

async function fetchAllUserMosqueMaps(): Promise<Record<string, string[]>> {
  const merged: Record<string, string[]> = {};
  if (!supabase) return merged;
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value')
      .like('key', 'user_mosque_ids:%');
    if (!error && Array.isArray(data)) {
      for (const row of data as Array<{ key: string; value: string }>) {
        const parsed = parseUserMosqueMapJson(row.value);
        for (const [uid, ids] of Object.entries(parsed)) {
          merged[uid] = ids;
        }
      }
    }
  } catch {
    // ignore errors
  }
  return merged;
}

async function saveUserMosqueMapEntries(
  complexId: string | null | undefined,
  updates: Record<string, string[] | null>
): Promise<void> {
  if (!complexId || Object.keys(updates).length === 0) return;
  const current = await fetchComplexUserMosqueMap(complexId);
  let changed = false;
  const next: Record<string, string[]> = { ...current };

  for (const [uid, val] of Object.entries(updates)) {
    const normalized = Array.isArray(val) ? normalizeMosqueIds(null, val) : [];
    const prev = next[uid] || [];
    if (normalized.length === 0) {
      if (uid in next) {
        delete next[uid];
        changed = true;
      }
    } else if (JSON.stringify(prev) !== JSON.stringify(normalized)) {
      next[uid] = normalized;
      changed = true;
    }
  }

  if (!changed) return;
  writeLocalUserMosqueMap(complexId, next);
  if (!supabase) return;

  await supabase.from('app_settings').upsert(
    {
      key: `user_mosque_ids:${complexId}`,
      value: JSON.stringify(next),
      description: 'خريطة تعدد المساجد للمعلمين والمنسقين والإداريين',
    },
    { onConflict: 'key' }
  );
}

function hydrateUsersWithMosqueMap(
  users: UserProfile[],
  mosqueMap: Record<string, string[]>,
  halaqat?: Array<{ id: string; mosqueId: string; teacherId?: string | null }>
): UserProfile[] {
  const teacherHalaqatMap = new Map<string, string[]>();
  if (Array.isArray(halaqat)) {
    for (const h of halaqat) {
      if (!h.teacherId || !h.mosqueId) continue;
      const list = teacherHalaqatMap.get(h.teacherId) || [];
      list.push(h.mosqueId);
      teacherHalaqatMap.set(h.teacherId, list);
    }
  }

  return users.map((u) => {
    const mapIds = mosqueMap[u.id] || [];
    const tHalqaMosques = u.role === 'teacher' ? teacherHalaqatMap.get(u.id) || [] : [];
    const merged = isMultiMosqueRole(u.role)
      ? normalizeMosqueIds(u.mosqueId, [...(u.mosqueIds || []), ...mapIds, ...tHalqaMosques])
      : normalizeMosqueIds(u.mosqueId, u.mosqueIds);
    if (merged.length === 0) {
      return u;
    }
    return {
      ...u,
      mosqueId: merged[0],
      mosqueIds: merged,
    };
  });
}

const LOCAL_USER_ROLE_ASSIGNMENTS_PREFIX = 'qd_user_role_assignments_';

function readLocalUserRoleAssignmentsMap(
  complexId: string
): Record<string, UserRoleAssignment[]> {
  if (!complexId || typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(`${LOCAL_USER_ROLE_ASSIGNMENTS_PREFIX}${complexId}`);
    if (!raw) return {};
    return parseUserRoleAssignmentsMapJson(raw);
  } catch {
    return {};
  }
}

function writeLocalUserRoleAssignmentsMap(
  complexId: string,
  map: Record<string, UserRoleAssignment[]>
): void {
  if (!complexId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${LOCAL_USER_ROLE_ASSIGNMENTS_PREFIX}${complexId}`, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

function parseUserRoleAssignmentsMapJson(
  rawValue: string | null | undefined
): Record<string, UserRoleAssignment[]> {
  if (!rawValue) return {};
  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, UserRoleAssignment[]> = {};
    for (const [uid, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        const clean = normalizeRoleAssignments(val as Array<Partial<UserRoleAssignment>>);
        if (clean.length > 0) out[uid] = clean;
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Every complex's stored role assignments + halqa-teacher links, keyed
 * by user id — so platform/complex counts count a multi-role person
 * in EACH of his roles, matching the lists. Best-effort: any failure
 * falls back to primary roles only.
 */
async function fetchAllRoleAssignmentsByUserId(): Promise<
  Record<string, UserRoleAssignment[]>
> {
  if (!supabase) return {};
  try {
    const [settingsRes, halaqatRes] = await Promise.all([
      supabase
        .from('app_settings')
        .select('key, value')
        .like('key', 'user_role_assignments:%'),
      supabase.from('halaqat').select('id, mosque_id, teacher_id'),
    ]);
    const out: Record<string, UserRoleAssignment[]> = {};
    for (const row of (settingsRes.data || []) as Array<{ value?: string }>) {
      const map = parseUserRoleAssignmentsMapJson(row.value);
      for (const [uid, assignments] of Object.entries(map)) {
        out[uid] = normalizeRoleAssignments([...(out[uid] || []), ...assignments]);
      }
    }
    for (const h of (halaqatRes.data || []) as Array<{
      id: string;
      mosque_id: string;
      teacher_id: string | null;
    }>) {
      if (!h.teacher_id) continue;
      out[h.teacher_id] = normalizeRoleAssignments([
        ...(out[h.teacher_id] || []),
        { role: 'teacher', mosqueId: h.mosque_id, halqaId: h.id },
      ]);
    }
    return out;
  } catch {
    return {};
  }
}

async function fetchComplexUserRoleAssignmentsMap(
  complexId: string
): Promise<Record<string, UserRoleAssignment[]>> {
  if (!complexId) return {};
  if (!supabase) return readLocalUserRoleAssignmentsMap(complexId);
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', `user_role_assignments:${complexId}`)
      .maybeSingle<{ value: string }>();
    if (!error && data?.value) {
      const parsed = parseUserRoleAssignmentsMapJson(data.value);
      writeLocalUserRoleAssignmentsMap(complexId, parsed);
      return parsed;
    }
    if (!error && !data) {
      writeLocalUserRoleAssignmentsMap(complexId, {});
      return {};
    }
  } catch {
    // fallback below
  }
  return readLocalUserRoleAssignmentsMap(complexId);
}

async function saveUserRoleAssignmentsMapEntries(
  complexId: string | null | undefined,
  updates: Record<string, UserRoleAssignment[] | null>
): Promise<void> {
  if (!complexId || Object.keys(updates).length === 0) return;
  const current = await fetchComplexUserRoleAssignmentsMap(complexId);
  let changed = false;
  const next: Record<string, UserRoleAssignment[]> = { ...current };

  for (const [uid, val] of Object.entries(updates)) {
    const normalized = Array.isArray(val) ? normalizeRoleAssignments(val) : [];
    const prev = next[uid] || [];
    if (normalized.length === 0) {
      if (uid in next) {
        delete next[uid];
        changed = true;
      }
    } else if (JSON.stringify(prev) !== JSON.stringify(normalized)) {
      next[uid] = normalized;
      changed = true;
    }
  }

  if (!changed) return;
  writeLocalUserRoleAssignmentsMap(complexId, next);
  if (!supabase) return;

  await supabase.from('app_settings').upsert(
    {
      key: `user_role_assignments:${complexId}`,
      value: JSON.stringify(next),
      description: 'خريطة تعدد الأدوار والمساجد لنفس الحساب الواحد',
    },
    { onConflict: 'key' }
  );
}

function hydrateUsersWithRoleAssignments(
  users: UserProfile[],
  assignmentsMap: Record<string, UserRoleAssignment[]>,
  halaqat?: Array<{ id: string; mosqueId: string; teacherId?: string | null }>
): UserProfile[] {
  const teacherHalaqatMap = new Map<string, Array<{ id: string; mosqueId: string }>>();
  if (Array.isArray(halaqat)) {
    for (const h of halaqat) {
      if (!h.teacherId || !h.mosqueId) continue;
      const list = teacherHalaqatMap.get(h.teacherId) || [];
      list.push({ id: h.id, mosqueId: h.mosqueId });
      teacherHalaqatMap.set(h.teacherId, list);
    }
  }

  return users.map((u) => {
    const storedExtras = assignmentsMap[u.id] || [];
    const tHalaqat = teacherHalaqatMap.get(u.id) || [];
    const syntheticFromHalaqat: UserRoleAssignment[] =
      u.role !== 'teacher'
        ? tHalaqat.map((h) => ({ role: 'teacher' as UserRole, mosqueId: h.mosqueId, halqaId: h.id }))
        : [];
    const mergedExtras = normalizeRoleAssignments([...storedExtras, ...syntheticFromHalaqat]);
    if (mergedExtras.length === 0) return u;

    const allExtraMosqueIds = mergedExtras
      .map((a) => a.mosqueId)
      .filter((id): id is string => Boolean(id));
    const mergedMosqueIds = normalizeMosqueIds(u.mosqueId, [
      ...(u.mosqueIds || []),
      ...allExtraMosqueIds,
    ]);

    return {
      ...u,
      roleAssignments: mergedExtras,
      ...(mergedMosqueIds.length > 0
        ? { mosqueId: u.mosqueId || mergedMosqueIds[0], mosqueIds: mergedMosqueIds }
        : {}),
    };
  });
}

async function hydrateSingleUserSession(user: UserProfile): Promise<UserProfile> {
  if (!user.complexId) return user;
  const [mosqueMap, roleAssignmentsMap, teacherHalaqatRes] = await Promise.all([
    fetchComplexUserMosqueMap(user.complexId),
    fetchComplexUserRoleAssignmentsMap(user.complexId),
    supabase
      ? supabase
          .from('halaqat')
          .select('id, mosque_id, teacher_id')
          .eq('complex_id', user.complexId)
          .eq('teacher_id', user.id)
      : Promise.resolve({
          data: [] as Array<{ id: string; mosque_id: string; teacher_id: string | null }>,
        }),
  ]);

  const teacherMosques = ((teacherHalaqatRes.data || []) as Array<{
    id: string;
    mosque_id: string;
    teacher_id: string | null;
  }>).map((h) => ({ id: h.id, mosqueId: h.mosque_id, teacherId: h.teacher_id }));

  const withMosques = hydrateUsersWithMosqueMap([user], mosqueMap, teacherMosques);
  const withRoles = hydrateUsersWithRoleAssignments(withMosques, roleAssignmentsMap, teacherMosques);
  return withRoles[0] || user;
}

async function insertPlatformUserSafe(payload: Record<string, unknown>) {
  if (!supabase) return { data: null, error: { message: 'قاعدة البيانات غير مهيأة.' } };
  let res = await supabase.from('platform_users').insert(payload).select('*').single<DbUserRow>();
  if (res.error && isSchemaError(res.error) && 'mosque_ids' in payload) {
    const rest = { ...payload };
    delete rest.mosque_ids;
    res = await supabase.from('platform_users').insert(rest).select('*').single<DbUserRow>();
  }
  return res;
}

async function updatePlatformUserSafe(id: string, patch: Record<string, unknown>) {
  if (!supabase) return { data: null, error: { message: 'قاعدة البيانات غير مهيأة.' } };
  let res = await supabase
    .from('platform_users')
    .update(patch)
    .eq('id', id)
    .select('*')
    .single<DbUserRow>();
  if (res.error && isSchemaError(res.error) && 'mosque_ids' in patch) {
    const rest = { ...patch };
    delete rest.mosque_ids;
    res = await supabase
      .from('platform_users')
      .update(rest)
      .eq('id', id)
      .select('*')
      .single<DbUserRow>();
  }
  return res;
}

/**
 * Resolve a القاعدة الأساسية-synced parent by phone from the mother light
 * copy (localStorage), creating/repairing his local platform_users row.
 * Linked students are matched locally by national id; their parent_phone
 * is filled (never overwritten) so واجهة أولياء الأمور shows exactly his
 * student(s). Disabled parent/student never signs in / never links.
 */
async function ensureSyncedParentLoginRow(phoneKey: string): Promise<DbUserRow | null> {
  if (!supabase || typeof localStorage === 'undefined') return null;
  let views;
  try {
    const raw = localStorage.getItem(MOTHER_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const state = JSON.parse(raw) as MotherSyncState;
    views = motherPeopleViews({
      people: state.people ?? {},
      assignments: state.assignments ?? {},
      complexes: state.complexes ?? {},
      mosques: state.mosques ?? {},
      deletedPersonIds: state.deletedPersonIds ?? {},
      lastAppliedSeq: state.lastAppliedSeq ?? 0,
    });
  } catch {
    return null;
  }
  const parentViews = views.filter(
    (v) =>
      v.primaryRole === 'parent' &&
      v.status === 'active' &&
      normalizePhoneLookupKey(v.phone) === phoneKey,
  );
  if (!parentViews.length) return null;
  const linkedIds = [...new Set(parentViews.flatMap((v) => v.linkedStudentIds))];
  const linkedStudents = views.filter(
    (v) => linkedIds.includes(v.motherId) && v.status === 'active',
  );
  const phone = normalizePhoneInput(parentViews[0].phone);
  const name =
    parentViews.map((v) => v.name.trim()).find(Boolean) ||
    autoParentName(linkedStudents.map((v) => v.name));

  // Local student rows for the linked mother students (by national id).
  const studentNids = linkedStudents
    .map((v) => normalizeArabicDigits(v.nationalId).replace(/\D/g, ''))
    .filter((n) => /^\d{10}$/.test(n));
  let localStudents: DbUserRow[] = [];
  if (studentNids.length) {
    const res = await supabase
      .from('platform_users')
      .select('*')
      .eq('role', 'student')
      .eq('is_active', true)
      .in('national_id', studentNids);
    if (!res.error && Array.isArray(res.data)) localStudents = res.data as DbUserRow[];
  }
  for (const stu of localStudents) {
    if (!normalizePhoneLookupKey(stu.parent_phone)) {
      await supabase.from('platform_users').update({ parent_phone: phone }).eq('id', stu.id);
    }
  }
  const complexId =
    localStudents[0]?.complex_id ??
    (parentViews[0].complexId && /^[0-9a-f-]{36}$/i.test(parentViews[0].complexId)
      ? parentViews[0].complexId
      : null);
  const mosqueId = localStudents[0]?.mosque_id ?? null;

  const parentsRes = await supabase
    .from('platform_users')
    .select('*')
    .eq('role', 'parent')
    .eq('is_trial', false);
  const existing = ((parentsRes.data || []) as DbUserRow[]).filter(
    (r) => normalizePhoneLookupKey(r.phone) === phoneKey,
  );
  const activeExisting = existing.find((r) => r.is_active);
  if (activeExisting) {
    const patch: Record<string, unknown> = {};
    if (!activeExisting.complex_id && complexId) patch.complex_id = complexId;
    if (!activeExisting.mosque_id && mosqueId) patch.mosque_id = mosqueId;
    if (Object.keys(patch).length) {
      await supabase.from('platform_users').update(patch).eq('id', activeExisting.id);
      return { ...activeExisting, ...patch } as DbUserRow;
    }
    return activeExisting;
  }
  if (existing.length) return null; // disabled local parent: never resurrect

  const parentNid = normalizeArabicDigits(parentViews[0].nationalId).replace(/\D/g, '');
  const usedRes = await supabase.from('platform_users').select('national_id');
  const usedNids = new Set(
    ((usedRes.data || []) as Array<{ national_id: string }>).map((r) => r.national_id),
  );
  const nid = allocateParentNationalId(
    phone,
    /^\d{10}$/.test(parentNid) ? parentNid : null,
    usedNids,
  );
  const inserted = await insertPlatformUserSafe({
    name,
    national_id: nid,
    phone,
    role: 'parent',
    role_title: ROLE_TO_LABEL.parent,
    complex_id: complexId,
    assigned_complex: localStudents[0]?.assigned_complex ?? parentViews[0].complexName ?? null,
    mosque_id: mosqueId,
    children_names: linkedStudents.map((v) => v.name).filter(Boolean).join('، ') || '—',
    attendance_status: 'غائب',
    arrival_method: 'لم يحضر بعد',
    recitation_status: 'لم يبدأ',
    has_tested: false,
    exam_questions: [],
    exam_mistakes: [],
    exam_evaluations: [],
    direct_token: generateDirectToken(),
    is_trial: false,
    is_active: true,
  });
  return inserted.data ?? null;
}

export async function authenticateByNationalId(credential: string): Promise<AuthResult> {
  const cleanId = normalizeArabicDigits(credential).replace(/[\s-]/g, '').trim();
  const isTenDigits = /^\d{10}$/.test(cleanId);
  const phoneKey = normalizePhoneLookupKey(cleanId);

  if (!isTenDigits && phoneKey.length < 8) {
    return {
      errorTitle: 'بيانات الدخول غير مكتملة',
      errorMessage:
        'يرجى إدخال رقم هوية صحيح من 10 أرقام، أو رقم الهاتف المسجل (مثال: 05XXXXXXXX).',
    };
  }

  if (!supabase) {
    return {
      errorTitle: 'قاعدة البيانات غير مهيأة',
      errorMessage: 'يرجى التأكد من إعدادات الاتصال بـ Supabase.',
    };
  }

  let existingRow: DbUserRow | null = null;
  let lookupError: { message?: string; code?: string; details?: string; hint?: string } | null = null;

  // 1) Try exact national_id match when 10 digits are entered
  if (isTenDigits) {
    const res = await supabase
      .from('platform_users')
      .select('*')
      .eq('national_id', cleanId)
      .maybeSingle<DbUserRow>();
    existingRow = res.data || null;
    lookupError = res.error;
  }

  // 2) Try phone-based login for eligible roles (system_admin -> admin_staff/edu_coordinator + parent)
  if (!lookupError && (!existingRow || existingRow.is_trial) && phoneKey.length >= 8) {
    const phoneRes = await supabase
      .from('platform_users')
      .select('*')
      .in('role', [
        ...PHONE_LOGIN_ELIGIBLE_ROLES,
        // Old/synced مدير منصة rows may store a variant role value.
        'platform_admin', 'platform_manager', 'super_admin',
        'مدير منصة', 'مدير المنصة', 'مدير النظام',
        'complex_admin', 'مدير مجمع',
      ])
      .eq('is_trial', false);

    if (phoneRes.error) {
      lookupError = phoneRes.error;
    } else {
      const candidateRows = (phoneRes.data || []) as DbUserRow[];
      const matchedRows = candidateRows.filter(
        (r) =>
          normalizePhoneLookupKey(r.phone) === phoneKey ||
          (r.national_id.startsWith('05') && normalizePhoneLookupKey(r.national_id) === phoneKey)
      );

      if (matchedRows.length > 0) {
        const activeMatches = matchedRows.filter((r) => r.is_active);
        if (activeMatches.length === 1) {
          existingRow = activeMatches[0];
        } else if (activeMatches.length > 1) {
          const allParents = activeMatches.every((r) => r.role === 'parent');
          if (allParents) {
            existingRow = activeMatches[0];
          } else {
            return {
              errorTitle: 'رقم الهاتف مرتبط بأكثر من حساب',
              errorMessage:
                'هذا الرقم مسجل لأكثر من حساب في المنصة؛ يرجى تسجيل الدخول برقم الهوية الوطنية لتحديد الحساب المطلوب.',
            };
          }
        } else {
          existingRow = matchedRows[0];
        }
      }
    }
  }

  // 3) If still not found by account phone, check if an active student has this parent_phone and auto-create the parent account on the spot
  if (!lookupError && (!existingRow || existingRow.is_trial) && phoneKey.length >= 8) {
    const stuRes = await supabase
      .from('platform_users')
      .select('complex_id, parent_phone')
      .eq('role', 'student')
      .eq('is_active', true)
      .eq('is_trial', false);

    if (!stuRes.error && stuRes.data) {
      const matchedStudent = (
        stuRes.data as Array<{ complex_id: string | null; parent_phone?: string | null }>
      ).find((s) => normalizePhoneLookupKey(s.parent_phone) === phoneKey);

      if (matchedStudent) {
        await syncMissingParentAccounts(matchedStudent.complex_id || undefined);
        const retryParentRes = await supabase
          .from('platform_users')
          .select('*')
          .eq('role', 'parent')
          .eq('is_trial', false);
        if (!retryParentRes.error && retryParentRes.data) {
          const matchedParents = (retryParentRes.data as DbUserRow[]).filter(
            (r) => normalizePhoneLookupKey(r.phone) === phoneKey
          );
          existingRow = matchedParents.find((r) => r.is_active) || matchedParents[0] || null;
        }
      }
    }
  }

  // 3b) Parent synced from القاعدة الأساسية (auto-created there with his
  // student) may have no local row yet: his phone + linked student ids
  // from the mother light copy create/repair the local parent row, link
  // the student(s) by parent_phone, and sign him into واجهة أولياء الأمور.
  if (!lookupError && (!existingRow || existingRow.is_trial) && phoneKey.length >= 8) {
    existingRow = await ensureSyncedParentLoginRow(phoneKey);
  }

  if (lookupError) {
    return {
      errorTitle: 'تعذر التحقق من البيانات',
      errorMessage: formatDbError(lookupError, 'حدث خطأ أثناء الاتصال بقاعدة البيانات.'),
      schemaMissing: isSchemaError(lookupError),
    };
  }

  if (!existingRow || existingRow.is_trial) {
    const looksLikePhone =
      phoneKey.length >= 8 &&
      (cleanId.startsWith('0') || cleanId.startsWith('+') || cleanId.startsWith('966') || !isTenDigits);
    return {
      errorTitle: looksLikePhone
        ? 'رقم الهاتف غير مسجل للدخول'
        : 'الهوية أو الهاتف غير مسجل في المنصة',
      errorMessage: looksLikePhone
        ? `لم يُعثر على حساب مؤهل للدخول برقم الهاتف ${cleanId}. تأكد من تسجيل الرقم في بيانات الحساب أو أدخل رقم الهوية.`
        : `لم يُعثر على رقم الهوية أو الهاتف ${cleanId} ضمن قوائم المستخدمين المسجلين. تواصل مع مدير النظام.`,
    };
  }

  if (!existingRow.is_active) {
    return {
      errorTitle: 'الحساب موقوف',
      errorMessage: 'تم إيقاف صلاحية الدخول لهذا الحساب من قِبل مدير النظام.',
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

  const mappedUser = await hydrateSingleUserSession(
    mapDbUser({
      ...existingRow,
      last_login_at: nowIso,
      last_seen_at: nowIso,
      is_online: true,
      direct_token: token,
    })
  );
  if (mappedUser.complexId) {
    broadcastComplexTableEvent(mappedUser.complexId, 'platform_users', 'upsert', {
      id: mappedUser.id,
      record: mappedUser,
      label: `دخول ${mappedUser.name}`,
    });
  }

  return { user: mappedUser };
}

export async function authenticateByDirectLink(
  nationalId: string,
  token: string
): Promise<AuthResult> {
  const cleanId = normalizeArabicDigits(nationalId).replace(/[\s-]/g, '').trim();
  const cleanToken = token.trim();

  if (cleanId.length < 6 || !cleanToken || cleanToken.length < 4) {
    return {
      errorTitle: 'رابط الدخول المباشر غير صالح',
      errorMessage: 'يرجى التحقق من اكتمال رابط الدخول أو تسجيل الدخول برقم الهوية أو الجوال.',
    };
  }

  if (!supabase) {
    return {
      errorTitle: 'قاعدة البيانات غير مهيأة',
      errorMessage: 'يرجى التأكد من إعدادات الاتصال بـ Supabase.',
    };
  }

  let { data: row, error } = await supabase
    .from('platform_users')
    .select('*')
    .eq('national_id', cleanId)
    .eq('direct_token', cleanToken)
    .maybeSingle<DbUserRow>();

  if (!error && !row) {
    // Login id may be the phone (مدير منصة added by link/phone only):
    // match the token against phone-normalized rows instead of failing.
    const phoneKey = normalizePhoneLookupKey(cleanId);
    if (phoneKey.length >= 8) {
      const byToken = await supabase
        .from('platform_users')
        .select('*')
        .eq('direct_token', cleanToken)
        .eq('is_trial', false);
      if (!byToken.error && Array.isArray(byToken.data)) {
        row =
          (byToken.data as DbUserRow[]).find(
            (r) =>
              normalizePhoneLookupKey(r.phone) === phoneKey ||
              normalizePhoneLookupKey(r.national_id) === phoneKey,
          ) ?? null;
      }
    }
  }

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

  const mappedUser = await hydrateSingleUserSession(
    mapDbUser({
      ...row,
      last_login_at: nowIso,
      last_seen_at: nowIso,
      is_online: true,
    })
  );
  if (mappedUser.complexId) {
    broadcastComplexTableEvent(mappedUser.complexId, 'platform_users', 'upsert', {
      id: mappedUser.id,
      record: mappedUser,
      label: `دخول ${mappedUser.name}`,
    });
  }

  return { user: mappedUser };
}

export async function fetchCurrentUserSession(userId: string): Promise<AuthResult> {
  if (!supabase || !userId) {
    return {};
  }

  const { data: row, error } = await supabase
    .from('platform_users')
    .select('*')
    .eq('id', userId)
    .maybeSingle<DbUserRow>();

  if (error) {
    return {
      errorTitle: 'تعذر تحديث الجلسة',
      errorMessage: formatDbError(error, 'تعذر التحقق من بيانات الحساب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (!row || row.is_trial || !row.is_active) {
    return {
      errorTitle: 'انتهت صلاحية الجلسة',
      errorMessage: 'تم إيقاف الحساب أو إزالته من قِبل مدير النظام.',
    };
  }

  return { user: await hydrateSingleUserSession(mapDbUser(row)) };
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
  const { data } = await supabase
    .from('platform_users')
    .update({ is_online: false })
    .eq('id', userId)
    .select('complex_id')
    .maybeSingle<{ complex_id: string | null }>();
  if (data?.complex_id) {
    broadcastComplexTableEvent(data.complex_id, 'platform_users', 'refresh');
  }
}

export async function fetchLivePlatformStats(): Promise<ServiceResult<LivePlatformStats>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [usersRes, complexesRes, assignmentsByUser] = await Promise.all([
    supabase
      .from('platform_users')
      .select('id, role, is_online, last_seen_at, is_active, is_trial')
      .eq('is_trial', false)
      .eq('is_active', true),
    supabase.from('complexes').select('id', { count: 'exact', head: true }),
    fetchAllRoleAssignmentsByUserId(),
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
    // Counted in EACH role he holds, like the role lists.
    const roles = getPersonRoles({
      id: r.id,
      role: r.role,
      roleAssignments: assignmentsByUser[r.id] || [],
    });
    if (roles.includes('student')) {
      studentsTotal++;
      if (online) studentsOnline++;
    }
    if (roles.includes('teacher')) {
      teachersTotal++;
      if (online) teachersOnline++;
    }
    if (roles.some((role) => supervisorRoles.has(role))) {
      supervisorsTotal++;
      if (online) supervisorsOnline++;
    }
    if (roles.includes('complex_manager')) {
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

  const [complexesRes, mosquesRes, usersRes, assignmentsByUser] = await Promise.all([
    supabase.from('complexes').select('*').order('created_at', { ascending: false }),
    supabase.from('mosques').select('id, complex_id'),
    supabase
      .from('platform_users')
      .select('id, name, national_id, role, complex_id')
      .eq('is_trial', false),
    fetchAllRoleAssignmentsByUserId(),
  ]);

  if (complexesRes.error) {
    return {
      error: formatDbError(complexesRes.error, 'تعذر تحميل المجمعات.'),
      schemaMissing: isSchemaError(complexesRes.error),
    };
  }

  const complexes = (complexesRes.data || []) as DbComplexRow[];
  const mosques = (mosquesRes.data || []) as Array<{ id: string; complex_id: string }>;
  const rawUsers = (usersRes.data || []) as Array<{
    id: string;
    name: string;
    national_id: string;
    role: UserRole;
    complex_id: string | null;
  }>;
  const users = rawUsers.map((u) => ({
    ...u,
    roleAssignments: assignmentsByUser[u.id] || [],
  }));

  const userById = new Map(users.map((u) => [u.id, u]));
  const supervisorRoles = new Set<UserRole>([
    'edu_supervisor',
    'admin_supervisor',
    'edu_coordinator',
    'admin_staff',
  ]);

  const records: ComplexRecord[] = complexes.map((c) => {
    // A complex may have MORE THAN ONE manager: every platform_users row
    // with role complex_manager (or a variant) assigned to this complex,
    // plus the legacy complexes.manager_id pointer. No unique constraint.
    const managers = peopleInRole(users, 'complex_manager').filter(
      (u) => u.complex_id === c.id || u.id === c.manager_id,
    );
    const mgr = managers[0] ?? (c.manager_id ? userById.get(c.manager_id) : undefined);
    const cMosques = mosques.filter((m) => m.complex_id === c.id).length;
    const cUsers = users.filter((u) => u.complex_id === c.id);

    return {
      id: c.id,
      name: c.name,
      managerId: mgr?.id ?? c.manager_id,
      managerIds: managers.map((m) => m.id),
      managerNames: managers.map((m) => m.name),
      managerName: managers.length ? managers.map((m) => m.name).join('، ') : mgr?.name,
      managerNationalId: mgr?.national_id?.trim(),
      mosquesCount: cMosques,
      supervisorsCount: countPeopleInRole(cUsers, [...supervisorRoles]),
      teachersCount: countPeopleInRole(cUsers, 'teacher'),
      parentsCount: countPeopleInRole(cUsers, 'parent'),
      studentsCount: countPeopleInRole(cUsers, 'student'),
      createdAt: c.created_at,
    };
  });

  return { data: records };
}

export async function createComplex(
  name: string,
  managerId?: string | string[] | null
): Promise<ServiceResult<ComplexRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = name.trim();
  if (!cleanName) return { error: 'يرجى كتابة اسم المجمع.' };
  // More than one manager per complex is allowed; complexes.manager_id
  // stays as the legacy first-manager pointer only.
  const managerIds = (Array.isArray(managerId) ? managerId : managerId ? [managerId] : [])
    .filter((id) => id && !id.startsWith('mother:'));

  const { data, error } = await supabase
    .from('complexes')
    .insert({ name: cleanName, manager_id: managerIds[0] || null })
    .select('*')
    .single<DbComplexRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إنشاء المجمع.'),
      schemaMissing: isSchemaError(error),
    };
  }

  for (const mid of managerIds) {
    await supabase
      .from('platform_users')
      .update({ complex_id: data.id, assigned_complex: cleanName })
      .eq('id', mid);
  }

  return {
    data: {
      id: data.id,
      name: data.name,
      managerId: data.manager_id,
      managerIds,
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
  managerId?: string | string[] | null
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = name.trim();
  if (!cleanName) return { error: 'يرجى كتابة اسم المجمع.' };
  // MANY managers per complex: the array is the full local manager set;
  // a bare string keeps the old single-manager call working. Synthetic
  // mother: ids are scoped in القاعدة الأساسية, never written locally.
  const managerIds = (Array.isArray(managerId) ? managerId : managerId ? [managerId] : [])
    .filter((mid) => mid && !mid.startsWith('mother:'));

  const { error } = await supabase
    .from('complexes')
    .update({ name: cleanName, manager_id: managerIds[0] || null })
    .eq('id', id);

  if (error) {
    return { error: formatDbError(error, 'تعذر تعديل بيانات المجمع.') };
  }

  for (const mid of managerIds) {
    await supabase
      .from('platform_users')
      .update({ complex_id: id, assigned_complex: cleanName })
      .eq('id', mid);
  }
  if (Array.isArray(managerId)) {
    // Unassign local complex managers removed from the selection.
    const { data: current } = await supabase
      .from('platform_users')
      .select('id, role')
      .eq('complex_id', id);
    for (const row of (current || []) as Array<{ id: string; role: string }>) {
      if (
        normalizeComplexManagerRole(row.role) === 'complex_manager' &&
        !managerIds.includes(row.id)
      ) {
        await supabase
          .from('platform_users')
          .update({ complex_id: null, assigned_complex: null })
          .eq('id', row.id);
      }
    }
  }
  if (managerIds.length) {
    broadcastComplexTableEvent(id, 'platform_users', 'refresh');
  }
  broadcastComplexTableEvent(id, 'complexes', 'refresh', { label: cleanName });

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
    data: rows.map(mapDbMosque),
  };
}

export async function createMosque(input: {
  complexId: string;
  name: string;
  location: string;
  mosqueType: MosqueType;
  branchName: string;
  latitude?: number | null;
  longitude?: number | null;
  address?: string;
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
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      address: input.address?.trim() || location,
    })
    .select('*')
    .single<DbMosqueRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إضافة المسجد.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mapped = mapDbMosque(data);
  broadcastComplexTableEvent(mapped.complexId, 'mosques', 'upsert', {
    id: mapped.id,
    record: mapped,
    label: mapped.name,
  });
  return {
    data: mapped,
  };
}

export async function updateMosque(
  id: string,
  input: {
    name: string;
    location: string;
    mosqueType: MosqueType;
    branchName: string;
    latitude?: number | null;
    longitude?: number | null;
    address?: string;
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const name = input.name.trim();
  const location = input.location.trim();
  if (!name || !location) return { error: 'يرجى كتابة اسم المسجد وموقعه.' };

  const patch: Record<string, unknown> = {
    name,
    location,
    mosque_type: input.mosqueType,
    branch_name: input.branchName.trim() || '—',
  };
  if (input.latitude !== undefined) patch.latitude = input.latitude;
  if (input.longitude !== undefined) patch.longitude = input.longitude;
  if (input.address !== undefined) patch.address = input.address.trim();

  const { data, error } = await supabase
    .from('mosques')
    .update(patch)
    .eq('id', id)
    .select('*')
    .maybeSingle<DbMosqueRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تعديل بيانات المسجد.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (data) {
    const mapped = mapDbMosque(data);
    broadcastComplexTableEvent(mapped.complexId, 'mosques', 'upsert', {
      id: mapped.id,
      record: mapped,
      label: mapped.name,
    });
  }
  return {};
}

export async function deleteMosque(id: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('mosques')
    .delete()
    .eq('id', id)
    .select('complex_id')
    .maybeSingle<{ complex_id: string }>();
  if (error) return { error: formatDbError(error, 'تعذر حذف المسجد.') };
  if (data?.complex_id) {
    const map = await fetchComplexUserMosqueMap(data.complex_id);
    const updates: Record<string, string[] | null> = {};
    for (const [uid, ids] of Object.entries(map)) {
      if (ids.includes(id)) {
        const filtered = ids.filter((mid) => mid !== id);
        updates[uid] = filtered.length > 0 ? filtered : null;
      }
    }
    if (Object.keys(updates).length > 0) {
      await saveUserMosqueMapEntries(data.complex_id, updates);
    }
    broadcastComplexTableEvent(data.complex_id, 'mosques', 'delete', { id });
    broadcastComplexTableEvent(data.complex_id, 'platform_users', 'refresh');
  }
  return {};
}

function hasStudentsMissingParents(rows: DbUserRow[]): boolean {
  const parentPhoneKeys = new Set<string>();
  const parentNids = new Set<string>();
  for (const r of rows) {
    if (r.role !== 'parent' || r.is_trial) continue;
    parentNids.add(r.national_id);
    const pk = normalizePhoneLookupKey(r.phone);
    if (pk) parentPhoneKeys.add(pk);
    if (!pk && r.national_id.startsWith('05')) {
      const nk = normalizePhoneLookupKey(r.national_id);
      if (nk) parentPhoneKeys.add(nk);
    }
  }
  for (const s of rows) {
    if (s.role !== 'student' || s.is_trial) continue;
    const pk = normalizePhoneLookupKey(s.parent_phone);
    const pNid = (s.parent_national_id || '').trim();
    if (pk) {
      if (!parentPhoneKeys.has(pk) && !(/^\d{10}$/.test(pNid) && parentNids.has(pNid))) {
        return true;
      }
    } else if (/^\d{10}$/.test(pNid) && !parentNids.has(pNid)) {
      return true;
    }
  }
  return false;
}

export async function fetchAllAccounts(): Promise<ServiceResult<UserProfile[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const [usersRes, allMosqueMaps, halaqatRes] = await Promise.all([
    supabase
      .from('platform_users')
      .select('*')
      .eq('is_trial', false)
      .order('created_at', { ascending: false }),
    fetchAllUserMosqueMaps(),
    supabase.from('halaqat').select('id, mosque_id, teacher_id').not('teacher_id', 'is', null),
  ]);

  if (usersRes.error) {
    return {
      error: formatDbError(usersRes.error, 'تعذر تحميل الحسابات.'),
      schemaMissing: isSchemaError(usersRes.error),
    };
  }

  const rows = (usersRes.data || []) as DbUserRow[];
  scheduleLegacyPhoneBackfill({ users: rows });
  const teacherHalaqat = (
    (halaqatRes.data || []) as Array<{ id: string; mosque_id: string; teacher_id: string | null }>
  ).map((h) => ({ id: h.id, mosqueId: h.mosque_id, teacherId: h.teacher_id }));
  let mapped = hydrateUsersWithMosqueMap(rows.map(mapDbUser), allMosqueMaps, teacherHalaqat);
  if (hasStudentsMissingParents(rows)) {
    const createdParents = await syncMissingParentAccounts();
    if (createdParents.length > 0) {
      const existingIds = new Set(mapped.map((u) => u.id));
      const newOnes = createdParents.filter((p) => !existingIds.has(p.id));
      mapped = [...newOnes, ...mapped];
    }
  }

  return { data: mapped };
}

export function normalizeArabicLookupText(val: string | null | undefined): string {
  return String(val || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ـ—–\-/|•,:،()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function findMosqueMatchByText(
  mosques: Array<{ id: string; name: string }>,
  rawText: string | null | undefined
): { id: string; name: string } | null {
  const norm = normalizeArabicLookupText(rawText);
  if (!norm || mosques.length === 0) return null;

  const segments = String(rawText || '')
    .split(/[—–\-/|•,،]+/)
    .map((s) => normalizeArabicLookupText(s))
    .filter(Boolean);

  // 1. Exact match on full text or segment
  for (const m of mosques) {
    const mn = normalizeArabicLookupText(m.name);
    if (!mn) continue;
    if (norm === mn || segments.includes(mn)) return m;
  }
  // 2. Contains match
  let best: { id: string; name: string } | null = null;
  let bestScore = 0;
  for (const m of mosques) {
    const mn = normalizeArabicLookupText(m.name);
    if (!mn) continue;
    if (norm.includes(mn) || mn.includes(norm) || segments.some((s) => s.includes(mn) || mn.includes(s))) {
      const score = mn.length;
      if (score > bestScore) {
        bestScore = score;
        best = m;
      }
    }
  }
  return best;
}

function findHalqaMatchByText<
  T extends { id: string; mosqueId: string; name: string; teacherId?: string | null }
>(
  halaqat: T[],
  rawText: string | null | undefined,
  preferredMosqueId?: string | null,
  requireUnassignedForTeacher?: boolean,
  currentTeacherId?: string
): T | null {
  const norm = normalizeArabicLookupText(rawText);
  if (!norm || halaqat.length === 0) return null;

  const segments = String(rawText || '')
    .split(/[—–\-/|•,،]+/)
    .map((s) => normalizeArabicLookupText(s))
    .filter(Boolean);

  const candidates = halaqat.filter((h) => {
    if (preferredMosqueId && h.mosqueId !== preferredMosqueId) return false;
    if (requireUnassignedForTeacher && h.teacherId && h.teacherId !== currentTeacherId) return false;
    return true;
  });

  const pool = candidates.length > 0 ? candidates : halaqat;

  for (const h of pool) {
    if (requireUnassignedForTeacher && h.teacherId && h.teacherId !== currentTeacherId) continue;
    const hn = normalizeArabicLookupText(h.name);
    if (!hn) continue;
    if (norm === hn || segments.includes(hn)) return h;
  }

  let best: T | null = null;
  let bestScore = 0;
  for (const h of pool) {
    if (requireUnassignedForTeacher && h.teacherId && h.teacherId !== currentTeacherId) continue;
    const hn = normalizeArabicLookupText(h.name);
    if (!hn) continue;
    if (norm.includes(hn) || hn.includes(norm) || segments.some((s) => s.includes(hn) || hn.includes(s))) {
      const score = hn.length + (preferredMosqueId && h.mosqueId === preferredMosqueId ? 100 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = h;
      }
    }
  }
  return best;
}

const complexIntegrityLocks = new Map<string, Promise<unknown>>();

export async function repairComplexMosqueAndHalqaLinks(input: {
  complexId: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  mosqueMap?: Record<string, string[]>;
}): Promise<{ halaqat: HalqaRecord[]; users: UserProfile[]; repairedCount: number }> {
  if (!supabase || !input.complexId || input.mosques.length === 0) {
    return { halaqat: input.halaqat, users: input.users, repairedCount: 0 };
  }

  const runRepair = async () => {
    const sb = supabase!;
    const mosques = input.mosques;
    const mosqueById = new Map(mosques.map((m) => [m.id, m]));
    const mainMosque =
      mosques.find((m) => m.mosqueType === 'مسجد رئيسي') || mosques[0] || null;

    const mosqueMap = input.mosqueMap ?? (await fetchComplexUserMosqueMap(input.complexId));
    const halaqat: HalqaRecord[] = input.halaqat.map((h) => ({ ...h }));
    const halqaById = new Map(halaqat.map((h) => [h.id, h]));
    const users: UserProfile[] = hydrateUsersWithMosqueMap(
      input.users.map((u) => ({ ...u })),
      mosqueMap,
      halaqat
    );

    const changedUserIds = new Set<string>();
    const changedHalqaTeacherIds = new Set<string>();
    const mosqueMapUpdates: Record<string, string[] | null> = {};
    let repairedCount = 0;

    // 1. Validate existing user mosqueIds / halqaId & synchronize halqa.teacherId <-> teacher user
    const teacherById = new Map<string, UserProfile>();
    for (const u of users) {
      if (u.role === 'teacher') teacherById.set(u.id, u);
      const validIds = normalizeMosqueIds(u.mosqueId, u.mosqueIds).filter((id) =>
        mosqueById.has(id)
      );
      if (isMultiMosqueRole(u.role)) {
        const prevIds = normalizeMosqueIds(u.mosqueId, u.mosqueIds);
        if (JSON.stringify(prevIds) !== JSON.stringify(validIds)) {
          u.mosqueIds = validIds.length > 0 ? validIds : undefined;
          u.mosqueId = validIds[0] || undefined;
          mosqueMapUpdates[u.id] = validIds.length > 0 ? validIds : null;
          changedUserIds.add(u.id);
        }
      } else if (u.mosqueId && !mosqueById.has(u.mosqueId)) {
        u.mosqueId = undefined;
        u.mosqueIds = undefined;
        changedUserIds.add(u.id);
      }
      if (u.halqaId && !halqaById.has(u.halqaId)) {
        u.halqaId = undefined;
        changedUserIds.add(u.id);
      }
    }

    // Enforce max ONE halqa per (teacherId, mosqueId) across the complex, while allowing multiple mosques per teacher!
    const claimedTeacherMosqueKeys = new Set<string>();
    const teacherHalaqatMap = new Map<string, HalqaRecord[]>();
    for (const h of halaqat) {
      if (!h.teacherId) continue;
      const t = teacherById.get(h.teacherId);
      const tmKey = `${h.teacherId}::${h.mosqueId}`;
      if (!t || claimedTeacherMosqueKeys.has(tmKey)) {
        h.teacherId = null;
        changedHalqaTeacherIds.add(h.id);
        repairedCount += 1;
        continue;
      }
      claimedTeacherMosqueKeys.add(tmKey);
      const list = teacherHalaqatMap.get(t.id) || [];
      list.push(h);
      teacherHalaqatMap.set(t.id, list);
    }

    // If teacher has halqaId and that halqa has no teacherId yet (and teacher doesn't already own another halqa in that same mosque), link halqa -> teacher
    for (const t of teacherById.values()) {
      if (!t.halqaId) continue;
      const h = halqaById.get(t.halqaId);
      if (!h) continue;
      const tmKey = `${t.id}::${h.mosqueId}`;
      if (!h.teacherId && !claimedTeacherMosqueKeys.has(tmKey)) {
        h.teacherId = t.id;
        claimedTeacherMosqueKeys.add(tmKey);
        const list = teacherHalaqatMap.get(t.id) || [];
        list.push(h);
        teacherHalaqatMap.set(t.id, list);
        changedHalqaTeacherIds.add(h.id);
        repairedCount += 1;
      } else if (h.teacherId && h.teacherId !== t.id) {
        t.halqaId = undefined;
        changedUserIds.add(t.id);
        repairedCount += 1;
      }
    }

    // Synchronize each teacher's primary halqaId / halqaName / mosqueIds from all their owned halaqat
    for (const t of teacherById.values()) {
      const owned = teacherHalaqatMap.get(t.id) || [];
      if (owned.length === 0) continue;

      const ownedMosqueIds = owned.map((h) => h.mosqueId);
      const mergedMosques = normalizeMosqueIds(
        t.mosqueId && ownedMosqueIds.includes(t.mosqueId) ? t.mosqueId : ownedMosqueIds[0],
        [...(t.mosqueIds || []), ...ownedMosqueIds]
      ).filter((id) => mosqueById.has(id));

      const primaryHalqa =
        (t.halqaId && owned.find((h) => h.id === t.halqaId)) || owned[0];
      const expectedHalqaName = owned.map((h) => h.name).join('، ');
      const prevIds = normalizeMosqueIds(t.mosqueId, t.mosqueIds);

      if (
        t.halqaId !== primaryHalqa.id ||
        t.halqaName !== expectedHalqaName ||
        t.mosqueId !== mergedMosques[0] ||
        JSON.stringify(prevIds) !== JSON.stringify(mergedMosques)
      ) {
        t.halqaId = primaryHalqa.id;
        t.halqaName = expectedHalqaName;
        t.mosqueId = mergedMosques[0];
        t.mosqueIds = mergedMosques;
        mosqueMapUpdates[t.id] = mergedMosques;
        changedUserIds.add(t.id);
        repairedCount += 1;
      }
    }

    // If student has halqaId -> enforce single mosqueId & halqaName from halqa
    for (const u of users) {
      if (u.role !== 'student' || !u.halqaId) continue;
      const h = halqaById.get(u.halqaId);
      if (!h) continue;
      if (u.mosqueId !== h.mosqueId || u.halqaName !== h.name) {
        u.mosqueId = h.mosqueId;
        u.mosqueIds = [h.mosqueId];
        u.halqaName = h.name;
        changedUserIds.add(u.id);
        repairedCount += 1;
      }
    }

    // 2. Repair Edu Coordinators & Admin Staff (must have >= 1 valid mosqueId, preserve multi-mosque assignments)
    for (const u of users) {
      const isMosqueBoundStaff =
        u.role === 'edu_coordinator' || u.role === 'coordinator' || u.role === 'admin_staff';
      if (!isMosqueBoundStaff) continue;
      const validIds = normalizeMosqueIds(u.mosqueId, u.mosqueIds).filter((id) =>
        mosqueById.has(id)
      );
      if (validIds.length > 0) {
        const expectedLabel = validIds
          .map((id) => mosqueById.get(id)?.name)
          .filter(Boolean)
          .join('، ');
        if (
          u.mosqueId !== validIds[0] ||
          JSON.stringify(u.mosqueIds || []) !== JSON.stringify(validIds) ||
          (validIds.length > 1 && u.halqaName !== expectedLabel)
        ) {
          u.mosqueId = validIds[0];
          u.mosqueIds = validIds;
          if (expectedLabel && (!u.halqaName || validIds.length > 1 || normalizeArabicLookupText(u.halqaName) === 'غير محدد')) {
            u.halqaName = expectedLabel;
          }
          mosqueMapUpdates[u.id] = validIds;
          changedUserIds.add(u.id);
          repairedCount += 1;
        }
        continue;
      }

      const matched =
        findMosqueMatchByText(mosques, u.halqaName) ||
        findMosqueMatchByText(mosques, u.assignedCommittee) ||
        mainMosque;
      if (matched) {
        u.mosqueId = matched.id;
        u.mosqueIds = [matched.id];
        if (!u.halqaName || normalizeArabicLookupText(u.halqaName) === 'غير محدد') {
          u.halqaName = matched.name;
        }
        mosqueMapUpdates[u.id] = [matched.id];
        changedUserIds.add(u.id);
        repairedCount += 1;
      }
    }

    // Track student counts per halqa for balanced fallback assignment
    const halqaStudentCount = new Map<string, number>();
    for (const h of halaqat) halqaStudentCount.set(h.id, 0);
    for (const u of users) {
      if (u.role === 'student' && u.halqaId && halqaStudentCount.has(u.halqaId)) {
        halqaStudentCount.set(u.halqaId, (halqaStudentCount.get(u.halqaId) || 0) + 1);
      }
    }

    const ensureAutoHalqaInMosque = async (
      mosqueId: string,
      preferredName: string,
      teacherId: string | null
    ): Promise<HalqaRecord | null> => {
      const { data: created, error } = await sb
        .from('halaqat')
        .insert({
          complex_id: input.complexId,
          mosque_id: mosqueId,
          name: preferredName.trim() || 'الحلقة الأساسية',
          teacher_id: teacherId,
        })
        .select('*')
        .maybeSingle<DbHalqaRow>();
      if (error || !created) return null;
      const mapped = mapDbHalqa(created);
      halaqat.push(mapped);
      halqaById.set(mapped.id, mapped);
      halqaStudentCount.set(mapped.id, 0);
      return mapped;
    };

    // 3. Repair orphaned Teachers (must have mosqueId + halqaId)
    for (const u of users) {
      if (u.role !== 'teacher') continue;
      const owned = teacherHalaqatMap.get(u.id) || [];
      if (owned.length > 0 || (u.halqaId && halqaById.has(u.halqaId))) continue;

      const guessedMosque =
        (u.mosqueId && mosqueById.get(u.mosqueId)) ||
        findMosqueMatchByText(mosques, u.halqaName) ||
        mainMosque;
      if (!guessedMosque) continue;

      let targetHalqa =
        findHalqaMatchByText(halaqat, u.halqaName, guessedMosque.id, true, u.id) ||
        halaqat.find((h) => h.mosqueId === guessedMosque.id && !h.teacherId) ||
        null;

      if (!targetHalqa) {
        const cleanSeg = String(u.halqaName || '')
          .split(/[—–\-/|•]+/)
          .map((s) => s.trim())
          .filter((s) => s && normalizeArabicLookupText(s) !== normalizeArabicLookupText(guessedMosque.name) && normalizeArabicLookupText(s) !== 'غير محدد')
          .pop();
        const autoName = cleanSeg || `حلقة ${u.name.split(/\s+/)[0] || 'الحفظ'}`;
        targetHalqa = await ensureAutoHalqaInMosque(guessedMosque.id, autoName, u.id);
      }

      if (targetHalqa) {
        u.halqaId = targetHalqa.id;
        u.mosqueId = targetHalqa.mosqueId;
        u.mosqueIds = normalizeMosqueIds(targetHalqa.mosqueId, u.mosqueIds);
        u.halqaName = targetHalqa.name;
        mosqueMapUpdates[u.id] = u.mosqueIds;
        changedUserIds.add(u.id);
        if (targetHalqa.teacherId !== u.id) {
          targetHalqa.teacherId = u.id;
          changedHalqaTeacherIds.add(targetHalqa.id);
        }
        repairedCount += 1;
      }
    }

    // 4. Repair orphaned/mismatched Students (must have mosqueId + halqaId)
    for (const u of users) {
      if (u.role !== 'student') continue;
      if (u.halqaId && halqaById.has(u.halqaId)) continue;

      const guessedMosque =
        (u.mosqueId && mosqueById.get(u.mosqueId)) ||
        findMosqueMatchByText(mosques, u.halqaName) ||
        mainMosque;
      if (!guessedMosque) continue;

      let targetHalqa = findHalqaMatchByText(halaqat, u.halqaName, guessedMosque.id, false) || null;
      if (!targetHalqa) {
        const mosqueHalaqatList = halaqat
          .filter((h) => h.mosqueId === guessedMosque.id)
          .sort((a, b) => (halqaStudentCount.get(a.id) || 0) - (halqaStudentCount.get(b.id) || 0));
        targetHalqa = mosqueHalaqatList[0] || null;
      }
      if (!targetHalqa) {
        targetHalqa = await ensureAutoHalqaInMosque(guessedMosque.id, 'الحلقة الأساسية', null);
      }
      if (targetHalqa) {
        u.halqaId = targetHalqa.id;
        u.mosqueId = targetHalqa.mosqueId;
        u.mosqueIds = [targetHalqa.mosqueId];
        u.halqaName = targetHalqa.name;
        halqaStudentCount.set(targetHalqa.id, (halqaStudentCount.get(targetHalqa.id) || 0) + 1);
        changedUserIds.add(u.id);
        repairedCount += 1;
      }
    }

    // 5. Link Parents to their child's mosqueId if missing
    const studentList = users.filter((u) => u.role === 'student' && u.mosqueId);
    for (const u of users) {
      if (u.role !== 'parent') continue;
      if (u.mosqueId && mosqueById.has(u.mosqueId)) continue;
      const pPhoneKey = normalizePhoneLookupKey(u.phone);
      const child = studentList.find(
        (st) =>
          (pPhoneKey && normalizePhoneLookupKey(st.parentPhone) === pPhoneKey) ||
          (u.nationalId && st.parentNationalId === u.nationalId)
      );
      if (child?.mosqueId) {
        u.mosqueId = child.mosqueId;
        changedUserIds.add(u.id);
        repairedCount += 1;
      }
    }

    // 6. Persist repaired rows to DB
    if (changedHalqaTeacherIds.size > 0) {
      for (const hid of changedHalqaTeacherIds) {
        const h = halqaById.get(hid);
        if (!h) continue;
        await sb.from('halaqat').update({ teacher_id: h.teacherId || null }).eq('id', h.id);
      }
    }
    if (Object.keys(mosqueMapUpdates).length > 0) {
      await saveUserMosqueMapEntries(input.complexId, mosqueMapUpdates);
    }
    if (changedUserIds.size > 0) {
      const userMap = new Map(users.map((u) => [u.id, u]));
      for (const uid of changedUserIds) {
        const u = userMap.get(uid);
        if (!u) continue;
        await updatePlatformUserSafe(u.id, {
          mosque_id: u.mosqueId || null,
          mosque_ids: u.mosqueIds || (u.mosqueId ? [u.mosqueId] : []),
          halqa_id: u.halqaId || null,
          halqa_name: u.halqaName || null,
        });
      }
    }

    return { halaqat, users, repairedCount };
  };

  const prevLock = complexIntegrityLocks.get(input.complexId);
  const nextPromise = (prevLock ? prevLock.catch(() => undefined) : Promise.resolve()).then(() =>
    runRepair()
  );
  complexIntegrityLocks.set(input.complexId, nextPromise);
  try {
    return await nextPromise;
  } finally {
    if (complexIntegrityLocks.get(input.complexId) === nextPromise) {
      complexIntegrityLocks.delete(input.complexId);
    }
  }
}

async function resolveAndValidateRoleAssignment(input: {
  role: UserRole;
  complexId?: string | null;
  mosqueId?: string | null;
  mosqueIds?: string[] | null;
  halqaId?: string | null;
  halqaIds?: string[] | null;
  halqaName?: string | null;
  excludeUserId?: string;
}): Promise<{
  error?: string;
  mosqueId: string | null;
  mosqueIds: string[];
  halqaId: string | null;
  halqaIds: string[];
  halqaName: string | null;
}> {
  const needsMosqueOnly =
    input.role === 'edu_coordinator' ||
    input.role === 'coordinator' ||
    input.role === 'admin_staff';
  const needsHalqa = input.role === 'teacher' || input.role === 'student';

  if (!needsMosqueOnly && !needsHalqa) {
    const ids = normalizeMosqueIds(input.mosqueId, input.mosqueIds);
    const hIds = Array.from(
      new Set([input.halqaId, ...(input.halqaIds || [])].filter((x): x is string => Boolean(x)))
    );
    return {
      mosqueId: ids[0] || null,
      mosqueIds: ids,
      halqaId: hIds[0] || null,
      halqaIds: hIds,
      halqaName: input.halqaName?.trim() || null,
    };
  }

  if (!supabase) {
    return {
      error: 'قاعدة البيانات غير مهيأة.',
      mosqueId: null,
      mosqueIds: [],
      halqaId: null,
      halqaIds: [],
      halqaName: null,
    };
  }

  if (!input.complexId) {
    return {
      error: 'يجب ربط الحساب بمجمع قرآني أولاً لتحديد المسجد والحلقة.',
      mosqueId: null,
      mosqueIds: [],
      halqaId: null,
      halqaIds: [],
      halqaName: null,
    };
  }

  const [{ data: mRows }, { data: hRows }] = await Promise.all([
    supabase
      .from('mosques')
      .select('id, name, complex_id, mosque_type, location, branch_name, created_at')
      .eq('complex_id', input.complexId),
    supabase
      .from('halaqat')
      .select('id, complex_id, mosque_id, name, teacher_id, created_at')
      .eq('complex_id', input.complexId),
  ]);

  const mosques = (mRows || []) as Array<{ id: string; name: string }>;
  const halaqat = ((hRows || []) as DbHalqaRow[]).map(mapDbHalqa);
  const mosqueById = new Map(mosques.map((m) => [m.id, m]));
  const halqaById = new Map(halaqat.map((h) => [h.id, h]));

  if (mosques.length === 0) {
    return {
      error: 'لا توجد مساجد مسجلة في هذا المجمع بعد — أضف مسجداً أولاً.',
      mosqueId: null,
      mosqueIds: [],
      halqaId: null,
      halqaIds: [],
      halqaName: null,
    };
  }

  if (needsMosqueOnly) {
    const requestedIds = Array.isArray(input.mosqueIds)
      ? normalizeMosqueIds(null, input.mosqueIds)
      : normalizeMosqueIds(input.mosqueId, null);
    let validIds = requestedIds.filter((id) => mosqueById.has(id));
    if (validIds.length === 0 && input.mosqueId && mosqueById.has(input.mosqueId)) {
      validIds = [input.mosqueId];
    }
    if (validIds.length === 0) {
      const byText = findMosqueMatchByText(mosques, input.halqaName);
      if (byText) validIds = [byText.id];
    }
    if (validIds.length === 0) {
      return {
        error:
          input.role === 'admin_staff'
            ? 'اختيار المسجد التابع له إلزامي لحساب الإداري (يمكنك اختيار مسجد واحد أو أكثر).'
            : 'اختيار المسجد التابع له إلزامي للمنسق التعليمي (يمكنك اختيار مسجد واحد أو أكثر).',
        mosqueId: null,
        mosqueIds: [],
        halqaId: null,
        halqaIds: [],
        halqaName: null,
      };
    }
    const label = validIds
      .map((id) => mosqueById.get(id)?.name)
      .filter(Boolean)
      .join('، ');
    return {
      mosqueId: validIds[0],
      mosqueIds: validIds,
      halqaId: null,
      halqaIds: [],
      halqaName: label || input.halqaName?.trim() || null,
    };
  }

  if (input.role === 'teacher') {
    const requestedMosqueIds = Array.isArray(input.mosqueIds)
      ? normalizeMosqueIds(null, input.mosqueIds).filter((id) => mosqueById.has(id))
      : input.mosqueId && mosqueById.has(input.mosqueId)
      ? [input.mosqueId]
      : [];

    const requestedHalqaIds = Array.isArray(input.halqaIds)
      ? Array.from(new Set(input.halqaIds.filter((id): id is string => Boolean(id && id.trim()))))
      : input.halqaId
      ? [input.halqaId]
      : [];

    const resolvedHalaqat: HalqaRecord[] = [];
    for (const hid of requestedHalqaIds) {
      const h = halqaById.get(hid);
      if (h) resolvedHalaqat.push(h);
    }

    if (resolvedHalaqat.length === 0 && input.halqaName) {
      const fallbackHalqa = findHalqaMatchByText(
        halaqat,
        input.halqaName,
        requestedMosqueIds[0] || null,
        true,
        input.excludeUserId
      );
      if (fallbackHalqa) resolvedHalaqat.push(fallbackHalqa);
    }

    if (resolvedHalaqat.length === 0) {
      return {
        error: 'إلحاق المعلم بمسجد وحلقة شرط إلزامي — يرجى اختيار المسجد والحلقة.',
        mosqueId: null,
        mosqueIds: [],
        halqaId: null,
        halqaIds: [],
        halqaName: null,
      };
    }

    const seenHalqaMosques = new Set<string>();
    for (const h of resolvedHalaqat) {
      if (h.teacherId && h.teacherId !== input.excludeUserId) {
        return {
          error: `الحلقة «${h.name}» مرتبطة بالفعل بمعلم آخر.`,
          mosqueId: null,
          mosqueIds: [],
          halqaId: null,
          halqaIds: [],
          halqaName: null,
        };
      }
      if (seenHalqaMosques.has(h.mosqueId)) {
        return {
          error: 'لا يمكن ربط المعلم بأكثر من حلقة واحدة داخل نفس المسجد.',
          mosqueId: null,
          mosqueIds: [],
          halqaId: null,
          halqaIds: [],
          halqaName: null,
        };
      }
      seenHalqaMosques.add(h.mosqueId);
      if (requestedMosqueIds.length > 0 && !requestedMosqueIds.includes(h.mosqueId)) {
        return {
          error: `الحلقة «${h.name}» لا تتبع للمساجد المحددة للمعلم.`,
          mosqueId: null,
          mosqueIds: [],
          halqaId: null,
          halqaIds: [],
          halqaName: null,
        };
      }
    }

    if (requestedMosqueIds.length > 0) {
      const missingMosque = requestedMosqueIds.find((mid) => !seenHalqaMosques.has(mid));
      if (missingMosque) {
        const mName = mosqueById.get(missingMosque)?.name || '';
        return {
          error: `يرجى تحديد حلقة للمعلم داخل مسجد «${mName}» أو إلغاء تحديد المسجد.`,
          mosqueId: null,
          mosqueIds: [],
          halqaId: null,
          halqaIds: [],
          halqaName: null,
        };
      }
    }

    const finalMosqueIds = normalizeMosqueIds(
      resolvedHalaqat[0].mosqueId,
      resolvedHalaqat.map((h) => h.mosqueId)
    );
    return {
      mosqueId: finalMosqueIds[0],
      mosqueIds: finalMosqueIds,
      halqaId: resolvedHalaqat[0].id,
      halqaIds: resolvedHalaqat.map((h) => h.id),
      halqaName: resolvedHalaqat.map((h) => h.name).join('، '),
    };
  }

  // student: single mosque and halqa strictly mandatory
  const resolvedMosqueId = input.mosqueId && mosqueById.has(input.mosqueId) ? input.mosqueId : '';
  let resolvedHalqa = input.halqaId ? halqaById.get(input.halqaId) || null : null;

  if (!resolvedHalqa && input.halqaName) {
    resolvedHalqa = findHalqaMatchByText(
      halaqat,
      input.halqaName,
      resolvedMosqueId || null,
      false,
      input.excludeUserId
    );
  }

  if (!resolvedHalqa) {
    return {
      error: 'إلحاق الطالب بمسجد وحلقة شرط إلزامي — يرجى اختيار المسجد والحلقة.',
      mosqueId: null,
      mosqueIds: [],
      halqaId: null,
      halqaIds: [],
      halqaName: null,
    };
  }

  if (resolvedMosqueId && resolvedHalqa.mosqueId !== resolvedMosqueId) {
    return {
      error: 'الحلقة المختارة لا تتبع للمسجد المحدد — يرجى اختيار حلقة داخل نفس المسجد.',
      mosqueId: null,
      mosqueIds: [],
      halqaId: null,
      halqaIds: [],
      halqaName: null,
    };
  }

  return {
    mosqueId: resolvedHalqa.mosqueId,
    mosqueIds: [resolvedHalqa.mosqueId],
    halqaId: resolvedHalqa.id,
    halqaIds: [resolvedHalqa.id],
    halqaName: resolvedHalqa.name,
  };
}

export async function fetchComplexUsers(complexId: string): Promise<ServiceResult<UserProfile[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const [usersRes, mosquesRes, halaqatRes, mosqueMap] = await Promise.all([
    supabase
      .from('platform_users')
      .select('*')
      .eq('complex_id', complexId)
      .eq('is_trial', false)
      .order('created_at', { ascending: false }),
    supabase
      .from('mosques')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: true }),
    supabase
      .from('halaqat')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: true }),
    fetchComplexUserMosqueMap(complexId),
  ]);

  if (usersRes.error) {
    return {
      error: formatDbError(usersRes.error, 'تعذر تحميل أعضاء المجمع.'),
      schemaMissing: isSchemaError(usersRes.error),
    };
  }

  const mosques = ((mosquesRes.data || []) as DbMosqueRow[]).map(mapDbMosque);
  const halaqat = ((halaqatRes.data || []) as DbHalqaRow[]).map(mapDbHalqa);
  const rawUsers = hydrateUsersWithMosqueMap(
    ((usersRes.data || []) as DbUserRow[]).map(mapDbUser),
    mosqueMap,
    halaqat
  );

  if (mosques.length > 0 && rawUsers.length > 0) {
    const repaired = await repairComplexMosqueAndHalqaLinks({
      complexId,
      mosques,
      halaqat,
      users: rawUsers,
      mosqueMap,
    });
    return { data: repaired.users };
  }

  return { data: rawUsers };
}

export interface UpsertAccountInput {
  name: string;
  nationalId: string;
  age?: number | null;
  phone?: string;
  parentPhone?: string;
  role: UserRole;
  roleTitle?: string;
  complexId?: string | null;
  mosqueId?: string | null;
  mosqueIds?: string[] | null;
  halqaId?: string | null;
  halqaIds?: string[] | null;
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
  // A stale UI sending the removed mosque-admin role creates an «إداري».
  input = { ...input, role: normalizeLegacyAdminRole(input.role) };
  const cleanName = input.name.trim();
  let cleanId = normalizeArabicDigits(input.nationalId).replace(/\D/g, '').trim();
  let cleanPhone = normalizePhoneInput(input.phone);

  if (!cleanName) return { error: 'يرجى كتابة الاسم الكامل.' };

  if (input.role === 'parent') {
    if (!cleanPhone && /^\d{10}$/.test(cleanId) && cleanId.startsWith('0')) {
      cleanPhone = normalizePhoneInput(cleanId);
    }
    const phoneKey = normalizePhoneLookupKey(cleanPhone);
    if (!phoneKey && !/^\d{10}$/.test(cleanId)) {
      return { error: 'يرجى إدخال رقم جوال صحيح لولي الأمر (مثال: 05XXXXXXXX).' };
    }
    if (phoneKey) {
      const { data: existingParents } = await supabase
        .from('platform_users')
        .select('id, phone')
        .eq('role', 'parent')
        .eq('is_trial', false);
      const duplicateParent = (
        (existingParents || []) as Array<{ id: string; phone?: string | null }>
      ).find((p) => normalizePhoneLookupKey(p.phone) === phoneKey);
      if (duplicateParent) {
        return { error: 'رقم الجوال هذا مسجل مسبقاً لحساب ولي أمر آخر.' };
      }
    }
    if (!/^\d{10}$/.test(cleanId)) {
      const { data: existingNids } = await supabase
        .from('platform_users')
        .select('national_id');
      const usedSet = new Set(
        ((existingNids || []) as Array<{ national_id: string }>).map((r) => r.national_id)
      );
      cleanId = allocateParentNationalId(cleanPhone, null, usedSet);
    }
  } else {
    if (!/^\d{10}$/.test(cleanId)) {
      return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
    }
  }

  if (input.role === 'student') {
    const parsedAge = Number(input.age);
    if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
      return { error: 'عمر الطالب إلزامي (بين 4 و 80 سنة) للتوزيع المتقارب في العمر.' };
    }
    // Parent mobile mandatory for every student; student mobile optional.
    const cleanParentPhone = normalizePhoneInput(input.parentPhone);
    if (!cleanParentPhone || cleanParentPhone.replace(/\D/g, '').length < 9) {
      return { error: 'رقم جوال ولي الأمر إلزامي لكل طالب (وجوال الطالب اختياري).' };
    }
  }

  const assignment = await resolveAndValidateRoleAssignment({
    role: input.role,
    complexId: input.complexId,
    mosqueId: input.mosqueId,
    mosqueIds: input.mosqueIds,
    halqaId: input.halqaId,
    halqaIds: input.halqaIds,
    halqaName: input.halqaName,
  });
  if (assignment.error) {
    return { error: assignment.error };
  }

  const token = generateDirectToken();
  const roleTitle = input.roleTitle?.trim() || ROLE_TO_LABEL[input.role] || input.role;

  const insertPayload: Record<string, unknown> = {
    name: cleanName,
    national_id: cleanId,
    phone: cleanPhone,
    role: input.role,
    role_title: roleTitle,
    complex_id: input.complexId || null,
    mosque_id: assignment.mosqueId,
    mosque_ids: assignment.mosqueIds,
    halqa_id: assignment.halqaId,
    quran_committee_id: input.quranCommitteeId || null,
    assigned_complex: input.assignedComplex?.trim() || null,
    halqa_name: assignment.halqaName,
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
  };
  if (input.age !== undefined && input.age !== null && Number.isFinite(Number(input.age))) {
    insertPayload.age = Math.round(Number(input.age));
  }
  if (input.parentPhone !== undefined && input.parentPhone !== null) {
    insertPayload.parent_phone = normalizePhoneInput(input.parentPhone);
  }

  const { data, error } = await insertPlatformUserSafe(insertPayload);

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إنشاء الحساب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mappedBase = mapDbUser(data);
  const mapped: UserProfile = {
    ...mappedBase,
    mosqueId: assignment.mosqueId ?? mappedBase.mosqueId,
    mosqueIds:
      assignment.mosqueIds.length > 0 ? assignment.mosqueIds : mappedBase.mosqueIds,
  };

  if (mapped.complexId && isMultiMosqueRole(mapped.role)) {
    await saveUserMosqueMapEntries(mapped.complexId, {
      [mapped.id]: assignment.mosqueIds.length > 0 ? assignment.mosqueIds : null,
    });
  }

  if (mapped.role === 'teacher' && assignment.halqaIds.length > 0) {
    await syncTeacherHalaqatLinks(mapped.id, assignment.halqaIds);
  }
  if (mapped.complexId) {
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
      label: mapped.name,
    });
  }

  if (mapped.role === 'student' && (mapped.parentPhone || mapped.parentNationalId)) {
    await ensureParentAccountForStudent(mapped);
  }

  return { data: mapped };
}

export async function updateAccount(
  id: string,
  input: Partial<UpsertAccountInput>
): Promise<ServiceResult<UserProfile>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  if (input.role) input = { ...input, role: normalizeLegacyAdminRole(input.role) };

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const n = input.name.trim();
    if (!n) return { error: 'يرجى كتابة الاسم الكامل.' };
    patch.name = n;
  }
  if (input.nationalId !== undefined) {
    const nid = normalizeArabicDigits(input.nationalId).replace(/\D/g, '').trim();
    if (input.role === 'parent') {
      if (nid) {
        if (!/^\d{10}$/.test(nid)) {
          return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
        }
        patch.national_id = nid;
      }
    } else {
      if (!/^\d{10}$/.test(nid)) {
        return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
      }
      patch.national_id = nid;
    }
  }
  if (input.phone !== undefined) {
    const formattedPhone = normalizePhoneInput(input.phone);
    if (input.role === 'parent') {
      if (!isValidPhoneInput(formattedPhone)) {
        return { error: 'يرجى إدخال رقم جوال صحيح لولي الأمر (مثال: 05XXXXXXXX).' };
      }
      const phoneKey = normalizePhoneLookupKey(formattedPhone);
      if (phoneKey) {
        const { data: existingParents } = await supabase
          .from('platform_users')
          .select('id, phone')
          .eq('role', 'parent')
          .eq('is_trial', false)
          .neq('id', id);
        const duplicateParent = (
          (existingParents || []) as Array<{ id: string; phone?: string | null }>
        ).find((p) => normalizePhoneLookupKey(p.phone) === phoneKey);
        if (duplicateParent) {
          return { error: 'رقم الجوال هذا مسجل مسبقاً لحساب ولي أمر آخر.' };
        }
      }
    }
    patch.phone = formattedPhone;
  }
  if (input.parentPhone !== undefined || input.role === 'student') {
    // A student's parent mobile can never be emptied/invalidated, and
    // becoming a student requires one. Student's own mobile is optional.
    const nextParentPhone =
      input.parentPhone !== undefined ? normalizePhoneInput(input.parentPhone) : null;
    const nextParentValid =
      nextParentPhone !== null && nextParentPhone.replace(/\D/g, '').length >= 9;
    if (!nextParentValid) {
      const { data: curRow } = await supabase
        .from('platform_users')
        .select('role, parent_phone')
        .eq('id', id)
        .maybeSingle<{ role: UserRole; parent_phone?: string | null }>();
      const effectiveRole = input.role ?? curRow?.role;
      const effectiveParentPhone =
        nextParentPhone !== null ? nextParentPhone : curRow?.parent_phone || '';
      if (
        effectiveRole === 'student' &&
        normalizePhoneInput(effectiveParentPhone).replace(/\D/g, '').length < 9
      ) {
        return { error: 'رقم جوال ولي الأمر إلزامي لكل طالب ولا يمكن تركه فارغاً.' };
      }
    }
  }
  if (input.parentPhone !== undefined) {
    patch.parent_phone = normalizePhoneInput(input.parentPhone);
  }
  if (input.age !== undefined) {
    patch.age =
      input.age !== null && Number.isFinite(Number(input.age))
        ? Math.round(Number(input.age))
        : null;
  }
  if (input.role !== undefined) {
    patch.role = input.role;
    patch.role_title = input.roleTitle?.trim() || ROLE_TO_LABEL[input.role] || input.role;
  }
  if (input.complexId !== undefined) patch.complex_id = input.complexId || null;
  if (input.mosqueId !== undefined) patch.mosque_id = input.mosqueId || null;
  if (input.mosqueIds !== undefined) {
    patch.mosque_ids = Array.isArray(input.mosqueIds) ? input.mosqueIds : [];
  }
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

  const touchesRoleOrAssignment =
    input.role !== undefined ||
    input.complexId !== undefined ||
    input.mosqueId !== undefined ||
    input.mosqueIds !== undefined ||
    input.halqaId !== undefined ||
    input.halqaIds !== undefined ||
    input.halqaName !== undefined;

  let existingUserBefore: DbUserRow | null = null;
  let resolvedAssignmentMosqueIds: string[] = [];
  let resolvedAssignmentHalqaIds: string[] = [];

  if (touchesRoleOrAssignment) {
    const { data: curRow } = await supabase
      .from('platform_users')
      .select('*')
      .eq('id', id)
      .maybeSingle<DbUserRow>();
    existingUserBefore = curRow || null;

    if (existingUserBefore) {
      const effectiveRole = input.role ?? existingUserBefore.role;
      const effectiveComplexId =
        input.complexId !== undefined ? input.complexId : existingUserBefore.complex_id;
      const existingMap = effectiveComplexId
        ? await fetchComplexUserMosqueMap(effectiveComplexId)
        : {};
      const existingMosqueIds = normalizeMosqueIds(
        existingUserBefore.mosque_id,
        [...parseStringArray(existingUserBefore.mosque_ids), ...(existingMap[id] || [])]
      );
      const effectiveMosqueId =
        input.mosqueId !== undefined ? input.mosqueId : existingUserBefore.mosque_id;
      const effectiveMosqueIds =
        input.mosqueIds !== undefined
          ? input.mosqueIds
          : input.mosqueId !== undefined
          ? input.mosqueId
            ? [input.mosqueId]
            : []
          : existingMosqueIds;
      const effectiveHalqaId =
        input.halqaId !== undefined ? input.halqaId : existingUserBefore.halqa_id;
      const effectiveHalqaName =
        input.halqaName !== undefined ? input.halqaName : existingUserBefore.halqa_name;

      let effectiveHalqaIds = input.halqaIds;
      if (effectiveHalqaIds === undefined && effectiveRole === 'teacher') {
        if (input.halqaId !== undefined) {
          effectiveHalqaIds = input.halqaId ? [input.halqaId] : [];
        } else if (effectiveComplexId) {
          const { data: teacherHalaqat } = await supabase
            .from('halaqat')
            .select('id')
            .eq('complex_id', effectiveComplexId)
            .eq('teacher_id', id);
          effectiveHalqaIds = ((teacherHalaqat || []) as Array<{ id: string }>).map((h) => h.id);
          if (effectiveHalqaIds.length === 0 && effectiveHalqaId) {
            effectiveHalqaIds = [effectiveHalqaId];
          }
        }
      }

      const assignment = await resolveAndValidateRoleAssignment({
        role: effectiveRole,
        complexId: effectiveComplexId,
        mosqueId: effectiveMosqueId,
        mosqueIds: effectiveMosqueIds,
        halqaId: effectiveHalqaId,
        halqaIds: effectiveHalqaIds,
        halqaName: effectiveHalqaName,
        excludeUserId: id,
      });
      if (assignment.error) {
        return { error: assignment.error };
      }
      resolvedAssignmentMosqueIds = assignment.mosqueIds;
      resolvedAssignmentHalqaIds = assignment.halqaIds;
      patch.mosque_id = assignment.mosqueId;
      patch.mosque_ids = assignment.mosqueIds;
      patch.halqa_id = assignment.halqaId;
      patch.halqa_name = assignment.halqaName;
    }
  }

  const { data, error } = await updatePlatformUserSafe(id, patch);

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر تعديل بيانات الحساب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mappedBase = mapDbUser(data);
  const effectiveMapIds =
    touchesRoleOrAssignment && existingUserBefore
      ? resolvedAssignmentMosqueIds
      : mappedBase.mosqueIds || [];

  const mapped: UserProfile = {
    ...mappedBase,
    mosqueId: effectiveMapIds[0] ?? mappedBase.mosqueId,
    mosqueIds: effectiveMapIds.length > 0 ? effectiveMapIds : mappedBase.mosqueIds,
  };

  if (existingUserBefore?.complex_id && existingUserBefore.complex_id !== mapped.complexId) {
    await saveUserMosqueMapEntries(existingUserBefore.complex_id, { [mapped.id]: null });
    await saveUserRoleAssignmentsMapEntries(existingUserBefore.complex_id, { [mapped.id]: null });
  }
  if (mapped.complexId && touchesRoleOrAssignment) {
    await saveUserMosqueMapEntries(mapped.complexId, {
      [mapped.id]:
        isMultiMosqueRole(mapped.role) && effectiveMapIds.length > 0 ? effectiveMapIds : null,
    });
  }

  if (mapped.role === 'teacher') {
    if (touchesRoleOrAssignment) {
      await syncTeacherHalaqatLinks(mapped.id, resolvedAssignmentHalqaIds);
    }
  } else if (existingUserBefore?.role === 'teacher' && mapped.complexId) {
    const roleMap = await fetchComplexUserRoleAssignmentsMap(mapped.complexId);
    const keepsTeacherRole = (roleMap[mapped.id] || []).some((a) => a.role === 'teacher');
    if (!keepsTeacherRole) {
      await syncTeacherHalaqatLinks(mapped.id, []);
    }
  }

  if (mapped.complexId) {
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
      label: mapped.name,
    });
  }

  if (
    mapped.role === 'student' &&
    (input.parentPhone !== undefined || input.parentNationalId !== undefined) &&
    (mapped.parentPhone || mapped.parentNationalId)
  ) {
    await ensureParentAccountForStudent(mapped);
  }

  return { data: mapped };
}

export async function deleteAccount(id: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('platform_users')
    .delete()
    .eq('id', id)
    .select('complex_id')
    .maybeSingle<{ complex_id: string | null }>();
  if (error) return { error: formatDbError(error, 'تعذر حذف الحساب.') };
  if (data?.complex_id) {
    await saveUserMosqueMapEntries(data.complex_id, { [id]: null });
    await saveUserRoleAssignmentsMapEntries(data.complex_id, { [id]: null });
    broadcastComplexTableEvent(data.complex_id, 'platform_users', 'delete', { id });
  }
  return {};
}

export interface ExistingAccountMatch {
  user: UserProfile;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  sameComplex: boolean;
  complexName?: string;
}

export async function findExistingAccountByNationalId(
  nationalId: string,
  expectedComplexId?: string | null
): Promise<ServiceResult<ExistingAccountMatch | null>> {
  if (!supabase) return { data: null };
  const cleanId = normalizeArabicDigits(nationalId).replace(/\D/g, '').trim();
  if (!/^\d{10}$/.test(cleanId)) return { data: null };

  const { data: row, error } = await supabase
    .from('platform_users')
    .select('*')
    .eq('national_id', cleanId)
    .eq('is_trial', false)
    .maybeSingle<DbUserRow>();

  if (error || !row) return { data: null };

  const baseUser = mapDbUser(row);
  const hydratedUser = await hydrateSingleUserSession(baseUser);
  const userComplexId = hydratedUser.complexId || null;

  let mosques: MosqueRecord[] = [];
  let halaqat: HalqaRecord[] = [];
  let complexName = hydratedUser.assignedComplex || undefined;

  if (userComplexId) {
    const [mRes, hRes, cRes] = await Promise.all([
      supabase.from('mosques').select('*').eq('complex_id', userComplexId),
      supabase.from('halaqat').select('*').eq('complex_id', userComplexId),
      supabase.from('complexes').select('name').eq('id', userComplexId).maybeSingle<{ name: string }>(),
    ]);
    mosques = ((mRes.data || []) as DbMosqueRow[]).map(mapDbMosque);
    halaqat = ((hRes.data || []) as DbHalqaRow[]).map((h) => ({
      id: h.id,
      complexId: h.complex_id,
      mosqueId: h.mosque_id,
      name: h.name,
      teacherId: h.teacher_id,
      createdAt: h.created_at,
    }));
    if (cRes.data?.name) complexName = cRes.data.name;
  }

  return {
    data: {
      user: hydratedUser,
      mosques,
      halaqat,
      sameComplex: Boolean(expectedComplexId && userComplexId === expectedComplexId),
      complexName,
    },
  };
}

export async function attachExistingUserToRoleAndMosque(input: {
  existingUserId: string;
  complexId: string;
  role: UserRole;
  mosqueIds?: string[];
  halqaIds?: string[];
  halqaByMosque?: Record<string, string>;
  syncSharedProfile?: boolean;
  name?: string;
  phone?: string;
  removeDraftId?: string;
}): Promise<ServiceResult<UserProfile>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { data: existingRow, error: fetchErr } = await supabase
    .from('platform_users')
    .select('*')
    .eq('id', input.existingUserId)
    .maybeSingle<DbUserRow>();

  if (fetchErr || !existingRow) {
    return { error: 'تعذر العثور على الحساب المسجل مسبقاً.' };
  }

  if (existingRow.complex_id && existingRow.complex_id !== input.complexId) {
    return { error: 'هذا الرقم مسجل في مجمع قرآني آخر.' };
  }

  if (
    input.role === 'student' &&
    normalizePhoneInput(existingRow.parent_phone).replace(/\D/g, '').length < 9
  ) {
    return { error: 'رقم جوال ولي الأمر إلزامي لكل طالب قبل ربطه كطالب.' };
  }

  const targetMosqueIds = normalizeMosqueIds(null, input.mosqueIds || []);
  const targetHalqaIds = Array.from(new Set((input.halqaIds || []).filter(Boolean)));

  // Validate teacher halaqat aren't already taken by a DIFFERENT teacher
  if (input.role === 'teacher' && targetHalqaIds.length > 0) {
    const { data: hRows } = await supabase
      .from('halaqat')
      .select('id, name, mosque_id, teacher_id')
      .in('id', targetHalqaIds);
    for (const h of (hRows || []) as Array<{
      id: string;
      name: string;
      mosque_id: string;
      teacher_id: string | null;
    }>) {
      if (h.teacher_id && h.teacher_id !== existingRow.id) {
        return { error: `الحلقة «${h.name}» مرتبطة بالفعل بمعلم آخر.` };
      }
    }
  }

  const [mosqueMap, roleAssignmentsMap] = await Promise.all([
    fetchComplexUserMosqueMap(input.complexId),
    fetchComplexUserRoleAssignmentsMap(input.complexId),
  ]);

  const nowIso = new Date().toISOString();
  const existingAssignments = roleAssignmentsMap[existingRow.id] || [];
  const nextAssignments: UserRoleAssignment[] = [...existingAssignments];

  // Ensure the primary role assignment is also preserved if not already present
  if (isComplexWideRole(existingRow.role as UserRole)) {
    nextAssignments.push({
      role: existingRow.role as UserRole,
      mosqueId: null,
      halqaId: null,
    });
  } else {
    const baseMids = normalizeMosqueIds(
      existingRow.mosque_id,
      Array.isArray(existingRow.mosque_ids) ? (existingRow.mosque_ids as string[]) : []
    );
    for (const mid of baseMids) {
      nextAssignments.push({
        role: existingRow.role as UserRole,
        mosqueId: mid,
        halqaId:
          existingRow.role === 'teacher' && mid === existingRow.mosque_id
            ? existingRow.halqa_id || null
            : null,
      });
    }
  }

  // Add the new role + mosque + halqa assignment(s)
  if (isComplexWideRole(input.role)) {
    nextAssignments.push({
      role: input.role,
      mosqueId: null,
      halqaId: null,
      addedAt: nowIso,
    });
  } else if (input.role === 'teacher') {
    if (targetMosqueIds.length > 0) {
      for (const mid of targetMosqueIds) {
        const hid = input.halqaByMosque?.[mid] || null;
        nextAssignments.push({
          role: 'teacher',
          mosqueId: mid,
          halqaId: hid,
          addedAt: nowIso,
        });
      }
    } else if (targetHalqaIds.length > 0) {
      for (const hid of targetHalqaIds) {
        nextAssignments.push({
          role: 'teacher',
          mosqueId: null,
          halqaId: hid,
          addedAt: nowIso,
        });
      }
    }
  } else if (targetMosqueIds.length > 0) {
    for (const mid of targetMosqueIds) {
      nextAssignments.push({
        role: input.role,
        mosqueId: mid,
        halqaId: null,
        addedAt: nowIso,
      });
    }
  } else {
    nextAssignments.push({
      role: input.role,
      mosqueId: null,
      halqaId: null,
      addedAt: nowIso,
    });
  }

  const normalizedNextAssignments = normalizeRoleAssignments(nextAssignments);
  await saveUserRoleAssignmentsMapEntries(input.complexId, {
    [existingRow.id]: normalizedNextAssignments,
  });

  // Merge all mosqueIds on the single account so it stays discoverable in every mosque
  const prevMosqueIds = normalizeMosqueIds(existingRow.mosque_id, [
    ...(Array.isArray(existingRow.mosque_ids) ? (existingRow.mosque_ids as string[]) : []),
    ...(mosqueMap[existingRow.id] || []),
  ]);
  const mergedMosqueIds = normalizeMosqueIds(existingRow.mosque_id, [
    ...prevMosqueIds,
    ...targetMosqueIds,
  ]);

  if (mergedMosqueIds.length > 0) {
    await saveUserMosqueMapEntries(input.complexId, {
      [existingRow.id]: mergedMosqueIds,
    });
  }

  // Link any newly selected halaqat for teacher role WITHOUT unlinking existing ones in other mosques
  if (input.role === 'teacher' && targetHalqaIds.length > 0) {
    const { error: hLinkErr } = await supabase
      .from('halaqat')
      .update({ teacher_id: existingRow.id })
      .in('id', targetHalqaIds);
    if (hLinkErr) {
      return { error: formatDbError(hLinkErr, 'تعذر ربط المعلم بالحلقة الجديدة.') };
    }
  }

  // Update the SINGLE platform_users row (shared profile sync if requested)
  const patch: Record<string, unknown> = {
    mosque_ids: mergedMosqueIds,
  };
  if (!existingRow.mosque_id && mergedMosqueIds[0]) {
    patch.mosque_id = mergedMosqueIds[0];
  }
  if (input.syncSharedProfile) {
    if (input.name?.trim()) patch.name = input.name.trim();
    if (input.phone !== undefined) patch.phone = normalizePhoneInput(input.phone);
  }

  const { data: updatedRow, error: updErr } = await updatePlatformUserSafe(existingRow.id, patch);
  if (updErr || !updatedRow) {
    return { error: formatDbError(updErr, 'تعذر تحديث ارتباط الحساب.') };
  }

  if (input.removeDraftId && isSpreadsheetDraftId(input.removeDraftId)) {
    const draftsRes = await fetchComplexSpreadsheetDrafts(input.complexId);
    const currentDrafts = draftsRes.data || [];
    const remaining = currentDrafts.filter((d) => d.id !== input.removeDraftId);
    if (remaining.length !== currentDrafts.length) {
      await saveComplexSpreadsheetDrafts(input.complexId, remaining);
    }
  }

  const hydrated = await hydrateSingleUserSession(mapDbUser(updatedRow));
  broadcastComplexTableEvent(input.complexId, 'halaqat', 'refresh');
  broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');

  return { data: hydrated };
}

export async function findSpreadsheetDraftByNationalId(
  nationalId: string,
  complexId: string,
  excludeDraftId?: string | null
): Promise<ServiceResult<UserProfile | null>> {
  if (!complexId) return { data: null };
  const cleanId = normalizeArabicDigits(nationalId).replace(/\D/g, '').trim();
  if (!/^\d{10}$/.test(cleanId)) return { data: null };
  const draftsRes = await fetchComplexSpreadsheetDrafts(complexId);
  const drafts = draftsRes.data || [];
  const match = drafts.find(
    (d) =>
      d.id !== excludeDraftId &&
      !isPlaceholderNationalId(d.nationalId, d.role) &&
      d.nationalId === cleanId
  );
  return { data: match || null };
}

export async function attachExistingDraftToRoleAndMosque(input: {
  existingDraftId: string;
  sourceDraftId?: string;
  complexId: string;
  role: UserRole;
  mosqueIds?: string[];
  halqaIds?: string[];
  halqaByMosque?: Record<string, string>;
  syncSharedProfile?: boolean;
  name?: string;
  phone?: string;
}): Promise<ServiceResult<SpreadsheetRowMutationResult>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const draftsRes = await fetchComplexSpreadsheetDrafts(input.complexId);
  const allDrafts = draftsRes.data || [];
  const targetIndex = allDrafts.findIndex((d) => d.id === input.existingDraftId);
  if (targetIndex === -1) {
    return { error: 'تعذر العثور على الصف المسجل مسبقاً في الجدول.' };
  }

  const existingDraft = allDrafts[targetIndex];
  const targetMosqueIds = normalizeMosqueIds(null, input.mosqueIds || []);
  const targetHalqaIds = Array.from(new Set((input.halqaIds || []).filter(Boolean)));

  // Validate teacher halaqat aren't already taken by a DIFFERENT teacher or draft
  if (input.role === 'teacher' && targetHalqaIds.length > 0) {
    const { data: hRows } = await supabase
      .from('halaqat')
      .select('id, name, mosque_id, teacher_id')
      .in('id', targetHalqaIds);
    for (const h of (hRows || []) as Array<{
      id: string;
      name: string;
      mosque_id: string;
      teacher_id: string | null;
    }>) {
      if (h.teacher_id) {
        return { error: `الحلقة «${h.name}» مرتبطة بالفعل بمعلم آخر.` };
      }
      const draftHolder = allDrafts.find(
        (d) =>
          d.id !== existingDraft.id &&
          d.id !== input.sourceDraftId &&
          d.role === 'teacher' &&
          d.halqaId === h.id
      );
      if (draftHolder) {
        return { error: `الحلقة «${h.name}» محجوزة بالفعل للمعلم «${draftHolder.name}».` };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const nextAssignments: UserRoleAssignment[] = [...(existingDraft.roleAssignments || [])];

  // Ensure existing primary role assignment is preserved
  if (isComplexWideRole(existingDraft.role)) {
    nextAssignments.push({
      role: existingDraft.role,
      mosqueId: null,
      halqaId: null,
    });
  } else {
    const baseMids = normalizeMosqueIds(existingDraft.mosqueId, existingDraft.mosqueIds);
    if (baseMids.length > 0) {
      for (const mid of baseMids) {
        nextAssignments.push({
          role: existingDraft.role,
          mosqueId: mid,
          halqaId:
            existingDraft.role === 'teacher' && mid === existingDraft.mosqueId
              ? existingDraft.halqaId || null
              : null,
        });
      }
    } else {
      nextAssignments.push({
        role: existingDraft.role,
        mosqueId: null,
        halqaId: existingDraft.role === 'teacher' ? existingDraft.halqaId || null : null,
      });
    }
  }

  // Append newly linked role + mosque + halqa assignment(s)
  if (isComplexWideRole(input.role)) {
    nextAssignments.push({
      role: input.role,
      mosqueId: null,
      halqaId: null,
      addedAt: nowIso,
    });
  } else if (input.role === 'teacher') {
    if (targetMosqueIds.length > 0) {
      for (const mid of targetMosqueIds) {
        nextAssignments.push({
          role: 'teacher',
          mosqueId: mid,
          halqaId: input.halqaByMosque?.[mid] || targetHalqaIds[0] || null,
          addedAt: nowIso,
        });
      }
    } else if (targetHalqaIds.length > 0) {
      for (const hid of targetHalqaIds) {
        nextAssignments.push({
          role: 'teacher',
          mosqueId: null,
          halqaId: hid,
          addedAt: nowIso,
        });
      }
    } else {
      nextAssignments.push({
        role: 'teacher',
        mosqueId: null,
        halqaId: null,
        addedAt: nowIso,
      });
    }
  } else if (targetMosqueIds.length > 0) {
    for (const mid of targetMosqueIds) {
      nextAssignments.push({
        role: input.role,
        mosqueId: mid,
        halqaId: null,
        addedAt: nowIso,
      });
    }
  } else {
    nextAssignments.push({
      role: input.role,
      mosqueId: null,
      halqaId: null,
      addedAt: nowIso,
    });
  }

  const normalizedAssignments = normalizeRoleAssignments(nextAssignments);
  const mergedMosqueIds = normalizeMosqueIds(existingDraft.mosqueId, [
    ...(existingDraft.mosqueIds || []),
    ...targetMosqueIds,
  ]);

  const updatedDraft: UserProfile = {
    ...existingDraft,
    name:
      input.syncSharedProfile && input.name?.trim() ? input.name.trim() : existingDraft.name,
    phone:
      input.syncSharedProfile && input.phone !== undefined
        ? normalizePhoneInput(input.phone)
        : existingDraft.phone,
    mosqueId: existingDraft.mosqueId || mergedMosqueIds[0] || undefined,
    mosqueIds: mergedMosqueIds,
    halqaId:
      existingDraft.halqaId ||
      (input.role === 'teacher' && targetHalqaIds[0] ? targetHalqaIds[0] : undefined),
    roleAssignments: normalizedAssignments,
    isDraft: true,
  };

  const remainingWithoutSource = allDrafts.filter(
    (d) => d.id !== input.sourceDraftId && d.id !== existingDraft.id
  );

  // If still incomplete, persist updated single draft row
  if (isAccountDataIncomplete(updatedDraft)) {
    const saveRes = await saveComplexSpreadsheetDrafts(input.complexId, [
      updatedDraft,
      ...remainingWithoutSource,
    ]);
    if (saveRes.error) {
      return { error: saveRes.error, schemaMissing: saveRes.schemaMissing };
    }
    return {
      data: {
        user: updatedDraft,
        promoted: false,
        isDraft: true,
      },
    };
  }

  // Otherwise promote the single unified draft straight to a live platform account!
  const finalDbNid =
    updatedDraft.nationalId && /^\d{10}$/.test(updatedDraft.nationalId)
      ? updatedDraft.nationalId
      : await allocateFreshDbPlaceholderNid('00');

  const { data: inserted, error: insErr } = await insertPlatformUserSafe({
    name: updatedDraft.name,
    national_id: finalDbNid,
    age: updatedDraft.role === 'student' ? (updatedDraft.age ?? null) : null,
    phone: updatedDraft.phone || '',
    parent_phone:
      updatedDraft.role === 'student' ||
      normalizedAssignments.some((a) => a.role === 'student')
        ? updatedDraft.parentPhone || ''
        : '',
    role: updatedDraft.role,
    role_title: ROLE_TO_LABEL[updatedDraft.role] || updatedDraft.role,
    complex_id: input.complexId,
    assigned_complex: updatedDraft.assignedComplex || null,
    mosque_id: updatedDraft.mosqueId || null,
    mosque_ids: mergedMosqueIds,
    halqa_id:
      updatedDraft.role === 'teacher' || updatedDraft.role === 'student'
        ? updatedDraft.halqaId || null
        : null,
    halqa_name:
      updatedDraft.role === 'teacher' || updatedDraft.role === 'student'
        ? updatedDraft.halqaName || null
        : null,
    direct_token: generateDirectToken(),
    is_trial: false,
    is_active: true,
  });

  if (insErr || !inserted) {
    return {
      error: formatDbError(insErr, 'تعذر تفعيل الحساب الموحد في قاعدة البيانات.'),
      schemaMissing: isSchemaError(insErr),
    };
  }

  const mapped = mapDbUser(inserted);
  await saveComplexSpreadsheetDrafts(input.complexId, remainingWithoutSource);

  if (mergedMosqueIds.length > 0) {
    await saveUserMosqueMapEntries(input.complexId, { [mapped.id]: mergedMosqueIds });
  }
  await saveUserRoleAssignmentsMapEntries(input.complexId, {
    [mapped.id]: normalizedAssignments,
  });

  const teacherHalqaIdsToLink = Array.from(
    new Set([
      ...(mapped.role === 'teacher' && updatedDraft.halqaId ? [updatedDraft.halqaId] : []),
      ...normalizedAssignments
        .filter((a) => a.role === 'teacher' && a.halqaId)
        .map((a) => a.halqaId as string),
      ...(input.role === 'teacher' ? targetHalqaIds : []),
    ])
  );
  if (teacherHalqaIdsToLink.length > 0) {
    await supabase
      .from('halaqat')
      .update({ teacher_id: mapped.id })
      .in('id', teacherHalqaIdsToLink);
  }

  const hydrated = await hydrateSingleUserSession(mapped);
  broadcastComplexTableEvent(input.complexId, 'halaqat', 'refresh');
  broadcastComplexTableEvent(input.complexId, 'platform_users', 'upsert', {
    id: hydrated.id,
    record: hydrated,
    label: hydrated.name,
  });

  return {
    data: {
      user: hydrated,
      promoted: true,
      promotedFromDraftId: existingDraft.id,
      isDraft: false,
    },
  };
}

export async function deleteAccountsBulk(
  ids: string[],
  excludeUserId?: string
): Promise<ServiceResult<number>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanIds = Array.from(
    new Set(
      ids
        .map((id) => id.trim())
        .filter((id) => Boolean(id) && (!excludeUserId || id !== excludeUserId))
    )
  );
  if (cleanIds.length === 0) {
    return { error: 'لا توجد حسابات صالحة للحذف.' };
  }

  let deletedCount = 0;
  const affectedComplexIds = new Set<string>();
  const deletedByComplex = new Map<string, string[]>();
  const CHUNK_SIZE = 100;

  for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
    const chunk = cleanIds.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase
      .from('platform_users')
      .delete()
      .in('id', chunk)
      .select('id, complex_id');

    if (error) {
      return {
        error: formatDbError(error, 'تعذر حذف الحسابات المحددة.'),
        schemaMissing: isSchemaError(error),
      };
    }

    const rows = (data || []) as Array<{ id: string; complex_id: string | null }>;
    deletedCount += rows.length;
    for (const r of rows) {
      if (r.complex_id) {
        affectedComplexIds.add(r.complex_id);
        const list = deletedByComplex.get(r.complex_id) || [];
        list.push(r.id);
        deletedByComplex.set(r.complex_id, list);
      }
    }
  }
  for (const [cid, uids] of deletedByComplex.entries()) {
    const cleanup: Record<string, null> = {};
    for (const uid of uids) cleanup[uid] = null;
    await saveUserMosqueMapEntries(cid, cleanup);
  }

  for (const cid of affectedComplexIds) {
    broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
  }

  return { data: deletedCount };
}

export interface DirectLoginLinkInfo {
  token: string;
  /** Id put in the login URL (national id, or phone when none exists). */
  loginId: string;
  /** Real platform_users row id the token was persisted on. */
  userId: string;
}

function userIsPlatformManager(user: UserProfile): boolean {
  return (
    isPlatformManagerRole(user.role, user.roleTitle) ||
    (user.roleAssignments ?? []).some((a) => isPlatformManagerRole(a.role))
  );
}

/**
 * Generate (and PERSIST) a direct-login token for each user.
 *
 * Root cause of «تعذر توليد رابط الدخول لهذا الحساب» for مدير منصة
 * accounts: link-created managers exist only in القاعدة الأساسية, so
 * the merged accounts list shows a synthetic `mother:<id>` row with no
 * platform_users row — updating platform_users by that id matched no
 * row (or errored on the uuid column), and old managers could carry a
 * variant role («مدير النظام»/platform_admin), no national id, or
 * is_active=false, so even a copied link would not open.
 *
 * Repair (login capability only, no other account data touched):
 * resolve the real row by id, then national id, then phone; for a
 * platform manager normalize role/role_title to system_admin/«مدير
 * منصة», reactivate unless disabled/withdrawn in القاعدة الأساسية
 * (motherStatus='disabled' is never resurrected and gets no link),
 * backfill phone, and if no local row exists at all create the minimal
 * login row. The token is returned ONLY after the write is read back,
 * so a link that cannot sign in is never handed out as if it worked.
 *
 * «إداري» (admin_staff) gets the same repair — verified missing: the
 * accounts list showed «نسخ الرابط» for admins, but a mother-only
 * admin (synthetic row, legacy mosque-admin role, inactive, or no
 * token) produced no link at all. His complex/mosque scope is
 * resolved to LOCAL ids (by id, else unique name) and backfilled /
 * carried into the created row; a pending or disabled mother admin
 * gets no link and is never resurrected.
 */
export async function ensureDirectLoginLinksForUsers(
  users: UserProfile[]
): Promise<Map<string, DirectLoginLinkInfo>> {
  const linkMap = new Map<string, DirectLoginLinkInfo>();
  if (!supabase) return linkMap;
  const sb = supabase;

  // Local complex/mosque lists once per batch, only when an admin in
  // the batch may need his scope resolved to local ids.
  let localComplexes: LocalScopeOption[] = [];
  let localMosques: LocalScopeOption[] = [];
  if (users.some((u) => userIsAdminStaff(u))) {
    const [cRes, mRes] = await Promise.all([
      sb.from('complexes').select('id, name'),
      sb.from('mosques').select('id, name, complex_id'),
    ]);
    if (!cRes.error && Array.isArray(cRes.data)) {
      localComplexes = cRes.data as LocalScopeOption[];
    }
    if (!mRes.error && Array.isArray(mRes.data)) {
      localMosques = (mRes.data as Array<{ id: string; name: string; complex_id?: string | null }>).map(
        (m) => ({ id: m.id, name: m.name, complexId: m.complex_id ?? null }),
      );
    }
  }
  // Mother mosque name for an admin whose mosque id is a mother id:
  // from the synced structure copy, so the local mosque can be found
  // by unique name instead of writing a mother id into a local FK.
  const motherMosqueNameOf = (user: UserProfile): string | null => {
    const mosqueId = user.mosqueId || user.mosqueIds?.[0];
    if (!mosqueId || typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(MOTHER_SYNC_STORAGE_KEY);
      if (!raw) return null;
      const state = JSON.parse(raw) as MotherSyncState;
      return state.mosques?.[mosqueId]?.name ?? null;
    } catch {
      return null;
    }
  };

  for (const user of users) {
    if (user.motherStatus === 'disabled') continue; // تعطيل/انسحاب: no link
    const platformManager = userIsPlatformManager(user);
    const adminStaff = !platformManager && userIsAdminStaff(user);
    // بانتظار الاعتماد / معطّل في القاعدة الأساسية: no admin link yet.
    if (adminStaff && adminQuickLoginBlocked(user)) continue;
    const nationalId = normalizeArabicDigits(user.nationalId || '').replace(/\D/g, '');
    const phone = normalizePhoneInput(user.phone || '');
    const phoneKey = normalizePhoneLookupKey(phone);

    // Resolve the real platform_users row.
    let row: DbUserRow | null = null;
    if (user.id && !user.id.startsWith('mother:')) {
      const res = await sb.from('platform_users').select('*').eq('id', user.id).maybeSingle<DbUserRow>();
      row = res.data ?? null;
    }
    if (!row && nationalId.length === 10) {
      const res = await sb.from('platform_users').select('*').eq('national_id', nationalId).maybeSingle<DbUserRow>();
      row = res.data ?? null;
    }
    if (!row && phoneKey.length >= 8) {
      const res = await sb.from('platform_users').select('*').eq('is_trial', false);
      if (!res.error && Array.isArray(res.data)) {
        const matches = (res.data as DbUserRow[]).filter(
          (r) =>
            normalizePhoneLookupKey(r.phone) === phoneKey ||
            normalizePhoneLookupKey(r.national_id) === phoneKey,
        );
        // Prefer a platform-manager row, then an admin row for an
        // admin account; otherwise a single match only (never guess
        // between two people sharing a phone).
        row =
          matches.find((r) => isPlatformManagerRole(r.role, r.role_title)) ??
          (adminStaff
            ? matches.find((r) => isAdminStaffRole(r.role, r.role_title)) ?? null
            : null) ??
          (matches.length === 1 ? matches[0] : null);
      }
    }

    if (row) {
      if (row.is_trial) continue;
      const token = row.direct_token || user.directToken || generateDirectToken();
      const patch: Record<string, unknown> = { direct_token: token };
      if (platformManager) {
        // Repair login capability of old + link-created managers.
        patch.role = 'system_admin';
        patch.role_title = ROLE_TO_LABEL.system_admin;
        patch.is_active = true;
        if (!row.phone && phone) patch.phone = phone;
      } else if (adminStaff) {
        // Repair login capability of old + mother-only admins:
        // canonical «إداري», active, phone + local scope backfilled.
        Object.assign(
          patch,
          adminLoginRepairPatch(
            user,
            row,
            resolveAdminLocalScope(user, localComplexes, localMosques, motherMosqueNameOf(user)),
            phone,
          ),
        );
      }
      let updateRes = await sb
        .from('platform_users')
        .update(patch)
        .eq('id', row.id)
        .select('id, national_id, phone, direct_token')
        .maybeSingle<{ id: string; national_id: string; phone: string | null; direct_token: string | null }>();
      if (updateRes.error && isSchemaError(updateRes.error) && 'mosque_ids' in patch) {
        const rest = { ...patch };
        delete rest.mosque_ids;
        updateRes = await sb
          .from('platform_users')
          .update(rest)
          .eq('id', row.id)
          .select('id, national_id, phone, direct_token')
          .maybeSingle<{ id: string; national_id: string; phone: string | null; direct_token: string | null }>();
      }
      const { data: updated, error } = updateRes;
      if (error || !updated?.direct_token) continue;
      linkMap.set(user.id, {
        token: updated.direct_token,
        loginId: updated.national_id?.trim() || updated.phone?.trim() || nationalId || phone,
        userId: updated.id,
      });
      continue;
    }

    // No local row: a platform manager or an «إداري» synced from
    // القاعدة الأساسية gets a minimal login row created here (the
    // admin's with his resolved local complex/mosque scope).
    if (!platformManager && !adminStaff) continue;
    const loginId = nationalId.length === 10 ? nationalId : phone.replace(/\D/g, '');
    if (!user.name?.trim() || loginId.length < 8) continue;
    const token = generateDirectToken();
    const { data: inserted, error } = await insertPlatformUserSafe(
      adminStaff
        ? adminLoginInsertPayload(
            user,
            loginId,
            phone,
            resolveAdminLocalScope(user, localComplexes, localMosques, motherMosqueNameOf(user)),
            token,
          )
        : {
            name: user.name.trim(),
            national_id: loginId,
            phone,
            role: 'system_admin',
            role_title: ROLE_TO_LABEL.system_admin,
            complex_id: null,
            mosque_id: null,
            assigned_complex: null,
            halqa_name: null,
            attendance_status: 'غائب',
            arrival_method: 'لم يحضر بعد',
            recitation_status: 'لم يبدأ',
            has_tested: false,
            exam_questions: [],
            direct_token: token,
            is_trial: false,
            is_active: true,
          },
    );
    if (error || !inserted?.direct_token) continue;
    linkMap.set(user.id, {
      token: inserted.direct_token,
      loginId: inserted.national_id?.trim() || loginId,
      userId: inserted.id,
    });
  }
  return linkMap;
}

export async function ensureDirectTokensForUsers(
  users: UserProfile[]
): Promise<Map<string, string>> {
  const links = await ensureDirectLoginLinksForUsers(users);
  return new Map(Array.from(links.entries()).map(([id, info]) => [id, info.token]));
}

export async function bulkImportMosques(
  complexId: string,
  items: Array<{
    name: string;
    location: string;
    mosqueType?: MosqueType;
    branchName?: string;
    latitude?: number | null;
    longitude?: number | null;
    address?: string;
  }>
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
      latitude: m.latitude ?? null,
      longitude: m.longitude ?? null,
      address: m.address?.trim() || m.location.trim(),
    }));

  if (!valid.length) return { error: 'لم يتم العثور على سجلات مساجد صالحة في الملف.' };

  const { error } = await supabase.from('mosques').insert(valid);
  if (error) return { error: formatDbError(error, 'تعذر استيراد المساجد.') };
  broadcastComplexTableEvent(complexId, 'mosques', 'refresh');
  return { data: valid.length };
}

export async function bulkImportComplexUsers(
  complexId: string,
  complexName: string,
  items: Array<{
    name: string;
    nationalId?: string;
    age?: number | null;
    phone?: string;
    parentPhone?: string;
    role: UserRole;
    mosqueId?: string | null;
    halqaId?: string | null;
    halqaName?: string;
    track?: string;
    parentNationalId?: string;
    childrenNames?: string;
  }>
): Promise<ServiceResult<number>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const missingAgeStudent = items.find(
    (item) =>
      item.role === 'student' &&
      item.name?.trim() &&
      /^\d{10}$/.test((item.nationalId || '').trim()) &&
      (!item.age || !Number.isFinite(Number(item.age)) || Number(item.age) < 4 || Number(item.age) > 80)
  );
  if (missingAgeStudent) {
    return {
      error: `عمر الطالب «${missingAgeStudent.name}» إلزامي في ملف الاستيراد (عمود العمر / age).`,
    };
  }

  const missingParentPhoneStudent = items.find(
    (item) =>
      item.role === 'student' &&
      item.name?.trim() &&
      /^\d{10}$/.test((item.nationalId || '').trim()) &&
      normalizePhoneInput(item.parentPhone).replace(/\D/g, '').length < 9
  );
  if (missingParentPhoneStudent) {
    return {
      error: `رقم جوال ولي أمر الطالب «${missingParentPhoneStudent.name}» إلزامي في ملف الاستيراد (عمود جوال ولي الأمر / parentPhone)، وجوال الطالب اختياري.`,
    };
  }

  const [{ data: existingNids }, { data: mRows }, { data: hRows }] = await Promise.all([
    supabase.from('platform_users').select('national_id'),
    supabase
      .from('mosques')
      .select('id, name, complex_id, mosque_type, location, branch_name, created_at')
      .eq('complex_id', complexId),
    supabase
      .from('halaqat')
      .select('id, complex_id, mosque_id, name, teacher_id, created_at')
      .eq('complex_id', complexId),
  ]);

  const usedNids = new Set(
    ((existingNids || []) as Array<{ national_id: string }>).map((r) => r.national_id)
  );
  const mosques = ((mRows || []) as Array<{ id: string; name: string }>);
  const halaqat = ((hRows || []) as DbHalqaRow[]).map(mapDbHalqa);
  const mosqueById = new Map(mosques.map((m) => [m.id, m]));
  const halqaById = new Map(halaqat.map((h) => [h.id, h]));

  const filteredItems = items.filter((item) => {
    if (!item.name?.trim()) return false;
    const nid = normalizeArabicDigits(item.nationalId).replace(/\D/g, '').trim();
    if (item.role === 'parent') {
      return /^\d{10}$/.test(nid) || isValidPhoneInput(item.phone);
    }
    return /^\d{10}$/.test(nid);
  });

  if (!filteredItems.length) {
    return {
      error:
        'لم يتم العثور على حسابات صالحة (تأكد من الاسم ورقم الهوية من 10 أرقام، أو رقم الجوال لأولياء الأمور).',
    };
  }

  const claimedHalqaIdsInBatch = new Set<string>();
  const validRows: Array<Record<string, unknown>> = [];

  for (const item of filteredItems) {
    const cleanPhone = normalizePhoneInput(item.phone);
    const rawNid = normalizeArabicDigits(item.nationalId).replace(/\D/g, '').trim();
    const resolvedNid =
      item.role === 'parent'
        ? /^\d{10}$/.test(rawNid)
          ? rawNid
          : allocateParentNationalId(cleanPhone, null, usedNids)
        : rawNid;

    let resolvedMosqueId: string | null =
      item.mosqueId && mosqueById.has(item.mosqueId) ? item.mosqueId : null;
    let resolvedHalqaId: string | null =
      item.halqaId && halqaById.has(item.halqaId) ? item.halqaId : null;
    let resolvedHalqaName: string | null = item.halqaName?.trim() || null;

    const needsMosqueOnly =
      item.role === 'edu_coordinator' ||
      item.role === 'coordinator' ||
      item.role === 'admin_staff';
    const needsHalqa = item.role === 'teacher' || item.role === 'student';

    if ((needsMosqueOnly || needsHalqa) && mosques.length === 0) {
      return { error: 'لا توجد مساجد مسجلة في هذا المجمع بعد — أضف مسجداً أولاً قبل استيراد المنسقين أو المعلمين أو الطلاب.' };
    }

    if (needsMosqueOnly) {
      if (!resolvedMosqueId) {
        const matchedMosque = findMosqueMatchByText(mosques, item.halqaName);
        if (matchedMosque) resolvedMosqueId = matchedMosque.id;
      }
      if (!resolvedMosqueId) {
        return {
          error: `الحساب «${item.name.trim()}» (${ROLE_TO_LABEL[item.role] || item.role}) يجب ربطه بمسجد محدد في المجمع.`,
        };
      }
      resolvedHalqaId = null;
      resolvedHalqaName = mosqueById.get(resolvedMosqueId)?.name || resolvedHalqaName;
    } else if (needsHalqa) {
      const preferredMosque =
        (resolvedMosqueId && mosqueById.get(resolvedMosqueId)) ||
        findMosqueMatchByText(mosques, item.halqaName);
      let matchedHalqa = resolvedHalqaId ? halqaById.get(resolvedHalqaId) || null : null;
      if (!matchedHalqa) {
        matchedHalqa = findHalqaMatchByText(
          halaqat.filter((h) => !(item.role === 'teacher' && claimedHalqaIdsInBatch.has(h.id))),
          item.halqaName,
          preferredMosque?.id || null,
          item.role === 'teacher'
        );
      }
      if (!matchedHalqa) {
        return {
          error:
            item.role === 'teacher'
              ? `المعلم «${item.name.trim()}» يجب ربطه بمسجد وحلقة غير مشغولة — تأكد من مطابقة اسم الحلقة في الملف.`
              : `الطالب «${item.name.trim()}» يجب ربطه بمسجد وحلقة موجودة — تأكد من مطابقة اسم الحلقة في الملف.`,
        };
      }
      if (item.role === 'teacher') {
        if (claimedHalqaIdsInBatch.has(matchedHalqa.id)) {
          return {
            error: `الحلقة «${matchedHalqa.name}» مكررة لأكثر من معلم في ملف الاستيراد.`,
          };
        }
        claimedHalqaIdsInBatch.add(matchedHalqa.id);
      }
      resolvedMosqueId = matchedHalqa.mosqueId;
      resolvedHalqaId = matchedHalqa.id;
      resolvedHalqaName = matchedHalqa.name;
    }

    validRows.push({
      name: item.name.trim(),
      national_id: resolvedNid,
      age:
        item.age !== undefined && item.age !== null && Number.isFinite(Number(item.age))
          ? Math.round(Number(item.age))
          : null,
      phone: cleanPhone,
      parent_phone: item.parentPhone ? normalizePhoneInput(item.parentPhone) : '',
      role: normalizeLegacyAdminRole(item.role),
      role_title: ROLE_TO_LABEL[normalizeLegacyAdminRole(item.role)] || normalizeLegacyAdminRole(item.role),
      complex_id: complexId,
      assigned_complex: complexName,
      mosque_id: resolvedMosqueId,
      halqa_id: resolvedHalqaId,
      halqa_name: resolvedHalqaName,
      track: item.track?.trim() || null,
      parent_national_id: item.parentNationalId?.trim() || null,
      children_names: item.childrenNames?.trim() || null,
      direct_token: generateDirectToken(),
      is_trial: false,
      is_active: true,
    });
  }

  const { error } = await supabase
    .from('platform_users')
    .upsert(validRows, { onConflict: 'national_id' });

  if (error) return { error: formatDbError(error, 'تعذر استيراد السجلات.') };

  await syncMissingParentAccounts(complexId);
  await fetchComplexUsers(complexId);
  broadcastComplexTableEvent(complexId, 'platform_users', 'refresh');
  broadcastComplexTableEvent(complexId, 'halaqat', 'refresh');
  return { data: validRows.length };
}

function collectAvailableRecordFields(
  item: Record<string, unknown>,
  section: 'manager' | 'mosques' | 'supervisors' | 'teachers' | 'parents' | 'students'
): Array<{ label: string; value: string }> {
  const fields: Array<{ label: string; value: string }> = [];
  const pushIf = (label: string, val: unknown) => {
    const s = val === null || val === undefined ? '' : String(val).trim();
    if (s) fields.push({ label, value: s });
  };

  if (section === 'mosques') {
    pushIf('الموقع', item.location ?? item.loc);
    pushIf('التصنيف', item.type ?? item.mosqueType);
    pushIf('الفرع', item.branch ?? item.branchName);
    pushIf('العنوان', item.address);
    const lat = item.latitude ?? item.lat;
    const lng = item.longitude ?? item.lng;
    if (lat !== undefined && lat !== null && lng !== undefined && lng !== null && `${lat}${lng}`.trim()) {
      fields.push({ label: 'الإحداثيات', value: `${lat}, ${lng}` });
    }
    return fields;
  }

  pushIf('رقم الهوية', item.nationalId ?? item.nid);
  if (section === 'students') {
    pushIf('العمر', item.age);
  }
  pushIf('الجوال', item.phone ?? item.mobile);
  if (section === 'supervisors') {
    pushIf('الفئة', item.category ?? item.cat ?? item.role);
    pushIf('المسجد', item.mosque ?? item.mosqueName ?? item.mosqueHalqa);
  }
  if (section === 'teachers' || section === 'students') {
    const parts = extractMosqueAndHalqaParts(item);
    pushIf('المسجد / الحلقة', parts.combinedText);
  }
  if (section === 'students') {
    pushIf('المسار', item.track);
    pushIf('جوال ولي الأمر', item.parentPhone ?? item.parentMobile);
    pushIf('هوية ولي الأمر', item.parentNationalId);
  }
  if (section === 'parents') {
    pushIf('الأبناء', item.childrenNames ?? item.kids);
  }
  return fields;
}

function buildRawRecordSignature(
  item: Record<string, unknown>,
  section: 'manager' | 'mosques' | 'supervisors' | 'teachers' | 'parents' | 'students'
): string {
  if (section === 'mosques') {
    const rawType = String(item.type || item.mosqueType || 'تابع للمسجد الرئيسي');
    const normType =
      rawType.includes('رئيسي') && !rawType.includes('تابع')
        ? 'مسجد رئيسي'
        : 'تابع للمسجد الرئيسي';
    const branch = normalizeArabicLookup(item.branch ?? item.branchName ?? '');
    return [
      normalizeArabicLookup(item.name),
      normalizeArabicLookup(item.location ?? item.loc),
      normType,
      branch === '—' ? '' : branch,
      normalizeJsonDigits(item.latitude ?? item.lat),
      normalizeJsonDigits(item.longitude ?? item.lng),
      normalizeArabicLookup(item.address),
    ].join('|');
  }

  const nid = normalizeJsonDigits(item.nationalId ?? item.nid).replace(/\D/g, '');
  const phoneKey = normalizePhoneLookupKey(normalizeJsonDigits(item.phone ?? item.mobile));
  if (section === 'manager') {
    return ['manager', normalizeArabicLookup(item.name), nid, phoneKey].join('|');
  }
  if (section === 'supervisors') {
    const role =
      parseSupervisorCategoryStrict(item.category ?? item.cat ?? item.role ?? '') ||
      normalizeArabicLookup(item.category ?? item.cat ?? item.role ?? '');
    const m = normalizeArabicLookup(item.mosque ?? item.mosqueName ?? item.mosqueHalqa ?? '');
    return ['sup', normalizeArabicLookup(item.name), nid, phoneKey, role, m].join('|');
  }
  if (section === 'teachers') {
    const parts = extractMosqueAndHalqaParts(item);
    return [
      'teacher',
      normalizeArabicLookup(item.name),
      nid,
      phoneKey,
      normalizeArabicLookup(parts.combinedText),
    ].join('|');
  }
  if (section === 'parents') {
    return [
      'parent',
      normalizeArabicLookup(item.name),
      phoneKey,
      nid,
      normalizeArabicLookup(item.childrenNames ?? item.kids ?? ''),
    ].join('|');
  }
  const parts = extractMosqueAndHalqaParts(item);
  const ageStr = normalizeJsonDigits(item.age);
  return [
    'student',
    normalizeArabicLookup(item.name),
    nid,
    ageStr,
    phoneKey,
    normalizeArabicLookup(parts.combinedText),
    normalizeArabicLookup(item.track ?? ''),
    normalizePhoneLookupKey(normalizeJsonDigits(item.parentPhone ?? item.parentMobile)),
    normalizeJsonDigits(item.parentNationalId).replace(/\D/g, ''),
  ].join('|');
}

function splitHalqaTitleFromText(rawCombined: string, explicitHalqa: string, mosqueName: string): string {
  if (explicitHalqa.trim()) return explicitHalqa.trim();
  const mosqueNorm = normalizeArabicLookup(mosqueName);
  const segments = rawCombined
    .split(/[—–\-/|•,،]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const isMosqueSegment = (seg: string): boolean => {
    const segNorm = normalizeArabicLookup(seg);
    if (!segNorm || !mosqueNorm) return false;
    if (segNorm === mosqueNorm) return true;
    if (segments.length >= 2 && segNorm.length >= 4) {
      return mosqueNorm.includes(segNorm) || segNorm.includes(mosqueNorm);
    }
    return false;
  };
  const remaining = segments.filter((seg) => !isMosqueSegment(seg));
  if (remaining.length > 0) return remaining.join(' — ').trim();
  return '';
}

function extractScopedArray(
  rawPayload: unknown,
  scope: Exclude<JsonImportScope, 'full_complex'>
): { items: unknown[] | null; wrongFormatError?: string } {
  if (Array.isArray(rawPayload)) {
    return { items: rawPayload };
  }
  if (rawPayload && typeof rawPayload === 'object') {
    const obj = rawPayload as Record<string, unknown>;
    const candidate = obj[scope];
    if (Array.isArray(candidate)) {
      return { items: candidate };
    }
    return {
      items: null,
      wrongFormatError: `الملف المرفوع لا يحتوي على قائمة "${scope}" أو مصفوفة JSON صالحة لهذا القسم.`,
    };
  }
  return {
    items: null,
    wrongFormatError: 'بنية ملف JSON غير صالحة لهذا القسم.',
  };
}

interface InternalSmartImportState {
  complexId: string;
  complexName: string;
  mosques: Array<MosqueRecord>;
  halaqat: Array<HalqaRecord>;
  existingAllNids: Map<
    string,
    {
      id: string;
      name: string;
      nationalId: string;
      role: UserRole;
      complexId: string | null;
      mosqueId: string | null;
      halqaId: string | null;
      halqaName: string | null;
      phone: string;
      parentPhone: string;
      age: number | null;
      track: string;
      childrenNames: string;
      parentNationalId: string;
    }
  >;
}

async function loadSmartImportState(
  complexId: string,
  complexName: string,
  candidateNids: string[] = []
): Promise<ServiceResult<InternalSmartImportState>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const [{ data: mRows, error: mErr }, { data: hRows, error: hErr }, { data: uRows, error: uErr }] =
    await Promise.all([
      supabase.from('mosques').select('*').eq('complex_id', complexId).order('created_at', { ascending: true }),
      supabase.from('halaqat').select('*').eq('complex_id', complexId).order('created_at', { ascending: true }),
      supabase
        .from('platform_users')
        .select(
          'id, name, national_id, role, complex_id, mosque_id, halqa_id, halqa_name, phone, parent_phone, age, track, children_names, parent_national_id'
        )
        .eq('complex_id', complexId)
        .limit(5000),
    ]);

  if (mErr || hErr || uErr) {
    return {
      error: formatDbError(mErr || hErr || uErr, 'تعذر قراءة بيانات المجمع الحالية.'),
      schemaMissing: isSchemaError(mErr || hErr || uErr),
    };
  }

  const existingAllNids = new Map<
    string,
    InternalSmartImportState['existingAllNids'] extends Map<string, infer V> ? V : never
  >();
  const addUserRow = (r: Record<string, unknown>) => {
    const nid = normalizeJsonDigits(r.national_id).replace(/\D/g, '');
    if (!nid) return;
    existingAllNids.set(nid, {
      id: String(r.id),
      name: String(r.name || ''),
      nationalId: nid,
      role: normalizeLegacyAdminRole(r.role as UserRole),
      complexId: r.complex_id ? String(r.complex_id) : null,
      mosqueId: r.mosque_id ? String(r.mosque_id) : null,
      halqaId: r.halqa_id ? String(r.halqa_id) : null,
      halqaName: r.halqa_name ? String(r.halqa_name) : null,
      phone: String(r.phone || ''),
      parentPhone: String(r.parent_phone || ''),
      age: typeof r.age === 'number' ? r.age : null,
      track: String(r.track || ''),
      childrenNames: String(r.children_names || ''),
      parentNationalId: String(r.parent_national_id || ''),
    });
  };

  for (const r of (uRows || []) as Array<Record<string, unknown>>) {
    addUserRow(r);
  }

  // Also check any candidate national IDs globally across other complexes in chunks of 200
  const externalNids = Array.from(
    new Set(candidateNids.filter((n) => /^\d{10}$/.test(n) && !existingAllNids.has(n)))
  );
  for (let i = 0; i < externalNids.length; i += 200) {
    const chunk = externalNids.slice(i, i + 200);
    const { data: extRows } = await supabase
      .from('platform_users')
      .select(
        'id, name, national_id, role, complex_id, mosque_id, halqa_id, halqa_name, phone, parent_phone, age, track, children_names, parent_national_id'
      )
      .in('national_id', chunk);
    for (const r of (extRows || []) as Array<Record<string, unknown>>) {
      addUserRow(r);
    }
  }

  return {
    data: {
      complexId,
      complexName,
      mosques: ((mRows || []) as DbMosqueRow[]).map(mapDbMosque),
      halaqat: ((hRows || []) as DbHalqaRow[]).map(mapDbHalqa),
      existingAllNids,
    },
  };
}

function collectCandidateNidsFromInput(input: {
  assignManager?: Record<string, unknown> | null;
  rawSupervisors?: unknown[];
  rawTeachers?: unknown[];
  rawParents?: unknown[];
  rawStudents?: unknown[];
}): string[] {
  const nids: string[] = [];
  const pushFrom = (item: unknown) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const nid = normalizeJsonDigits(obj.nationalId ?? obj.nid).replace(/\D/g, '');
    if (/^\d{10}$/.test(nid)) nids.push(nid);
  };
  if (input.assignManager) pushFrom(input.assignManager);
  for (const list of [input.rawSupervisors, input.rawTeachers, input.rawParents, input.rawStudents]) {
    if (Array.isArray(list)) list.forEach(pushFrom);
  }
  return nids;
}

async function runSmartImportIntoComplex(input: {
  complexId: string;
  complexName: string;
  scope: JsonImportScope;
  createdComplex?: boolean;
  assignManager?: Record<string, unknown> | null;
  rawMosques?: unknown[];
  rawSupervisors?: unknown[];
  rawTeachers?: unknown[];
  rawParents?: unknown[];
  rawStudents?: unknown[];
}): Promise<ServiceResult<JsonImportReport>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const sb = supabase;

  const stateRes = await loadSmartImportState(
    input.complexId,
    input.complexName,
    collectCandidateNidsFromInput(input)
  );
  if (stateRes.error || !stateRes.data) {
    return { error: stateRes.error, schemaMissing: stateRes.schemaMissing };
  }
  const state = stateRes.data;

  const report: JsonImportReport = {
    scope: input.scope,
    complexId: input.complexId,
    complexName: input.complexName,
    createdComplex: input.createdComplex,
    importedCounts: {
      manager: 0,
      mosques: 0,
      supervisors: 0,
      teachers: 0,
      parents: 0,
      students: 0,
    },
    exactDuplicatesRemoved: 0,
    autoCreatedHalaqat: 0,
    issues: [],
  };

  let issueCounter = 0;
  const pushIssue = (issue: Omit<JsonIssueItem, 'id'>) => {
    issueCounter += 1;
    report.issues.push({
      id: `issue-${issueCounter}-${issue.section}-${issue.rawIndex}`,
      ...issue,
    });
  };

  // Seed deduplication sets with existing complex state
  const mosqueById = new Map(state.mosques.map((m) => [m.id, m]));
  const halqaById = new Map(state.halaqat.map((h) => [h.id, h]));
  const seenMosqueExact = new Set<string>();
  const seenMosqueNames = new Set<string>();
  for (const m of state.mosques) {
    const branch = normalizeArabicLookup(m.branchName === '—' ? '' : m.branchName);
    const sig = [
      normalizeArabicLookup(m.name),
      normalizeArabicLookup(m.location),
      m.mosqueType,
      branch,
      m.latitude !== null && m.latitude !== undefined ? String(m.latitude) : '',
      m.longitude !== null && m.longitude !== undefined ? String(m.longitude) : '',
      normalizeArabicLookup(m.address || ''),
    ].join('|');
    seenMosqueExact.add(sig);
    if (normalizeArabicLookup(m.name)) seenMosqueNames.add(normalizeArabicLookup(m.name));
  }

  // Track used nationalIds & in-complex names/phones
  const usedNids = new Set<string>(state.existingAllNids.keys());
  const inComplexUsers = Array.from(state.existingAllNids.values()).filter(
    (u) => u.complexId === input.complexId
  );
  const inComplexCanonicalExact = new Set<string>();
  const seenNamesByBucket = new Map<string, Set<string>>();
  const seenParentPhones = new Set<string>();

  const getBucketSet = (bucket: string): Set<string> => {
    let set = seenNamesByBucket.get(bucket);
    if (!set) {
      set = new Set<string>();
      seenNamesByBucket.set(bucket, set);
    }
    return set;
  };

  for (const u of inComplexUsers) {
    const mName = u.mosqueId ? mosqueById.get(u.mosqueId)?.name || '' : '';
    const hName = (u.halqaId && halqaById.get(u.halqaId)?.name) || u.halqaName || '';
    const normName = normalizeArabicLookup(u.name);
    const phoneKey = normalizePhoneLookupKey(u.phone);
    if (u.role === 'teacher') {
      getBucketSet('teachers').add(normName);
      inComplexCanonicalExact.add(
        ['teacher', normName, u.nationalId, phoneKey, normalizeArabicLookup(mName), normalizeArabicLookup(hName)].join('|')
      );
    } else if (u.role === 'student') {
      getBucketSet('students').add(normName);
      inComplexCanonicalExact.add(
        [
          'student',
          normName,
          u.nationalId,
          u.age ?? '',
          phoneKey,
          normalizeArabicLookup(mName),
          normalizeArabicLookup(hName),
          normalizeArabicLookup(u.track?.trim() || '5 أجزاء'),
          normalizePhoneLookupKey(u.parentPhone),
          u.parentNationalId,
        ].join('|')
      );
    } else if (u.role === 'parent') {
      getBucketSet('parents').add(normName);
      if (phoneKey) seenParentPhones.add(phoneKey);
      inComplexCanonicalExact.add(
        ['parent', normName, phoneKey, normalizeArabicLookup(u.childrenNames || '')].join('|')
      );
    } else if (
      u.role === 'edu_supervisor' ||
      u.role === 'admin_supervisor' ||
      u.role === 'edu_coordinator' ||
      u.role === 'admin_staff' ||
      u.role === 'coordinator'
    ) {
      getBucketSet('supervisors').add(normName);
      inComplexCanonicalExact.add(
        ['sup', normName, u.nationalId, phoneKey, u.role, normalizeArabicLookup(mName)].join('|')
      );
    }
  }

  // --------------------------------------------------------------------------
  // 0. Optional Complex Manager (when creating a complex from scratch)
  // --------------------------------------------------------------------------
  if (input.assignManager && typeof input.assignManager === 'object') {
    const mgr = input.assignManager;
    const mName = String(mgr.name || '').trim();
    const mNid = normalizeJsonDigits(mgr.nationalId ?? mgr.nid).replace(/\D/g, '');
    const mPhoneRaw = normalizeJsonDigits(mgr.phone ?? mgr.mobile);
    const missing: string[] = [];
    if (!mName) missing.push('الاسم الكامل لمدير المجمع');
    if (!/^\d{10}$/.test(mNid)) missing.push('رقم الهوية (10 أرقام)');

    if (missing.length > 0) {
      pushIssue({
        section: 'manager',
        sectionLabel: 'مدير المجمع',
        name: mName || 'مدير المجمع (بدون اسم)',
        issueKind: 'missing_fields',
        reason: `بيانات ناقصة: ${missing.join('، ')}`,
        availableFields: collectAvailableRecordFields(mgr, 'manager'),
        missingFields: missing,
        rawIndex: 0,
      });
    } else {
      const existingMgr = state.existingAllNids.get(mNid);
      if (existingMgr) {
        if (
          existingMgr.role === 'complex_manager' &&
          normalizeArabicLookup(existingMgr.name) === normalizeArabicLookup(mName) &&
          !existingMgr.complexId
        ) {
          await sb
            .from('platform_users')
            .update({ complex_id: input.complexId, assigned_complex: input.complexName })
            .eq('id', existingMgr.id);
          await sb.from('complexes').update({ manager_id: existingMgr.id }).eq('id', input.complexId);
          report.importedCounts.manager = 1;
        } else {
          pushIssue({
            section: 'manager',
            sectionLabel: 'مدير المجمع',
            name: mName,
            issueKind: 'duplicate_conflict',
            reason: 'رقم الهوية مسجل مسبقاً لحساب آخر في المنصة',
            availableFields: collectAvailableRecordFields(mgr, 'manager'),
            missingFields: [],
            rawIndex: 0,
          });
        }
      } else {
        const cleanPhone = mPhoneRaw ? normalizePhoneInput(mPhoneRaw) : '';
        const { data: createdMgr, error: mgrErr } = await sb
          .from('platform_users')
          .insert({
            name: mName,
            national_id: mNid,
            phone: cleanPhone,
            role: 'complex_manager',
            role_title: 'مدير مجمع',
            complex_id: input.complexId,
            assigned_complex: input.complexName,
            direct_token: generateDirectToken(),
            is_trial: false,
            is_active: true,
          })
          .select('id')
          .single<{ id: string }>();
        if (!mgrErr && createdMgr) {
          usedNids.add(mNid);
          await sb.from('complexes').update({ manager_id: createdMgr.id }).eq('id', input.complexId);
          report.importedCounts.manager = 1;
        } else {
          pushIssue({
            section: 'manager',
            sectionLabel: 'مدير المجمع',
            name: mName,
            issueKind: 'link_error',
            reason: formatDbError(mgrErr, 'تعذر إنشاء حساب مدير المجمع.'),
            availableFields: collectAvailableRecordFields(mgr, 'manager'),
            missingFields: [],
            rawIndex: 0,
          });
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // 1. Mosques
  // --------------------------------------------------------------------------
  if (Array.isArray(input.rawMosques) && input.rawMosques.length > 0) {
    const rawSeenInBatch = new Set<string>();
    const validMosqueRows: Array<Record<string, unknown>> = [];

    input.rawMosques.forEach((rawItem, idx) => {
      if (!rawItem || typeof rawItem !== 'object') {
        pushIssue({
          section: 'mosques',
          sectionLabel: 'مسجد',
          name: `سجل مسجد رقم ${idx + 1}`,
          issueKind: 'missing_fields',
          reason: 'بنية السجل غير صالحة (يجب أن يكون كائناً)',
          availableFields: [],
          missingFields: ['اسم المسجد', 'الموقع'],
          rawIndex: idx,
        });
        return;
      }
      const item = rawItem as Record<string, unknown>;
      const rawSig = buildRawRecordSignature(item, 'mosques');
      const mName = String(item.name || '').trim();
      const mLocation = String(item.location || item.loc || '').trim();
      const rawType = String(item.type || item.mosqueType || 'تابع للمسجد الرئيسي');
      const mosqueType: MosqueType =
        rawType.includes('رئيسي') && !rawType.includes('تابع')
          ? 'مسجد رئيسي'
          : 'تابع للمسجد الرئيسي';
      const branchName = String(item.branch || item.branchName || '').trim();
      const latRaw = item.latitude ?? item.lat;
      const lngRaw = item.longitude ?? item.lng;
      const lat =
        latRaw !== null && latRaw !== undefined && String(latRaw).trim() !== '' && Number.isFinite(Number(normalizeJsonDigits(latRaw)))
          ? Number(normalizeJsonDigits(latRaw))
          : null;
      const lng =
        lngRaw !== null && lngRaw !== undefined && String(lngRaw).trim() !== '' && Number.isFinite(Number(normalizeJsonDigits(lngRaw)))
          ? Number(normalizeJsonDigits(lngRaw))
          : null;
      const address = String(item.address || '').trim();

      if (rawSeenInBatch.has(rawSig) || seenMosqueExact.has(rawSig)) {
        report.exactDuplicatesRemoved += 1;
        return;
      }
      rawSeenInBatch.add(rawSig);

      const missing: string[] = [];
      if (!mName) missing.push('اسم المسجد');
      if (!mLocation) missing.push('الموقع / الحي');

      if (missing.length > 0) {
        pushIssue({
          section: 'mosques',
          sectionLabel: 'مسجد',
          name: mName || `مسجد بدون اسم (رقم ${idx + 1})`,
          issueKind: 'missing_fields',
          reason: `بيانات ناقصة: ${missing.join('، ')}`,
          availableFields: collectAvailableRecordFields(item, 'mosques'),
          missingFields: missing,
          rawIndex: idx,
        });
        return;
      }

      const normName = normalizeArabicLookup(mName);
      if (seenMosqueNames.has(normName)) {
        pushIssue({
          section: 'mosques',
          sectionLabel: 'مسجد',
          name: mName,
          issueKind: 'duplicate_conflict',
          reason: 'اسم المسجد مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'mosques'),
          missingFields: [],
          rawIndex: idx,
        });
        return;
      }

      seenMosqueExact.add(rawSig);
      seenMosqueNames.add(normName);
      validMosqueRows.push({
        complex_id: input.complexId,
        name: mName,
        location: mLocation,
        mosque_type: mosqueType,
        branch_name: branchName || '—',
        latitude: lat,
        longitude: lng,
        address: address || mLocation,
      });
    });

    if (validMosqueRows.length > 0) {
      const { data: insertedMosques, error: insMErr } = await sb
        .from('mosques')
        .insert(validMosqueRows)
        .select('*');
      if (insMErr) {
        return { error: formatDbError(insMErr, 'تعذر حفظ المساجد.') };
      }
      const mappedNew = ((insertedMosques || []) as DbMosqueRow[]).map(mapDbMosque);
      for (const m of mappedNew) {
        state.mosques.push(m);
        mosqueById.set(m.id, m);
      }
      report.importedCounts.mosques = mappedNew.length;
      broadcastComplexTableEvent(input.complexId, 'mosques', 'refresh');
    }
  }

  // Helper to resolve or auto-create halqa inside a matched mosque
  const allHalaqat: HalqaRecord[] = [...state.halaqat];
  const ensureHalqaInMosque = async (
    mosque: MosqueRecord,
    halqaTitle: string
  ): Promise<HalqaRecord | null> => {
    const cleanTitle = halqaTitle.trim();
    if (!cleanTitle) return null;
    const normTitle = normalizeArabicLookup(cleanTitle);
    const existing = allHalaqat.find(
      (h) => h.mosqueId === mosque.id && normalizeArabicLookup(h.name) === normTitle
    );
    if (existing) return existing;

    const { data: created, error } = await sb
      .from('halaqat')
      .insert({
        complex_id: input.complexId,
        mosque_id: mosque.id,
        name: cleanTitle,
        teacher_id: null,
      })
      .select('*')
      .single<DbHalqaRow>();
    if (error || !created) return null;
    const mapped = mapDbHalqa(created);
    allHalaqat.push(mapped);
    report.autoCreatedHalaqat += 1;
    return mapped;
  };

  // Track batch user duplicates
  const seenRawBatchSigs = new Set<string>();
  const usersToInsert: Array<{
    row: Record<string, unknown>;
    claimHalqaIdForTeacher?: string;
    section: 'supervisors' | 'teachers' | 'parents' | 'students';
  }> = [];

  // --------------------------------------------------------------------------
  // 2. Supervisors & Coordinators
  // --------------------------------------------------------------------------
  if (Array.isArray(input.rawSupervisors) && input.rawSupervisors.length > 0) {
    const supNameSet = getBucketSet('supervisors');
    input.rawSupervisors.forEach((rawItem, idx) => {
      if (!rawItem || typeof rawItem !== 'object') {
        pushIssue({
          section: 'supervisors',
          sectionLabel: 'مشرف / منسق',
          name: `سجل مشرف رقم ${idx + 1}`,
          issueKind: 'missing_fields',
          reason: 'بنية السجل غير صالحة',
          availableFields: [],
          missingFields: ['الاسم', 'رقم الهوية', 'الفئة'],
          rawIndex: idx,
        });
        return;
      }
      const item = rawItem as Record<string, unknown>;
      const rawSig = buildRawRecordSignature(item, 'supervisors');
      if (seenRawBatchSigs.has(rawSig)) {
        report.exactDuplicatesRemoved += 1;
        return;
      }
      seenRawBatchSigs.add(rawSig);

      const uName = String(item.name || '').trim();
      const rawNid = normalizeJsonDigits(item.nationalId ?? item.nid).replace(/\D/g, '');
      const rawPhone = normalizeJsonDigits(item.phone ?? item.mobile);
      const rawCategory = item.category ?? item.cat ?? item.role ?? item.roleTitle;
      const parsedRole = parseSupervisorCategoryStrict(rawCategory);
      const mosqueText = String(item.mosque ?? item.mosqueName ?? item.mosqueHalqa ?? '').trim();

      const missing: string[] = [];
      if (!uName) missing.push('الاسم');
      if (!/^\d{10}$/.test(rawNid)) missing.push('رقم الهوية (10 أرقام)');
      if (!parsedRole) missing.push('الفئة (مشرف تعليمي / مشرف إداري / منسق تعليمي / إداري)');

      const needsMosqueOnly =
        parsedRole === 'edu_coordinator' ||
        parsedRole === 'coordinator' ||
        parsedRole === 'admin_staff';

      let matchedMosque: { id: string; name: string } | null = null;
      if (needsMosqueOnly) {
        if (!mosqueText) {
          missing.push('المسجد (إلزامي للمنسق والإداري)');
        } else {
          matchedMosque = findMosqueMatchByText(state.mosques, mosqueText);
          if (!matchedMosque) {
            pushIssue({
              section: 'supervisors',
              sectionLabel: 'مشرف / منسق',
              name: uName || `سجل رقم ${idx + 1}`,
              issueKind: 'link_error',
              reason: `لم يُعثر على مسجد مطابق لـ «${mosqueText}» داخل المجمع`,
              availableFields: collectAvailableRecordFields(item, 'supervisors'),
              missingFields: [],
              rawIndex: idx,
            });
            return;
          }
        }
      }

      if (missing.length > 0) {
        pushIssue({
          section: 'supervisors',
          sectionLabel: 'مشرف / منسق',
          name: uName || `سجل بدون اسم (رقم ${idx + 1})`,
          issueKind: 'missing_fields',
          reason: `بيانات ناقصة: ${missing.join('، ')}`,
          availableFields: collectAvailableRecordFields(item, 'supervisors'),
          missingFields: missing,
          rawIndex: idx,
        });
        return;
      }

      const role = parsedRole!;
      const cleanPhone = rawPhone ? normalizePhoneInput(rawPhone) : '';
      const phoneKey = normalizePhoneLookupKey(cleanPhone);
      const normName = normalizeArabicLookup(uName);
      const mName = matchedMosque?.name || '';
      const canonicalSig = ['sup', normName, rawNid, phoneKey, role, normalizeArabicLookup(mName)].join('|');

      if (inComplexCanonicalExact.has(canonicalSig)) {
        report.exactDuplicatesRemoved += 1;
        return;
      }

      if (usedNids.has(rawNid)) {
        const existingGlobal = state.existingAllNids.get(rawNid);
        pushIssue({
          section: 'supervisors',
          sectionLabel: ROLE_TO_LABEL[role] || 'مشرف / منسق',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason:
            existingGlobal && existingGlobal.complexId !== input.complexId
              ? 'رقم الهوية مسجل مسبقاً في مجمع أو حساب آخر ببيانات مختلفة'
              : 'رقم الهوية مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'supervisors'),
          missingFields: [],
          rawIndex: idx,
        });
        return;
      }

      if (supNameSet.has(normName)) {
        pushIssue({
          section: 'supervisors',
          sectionLabel: ROLE_TO_LABEL[role] || 'مشرف / منسق',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: 'الاسم مكرر في قائمة المشرفين والمنسقين ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'supervisors'),
          missingFields: [],
          rawIndex: idx,
        });
        return;
      }

      usedNids.add(rawNid);
      supNameSet.add(normName);
      inComplexCanonicalExact.add(canonicalSig);
      usersToInsert.push({
        section: 'supervisors',
        row: {
          name: uName,
          national_id: rawNid,
          age: null,
          phone: cleanPhone,
          parent_phone: '',
          role,
          role_title: ROLE_TO_LABEL[role] || role,
          complex_id: input.complexId,
          assigned_complex: input.complexName,
          mosque_id: matchedMosque?.id || null,
          halqa_id: null,
          halqa_name: matchedMosque?.name || null,
          track: null,
          parent_national_id: null,
          children_names: null,
          direct_token: generateDirectToken(),
          is_trial: false,
          is_active: true,
        },
      });
    });
  }

  // --------------------------------------------------------------------------
  // 3. Teachers
  // --------------------------------------------------------------------------
  const claimedHalqaIdsInBatch = new Set<string>(
    allHalaqat.filter((h) => Boolean(h.teacherId)).map((h) => h.id)
  );
  if (Array.isArray(input.rawTeachers) && input.rawTeachers.length > 0) {
    const teacherNameSet = getBucketSet('teachers');
    for (let idx = 0; idx < input.rawTeachers.length; idx++) {
      const rawItem = input.rawTeachers[idx];
      if (!rawItem || typeof rawItem !== 'object') {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: `سجل معلم رقم ${idx + 1}`,
          issueKind: 'missing_fields',
          reason: 'بنية السجل غير صالحة',
          availableFields: [],
          missingFields: ['الاسم', 'رقم الهوية', 'المسجد / الحلقة'],
          rawIndex: idx,
        });
        continue;
      }
      const item = rawItem as Record<string, unknown>;
      const rawSig = buildRawRecordSignature(item, 'teachers');
      if (seenRawBatchSigs.has(rawSig)) {
        report.exactDuplicatesRemoved += 1;
        continue;
      }
      seenRawBatchSigs.add(rawSig);

      const uName = String(item.name || '').trim();
      const rawNid = normalizeJsonDigits(item.nationalId ?? item.nid).replace(/\D/g, '');
      const rawPhone = normalizeJsonDigits(item.phone ?? item.mobile);
      const parts = extractMosqueAndHalqaParts(item);

      const missing: string[] = [];
      if (!uName) missing.push('الاسم');
      if (!/^\d{10}$/.test(rawNid)) missing.push('رقم الهوية (10 أرقام)');
      if (!parts.combinedText) missing.push('المسجد والحلقة (mosqueHalqa)');

      if (missing.length > 0) {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName || `معلم بدون اسم (رقم ${idx + 1})`,
          issueKind: 'missing_fields',
          reason: `بيانات ناقصة: ${missing.join('، ')}`,
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: missing,
          rawIndex: idx,
        });
        continue;
      }

      if (state.mosques.length === 0) {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName,
          issueKind: 'link_error',
          reason: 'لا توجد مساجد مسجلة في المجمع لربط المعلم بها',
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      const matchedMosqueObj =
        (parts.explicitMosque ? findMosqueMatchByText(state.mosques, parts.explicitMosque) : null) ||
        findMosqueMatchByText(state.mosques, parts.combinedText);

      if (!matchedMosqueObj) {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName,
          issueKind: 'link_error',
          reason: `تعذر مطابقة المسجد في «${parts.combinedText}» ضمن مساجد المجمع`,
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      const fullMosque = mosqueById.get(matchedMosqueObj.id)!;
      const halqaTitle = splitHalqaTitleFromText(
        parts.combinedText,
        parts.explicitHalqa,
        fullMosque.name
      );
      if (!halqaTitle) {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName,
          issueKind: 'missing_fields',
          reason: 'بيانات ناقصة: اسم الحلقة غير محدد (اكتب: اسم المسجد — اسم الحلقة)',
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: ['اسم الحلقة'],
          rawIndex: idx,
        });
        continue;
      }

      const normHalqaTitle = normalizeArabicLookup(halqaTitle);
      let resolvedHalqa =
        allHalaqat.find(
          (h) => h.mosqueId === fullMosque.id && normalizeArabicLookup(h.name) === normHalqaTitle
        ) || null;

      const cleanPhone = rawPhone ? normalizePhoneInput(rawPhone) : '';
      const phoneKey = normalizePhoneLookupKey(cleanPhone);
      const normName = normalizeArabicLookup(uName);
      const effectiveHalqaName = resolvedHalqa?.name || halqaTitle;
      const canonicalSig = [
        'teacher',
        normName,
        rawNid,
        phoneKey,
        normalizeArabicLookup(fullMosque.name),
        normalizeArabicLookup(effectiveHalqaName),
      ].join('|');

      if (inComplexCanonicalExact.has(canonicalSig)) {
        report.exactDuplicatesRemoved += 1;
        continue;
      }

      if (usedNids.has(rawNid)) {
        const existingGlobal = state.existingAllNids.get(rawNid);
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason:
            existingGlobal && existingGlobal.complexId !== input.complexId
              ? 'رقم الهوية مسجل مسبقاً في مجمع أو حساب آخر ببيانات مختلفة'
              : 'رقم الهوية مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      if (teacherNameSet.has(normName)) {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: 'اسم المعلم مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      if (resolvedHalqa && claimedHalqaIdsInBatch.has(resolvedHalqa.id)) {
        pushIssue({
          section: 'teachers',
          sectionLabel: 'معلم',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: `الحلقة «${resolvedHalqa.name}» (${fullMosque.name}) مرتبطة بمعلم آخر بالفعل`,
          availableFields: collectAvailableRecordFields(item, 'teachers'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      if (!resolvedHalqa) {
        resolvedHalqa = await ensureHalqaInMosque(fullMosque, halqaTitle);
        if (!resolvedHalqa) {
          pushIssue({
            section: 'teachers',
            sectionLabel: 'معلم',
            name: uName,
            issueKind: 'link_error',
            reason: `تعذر إنشاء الحلقة «${halqaTitle}» تحت «${fullMosque.name}»`,
            availableFields: collectAvailableRecordFields(item, 'teachers'),
            missingFields: [],
            rawIndex: idx,
          });
          continue;
        }
      }

      claimedHalqaIdsInBatch.add(resolvedHalqa.id);
      usedNids.add(rawNid);
      teacherNameSet.add(normName);
      inComplexCanonicalExact.add(canonicalSig);
      usersToInsert.push({
        section: 'teachers',
        claimHalqaIdForTeacher: resolvedHalqa.id,
        row: {
          name: uName,
          national_id: rawNid,
          age: null,
          phone: cleanPhone,
          parent_phone: '',
          role: 'teacher',
          role_title: 'معلم',
          complex_id: input.complexId,
          assigned_complex: input.complexName,
          mosque_id: resolvedHalqa.mosqueId,
          halqa_id: resolvedHalqa.id,
          halqa_name: resolvedHalqa.name,
          track: null,
          parent_national_id: null,
          children_names: null,
          direct_token: generateDirectToken(),
          is_trial: false,
          is_active: true,
        },
      });
    }
  }

  // --------------------------------------------------------------------------
  // 4. Parents
  // --------------------------------------------------------------------------
  if (Array.isArray(input.rawParents) && input.rawParents.length > 0) {
    const parentNameSet = getBucketSet('parents');
    input.rawParents.forEach((rawItem, idx) => {
      if (!rawItem || typeof rawItem !== 'object') {
        pushIssue({
          section: 'parents',
          sectionLabel: 'ولي أمر',
          name: `سجل ولي أمر رقم ${idx + 1}`,
          issueKind: 'missing_fields',
          reason: 'بنية السجل غير صالحة',
          availableFields: [],
          missingFields: ['الاسم', 'رقم الجوال'],
          rawIndex: idx,
        });
        return;
      }
      const item = rawItem as Record<string, unknown>;
      const rawSig = buildRawRecordSignature(item, 'parents');
      if (seenRawBatchSigs.has(rawSig)) {
        report.exactDuplicatesRemoved += 1;
        return;
      }
      seenRawBatchSigs.add(rawSig);

      const uName = String(item.name || '').trim();
      const rawPhone = normalizeJsonDigits(item.phone ?? item.mobile);
      const rawNid = normalizeJsonDigits(item.nationalId ?? item.nid).replace(/\D/g, '');
      const childrenNames = String(item.childrenNames || item.kids || '').trim();

      const missing: string[] = [];
      if (!uName) missing.push('الاسم');
      if (!isValidPhoneInput(rawPhone)) missing.push('رقم الجوال الصحيح للدخول');
      if (rawNid && !/^\d{10}$/.test(rawNid)) missing.push('رقم الهوية (يجب أن يكون 10 أرقام أو يُترك فارغاً)');

      if (missing.length > 0) {
        pushIssue({
          section: 'parents',
          sectionLabel: 'ولي أمر',
          name: uName || `ولي أمر بدون اسم (رقم ${idx + 1})`,
          issueKind: 'missing_fields',
          reason: `بيانات ناقصة: ${missing.join('، ')}`,
          availableFields: collectAvailableRecordFields(item, 'parents'),
          missingFields: missing,
          rawIndex: idx,
        });
        return;
      }

      const cleanPhone = normalizePhoneInput(rawPhone);
      const phoneKey = normalizePhoneLookupKey(cleanPhone);
      const normName = normalizeArabicLookup(uName);
      const canonicalSig = [
        'parent',
        normName,
        phoneKey,
        normalizeArabicLookup(childrenNames),
      ].join('|');

      if (inComplexCanonicalExact.has(canonicalSig)) {
        report.exactDuplicatesRemoved += 1;
        return;
      }

      if (rawNid && usedNids.has(rawNid)) {
        pushIssue({
          section: 'parents',
          sectionLabel: 'ولي أمر',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: 'رقم الهوية مسجل مسبقاً ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'parents'),
          missingFields: [],
          rawIndex: idx,
        });
        return;
      }

      if (phoneKey && seenParentPhones.has(phoneKey)) {
        pushIssue({
          section: 'parents',
          sectionLabel: 'ولي أمر',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: 'رقم جوال ولي الأمر مكرر ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'parents'),
          missingFields: [],
          rawIndex: idx,
        });
        return;
      }

      if (parentNameSet.has(normName)) {
        pushIssue({
          section: 'parents',
          sectionLabel: 'ولي أمر',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: 'اسم ولي الأمر مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'parents'),
          missingFields: [],
          rawIndex: idx,
        });
        return;
      }

      const allocatedNid = rawNid
        ? rawNid
        : allocateParentNationalId(cleanPhone, null, usedNids);
      usedNids.add(allocatedNid);
      if (phoneKey) seenParentPhones.add(phoneKey);
      parentNameSet.add(normName);
      inComplexCanonicalExact.add(canonicalSig);
      usersToInsert.push({
        section: 'parents',
        row: {
          name: uName,
          national_id: allocatedNid,
          age: null,
          phone: cleanPhone,
          parent_phone: '',
          role: 'parent',
          role_title: 'ولي أمر',
          complex_id: input.complexId,
          assigned_complex: input.complexName,
          mosque_id: null,
          halqa_id: null,
          halqa_name: null,
          track: null,
          parent_national_id: null,
          children_names: childrenNames || null,
          direct_token: generateDirectToken(),
          is_trial: false,
          is_active: true,
        },
      });
    });
  }

  // --------------------------------------------------------------------------
  // 5. Students
  // --------------------------------------------------------------------------
  if (Array.isArray(input.rawStudents) && input.rawStudents.length > 0) {
    const studentNameSet = getBucketSet('students');
    for (let idx = 0; idx < input.rawStudents.length; idx++) {
      const rawItem = input.rawStudents[idx];
      if (!rawItem || typeof rawItem !== 'object') {
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: `سجل طالب رقم ${idx + 1}`,
          issueKind: 'missing_fields',
          reason: 'بنية السجل غير صالحة',
          availableFields: [],
          missingFields: ['الاسم', 'رقم الهوية', 'العمر', 'المسجد / الحلقة', 'جوال ولي الأمر'],
          rawIndex: idx,
        });
        continue;
      }
      const item = rawItem as Record<string, unknown>;
      const rawSig = buildRawRecordSignature(item, 'students');
      if (seenRawBatchSigs.has(rawSig)) {
        report.exactDuplicatesRemoved += 1;
        continue;
      }
      seenRawBatchSigs.add(rawSig);

      const uName = String(item.name || '').trim();
      const rawNid = normalizeJsonDigits(item.nationalId ?? item.nid).replace(/\D/g, '');
      const ageNum = Number(normalizeJsonDigits(item.age));
      const hasValidAge = item.age !== undefined && item.age !== null && String(item.age).trim() !== '' && Number.isFinite(ageNum) && ageNum >= 4 && ageNum <= 80;
      const rawPhone = normalizeJsonDigits(item.phone ?? item.mobile);
      const rawParentPhone = normalizeJsonDigits(item.parentPhone ?? item.parentMobile);
      const rawParentNid = normalizeJsonDigits(item.parentNationalId).replace(/\D/g, '');
      const track = String(item.track || '').trim();
      const parts = extractMosqueAndHalqaParts(item);

      const missing: string[] = [];
      if (!uName) missing.push('الاسم');
      if (!/^\d{10}$/.test(rawNid)) missing.push('رقم الهوية (10 أرقام)');
      if (!hasValidAge) missing.push('العمر (4 إلى 80)');
      if (!parts.combinedText) missing.push('المسجد والحلقة (mosqueHalqa)');
      // Parent mobile mandatory; student mobile optional.
      if (normalizePhoneInput(rawParentPhone).replace(/\D/g, '').length < 9) {
        missing.push('جوال ولي الأمر (إلزامي)');
      }

      if (missing.length > 0) {
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: uName || `طالب بدون اسم (رقم ${idx + 1})`,
          issueKind: 'missing_fields',
          reason: `بيانات ناقصة: ${missing.join('، ')}`,
          availableFields: collectAvailableRecordFields(item, 'students'),
          missingFields: missing,
          rawIndex: idx,
        });
        continue;
      }

      if (state.mosques.length === 0) {
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: uName,
          issueKind: 'link_error',
          reason: 'لا توجد مساجد مسجلة في المجمع لربط الطالب بها',
          availableFields: collectAvailableRecordFields(item, 'students'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      const matchedMosqueObj =
        (parts.explicitMosque ? findMosqueMatchByText(state.mosques, parts.explicitMosque) : null) ||
        findMosqueMatchByText(state.mosques, parts.combinedText);

      if (!matchedMosqueObj) {
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: uName,
          issueKind: 'link_error',
          reason: `تعذر مطابقة المسجد في «${parts.combinedText}» ضمن مساجد المجمع`,
          availableFields: collectAvailableRecordFields(item, 'students'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      const fullMosque = mosqueById.get(matchedMosqueObj.id)!;
      const halqaTitle = splitHalqaTitleFromText(
        parts.combinedText,
        parts.explicitHalqa,
        fullMosque.name
      );
      if (!halqaTitle) {
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: uName,
          issueKind: 'missing_fields',
          reason: 'بيانات ناقصة: اسم الحلقة غير محدد (اكتب: اسم المسجد — اسم الحلقة)',
          availableFields: collectAvailableRecordFields(item, 'students'),
          missingFields: ['اسم الحلقة'],
          rawIndex: idx,
        });
        continue;
      }

      const normHalqaTitle = normalizeArabicLookup(halqaTitle);
      let resolvedHalqa =
        allHalaqat.find(
          (h) => h.mosqueId === fullMosque.id && normalizeArabicLookup(h.name) === normHalqaTitle
        ) || null;

      const roundedAge = Math.round(ageNum);
      const cleanPhone = rawPhone ? normalizePhoneInput(rawPhone) : '';
      const cleanParentPhone = rawParentPhone ? normalizePhoneInput(rawParentPhone) : '';
      const phoneKey = normalizePhoneLookupKey(cleanPhone);
      const parentPhoneKey = normalizePhoneLookupKey(cleanParentPhone);
      const normName = normalizeArabicLookup(uName);
      const effectiveHalqaName = resolvedHalqa?.name || halqaTitle;
      const canonicalSig = [
        'student',
        normName,
        rawNid,
        roundedAge,
        phoneKey,
        normalizeArabicLookup(fullMosque.name),
        normalizeArabicLookup(effectiveHalqaName),
        normalizeArabicLookup(track || '5 أجزاء'),
        parentPhoneKey,
        rawParentNid,
      ].join('|');

      if (inComplexCanonicalExact.has(canonicalSig)) {
        report.exactDuplicatesRemoved += 1;
        continue;
      }

      if (usedNids.has(rawNid)) {
        const existingGlobal = state.existingAllNids.get(rawNid);
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason:
            existingGlobal && existingGlobal.complexId !== input.complexId
              ? 'رقم الهوية مسجل مسبقاً في مجمع أو حساب آخر ببيانات مختلفة'
              : 'رقم الهوية مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'students'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      if (studentNameSet.has(normName)) {
        pushIssue({
          section: 'students',
          sectionLabel: 'طالب',
          name: uName,
          issueKind: 'duplicate_conflict',
          reason: 'اسم الطالب مكرر في الملف أو المجمع ببيانات مختلفة',
          availableFields: collectAvailableRecordFields(item, 'students'),
          missingFields: [],
          rawIndex: idx,
        });
        continue;
      }

      if (!resolvedHalqa) {
        resolvedHalqa = await ensureHalqaInMosque(fullMosque, halqaTitle);
        if (!resolvedHalqa) {
          pushIssue({
            section: 'students',
            sectionLabel: 'طالب',
            name: uName,
            issueKind: 'link_error',
            reason: `تعذر إنشاء الحلقة «${halqaTitle}» تحت «${fullMosque.name}»`,
            availableFields: collectAvailableRecordFields(item, 'students'),
            missingFields: [],
            rawIndex: idx,
          });
          continue;
        }
      }

      usedNids.add(rawNid);
      studentNameSet.add(normName);
      inComplexCanonicalExact.add(canonicalSig);
      usersToInsert.push({
        section: 'students',
        row: {
          name: uName,
          national_id: rawNid,
          age: roundedAge,
          phone: cleanPhone,
          parent_phone: cleanParentPhone,
          role: 'student',
          role_title: 'طالب',
          complex_id: input.complexId,
          assigned_complex: input.complexName,
          mosque_id: resolvedHalqa.mosqueId,
          halqa_id: resolvedHalqa.id,
          halqa_name: resolvedHalqa.name,
          track: track || '5 أجزاء',
          parent_national_id: rawParentNid || null,
          children_names: null,
          direct_token: generateDirectToken(),
          is_trial: false,
          is_active: true,
        },
      });
    }
  }

  // Insert all validated new users & bind teacher_id on halaqat
  if (usersToInsert.length > 0) {
    const teacherHalqaLinks = new Map<string, string>();
    for (let i = 0; i < usersToInsert.length; i += 200) {
      const batch = usersToInsert.slice(i, i + 200);
      const { data: insertedUsers, error: insUErr } = await sb
        .from('platform_users')
        .insert(batch.map((u) => u.row))
        .select('id, national_id, halqa_id, role');

      if (!insUErr && Array.isArray(insertedUsers)) {
        for (const entry of batch) {
          report.importedCounts[entry.section] += 1;
        }
        for (const u of insertedUsers as Array<{
          id: string;
          national_id: string;
          halqa_id: string | null;
          role: UserRole;
        }>) {
          if (u.role === 'teacher' && u.halqa_id) {
            teacherHalqaLinks.set(u.halqa_id, u.id);
          }
        }
      } else {
        // Fallback row-by-row so a single DB collision never drops valid rows
        for (const entry of batch) {
          const { data: singleUser, error: singleErr } = await sb
            .from('platform_users')
            .insert(entry.row)
            .select('id, halqa_id, role')
            .maybeSingle<{ id: string; halqa_id: string | null; role: UserRole }>();
          if (!singleErr && singleUser) {
            report.importedCounts[entry.section] += 1;
            if (singleUser.role === 'teacher' && singleUser.halqa_id) {
              teacherHalqaLinks.set(singleUser.halqa_id, singleUser.id);
            }
          } else {
            pushIssue({
              section: entry.section,
              sectionLabel:
                entry.section === 'supervisors'
                  ? 'مشرف / منسق'
                  : entry.section === 'teachers'
                  ? 'معلم'
                  : entry.section === 'parents'
                  ? 'ولي أمر'
                  : 'طالب',
              name: String(entry.row.name || 'سجل'),
              issueKind: 'link_error',
              reason: formatDbError(singleErr, 'تعذر حفظ السجل في قاعدة البيانات.'),
              availableFields: [
                ...(entry.row.national_id
                  ? [{ label: 'رقم الهوية', value: String(entry.row.national_id) }]
                  : []),
                ...(entry.row.phone ? [{ label: 'الجوال', value: String(entry.row.phone) }] : []),
              ],
              missingFields: [],
              rawIndex: 0,
            });
          }
        }
      }
    }

    if (teacherHalqaLinks.size > 0) {
      for (const [hid, tid] of teacherHalqaLinks.entries()) {
        await sb.from('halaqat').update({ teacher_id: tid }).eq('id', hid);
      }
    }

    if (report.importedCounts.students > 0) {
      await syncMissingParentAccounts(input.complexId);
    }

    broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');
    broadcastComplexTableEvent(input.complexId, 'halaqat', 'refresh');
  }

  if (report.autoCreatedHalaqat > 0) {
    broadcastComplexTableEvent(input.complexId, 'halaqat', 'refresh');
  }

  return { data: report };
}

export async function smartImportFullComplexFromJson(
  rawPayload: unknown,
  options?: { overrideComplexName?: string }
): Promise<ServiceResult<JsonImportReport>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
    return {
      error: 'ملف المجمع الكامل يجب أن يكون كائن JSON يحتوي على complexName والأقسام (mosques, supervisors, teachers, parents, students).',
    };
  }

  const obj = rawPayload as Record<string, unknown>;
  const complexName = String(options?.overrideComplexName || obj.complexName || obj.name || '').trim();
  if (!complexName) {
    return {
      error: 'لم يتم العثور على اسم المجمع (complexName) داخل الملف. أضف الحقل أو اكتب اسم المجمع في الحقل المخصص.',
    };
  }

  const existingComplexesRes = await fetchComplexes();
  if (existingComplexesRes.error) {
    return { error: existingComplexesRes.error, schemaMissing: existingComplexesRes.schemaMissing };
  }
  const existingMatch = (existingComplexesRes.data || []).find(
    (c) => normalizeArabicLookup(c.name) === normalizeArabicLookup(complexName)
  );
  if (existingMatch) {
    return {
      error: `المجمع «${existingMatch.name}» موجود مسبقاً. لرفع نسخة أو إضافة بيانات له، افتح المجمع ثم اضغط «رفع نسخة JSON».`,
    };
  }

  const createRes = await createComplex(complexName, null);
  if (createRes.error || !createRes.data) {
    return { error: createRes.error || 'تعذر إنشاء المجمع.', schemaMissing: createRes.schemaMissing };
  }

  const managerObj =
    obj.manager && typeof obj.manager === 'object' && !Array.isArray(obj.manager)
      ? (obj.manager as Record<string, unknown>)
      : obj.complexManager && typeof obj.complexManager === 'object' && !Array.isArray(obj.complexManager)
      ? (obj.complexManager as Record<string, unknown>)
      : null;

  return runSmartImportIntoComplex({
    complexId: createRes.data.id,
    complexName: createRes.data.name,
    scope: 'full_complex',
    createdComplex: true,
    assignManager: managerObj,
    rawMosques: Array.isArray(obj.mosques) ? obj.mosques : [],
    rawSupervisors: Array.isArray(obj.supervisors) ? obj.supervisors : [],
    rawTeachers: Array.isArray(obj.teachers) ? obj.teachers : [],
    rawParents: Array.isArray(obj.parents) ? obj.parents : [],
    rawStudents: Array.isArray(obj.students) ? obj.students : [],
  });
}

export async function smartImportScopedJsonToComplex(
  complexId: string,
  complexName: string,
  scope: JsonImportScope,
  rawPayload: unknown
): Promise<ServiceResult<JsonImportReport>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  if (scope === 'full_complex') {
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      return {
        error: 'ملف النسخة الكاملة للمجمع يجب أن يكون كائن JSON يحتوي على الأقسام (mosques, supervisors, teachers, parents, students).',
      };
    }
    const obj = rawPayload as Record<string, unknown>;
    const rawMosques = Array.isArray(obj.mosques) ? obj.mosques : [];
    const rawSupervisors = Array.isArray(obj.supervisors) ? obj.supervisors : [];
    const rawTeachers = Array.isArray(obj.teachers) ? obj.teachers : [];
    const rawParents = Array.isArray(obj.parents) ? obj.parents : [];
    const rawStudents = Array.isArray(obj.students) ? obj.students : [];

    if (
      rawMosques.length === 0 &&
      rawSupervisors.length === 0 &&
      rawTeachers.length === 0 &&
      rawParents.length === 0 &&
      rawStudents.length === 0
    ) {
      return {
        error: 'الملف لا يحتوي على أي سجلات في المساجد أو المشرفين أو المعلمين أو أولياء الأمور أو الطلاب.',
      };
    }

    return runSmartImportIntoComplex({
      complexId,
      complexName,
      scope: 'full_complex',
      rawMosques,
      rawSupervisors,
      rawTeachers,
      rawParents,
      rawStudents,
    });
  }

  const extracted = extractScopedArray(rawPayload, scope);
  if (!extracted.items) {
    return { error: extracted.wrongFormatError || 'ملف القسم المختار غير صالح.' };
  }
  if (extracted.items.length === 0) {
    return { error: 'القائمة المرفوعة فارغة ولا تحتوي على أي سجلات.' };
  }

  return runSmartImportIntoComplex({
    complexId,
    complexName,
    scope,
    rawMosques: scope === 'mosques' ? extracted.items : undefined,
    rawSupervisors: scope === 'supervisors' ? extracted.items : undefined,
    rawTeachers: scope === 'teachers' ? extracted.items : undefined,
    rawParents: scope === 'parents' ? extracted.items : undefined,
    rawStudents: scope === 'students' ? extracted.items : undefined,
  });
}

// ============================================================================
// Complex Manager & Admin Supervisor Workspace Queries & Mutations
// ============================================================================

export interface ComplexWorkspaceSnapshot {
  complex: ComplexRecord | null;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  schedule: QuranDayScheduleRecord | null;
  buses: TransportBusRecord[];
  tasks: SupervisorTaskRecord[];
  taskFailures?: TaskFailureRecord[];
  incidents: AdminIncidentRecord[];
  criteria: EvaluationCriterionRecord[];
  transfers: StudentTransferRecord[];
  activeArchiveId?: string | null;
  activeArchive?: QuranDayArchiveRecord | null;
  latestArchive?: QuranDayArchiveRecord | null;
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

  if (!row && user.mosqueId) {
    const { data: mRow } = await supabase
      .from('mosques')
      .select('complex_id')
      .eq('id', user.mosqueId)
      .maybeSingle<{ complex_id: string | null }>();
    if (mRow?.complex_id) {
      const { data } = await supabase
        .from('complexes')
        .select('*')
        .eq('id', mRow.complex_id)
        .maybeSingle<DbComplexRow>();
      row = data || null;
    }
  }

  if (!row && user.role === 'parent') {
    const parentPhoneKey = normalizePhoneLookupKey(user.phone);
    const parentNid = normalizeArabicDigits(user.nationalId).replace(/\D/g, '');
    const { data: studentRows } = await supabase
      .from('platform_users')
      .select('complex_id, mosque_id, parent_national_id, parent_phone')
      .eq('role', 'student')
      .eq('is_trial', false);

    if (Array.isArray(studentRows)) {
      const matched = (
        studentRows as Array<{
          complex_id: string | null;
          mosque_id: string | null;
          parent_national_id: string | null;
          parent_phone: string | null;
        }>
      ).find((s) => {
        if (parentNid && s.parent_national_id?.trim() === parentNid) return Boolean(s.complex_id);
        if (parentPhoneKey && parentPhoneKey.length >= 7) {
          return normalizePhoneLookupKey(s.parent_phone) === parentPhoneKey && Boolean(s.complex_id);
        }
        return false;
      });

      if (matched?.complex_id) {
        const { data } = await supabase
          .from('complexes')
          .select('*')
          .eq('id', matched.complex_id)
          .maybeSingle<DbComplexRow>();
        row = data || null;
        if (row && !user.complexId) {
          void supabase
            .from('platform_users')
            .update({
              complex_id: row.id,
              assigned_complex: row.name,
              mosque_id: user.mosqueId || matched.mosque_id || null,
            })
            .eq('id', user.id);
        }
      }
    }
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

  const [
    complexRes,
    mosquesRes,
    halaqatRes,
    committeesRes,
    usersRes,
    scheduleRes,
    busesRes,
    tasksRes,
    incidentsRes,
    criteriaRes,
    transfersRes,
    activeArchiveId,
    archivesRes,
    resetEpochSettingRes,
    distConfirmedSettingRes,
    taskFailuresSettingRes,
    taskDurationsSettingRes,
    distStatusSettingRes,
  ] = await Promise.all([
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
    supabase
      .from('quran_day_schedules')
      .select('*')
      .eq('complex_id', complexId)
      .maybeSingle<DbScheduleRow>(),
    supabase
      .from('transport_buses')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: true }),
    supabase
      .from('supervisor_tasks')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: false }),
    supabase
      .from('admin_incidents')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: false }),
    supabase
      .from('evaluation_criteria')
      .select('*')
      .eq('complex_id', complexId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('student_transfers')
      .select('*')
      .eq('complex_id', complexId)
      .order('requested_at', { ascending: false }),
    fetchGlobalActiveArchiveId(complexId),
    fetchQuranDayArchives(complexId),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `quran_day_reset_epoch:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `complex_dist_confirmed:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `supervisor_task_failures:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `supervisor_task_durations:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `complex_dist_status:${complexId}`)
      .maybeSingle<{ value: string }>(),
  ]);

  const coreSchemaErr =
    [complexRes.error, mosquesRes.error, halaqatRes.error, committeesRes.error, usersRes.error].find(
      (e) => isSchemaError(e)
    ) || null;

  if (coreSchemaErr) {
    return {
      error: formatDbError(coreSchemaErr, 'الجداول الجديدة غير مفعلة بعد.'),
      schemaMissing: true,
    };
  }

  const optionalSchemaMissing =
    isSchemaError(scheduleRes.error) ||
    isSchemaError(busesRes.error) ||
    isSchemaError(tasksRes.error) ||
    isSchemaError(incidentsRes.error) ||
    isSchemaError(criteriaRes.error) ||
    isSchemaError(transfersRes.error);

  const firstFatal = [complexRes.error, mosquesRes.error, halaqatRes.error, committeesRes.error, usersRes.error].find(
    Boolean
  );
  if (firstFatal) {
    return { error: formatDbError(firstFatal, 'تعذر تحميل بيانات المجمع.') };
  }

  const serverResetEpoch = resetEpochSettingRes.data?.value || null;
  const resetEpochMs = serverResetEpoch ? new Date(serverResetEpoch).getTime() : 0;
  if (serverResetEpoch) {
    try {
      const localEpoch = localStorage.getItem(`qd_reset_epoch_${complexId}`);
      if (localEpoch !== serverResetEpoch) {
        clearComplexLocalOperationalCaches(complexId, serverResetEpoch);
      }
    } catch {
      // ignore
    }
  }

  const mosques = ((mosquesRes.data || []) as DbMosqueRow[]).map(mapDbMosque);

  const rawHalaqat = ((halaqatRes.data || []) as DbHalqaRow[]).map((h) => ({
    id: h.id,
    complexId: h.complex_id,
    mosqueId: h.mosque_id,
    name: h.name,
    teacherId: h.teacher_id,
    createdAt: h.created_at,
  }));

  const committees = ((committeesRes.data || []) as DbCommitteeRow[]).map(mapDbCommittee);

  const rawDbUserRows = (usersRes.data || []) as DbUserRow[];
  const [mosqueMap, roleAssignmentsMap] = await Promise.all([
    fetchComplexUserMosqueMap(complexId),
    fetchComplexUserRoleAssignmentsMap(complexId),
  ]);
  let rawUsers = hydrateUsersWithMosqueMap(rawDbUserRows.map(mapDbUser), mosqueMap, rawHalaqat);
  if (hasStudentsMissingParents(rawDbUserRows)) {
    const createdParents = await syncMissingParentAccounts(complexId);
    if (createdParents.length > 0) {
      const existingIds = new Set(rawUsers.map((u) => u.id));
      const newOnes = createdParents.filter((p) => !existingIds.has(p.id));
      rawUsers = [...rawUsers, ...newOnes];
    }
  }
  const repairedLinks = await repairComplexMosqueAndHalqaLinks({
    complexId,
    mosques,
    halaqat: rawHalaqat,
    users: rawUsers,
    mosqueMap,
  });
  const halaqat = repairedLinks.halaqat;
  rawUsers = hydrateUsersWithRoleAssignments(repairedLinks.users, roleAssignmentsMap, halaqat);
  const [
    { telemetryMap, clearedAtMs },
    honorTimingMap,
  ] = await Promise.all([
    fetchComplexRecitationTelemetryState(complexId),
    fetchComplexHonorTimingsState(complexId, resetEpochMs),
  ]);
  const users = rawUsers.map((u) => {
    const stuClearedMs = clearedAtMs[u.id] || 0;
    const rawUserUpdatedMs = u.recitationTelemetry?.updatedAt
      ? new Date(u.recitationTelemetry.updatedAt).getTime()
      : 0;
    const rawUserTel =
      u.recitationTelemetry &&
      (!Number.isFinite(resetEpochMs) ||
        resetEpochMs <= 0 ||
        rawUserUpdatedMs >= resetEpochMs) &&
      (stuClearedMs <= 0 || rawUserUpdatedMs >= stuClearedMs)
        ? u.recitationTelemetry
        : undefined;
    const mirror = telemetryMap[u.id];
    const resolvedTel = !mirror
      ? rawUserTel
      : !rawUserTel || new Date(mirror.updatedAt).getTime() >= rawUserUpdatedMs
      ? mirror
      : rawUserTel;
    const honor = honorTimingMap[u.id];
    const nextUser: UserProfile = {
      ...u,
      recitationTelemetry: resolvedTel,
    };
    if (honor) {
      if (honor.recitationStartedAt && !nextUser.recitationStartedAt) {
        nextUser.recitationStartedAt = honor.recitationStartedAt;
      }
      if (honor.recitationEndedAt && !nextUser.recitationEndedAt) {
        nextUser.recitationEndedAt = honor.recitationEndedAt;
      }
      if (
        typeof honor.recitationDurationSeconds === 'number' &&
        (nextUser.recitationDurationSeconds === null ||
          nextUser.recitationDurationSeconds === undefined)
      ) {
        nextUser.recitationDurationSeconds = honor.recitationDurationSeconds;
      }
      if (honor.examStartedAt && !nextUser.examStartedAt) {
        nextUser.examStartedAt = honor.examStartedAt;
      }
      if (honor.examEndedAt && !nextUser.examEndedAt) {
        nextUser.examEndedAt = honor.examEndedAt;
      }
      if (
        typeof honor.examDurationSeconds === 'number' &&
        (nextUser.examDurationSeconds === null ||
          nextUser.examDurationSeconds === undefined)
      ) {
        nextUser.examDurationSeconds = honor.examDurationSeconds;
      }
    }
    return nextUser;
  });
  const cRow = complexRes.data;

  const distFromSetting =
    distConfirmedSettingRes.data?.value === '1'
      ? true
      : distConfirmedSettingRes.data?.value === '0'
        ? false
        : null;
  const resolvedDistConfirmed =
    !scheduleRes.error && scheduleRes.data
      ? typeof scheduleRes.data.distribution_confirmed === 'boolean'
        ? scheduleRes.data.distribution_confirmed
        : distFromSetting !== null
          ? distFromSetting
          : getSavedDistributionConfirmed(complexId)
      : false;

  const statusSettingRaw = distStatusSettingRes.data?.value;
  const distStatusFromSetting: DistributionStatus | null =
    statusSettingRaw === 'distributing' || statusSettingRaw === 'ready' || statusSettingRaw === 'idle'
      ? statusSettingRaw
      : null;

  const resolvedDistStatus: DistributionStatus =
    !scheduleRes.error && scheduleRes.data
      ? scheduleRes.data.distribution_status === 'distributing' ||
        scheduleRes.data.distribution_status === 'ready'
        ? scheduleRes.data.distribution_status
        : distStatusFromSetting ||
          (resolvedDistConfirmed ? 'ready' : resolveSavedDistributionStatus(complexId))
      : distStatusFromSetting || 'idle';

  if (!scheduleRes.error && scheduleRes.data) {
    try {
      localStorage.setItem(`qd_dist_confirmed_${complexId}`, resolvedDistConfirmed ? '1' : '0');
      localStorage.setItem(`qd_dist_status_${complexId}`, resolvedDistStatus);
    } catch {
      // ignore
    }
  }

  const schedule: QuranDayScheduleRecord | null =
    !scheduleRes.error && scheduleRes.data
      ? {
          id: scheduleRes.data.id,
          complexId: scheduleRes.data.complex_id,
          hostMosqueId: scheduleRes.data.host_mosque_id ?? null,
          passingPercentage:
            typeof scheduleRes.data.passing_percentage === 'number' &&
            Number.isFinite(scheduleRes.data.passing_percentage)
              ? scheduleRes.data.passing_percentage
              : 50,
          distributionConfirmed: resolvedDistConfirmed,
          distributionStatus: resolvedDistStatus,
          startsAt: scheduleRes.data.starts_at,
          endsAt: scheduleRes.data.ends_at,
          updatedAt: scheduleRes.data.updated_at,
        }
      : null;

  const buses: TransportBusRecord[] = !busesRes.error
    ? ((busesRes.data || []) as DbBusRow[]).map(mapDbBus)
    : [];

  scheduleLegacyPhoneBackfill({
    users: rawDbUserRows,
    buses: !busesRes.error ? ((busesRes.data || []) as DbBusRow[]) : [],
    incidents: !incidentsRes.error ? ((incidentsRes.data || []) as DbIncidentRow[]) : [],
  });

  let settingDurations: Record<string, number> = {};
  if (taskDurationsSettingRes.data?.value) {
    try {
      const parsed = JSON.parse(taskDurationsSettingRes.data.value);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          const n = Number(v);
          if (Number.isFinite(n) && n > 0) settingDurations[k] = Math.round(n);
        }
        writeLocalTaskDurations(complexId, settingDurations);
      }
    } catch {
      settingDurations = {};
    }
  } else if (taskDurationsSettingRes.error) {
    settingDurations = readLocalTaskDurations(complexId);
  } else {
    writeLocalTaskDurations(complexId, {});
  }

  const rawTasks: SupervisorTaskRecord[] = !tasksRes.error
    ? mergeTaskDurations(
        ((tasksRes.data || []) as DbTaskRow[]).map(mapDbTask),
        settingDurations
      )
    : [];

  let settingFailures: TaskFailureRecord[] = [];
  if (taskFailuresSettingRes.data?.value) {
    try {
      settingFailures = parseTaskFailureArray(JSON.parse(taskFailuresSettingRes.data.value));
      try {
        localStorage.setItem(`qd_task_failures_${complexId}`, JSON.stringify(settingFailures));
      } catch {
        // ignore
      }
    } catch {
      settingFailures = [];
    }
  } else if (taskFailuresSettingRes.error) {
    settingFailures = readLocalTaskFailures(complexId);
  }
  const { tasks, taskFailures } = mergeTaskFailures(rawTasks, settingFailures);

  const incidents: AdminIncidentRecord[] = !incidentsRes.error
    ? ((incidentsRes.data || []) as DbIncidentRow[]).map(mapDbIncident)
    : [];

  const criteria: EvaluationCriterionRecord[] = !criteriaRes.error
    ? ((criteriaRes.data || []) as DbCriterionRow[]).map(mapDbCriterion)
    : [];

  const transfers: StudentTransferRecord[] = !transfersRes.error
    ? ((transfersRes.data || []) as DbTransferRow[]).map(mapDbTransfer)
    : [];

  const loadedArchives = archivesRes.data || [];
  const latestArchive = loadedArchives[0] || null;
  const activeArchive = activeArchiveId
    ? loadedArchives.find((a) => a.id === activeArchiveId) || null
    : null;

  return {
    schemaMissing: optionalSchemaMissing,
    data: {
      complex: cRow
        ? {
            id: cRow.id,
            name: cRow.name,
            managerId: cRow.manager_id,
            mosquesCount: mosques.length,
            supervisorsCount: countPeopleInRole(users, [
              'edu_supervisor', 'admin_supervisor', 'edu_coordinator', 'admin_staff',
            ], halaqat),
            teachersCount: countPeopleInRole(users, 'teacher', halaqat),
            parentsCount: countPeopleInRole(users, 'parent', halaqat),
            studentsCount: countPeopleInRole(users, 'student', halaqat),
            createdAt: cRow.created_at,
          }
        : null,
      mosques,
      halaqat,
      committees,
      users,
      schedule,
      buses,
      tasks,
      taskFailures,
      incidents,
      criteria,
      transfers,
      activeArchiveId: activeArchive ? activeArchive.id : null,
      activeArchive,
      latestArchive,
    },
  };
}

export async function fetchComplexTasksAndFailuresOnly(
  complexId: string
): Promise<ServiceResult<{ tasks: SupervisorTaskRecord[]; taskFailures: TaskFailureRecord[] }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const [tasksRes, settingFailures, settingDurations] = await Promise.all([
    supabase
      .from('supervisor_tasks')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: false }),
    fetchComplexTaskFailuresOnly(complexId),
    fetchComplexTaskDurationsOnly(complexId),
  ]);
  if (tasksRes.error) return { error: formatDbError(tasksRes.error, 'تعذر تحديث المهام.') };
  const rawTasks = mergeTaskDurations(
    ((tasksRes.data || []) as DbTaskRow[]).map(mapDbTask),
    settingDurations
  );
  return { data: mergeTaskFailures(rawTasks, settingFailures) };
}

export async function fetchComplexTasksOnly(
  complexId: string
): Promise<ServiceResult<SupervisorTaskRecord[]>> {
  const res = await fetchComplexTasksAndFailuresOnly(complexId);
  if (res.error) return { error: res.error };
  return { data: res.data?.tasks || [] };
}

export async function fetchComplexBusesOnly(
  complexId: string
): Promise<ServiceResult<TransportBusRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('transport_buses')
    .select('*')
    .eq('complex_id', complexId)
    .order('created_at', { ascending: true });
  if (error) return { error: formatDbError(error, 'تعذر تحديث بيانات النقل.') };
  return { data: ((data || []) as DbBusRow[]).map(mapDbBus) };
}

export async function fetchComplexIncidentsOnly(
  complexId: string
): Promise<ServiceResult<AdminIncidentRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('admin_incidents')
    .select('*')
    .eq('complex_id', complexId)
    .order('created_at', { ascending: false });
  if (error) return { error: formatDbError(error, 'تعذر تحديث البلاغات.') };
  return { data: ((data || []) as DbIncidentRow[]).map(mapDbIncident) };
}

export async function fetchComplexHalaqatOnly(
  complexId: string
): Promise<ServiceResult<HalqaRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('halaqat')
    .select('*')
    .eq('complex_id', complexId)
    .order('created_at', { ascending: true });
  if (error) return { error: formatDbError(error, 'تعذر تحديث الحلقات.') };
  return {
    data: ((data || []) as DbHalqaRow[]).map((h) => ({
      id: h.id,
      complexId: h.complex_id,
      mosqueId: h.mosque_id,
      name: h.name,
      teacherId: h.teacher_id,
      createdAt: h.created_at,
    })),
  };
}

export async function fetchComplexCommitteesOnly(
  complexId: string
): Promise<ServiceResult<QuranCommitteeRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('quran_committees')
    .select('*')
    .eq('complex_id', complexId)
    .order('created_at', { ascending: true });
  if (error) return { error: formatDbError(error, 'تعذر تحديث اللجان.') };
  return {
    data: ((data || []) as DbCommitteeRow[]).map(mapDbCommittee),
  };
}

export async function fetchComplexScheduleOnly(
  complexId: string
): Promise<ServiceResult<QuranDayScheduleRecord | null>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const [{ data, error }, settingsRes] = await Promise.all([
    supabase
      .from('quran_day_schedules')
      .select('*')
      .eq('complex_id', complexId)
      .maybeSingle<DbScheduleRow>(),
    supabase
      .from('app_settings')
      .select('key, value')
      .in('key', [
        `complex_dist_confirmed:${complexId}`,
        `complex_dist_status:${complexId}`,
      ]),
  ]);
  if (error) return { error: formatDbError(error, 'تعذر تحديث موعد اليوم القرآني.') };
  if (!data) return { data: null };

  const mapped = mapDbSchedule(data);
  const rows = (settingsRes.data || []) as Array<{ key: string; value: string }>;
  const confSetting = rows.find((r) => r.key === `complex_dist_confirmed:${complexId}`)?.value;
  const statSetting = rows.find((r) => r.key === `complex_dist_status:${complexId}`)?.value;

  if (typeof data.distribution_confirmed !== 'boolean' && (confSetting === '1' || confSetting === '0')) {
    mapped.distributionConfirmed = confSetting === '1';
  }
  if (
    statSetting === 'distributing' ||
    statSetting === 'ready' ||
    statSetting === 'idle'
  ) {
    if (
      data.distribution_status !== 'distributing' &&
      data.distribution_status !== 'ready'
    ) {
      mapped.distributionStatus = statSetting;
    }
  }
  try {
    localStorage.setItem(`qd_dist_confirmed_${complexId}`, mapped.distributionConfirmed ? '1' : '0');
    localStorage.setItem(`qd_dist_status_${complexId}`, mapped.distributionStatus || 'idle');
  } catch {
    // ignore
  }
  return { data: mapped };
}

export async function fetchComplexTransfersOnly(
  complexId: string
): Promise<ServiceResult<StudentTransferRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('student_transfers')
    .select('*')
    .eq('complex_id', complexId)
    .order('requested_at', { ascending: false });
  if (error) return { error: formatDbError(error, 'تعذر تحديث تنقلات الطلاب.') };
  return { data: ((data || []) as DbTransferRow[]).map(mapDbTransfer) };
}

export async function fetchComplexCriteriaOnly(
  complexId: string
): Promise<ServiceResult<EvaluationCriterionRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('evaluation_criteria')
    .select('*')
    .eq('complex_id', complexId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) return { error: formatDbError(error, 'تعذر تحديث معايير التقييم.') };
  return { data: ((data || []) as DbCriterionRow[]).map(mapDbCriterion) };
}

export async function fetchComplexUsersOnly(
  complexId: string
): Promise<ServiceResult<UserProfile[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const [{ data, error }, resetEpochRes, mosquesRes, halaqatRes, mosqueMap] = await Promise.all([
    supabase
      .from('platform_users')
      .select('*')
      .eq('complex_id', complexId)
      .eq('is_trial', false)
      .order('created_at', { ascending: true }),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `quran_day_reset_epoch:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('mosques')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: true }),
    supabase
      .from('halaqat')
      .select('*')
      .eq('complex_id', complexId)
      .order('created_at', { ascending: true }),
    fetchComplexUserMosqueMap(complexId),
  ]);
  if (error) return { error: formatDbError(error, 'تعذر تحديث قائمة المستخدمين.') };
  const resetEpoch = resetEpochRes.data?.value || null;
  const resetMs = resetEpoch ? new Date(resetEpoch).getTime() : 0;
  const mosques = ((mosquesRes.data || []) as DbMosqueRow[]).map(mapDbMosque);
  const halaqat = ((halaqatRes.data || []) as DbHalqaRow[]).map(mapDbHalqa);
  const initialUsers = hydrateUsersWithMosqueMap(
    ((data || []) as DbUserRow[]).map(mapDbUser),
    mosqueMap,
    halaqat
  );
  const repaired = await repairComplexMosqueAndHalqaLinks({
    complexId,
    mosques,
    halaqat,
    users: initialUsers,
    mosqueMap,
  });
  const rawUsers = repaired.users;
  const [{ telemetryMap, clearedAtMs }, honorTimingMap] = await Promise.all([
    fetchComplexRecitationTelemetryState(complexId),
    fetchComplexHonorTimingsState(complexId, resetMs),
  ]);
  const users = rawUsers.map((u) => {
    const stuClearedMs = clearedAtMs[u.id] || 0;
    const rawUserUpdatedMs = u.recitationTelemetry?.updatedAt
      ? new Date(u.recitationTelemetry.updatedAt).getTime()
      : 0;
    const rawUserTel =
      u.recitationTelemetry &&
      (!Number.isFinite(resetMs) ||
        resetMs <= 0 ||
        rawUserUpdatedMs >= resetMs) &&
      (stuClearedMs <= 0 || rawUserUpdatedMs >= stuClearedMs)
        ? u.recitationTelemetry
        : undefined;
    const mirror = telemetryMap[u.id];
    const resolvedTel = !mirror
      ? rawUserTel
      : !rawUserTel || new Date(mirror.updatedAt).getTime() >= rawUserUpdatedMs
      ? mirror
      : rawUserTel;
    const honor = honorTimingMap[u.id];
    const nextUser: UserProfile = {
      ...u,
      recitationTelemetry: resolvedTel,
    };
    if (honor) {
      if (honor.recitationStartedAt && !nextUser.recitationStartedAt) {
        nextUser.recitationStartedAt = honor.recitationStartedAt;
      }
      if (honor.recitationEndedAt && !nextUser.recitationEndedAt) {
        nextUser.recitationEndedAt = honor.recitationEndedAt;
      }
      if (
        typeof honor.recitationDurationSeconds === 'number' &&
        (nextUser.recitationDurationSeconds === null ||
          nextUser.recitationDurationSeconds === undefined)
      ) {
        nextUser.recitationDurationSeconds = honor.recitationDurationSeconds;
      }
      if (honor.examStartedAt && !nextUser.examStartedAt) {
        nextUser.examStartedAt = honor.examStartedAt;
      }
      if (honor.examEndedAt && !nextUser.examEndedAt) {
        nextUser.examEndedAt = honor.examEndedAt;
      }
      if (
        typeof honor.examDurationSeconds === 'number' &&
        (nextUser.examDurationSeconds === null ||
          nextUser.examDurationSeconds === undefined)
      ) {
        nextUser.examDurationSeconds = honor.examDurationSeconds;
      }
    }
    return nextUser;
  });
  return { data: users };
}

export async function fetchComplexMosquesOnly(
  complexId: string
): Promise<ServiceResult<MosqueRecord[]>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('mosques')
    .select('*')
    .eq('complex_id', complexId)
    .order('created_at', { ascending: true });
  if (error) return { error: formatDbError(error, 'تعذر تحديث قائمة المساجد.') };
  return { data: ((data || []) as DbMosqueRow[]).map(mapDbMosque) };
}

async function refreshTeacherLinksAfterHalqaChange(
  complexId: string,
  teacherId: string
): Promise<void> {
  if (!supabase || !complexId || !teacherId) return;
  const [{ data: tRow }, { data: ownedHalaqat }] = await Promise.all([
    supabase
      .from('platform_users')
      .select('id, mosque_id, mosque_ids, halqa_id')
      .eq('id', teacherId)
      .maybeSingle<{
        id: string;
        mosque_id: string | null;
        mosque_ids?: unknown;
        halqa_id: string | null;
      }>(),
    supabase
      .from('halaqat')
      .select('id, name, mosque_id')
      .eq('complex_id', complexId)
      .eq('teacher_id', teacherId)
      .order('created_at', { ascending: true }),
  ]);

  if (!tRow) return;
  const owned = (ownedHalaqat || []) as Array<{ id: string; name: string; mosque_id: string }>;
  const existingMap = await fetchComplexUserMosqueMap(complexId);
  const ownedMosqueIds = owned.map((h) => h.mosque_id);

  const nextMosqueIds =
    ownedMosqueIds.length > 0
      ? normalizeMosqueIds(
          tRow.mosque_id && ownedMosqueIds.includes(tRow.mosque_id)
            ? tRow.mosque_id
            : ownedMosqueIds[0],
          ownedMosqueIds
        )
      : normalizeMosqueIds(tRow.mosque_id, [
          ...parseStringArray(tRow.mosque_ids),
          ...(existingMap[teacherId] || []),
        ]);

  const primaryHalqa =
    (tRow.halqa_id && owned.find((h) => h.id === tRow.halqa_id)) || owned[0] || null;
  const nextHalqaName =
    owned.length > 0 ? owned.map((h) => h.name).join('، ') : null;

  await saveUserMosqueMapEntries(complexId, {
    [teacherId]: nextMosqueIds.length > 0 ? nextMosqueIds : null,
  });
  await updatePlatformUserSafe(teacherId, {
    mosque_id: nextMosqueIds[0] || null,
    mosque_ids: nextMosqueIds,
    halqa_id: primaryHalqa ? primaryHalqa.id : null,
    halqa_name: nextHalqaName,
  });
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

  // Enforce max 1 halqa per teacher WITHIN THE SAME MOSQUE (teachers can lead 1 halqa per assigned mosque)
  if (input.teacherId) {
    const { data: existingSameMosqueHalaqat } = await supabase
      .from('halaqat')
      .select('id, name')
      .eq('teacher_id', input.teacherId)
      .eq('mosque_id', input.mosqueId);
    if (existingSameMosqueHalaqat && existingSameMosqueHalaqat.length > 0) {
      return {
        error: `ممنوع: هذا المعلم مرفق بالفعل بحلقة أخرى داخل نفس المسجد («${existingSameMosqueHalaqat[0].name}»).`,
      };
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

  if (studentIds.length > 0) {
    await supabase
      .from('platform_users')
      .update({
        halqa_id: created.id,
        mosque_id: input.mosqueId,
        halqa_name: cleanName,
      })
      .in('id', studentIds);
  }
  if (input.teacherId) {
    await refreshTeacherLinksAfterHalqaChange(input.complexId, input.teacherId);
  }
  if (studentIds.length > 0 || input.teacherId) {
    broadcastComplexTableEvent(created.complex_id, 'platform_users', 'refresh');
  }

  const mapped = mapDbHalqa(created);
  broadcastComplexTableEvent(mapped.complexId, 'halaqat', 'upsert', {
    id: mapped.id,
    record: mapped,
  });

  return { data: mapped };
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

  const { data: existingHalqa } = await supabase
    .from('halaqat')
    .select('id, complex_id, teacher_id')
    .eq('id', halqaId)
    .maybeSingle<{ id: string; complex_id: string; teacher_id: string | null }>();

  if (input.teacherId) {
    const { data: sameMosqueTeacherHalqa } = await supabase
      .from('halaqat')
      .select('id, name')
      .eq('teacher_id', input.teacherId)
      .eq('mosque_id', input.mosqueId)
      .neq('id', halqaId);

    if (sameMosqueTeacherHalqa && sameMosqueTeacherHalqa.length > 0) {
      return {
        error: `ممنوع: المعلم المختار مرفق بالفعل بحلقة «${sameMosqueTeacherHalqa[0].name}» في هذا المسجد.`,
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

  const { data: updatedHalqa, error } = await supabase
    .from('halaqat')
    .update({
      mosque_id: input.mosqueId,
      name: cleanName,
      teacher_id: input.teacherId || null,
    })
    .eq('id', halqaId)
    .select('*')
    .maybeSingle<DbHalqaRow>();

  if (error) {
    return { error: formatDbError(error, 'تعذر تعديل الحلقة.') };
  }

  // Clear previous STUDENT assignments pointing to this halqa, then apply current students
  await supabase
    .from('platform_users')
    .update({ halqa_id: null, halqa_name: null })
    .eq('halqa_id', halqaId)
    .eq('role', 'student');

  if (studentIds.length > 0) {
    await supabase
      .from('platform_users')
      .update({
        halqa_id: halqaId,
        mosque_id: input.mosqueId,
        halqa_name: cleanName,
      })
      .in('id', studentIds);
  }

  const affectedTeachers = new Set<string>();
  if (existingHalqa?.teacher_id) affectedTeachers.add(existingHalqa.teacher_id);
  if (input.teacherId) affectedTeachers.add(input.teacherId);
  const complexId = updatedHalqa?.complex_id || existingHalqa?.complex_id || '';

  if (complexId) {
    for (const tid of affectedTeachers) {
      await refreshTeacherLinksAfterHalqaChange(complexId, tid);
    }
  }

  if (updatedHalqa) {
    const mapped = mapDbHalqa(updatedHalqa);
    broadcastComplexTableEvent(mapped.complexId, 'halaqat', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'refresh');
  }

  return {};
}

export async function deleteHalqaWithDisposition(
  halqaId: string,
  disposition: HalqaDeleteDisposition
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [{ data: halqa }, { data: linkedUsers }] = await Promise.all([
    supabase
      .from('halaqat')
      .select('id, complex_id, teacher_id')
      .eq('id', halqaId)
      .maybeSingle<{ id: string; complex_id: string; teacher_id: string | null }>(),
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
      if (halqa?.complex_id) {
        const cleanup: Record<string, null> = {};
        for (const tid of teacherIdList) cleanup[tid] = null;
        await saveUserMosqueMapEntries(halqa.complex_id, cleanup);
      }
    }
  }

  const { error } = await supabase.from('halaqat').delete().eq('id', halqaId);
  if (error) return { error: formatDbError(error, 'تعذر حذف الحلقة.') };

  if (disposition !== 'teacher' && disposition !== 'all' && teacherIdList.length > 0 && halqa?.complex_id) {
    for (const tid of teacherIdList) {
      await refreshTeacherLinksAfterHalqaChange(halqa.complex_id, tid);
    }
  }

  if (halqa?.complex_id) {
    broadcastComplexTableEvent(halqa.complex_id, 'halaqat', 'delete', { id: halqaId });
    broadcastComplexTableEvent(halqa.complex_id, 'platform_users', 'refresh');
  }
  return {};
}

export async function createQuranCommittee(input: {
  complexId: string;
  mosqueId?: string | null;
  name: string;
  sheikhNames: string;
  memberIds?: string[];
  leadTeacherId?: string | null;
  currentAskerName?: string;
  currentQuestion?: string;
  currentLiveNotes?: string;
  status?: CommitteeStatus;
}): Promise<ServiceResult<QuranCommitteeRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى إدخال اسم اللجنة.' };

  // Prevent duplicate committee name within the same complex
  const { data: existingCommittees } = await supabase
    .from('quran_committees')
    .select('id, name')
    .eq('complex_id', input.complexId);
  if (
    (existingCommittees || []).some(
      (ec) => (ec.name || '').trim().toLowerCase() === cleanName.toLowerCase()
    )
  ) {
    return { error: `اسم اللجنة «${cleanName}» مستخدم بالفعل في لجنة أخرى. يمنع تكرار اسم اللجنة.` };
  }

  const { data, error } = await supabase
    .from('quran_committees')
    .insert({
      complex_id: input.complexId,
      mosque_id: input.mosqueId || null,
      name: cleanName,
      sheikh_names: input.sheikhNames.trim(),
      member_ids: input.memberIds || [],
      lead_teacher_id: input.leadTeacherId || null,
      current_asker_name: input.currentAskerName?.trim() || '',
      current_question: input.currentQuestion?.trim() || '',
      current_live_notes: input.currentLiveNotes?.trim() || '',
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

  const allAssigned = new Set<string>(input.memberIds || []);
  if (input.leadTeacherId) allAssigned.add(input.leadTeacherId);
  if (allAssigned.size > 0) {
    await supabase
      .from('platform_users')
      .update({ quran_committee_id: data.id, assigned_committee: cleanName })
      .in('id', Array.from(allAssigned));
    broadcastComplexTableEvent(data.complex_id, 'platform_users', 'refresh');
  }

  const mapped = mapDbCommittee(data);
  broadcastComplexTableEvent(mapped.complexId, 'quran_committees', 'upsert', {
    id: mapped.id,
    record: mapped,
  });

  return { data: mapped };
}

export async function updateQuranCommittee(
  committeeId: string,
  input: {
    name?: string;
    sheikhNames?: string;
    memberIds?: string[];
    mosqueId?: string | null;
    leadTeacherId?: string | null;
    currentlyRecitingStudentId?: string | null;
    currentAskerName?: string;
    currentQuestion?: string;
    currentLiveNotes?: string;
    status?: CommitteeStatus;
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const cleanName = input.name.trim();
    if (!cleanName) return { error: 'يرجى إدخال اسم اللجنة.' };
    patch.name = cleanName;
  }
  if (input.sheikhNames !== undefined) patch.sheikh_names = input.sheikhNames.trim();
  if (input.memberIds !== undefined) patch.member_ids = input.memberIds;
  if (input.mosqueId !== undefined) patch.mosque_id = input.mosqueId || null;
  if (input.leadTeacherId !== undefined) patch.lead_teacher_id = input.leadTeacherId || null;
  if (input.currentlyRecitingStudentId !== undefined)
    patch.currently_reciting_student_id = input.currentlyRecitingStudentId || null;
  if (input.currentAskerName !== undefined)
    patch.current_asker_name = input.currentAskerName.trim();
  if (input.currentQuestion !== undefined)
    patch.current_question = input.currentQuestion.trim();
  if (input.currentLiveNotes !== undefined)
    patch.current_live_notes = input.currentLiveNotes.trim();
  if (input.status !== undefined) patch.status = input.status;
  if (input.currentlyRecitingStudentId !== undefined || input.status !== undefined) {
    patch.last_activity_at = new Date().toISOString();
  }

  const { data: updated, error, schemaMissing } =
    await updateQuranCommitteeWithActivityFallback(committeeId, patch);

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحديث بيانات اللجنة.'),
      schemaMissing,
    };
  }
  if (updated) {
    const mapped = mapDbCommittee(updated);
    broadcastComplexTableEvent(mapped.complexId, 'quran_committees', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    if (
      mapped.status !== 'متوقفة' &&
      (Boolean(mapped.currentlyRecitingStudentId) || input.status === 'تسميع جارٍ')
    ) {
      void resolveOpenIdleTasksForTargets(mapped.complexId, [mapped.name]);
    }
  }
  return { schemaMissing };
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
    committeeTransferStatus?: 'idle' | 'transferring' | 'arrived' | 'returning';
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى إدخال اسم الطالب.' };

  let resolvedHalqaId = input.halqaId;
  let resolvedMosqueId = input.mosqueId;
  let resolvedHalqaName = input.halqaName;

  if (input.halqaId !== undefined) {
    if (!input.halqaId) {
      return { error: 'إلحاق الطالب بحلقة ومسجد شرط إلزامي — لا يمكن ترك الطالب بدون حلقة.' };
    }
    const { data: hRow } = await supabase
      .from('halaqat')
      .select('id, mosque_id, name')
      .eq('id', input.halqaId)
      .maybeSingle<{ id: string; mosque_id: string; name: string }>();
    if (!hRow) {
      return { error: 'الحلقة المختارة غير موجودة.' };
    }
    resolvedHalqaId = hRow.id;
    resolvedMosqueId = hRow.mosque_id;
    resolvedHalqaName = hRow.name;
  }

  const patch: Record<string, unknown> = {
    name: cleanName,
    quran_committee_id: input.quranCommitteeId || null,
    assigned_committee: input.assignedCommittee || null,
  };
  if (resolvedHalqaId !== undefined) patch.halqa_id = resolvedHalqaId;
  if (resolvedMosqueId !== undefined) patch.mosque_id = resolvedMosqueId;
  if (resolvedHalqaName !== undefined) patch.halqa_name = resolvedHalqaName;
  if (input.committeeTransferStatus !== undefined) {
    patch.committee_transfer_status = input.committeeTransferStatus;
  }

  let { data: updated, error } = await supabase
    .from('platform_users')
    .update(patch)
    .eq('id', studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error && isSchemaError(error) && input.committeeTransferStatus !== undefined) {
    delete patch.committee_transfer_status;
    const fb = await supabase
      .from('platform_users')
      .update(patch)
      .eq('id', studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
    updated = fb.data;
    error = fb.error;
  }

  if (error) return { error: formatDbError(error, 'تعذر حفظ تعديل ونقل الطالب.') };
  if (updated) {
    const mapped = mapDbUser(updated);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    if (input.quranCommitteeId) {
      await touchCommitteeLastActivity(input.quranCommitteeId);
    }
  }
  return {};
}

function resolveCommitteeStaffMemberIds(
  committee: QuranCommitteeRecord,
  allUsers: UserProfile[]
): string[] {
  const ids = new Set<string>(committee.memberIds || []);
  if (committee.leadTeacherId) ids.add(committee.leadTeacherId);
  for (const u of allUsers) {
    if (u.quranCommitteeId === committee.id && u.role !== 'student') {
      ids.add(u.id);
    }
  }
  return Array.from(ids);
}

function resolveSoloCommitteeConstraints(
  committee: QuranCommitteeRecord,
  allUsers: UserProfile[]
): {
  isSolo: boolean;
  memberCount: number;
  blockedMosqueIds: Set<string>;
  blockedHalqaIds: Set<string>;
} {
  const memberIds = resolveCommitteeStaffMemberIds(committee, allUsers);
  const members = memberIds
    .map((id) => allUsers.find((u) => u.id === id))
    .filter((u): u is UserProfile => Boolean(u));

  const isSolo =
    committee.supervisorDecision === 'continue_solo' || memberIds.length < 2;

  const blockedMosqueIds = new Set<string>();
  const blockedHalqaIds = new Set<string>();
  if (isSolo) {
    for (const m of members) {
      for (const mId of getUserMosqueIds(m)) {
        blockedMosqueIds.add(mId);
      }
      if (m.halqaId) blockedHalqaIds.add(m.halqaId);
    }
    if (committee.mosqueId) blockedMosqueIds.add(committee.mosqueId);
  }
  return { isSolo, memberCount: memberIds.length, blockedMosqueIds, blockedHalqaIds };
}

function isStudentBlockedFromCommittee(
  student: Pick<UserProfile, 'mosqueId' | 'halqaId'>,
  committee: QuranCommitteeRecord,
  allUsers: UserProfile[]
): boolean {
  const { isSolo, blockedMosqueIds, blockedHalqaIds } = resolveSoloCommitteeConstraints(
    committee,
    allUsers
  );
  if (!isSolo) return false;
  if (student.mosqueId && blockedMosqueIds.has(student.mosqueId)) return true;
  if (student.halqaId && blockedHalqaIds.has(student.halqaId)) return true;
  return false;
}

export async function transferStudentBetweenCommittees(input: {
  complexId?: string | null;
  student: UserProfile;
  fromCommitteeId?: string | null;
  fromCommitteeName?: string | null;
  toCommittee: QuranCommitteeRecord;
  requestedById?: string | null;
  requestedByName?: string | null;
}): Promise<ServiceResult<{ taskCreated: boolean }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const nowIso = new Date().toISOString();
  const resolvedComplexId =
    input.complexId || input.toCommittee.complexId || input.student.complexId || '';

  if (resolvedComplexId) {
    const { data: complexUserRows } = await supabase
      .from('platform_users')
      .select('*')
      .eq('complex_id', resolvedComplexId);
    const complexUsers = ((complexUserRows || []) as DbUserRow[]).map(mapDbUser);
    if (isStudentBlockedFromCommittee(input.student, input.toCommittee, complexUsers)) {
      return {
        error:
          'لا يمكن نقل الطالب إلى لجنة فردية تابعة لنفس مسجده أو حلقته (النظام الفردي يمنع اختبار طلاب نفس المسجد).',
      };
    }
  }

  const rawDest = input.toCommittee.name.trim();
  const destLabel = rawDest.startsWith('لجنة') ? rawDest : `لجنة ${rawDest}`;

  const rawFrom =
    input.fromCommitteeName?.trim() || input.student.assignedCommittee?.trim() || '';
  const fromLabel = rawFrom
    ? rawFrom.startsWith('لجنة') || rawFrom.startsWith('حلقة')
      ? rawFrom
      : `لجنة ${rawFrom}`
    : 'لجنته السابقة';

  // Close any previous open committee_transfer tasks & open student_transfers for this student
  if (resolvedComplexId) {
    const { data: prevOpenTasks } = await supabase
      .from('supervisor_tasks')
      .select('id')
      .eq('complex_id', resolvedComplexId)
      .eq('target_student_id', input.student.id)
      .eq('task_type', 'committee_transfer')
      .in('status', ['pending', 'doing']);

    const prevTaskIds = ((prevOpenTasks || []) as Array<{ id: string }>).map((r) => r.id);
    if (prevTaskIds.length > 0) {
      await supabase
        .from('supervisor_tasks')
        .update({ status: 'done', completed_at: nowIso })
        .in('id', prevTaskIds);
      for (const tid of prevTaskIds) {
        broadcastComplexTaskEvent(resolvedComplexId, 'delete', { taskId: tid });
      }
    }

    await closeOpenStudentTransfers(resolvedComplexId, input.student.id, nowIso);
  }

  let { data: updatedStu, error } = await supabase
    .from('platform_users')
    .update({
      quran_committee_id: input.toCommittee.id,
      assigned_committee: input.toCommittee.name,
      committee_transfer_status: 'transferring',
      late_delivered: false,
    })
    .eq('id', input.student.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error && isSchemaError(error)) {
    const fb = await supabase
      .from('platform_users')
      .update({
        quran_committee_id: input.toCommittee.id,
        assigned_committee: input.toCommittee.name,
        late_delivered: false,
      })
      .eq('id', input.student.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    updatedStu = fb.data;
    error = fb.error;
  }

  if (error) {
    return { error: formatDbError(error, 'تعذر نقل الطالب إلى اللجنة المطلوبة.') };
  }

  if (updatedStu) {
    const mappedStu = mapDbUser(updatedStu);
    broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
      id: mappedStu.id,
      record: mappedStu,
    });
  }

  if (input.fromCommitteeId) {
    await touchCommitteeLastActivity(input.fromCommitteeId, nowIso);
  }
  await touchCommitteeLastActivity(input.toCommittee.id, nowIso);

  if (!resolvedComplexId || (await isQuranDayEndedForComplex(resolvedComplexId))) {
    return { data: { taskCreated: false } };
  }

  const requesterLabel = input.requestedByName?.trim() || 'المشرف التعليمي';
  const { data: taskRow, error: taskError } = await supabase
    .from('supervisor_tasks')
    .insert({
      complex_id: resolvedComplexId,
      title: `نقل طالب من ${fromLabel} إلى ${destLabel}: ${input.student.name}`,
      description: `توجيه من ${requesterLabel} بنقل الطالب «${input.student.name}» (${
        input.student.track || 'المقرر'
      }) من ${fromLabel} إلى ${destLabel} لاستكمال اختباره.`,
      task_type: 'committee_transfer',
      target_halqa_name: destLabel,
      target_student_id: input.student.id,
      status: 'pending',
      created_by_id: input.requestedById || null,
    })
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (taskError) {
    return {
      error: formatDbError(taskError, 'تم نقل الطالب في السجل لكن تعذر إرسال مهمة النقل للإداريين.'),
      schemaMissing: isSchemaError(taskError),
    };
  }

  if (taskRow) {
    const mappedTask = mapDbTask(taskRow);
    broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
  }

  const { data: trRow } = await supabase
    .from('student_transfers')
    .insert({
      complex_id: resolvedComplexId,
      student_id: input.student.id,
      from_halqa_id: input.student.halqaId || null,
      to_halqa_id: null,
      teacher_id: input.student.temporaryTeacherId || null,
      task_id: taskRow?.id || null,
      status: 'transferring',
      requested_at: nowIso,
    })
    .select('*')
    .maybeSingle<DbTransferRow>();

  if (trRow) {
    const mappedTr = mapDbTransfer(trRow);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }

  return { data: { taskCreated: Boolean(taskRow) } };
}

interface DbArchiveRow {
  id: string;
  complex_id: string;
  day_number: number;
  title: string;
  host_mosque_id?: string | null;
  host_mosque_name?: string | null;
  starts_at: string;
  ends_at: string;
  archived_at: string;
  summary: unknown;
  snapshot: unknown;
}

function getLocalArchivesKey(complexId: string): string {
  return `qd_archives_${complexId}`;
}

function readLocalArchives(complexId: string): QuranDayArchiveRecord[] {
  try {
    const raw = localStorage.getItem(getLocalArchivesKey(complexId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QuranDayArchiveRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalArchives(complexId: string, archives: QuranDayArchiveRecord[]): void {
  try {
    localStorage.setItem(getLocalArchivesKey(complexId), JSON.stringify(archives));
  } catch {
    // ignore storage quota errors
  }
}

function getGlobalActiveArchiveKey(complexId: string): string {
  return `quran_day_active_archive:${complexId}`;
}

function readLocalActiveArchiveId(complexId: string): string | null {
  try {
    const val = localStorage.getItem(getGlobalActiveArchiveKey(complexId));
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeLocalActiveArchiveId(complexId: string, archiveId: string | null): void {
  try {
    if (archiveId) {
      localStorage.setItem(getGlobalActiveArchiveKey(complexId), archiveId);
    } else {
      localStorage.removeItem(getGlobalActiveArchiveKey(complexId));
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchGlobalActiveArchiveId(complexId: string): Promise<string | null> {
  if (!supabase) return readLocalActiveArchiveId(complexId);
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', getGlobalActiveArchiveKey(complexId))
      .maybeSingle<{ value: string }>();
    if (error) {
      return readLocalActiveArchiveId(complexId);
    }
    const val = data?.value?.trim() || null;
    writeLocalActiveArchiveId(complexId, val);
    return val;
  } catch {
    return readLocalActiveArchiveId(complexId);
  }
}

export async function setGlobalActiveQuranDayArchive(
  complexId: string,
  archiveId: string | null,
  options?: { broadcast?: boolean }
): Promise<ServiceResult> {
  const cleanId = archiveId && archiveId.trim() ? archiveId.trim() : null;
  writeLocalActiveArchiveId(complexId, cleanId);

  if (supabase) {
    const settingKey = getGlobalActiveArchiveKey(complexId);
    if (cleanId) {
      const { error } = await supabase.from('app_settings').upsert(
        {
          key: settingKey,
          value: cleanId,
          description: `الأرشيف المُسترجع للجميع في المجمع ${complexId}`,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
      if (error && !isSchemaError(error)) {
        return { error: formatDbError(error, 'تعذر تفعيل بيانات اليوم المحدد لدى الجميع.') };
      }
    } else {
      const { error } = await supabase
        .from('app_settings')
        .delete()
        .eq('key', settingKey);
      if (error && !isSchemaError(error)) {
        await supabase.from('app_settings').upsert(
          {
            key: settingKey,
            value: '',
            description: `الأرشيف المُسترجع للجميع في المجمع ${complexId}`,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'key' }
        );
      }
    }
  }

  if (options?.broadcast !== false) {
    broadcastComplexTableEvent(complexId, 'quran_day_archives', 'refresh');
    broadcastComplexTableEvent(complexId, 'quran_day_schedules', 'refresh');
  }
  return {};
}

function mapDbArchive(row: DbArchiveRow): QuranDayArchiveRecord {
  const snap =
    row.snapshot && typeof row.snapshot === 'object'
      ? (row.snapshot as Partial<{
          mosques: MosqueRecord[];
          halaqat: HalqaRecord[];
          committees: QuranCommitteeRecord[];
          users: UserProfile[];
        }>)
      : {};
  const sum =
    row.summary && typeof row.summary === 'object'
      ? (row.summary as Partial<QuranDayArchiveSummary>)
      : {};

  return {
    id: row.id,
    complexId: row.complex_id,
    dayNumber: Number(row.day_number) || 1,
    title: row.title || 'يوم قرآني سابق',
    hostMosqueId: row.host_mosque_id ?? null,
    hostMosqueName: row.host_mosque_name || '',
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    archivedAt: row.archived_at,
    summary: {
      totalStudents: Number(sum.totalStudents) || 0,
      presentStudents: Number(sum.presentStudents) || 0,
      testedStudents: Number(sum.testedStudents) || 0,
      avgScore: typeof sum.avgScore === 'number' ? sum.avgScore : null,
      presentTeachers: Number(sum.presentTeachers) || 0,
      committeesCount: Number(sum.committeesCount) || 0,
    },
    mosques: Array.isArray(snap.mosques) ? snap.mosques : [],
    halaqat: Array.isArray(snap.halaqat) ? snap.halaqat : [],
    committees: Array.isArray(snap.committees) ? snap.committees : [],
    users: Array.isArray(snap.users) ? snap.users : [],
  };
}

export async function fetchQuranDayArchives(
  complexId: string
): Promise<ServiceResult<QuranDayArchiveRecord[]>> {
  if (!supabase) return { data: readLocalArchives(complexId) };

  const { data, error } = await supabase
    .from('quran_day_archives')
    .select('*')
    .eq('complex_id', complexId)
    .order('archived_at', { ascending: false });

  if (!error && Array.isArray(data)) {
    const mapped = (data as DbArchiveRow[]).map(mapDbArchive);
    writeLocalArchives(complexId, mapped);
    return { data: mapped };
  }

  // Fallback to app_settings if quran_day_archives migration has not yet run
  if (isSchemaError(error)) {
    const settingKey = `quran_day_archives_${complexId}`;
    const { data: settingRow } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', settingKey)
      .maybeSingle<{ value: string }>();
    if (settingRow?.value) {
      try {
        const parsed = JSON.parse(settingRow.value);
        if (Array.isArray(parsed)) {
          const list = parsed as QuranDayArchiveRecord[];
          writeLocalArchives(complexId, list);
          return { data: list };
        }
      } catch {
        // ignore parse error
      }
    }
    return { data: readLocalArchives(complexId) };
  }

  return {
    data: readLocalArchives(complexId),
    error: formatDbError(error, 'تعذر تحميل سجل الأيام القرآنية السابقة.'),
  };
}

export async function archiveCurrentQuranDay(
  complexId: string,
  overrides?: {
    startsAt?: string;
    endsAt?: string;
    hostMosqueId?: string | null;
  }
): Promise<ServiceResult<QuranDayArchiveRecord | null>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [snapRes, existingRes] = await Promise.all([
    fetchComplexWorkspaceSnapshot(complexId),
    fetchQuranDayArchives(complexId),
  ]);

  if (snapRes.error || !snapRes.data) {
    return { error: snapRes.error || 'تعذر قراءة بيانات اليوم القرآني لأرشفتها.' };
  }

  const snap = snapRes.data;
  const existingArchives = existingRes.data || [];
  const startsAt = overrides?.startsAt || snap.schedule?.startsAt || new Date().toISOString();
  const endsAt = overrides?.endsAt || snap.schedule?.endsAt || new Date().toISOString();
  const hostMosqueId =
    overrides?.hostMosqueId !== undefined
      ? overrides.hostMosqueId
      : snap.schedule?.hostMosqueId ?? null;

  const students = snap.users.filter((u) => u.role === 'student');
  const presentStudents = students.filter(
    (s) => s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر'
  );
  const testedStudents = students.filter(
    (s) => s.hasTested || (s.examScore !== null && s.examScore !== undefined)
  );
  const scored = students.filter((s) => typeof s.examScore === 'number');
  const avgScore =
    scored.length > 0
      ? Number(
          (
            scored.reduce((acc, s) => acc + (s.examScore || 0), 0) / scored.length
          ).toFixed(1)
        )
      : null;
  const presentTeachers = snap.users.filter(
    (u) =>
      u.role === 'teacher' &&
      (u.attendanceStatus === 'حاضر' || u.attendanceStatus === 'متأخر')
  ).length;

  const hasDayActivity =
    Boolean(snap.schedule) ||
    presentStudents.length > 0 ||
    testedStudents.length > 0 ||
    presentTeachers > 0 ||
    snap.committees.length > 0 ||
    students.some((s) => Boolean(s.temporaryHalqaName || s.temporaryTeacherId));

  if (!hasDayActivity) {
    return { data: null };
  }

  const existingMatch = existingArchives.find((a) => a.startsAt === startsAt);
  const dayNumber = existingMatch
    ? existingMatch.dayNumber
    : existingArchives.reduce((max, a) => Math.max(max, a.dayNumber), 0) + 1;

  const dateLabel = new Intl.DateTimeFormat('ar-SA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(startsAt));
  const title = `اليوم القرآني #${dayNumber} — ${dateLabel}`;
  const hostMosqueName = hostMosqueId
    ? snap.mosques.find((m) => m.id === hostMosqueId)?.name || ''
    : '';
  const archivedAt = new Date().toISOString();

  const summary: QuranDayArchiveSummary = {
    totalStudents: students.length,
    presentStudents: presentStudents.length,
    testedStudents: testedStudents.length,
    avgScore,
    presentTeachers,
    committeesCount: snap.committees.length,
  };

  const snapshotPayload = {
    mosques: snap.mosques,
    halaqat: snap.halaqat,
    committees: snap.committees,
    users: snap.users,
  };

  const recordId =
    existingMatch?.id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

  const archiveRecord: QuranDayArchiveRecord = {
    id: recordId,
    complexId,
    dayNumber,
    title,
    hostMosqueId,
    hostMosqueName,
    startsAt,
    endsAt,
    archivedAt,
    summary,
    mosques: snap.mosques,
    halaqat: snap.halaqat,
    committees: snap.committees,
    users: snap.users,
  };

  if (existingMatch) {
    const { error: updErr } = await supabase
      .from('quran_day_archives')
      .update({
        ends_at: endsAt,
        archived_at: archivedAt,
        host_mosque_id: hostMosqueId,
        host_mosque_name: hostMosqueName,
        summary,
        snapshot: snapshotPayload,
      })
      .eq('id', existingMatch.id);

    if (!updErr) {
      const nextList = [
        archiveRecord,
        ...existingArchives.filter((a) => a.id !== existingMatch.id),
      ];
      writeLocalArchives(complexId, nextList);
      return { data: archiveRecord };
    }
  } else {
    const { data: inserted, error: insErr } = await supabase
      .from('quran_day_archives')
      .insert({
        id: recordId,
        complex_id: complexId,
        day_number: dayNumber,
        title,
        host_mosque_id: hostMosqueId,
        host_mosque_name: hostMosqueName,
        starts_at: startsAt,
        ends_at: endsAt,
        archived_at: archivedAt,
        summary,
        snapshot: snapshotPayload,
      })
      .select('*')
      .maybeSingle<DbArchiveRow>();

    if (!insErr && inserted) {
      const mapped = mapDbArchive(inserted);
      const nextList = [mapped, ...existingArchives.filter((a) => a.id !== mapped.id)];
      writeLocalArchives(complexId, nextList);
      return { data: mapped };
    }

    if (insErr && !isSchemaError(insErr)) {
      return { error: formatDbError(insErr, 'تعذر حفظ أرشيف اليوم القرآني.') };
    }
  }

  // Fallback persistence in app_settings + localStorage
  const nextList = [
    archiveRecord,
    ...existingArchives.filter((a) => a.id !== archiveRecord.id),
  ];
  writeLocalArchives(complexId, nextList);
  await supabase.from('app_settings').upsert(
    {
      key: `quran_day_archives_${complexId}`,
      value: JSON.stringify(nextList),
      description: `أرشيف الأيام القرآنية للمجمع ${complexId}`,
      updated_at: archivedAt,
    },
    { onConflict: 'key' }
  );

  return { data: archiveRecord };
}

export function clearComplexLocalOperationalCaches(
  complexId: string,
  resetEpoch?: string
): void {
  try {
    localStorage.setItem(`qd_dist_confirmed_${complexId}`, '0');
    localStorage.setItem(`qd_dist_status_${complexId}`, 'idle');
    localStorage.removeItem(`qd_telemetry_${complexId}`);
    localStorage.removeItem(`qd_honor_timings_${complexId}`);
    localStorage.removeItem(`qd_task_failures_${complexId}`);
    localStorage.removeItem(`qd_task_durations_${complexId}`);
    if (resetEpoch) {
      localStorage.setItem(`qd_reset_epoch_${complexId}`, resetEpoch);
    }
    const stopKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith('qd_stop_') || k.startsWith('qd_bus_dir_confirmed_'))) {
        stopKeys.push(k);
      }
    }
    for (const k of stopKeys) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

export async function resetQuranDayOperationalState(
  complexId: string
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const resetEpoch = new Date().toISOString();

  await setGlobalActiveQuranDayArchive(complexId, null, { broadcast: false });

  const { data: userRows } = await supabase
    .from('platform_users')
    .select('id, role, has_tested, exam_score, outside_exam_score, plan_approval_status, trip_approved')
    .eq('complex_id', complexId)
    .eq('is_trial', false);

  const usersList = (userRows || []) as Array<{
    id: string;
    role: UserRole;
    has_tested?: boolean | null;
    exam_score?: number | string | null;
    outside_exam_score?: number | string | null;
    plan_approval_status?: string | null;
    trip_approved?: boolean | null;
  }>;

  const staffIds: string[] = [];

  for (const u of usersList) {
    if (u.role === 'student') {
      const prevScore = parseNumericScore(u.exam_score);
      const prevOutside = parseNumericScore(u.outside_exam_score);
      const savedOutside = prevScore !== null ? prevScore : prevOutside;

      const studentResetPatch: Record<string, unknown> = {
        attendance_status: 'غائب',
        arrival_method: 'لم يحضر بعد',
        recitation_status: 'لم يبدأ',
        has_tested: false,
        exam_score: null,
        outside_exam_score: savedOutside,
        exam_questions: [],
        exam_mistakes: [],
        exam_evaluations: [],
        exam_overall_note: null,
        failed_parts: [],
        temporary_halqa_name: null,
        temporary_teacher_id: null,
        assigned_committee: null,
        quran_committee_id: null,
        committee_transfer_status: 'idle',
        late_delivered: false,
        delivery_verified_at: null,
        returned_at: null,
        returned_with: null,
        return_recorded_by: null,
        trip_status: 'بانتظار الانطلاق',
        transport_assignment: 'unassigned',
        companion_user_id: null,
        companion_name: '',
        companion_phone: '',
        recitation_stop_surah: null,
        recitation_stop_ayah: null,
        recitation_stop_page: null,
        recitation_telemetry: null,
        recitation_started_at: null,
        recitation_ended_at: null,
        recitation_duration_seconds: null,
        exam_started_at: null,
        exam_ended_at: null,
        exam_duration_seconds: null,
      };
      if (u.plan_approval_status === 'excluded' || u.trip_approved === false) {
        studentResetPatch.plan_approval_status = 'approved';
        studentResetPatch.trip_approved = true;
        studentResetPatch.plan_rejection_note = '';
      }

      const stuRes = await supabase
        .from('platform_users')
        .update(studentResetPatch)
        .eq('id', u.id);

      if (stuRes.error && isSchemaError(stuRes.error)) {
        const fbRes = await supabase
          .from('platform_users')
          .update({
            attendance_status: 'غائب',
            arrival_method: 'لم يحضر بعد',
            recitation_status: 'لم يبدأ',
            has_tested: false,
            exam_score: null,
            exam_questions: [],
            exam_mistakes: [],
            failed_parts: [],
            temporary_halqa_name: null,
            temporary_teacher_id: null,
            assigned_committee: null,
            quran_committee_id: null,
            committee_transfer_status: 'idle',
            late_delivered: false,
            delivery_verified_at: null,
            returned_at: null,
            trip_status: 'بانتظار الانطلاق',
            transport_assignment: 'unassigned',
            recitation_stop_surah: null,
            recitation_stop_ayah: null,
            recitation_stop_page: null,
            recitation_telemetry: null,
          })
          .eq('id', u.id);

        if (fbRes.error && isSchemaError(fbRes.error)) {
          await supabase
            .from('platform_users')
            .update({
              attendance_status: 'غائب',
              arrival_method: 'لم يحضر بعد',
              recitation_status: 'لم يبدأ',
              has_tested: false,
              exam_score: null,
              exam_questions: [],
              exam_mistakes: [],
              temporary_halqa_name: null,
              temporary_teacher_id: null,
              assigned_committee: null,
              quran_committee_id: null,
              late_delivered: false,
              delivery_verified_at: null,
              returned_at: null,
              trip_status: 'بانتظار الانطلاق',
              transport_assignment: 'unassigned',
              recitation_stop_surah: null,
              recitation_stop_ayah: null,
              recitation_stop_page: null,
            })
            .eq('id', u.id);
        }
      }

      try {
        localStorage.removeItem(`qd_stop_${u.id}`);
      } catch {
        // ignore
      }
    } else {
      staffIds.push(u.id);
    }
  }

  if (staffIds.length > 0) {
    const staffRes = await supabase
      .from('platform_users')
      .update({
        attendance_status: 'غائب',
        temporary_halqa_name: null,
        temporary_teacher_id: null,
        active_reciting_student_id: null,
        active_reciting_surah: '',
        active_reciting_page: null,
        quran_committee_id: null,
        assigned_committee: null,
        committee_transfer_status: 'idle',
        late_delivered: false,
        delivery_verified_at: null,
        recitation_telemetry: null,
      })
      .in('id', staffIds);

    if (staffRes.error && isSchemaError(staffRes.error)) {
      const fbStaffRes = await supabase
        .from('platform_users')
        .update({
          attendance_status: 'غائب',
          temporary_halqa_name: null,
          temporary_teacher_id: null,
          active_reciting_student_id: null,
          active_reciting_surah: '',
          active_reciting_page: null,
          quran_committee_id: null,
          assigned_committee: null,
        })
        .in('id', staffIds);

      if (fbStaffRes.error && isSchemaError(fbStaffRes.error)) {
        await supabase
          .from('platform_users')
          .update({
            attendance_status: 'غائب',
            temporary_halqa_name: null,
            quran_committee_id: null,
            assigned_committee: null,
          })
          .in('id', staffIds);
      }
    }
  }

  const schedResetRes = await supabase
    .from('quran_day_schedules')
    .update({ distribution_confirmed: false, distribution_status: 'idle', updated_at: resetEpoch })
    .eq('complex_id', complexId);
  if (schedResetRes.error && isSchemaError(schedResetRes.error)) {
    const fbSchedRes = await supabase
      .from('quran_day_schedules')
      .update({ distribution_confirmed: false, updated_at: resetEpoch })
      .eq('complex_id', complexId);
    if (fbSchedRes.error && isSchemaError(fbSchedRes.error)) {
      await supabase
        .from('quran_day_schedules')
        .update({ updated_at: resetEpoch })
        .eq('complex_id', complexId);
    }
  }

  await Promise.all([
    supabase
      .from('mosques')
      .update({ attendance_finalized: false })
      .eq('complex_id', complexId),
    supabase.from('quran_committees').delete().eq('complex_id', complexId),
    supabase
      .from('transport_buses')
      .update({
        passenger_ids: [],
        status: 'توّه يعبّي',
        boarding_stage: 'idle',
        filling_started_at: null,
        departed_at: null,
        trip_direction: 'go',
      })
      .eq('complex_id', complexId),
    supabase.from('supervisor_tasks').delete().eq('complex_id', complexId),
    supabase.from('admin_incidents').delete().eq('complex_id', complexId),
    supabase.from('student_transfers').delete().eq('complex_id', complexId),
    supabase
      .from('app_settings')
      .delete()
      .eq('key', `complex_recitation_telemetry:${complexId}`),
    supabase
      .from('app_settings')
      .delete()
      .eq('key', `complex_honor_timings:${complexId}`),
    supabase
      .from('app_settings')
      .delete()
      .eq('key', `supervisor_task_failures:${complexId}`),
    supabase
      .from('app_settings')
      .delete()
      .eq('key', `supervisor_task_durations:${complexId}`),
    supabase.from('app_settings').upsert(
      [
        {
          key: `quran_day_reset_epoch:${complexId}`,
          value: resetEpoch,
          description: `Last full Quran Day reset timestamp for complex ${complexId}`,
          updated_at: resetEpoch,
        },
        {
          key: `complex_dist_confirmed:${complexId}`,
          value: '0',
          description: `Distribution confirmed state for complex ${complexId}`,
          updated_at: resetEpoch,
        },
        {
          key: `complex_dist_status:${complexId}`,
          value: 'idle',
          description: `Distribution status state for complex ${complexId}`,
          updated_at: resetEpoch,
        },
      ],
      { onConflict: 'key' }
    ),
  ]);

  clearComplexLocalOperationalCaches(complexId, resetEpoch);

  broadcastComplexTableEvent(complexId, 'platform_users', 'refresh');
  broadcastComplexTableEvent(complexId, 'mosques', 'refresh');
  broadcastComplexTableEvent(complexId, 'quran_committees', 'refresh');
  broadcastComplexTableEvent(complexId, 'transport_buses', 'refresh');
  broadcastComplexTableEvent(complexId, 'supervisor_tasks', 'refresh');
  broadcastComplexTableEvent(complexId, 'admin_incidents', 'refresh');
  broadcastComplexTableEvent(complexId, 'student_transfers', 'refresh');
  broadcastComplexTableEvent(complexId, 'quran_day_schedules', 'refresh', {
    label: 'day_reset',
  });
  broadcastComplexTableEvent(complexId, 'quran_day_archives', 'refresh');

  return {};
}

async function hasEndedDayOperationalLeftover(
  complexId: string,
  hasLatestArchive: boolean
): Promise<boolean> {
  if (!supabase) return false;
  const [
    commRes,
    tasksRes,
    transfersRes,
    incidentsRes,
    finalizedMosqueRes,
    usersRes,
    telSettingRes,
    taskFailuresSettingRes,
    distConfirmedSettingRes,
    busesRes,
  ] = await Promise.all([
    supabase
      .from('quran_committees')
      .select('id', { count: 'exact', head: true })
      .eq('complex_id', complexId),
    supabase
      .from('supervisor_tasks')
      .select('id', { count: 'exact', head: true })
      .eq('complex_id', complexId),
    supabase
      .from('student_transfers')
      .select('id', { count: 'exact', head: true })
      .eq('complex_id', complexId),
    supabase
      .from('admin_incidents')
      .select('id', { count: 'exact', head: true })
      .eq('complex_id', complexId),
    supabase
      .from('mosques')
      .select('id', { count: 'exact', head: true })
      .eq('complex_id', complexId)
      .eq('attendance_finalized', true),
    supabase
      .from('platform_users')
      .select(
        'role, has_tested, exam_score, attendance_status, recitation_status, temporary_halqa_name, temporary_teacher_id, quran_committee_id, active_reciting_student_id, committee_transfer_status, returned_at, failed_parts'
      )
      .eq('complex_id', complexId)
      .eq('is_trial', false),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `complex_recitation_telemetry:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `supervisor_task_failures:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', `complex_dist_confirmed:${complexId}`)
      .maybeSingle<{ value: string }>(),
    supabase
      .from('transport_buses')
      .select('passenger_ids, status, boarding_stage')
      .eq('complex_id', complexId),
  ]);

  if (
    (commRes.count || 0) > 0 ||
    (tasksRes.count || 0) > 0 ||
    (transfersRes.count || 0) > 0 ||
    (incidentsRes.count || 0) > 0 ||
    (finalizedMosqueRes.count || 0) > 0
  ) {
    return true;
  }

  if (telSettingRes.data?.value && telSettingRes.data.value !== '{}') {
    return true;
  }
  if (
    taskFailuresSettingRes.data?.value &&
    taskFailuresSettingRes.data.value !== '[]' &&
    taskFailuresSettingRes.data.value !== '{}'
  ) {
    return true;
  }
  if (distConfirmedSettingRes.data?.value === '1') {
    return true;
  }

  const busesList = (busesRes.data || []) as Array<{
    passenger_ids?: string[] | null;
    status?: string | null;
    boarding_stage?: string | null;
  }>;
  if (
    busesList.some(
      (b) =>
        (Array.isArray(b.passenger_ids) && b.passenger_ids.length > 0) ||
        (Boolean(b.status) && b.status !== 'توّه يعبّي') ||
        (Boolean(b.boarding_stage) && b.boarding_stage !== 'idle')
    )
  ) {
    return true;
  }

  const list = (usersRes.data || []) as Array<{
    role: UserRole;
    has_tested?: boolean | null;
    exam_score?: number | string | null;
    attendance_status?: string | null;
    recitation_status?: string | null;
    temporary_halqa_name?: string | null;
    temporary_teacher_id?: string | null;
    quran_committee_id?: string | null;
    active_reciting_student_id?: string | null;
    committee_transfer_status?: string | null;
    returned_at?: string | null;
    failed_parts?: number[] | null;
  }>;

  const hasExecutionTraces = list.some(
    (u) =>
      Boolean(u.has_tested) ||
      (u.exam_score !== null && u.exam_score !== undefined) ||
      Boolean(u.temporary_halqa_name) ||
      Boolean(u.temporary_teacher_id) ||
      Boolean(u.quran_committee_id) ||
      Boolean(u.active_reciting_student_id) ||
      Boolean(u.returned_at) ||
      (Array.isArray(u.failed_parts) && u.failed_parts.length > 0) ||
      (Boolean(u.committee_transfer_status) && u.committee_transfer_status !== 'idle') ||
      (Boolean(u.recitation_status) && u.recitation_status !== 'لم يبدأ')
  );
  if (hasExecutionTraces) return true;

  if (hasLatestArchive) {
    return list.some((u) => Boolean(u.attendance_status && u.attendance_status !== 'غائب'));
  }
  return false;
}

export async function upsertQuranDaySchedule(
  complexId: string,
  startsAtIso: string,
  endsAtIso: string,
  hostMosqueId?: string | null,
  options?: { forceFreshDay?: boolean }
): Promise<ServiceResult<QuranDayScheduleRecord> & { startedFreshDay?: boolean }> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const startMs = new Date(startsAtIso).getTime();
  const endMs = new Date(endsAtIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { error: 'يرجى التأكد من أن وقت الانتهاء بعد وقت البداية.' };
  }

  const { data: existingSchedule } = await supabase
    .from('quran_day_schedules')
    .select('*')
    .eq('complex_id', complexId)
    .maybeSingle<DbScheduleRow>();

  const nowMs = Date.now();
  const previousWasEnded = Boolean(
    existingSchedule && new Date(existingSchedule.ends_at).getTime() <= nowMs
  );
  const previousWasStarted = Boolean(
    existingSchedule && new Date(existingSchedule.starts_at).getTime() <= nowMs
  );
  const shiftingStartedToFuture = previousWasStarted && startMs > nowMs + 60_000;
  let startedFreshDay = false;

  if (options?.forceFreshDay && endMs > nowMs) {
    if (existingSchedule) {
      await archiveCurrentQuranDay(complexId, {
        startsAt: existingSchedule.starts_at,
        endsAt: existingSchedule.ends_at,
        hostMosqueId: existingSchedule.host_mosque_id ?? null,
      });
    } else {
      const hasLeftover = await hasEndedDayOperationalLeftover(complexId, false);
      if (hasLeftover) {
        await archiveCurrentQuranDay(complexId);
      }
    }
    await resetQuranDayOperationalState(complexId);
    startedFreshDay = true;
  } else if (endMs > nowMs) {
    if (previousWasEnded && existingSchedule) {
      await archiveCurrentQuranDay(complexId, {
        startsAt: existingSchedule.starts_at,
        endsAt: existingSchedule.ends_at,
        hostMosqueId: existingSchedule.host_mosque_id ?? null,
      });
      await resetQuranDayOperationalState(complexId);
      startedFreshDay = true;
    } else if (shiftingStartedToFuture && existingSchedule) {
      const hasLeftover = await hasEndedDayOperationalLeftover(complexId, false);
      if (hasLeftover) {
        await archiveCurrentQuranDay(complexId, {
          startsAt: existingSchedule.starts_at,
          endsAt: existingSchedule.ends_at,
          hostMosqueId: existingSchedule.host_mosque_id ?? null,
        });
        await resetQuranDayOperationalState(complexId);
        startedFreshDay = true;
      }
    } else if (!existingSchedule) {
      const archRes = await fetchQuranDayArchives(complexId);
      const latestArchive = (archRes.data || [])[0] || null;
      const hasLeftover = await hasEndedDayOperationalLeftover(
        complexId,
        Boolean(latestArchive)
      );
      if (hasLeftover) {
        if (latestArchive) {
          await archiveCurrentQuranDay(complexId, {
            startsAt: latestArchive.startsAt,
            endsAt: latestArchive.endsAt,
            hostMosqueId: latestArchive.hostMosqueId ?? null,
          });
        } else {
          await archiveCurrentQuranDay(complexId);
        }
        await resetQuranDayOperationalState(complexId);
        startedFreshDay = true;
      }
    }

    // Any newly scheduled live/upcoming day switches everyone out of archived review mode
    await setGlobalActiveQuranDayArchive(complexId, null, { broadcast: false });
  }

  const nowIso = new Date().toISOString();
  const upsertPayload: Record<string, unknown> = {
    complex_id: complexId,
    host_mosque_id: hostMosqueId || null,
    starts_at: startsAtIso,
    ends_at: endsAtIso,
    updated_at: nowIso,
  };
  if (startedFreshDay || !existingSchedule) {
    upsertPayload.distribution_confirmed = false;
  }

  let res = await supabase
    .from('quran_day_schedules')
    .upsert(upsertPayload, { onConflict: 'complex_id' })
    .select('*')
    .single<DbScheduleRow>();

  if (res.error && isSchemaError(res.error)) {
    res = await supabase
      .from('quran_day_schedules')
      .upsert(
        {
          complex_id: complexId,
          host_mosque_id: hostMosqueId || null,
          starts_at: startsAtIso,
          ends_at: endsAtIso,
          updated_at: nowIso,
        },
        { onConflict: 'complex_id' }
      )
      .select('*')
      .single<DbScheduleRow>();
  }

  if (res.error || !res.data) {
    return {
      error: formatDbError(res.error, 'تعذر حفظ موعد اليوم القرآني.'),
      schemaMissing: isSchemaError(res.error),
    };
  }

  if (startedFreshDay || !existingSchedule) {
    await setQuranDayDistributionConfirmed(complexId, false);
  }

  const mapped = mapDbSchedule(res.data);
  if (startedFreshDay || !existingSchedule) {
    mapped.distributionConfirmed = false;
  }
  broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
    id: mapped.id,
    record: mapped,
  });
  if (startedFreshDay || endMs > nowMs) {
    broadcastComplexTableEvent(mapped.complexId, 'quran_day_archives', 'refresh');
  }

  return { data: mapped, startedFreshDay };
}

export async function clearQuranDaySchedule(complexId: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { data: existingSchedule } = await supabase
    .from('quran_day_schedules')
    .select('*')
    .eq('complex_id', complexId)
    .maybeSingle<DbScheduleRow>();

  // Preserve all operational data from the last ended Quran Day; only archive and finalize unclaimed tasks safely
  if (existingSchedule && new Date(existingSchedule.ends_at).getTime() <= Date.now()) {
    await archiveCurrentQuranDay(complexId, {
      startsAt: existingSchedule.starts_at,
      endsAt: existingSchedule.ends_at,
      hostMosqueId: existingSchedule.host_mosque_id ?? null,
    });
    await finalizeEndedQuranDayTasks(complexId);
  }

  const { error } = await supabase
    .from('quran_day_schedules')
    .delete()
    .eq('complex_id', complexId);
  if (error) {
    return {
      error: formatDbError(error, 'تعذر إلغاء موعد اليوم القرآني.'),
      schemaMissing: isSchemaError(error),
    };
  }
  broadcastComplexTableEvent(complexId, 'quran_day_schedules', 'delete', { id: complexId });
  broadcastComplexTableEvent(complexId, 'quran_day_archives', 'refresh');
  return {};
}

export async function createTransportBus(input: {
  complexId: string;
  mosqueId?: string | null;
  name: string;
  driverName: string;
  driverNationalId?: string;
  driverPhone?: string;
  tripDirection?: TripDirection;
  isAccompanied?: boolean;
  boardingStage?: 'idle' | 'boarding' | 'ready';
  status: BusStatus;
  passengerIds?: string[];
}): Promise<ServiceResult<TransportBusRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  const cleanDriver = input.driverName.trim();
  const cleanNid = (input.driverNationalId || '').trim();
  const cleanPhone = normalizePhoneInput(input.driverPhone);
  if (!cleanName || !cleanDriver) {
    return { error: 'يرجى إدخال اسم الباص واسم السائق.' };
  }
  if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
    return { error: 'رقم هوية السائق يجب أن يتكون من 10 أرقام.' };
  }

  const nowIso = new Date().toISOString();
  const fullPayload = {
    complex_id: input.complexId,
    mosque_id: input.mosqueId || null,
    name: cleanName,
    driver_name: cleanDriver,
    driver_national_id: cleanNid,
    driver_phone: cleanPhone,
    trip_direction: input.tripDirection || 'go',
    is_accompanied: input.isAccompanied ?? true,
    boarding_stage: input.boardingStage || 'idle',
    driver_token: generateDriverToken(),
    status: input.status,
    passenger_ids: input.passengerIds || [],
    status_updated_at: nowIso,
    filling_started_at: input.status === 'توّه يعبّي' ? nowIso : null,
    departed_at: input.status === 'في الطريق' ? nowIso : null,
  };

  let res = await supabase
    .from('transport_buses')
    .insert(fullPayload)
    .select('*')
    .single<DbBusRow>();

  if (res.error && isSchemaError(res.error)) {
    res = await supabase
      .from('transport_buses')
      .insert({
        complex_id: input.complexId,
        mosque_id: input.mosqueId || null,
        name: cleanName,
        driver_name: cleanDriver,
        status: input.status,
        passenger_ids: input.passengerIds || [],
        status_updated_at: nowIso,
        filling_started_at: input.status === 'توّه يعبّي' ? nowIso : null,
        departed_at: input.status === 'في الطريق' ? nowIso : null,
      })
      .select('*')
      .single<DbBusRow>();
  }

  if (res.error || !res.data) {
    return {
      error: formatDbError(res.error, 'تعذر إضافة الباص.'),
      schemaMissing: isSchemaError(res.error),
    };
  }

  const mapped = mapDbBus(res.data);
  if (input.passengerIds && input.passengerIds.length > 0) {
    await assignStudentsTransport({
      studentIds: input.passengerIds,
      mode: 'bus',
      busId: mapped.id,
      busName: mapped.name,
      companionName: mapped.driverName,
      companionPhone: mapped.driverPhone,
      tripDirection: mapped.tripDirection,
    });
  }

  broadcastComplexTableEvent(mapped.complexId, 'transport_buses', 'upsert', {
    id: mapped.id,
    record: mapped,
  });

  return {
    data: mapped,
  };
}

export async function updateTransportBus(
  busId: string,
  input: {
    name?: string;
    driverName?: string;
    driverNationalId?: string;
    driverPhone?: string;
    tripDirection?: TripDirection;
    isAccompanied?: boolean;
    boardingStage?: 'idle' | 'boarding' | 'ready';
    mosqueId?: string | null;
    status?: BusStatus;
    passengerIds?: string[];
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const clean = input.name.trim();
    if (!clean) return { error: 'يرجى إدخال اسم الباص.' };
    patch.name = clean;
  }
  if (input.driverName !== undefined) {
    const cleanDriver = input.driverName.trim();
    if (!cleanDriver) return { error: 'يرجى إدخال اسم السائق.' };
    patch.driver_name = cleanDriver;
  }
  if (input.driverNationalId !== undefined) {
    const cleanNid = input.driverNationalId.trim();
    if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
      return { error: 'رقم هوية السائق يجب أن يتكون من 10 أرقام.' };
    }
    patch.driver_national_id = cleanNid;
  }
  if (input.driverPhone !== undefined) {
    patch.driver_phone = normalizePhoneInput(input.driverPhone);
  }
  if (input.tripDirection !== undefined) patch.trip_direction = input.tripDirection;
  if (input.isAccompanied !== undefined) patch.is_accompanied = input.isAccompanied;
  if (input.boardingStage !== undefined) patch.boarding_stage = input.boardingStage;
  if (input.mosqueId !== undefined) patch.mosque_id = input.mosqueId || null;
  if (input.status !== undefined) {
    const nowIso = new Date().toISOString();
    patch.status = input.status;
    patch.status_updated_at = nowIso;
    if (input.status === 'توّه يعبّي') {
      patch.filling_started_at = nowIso;
    } else if (input.status === 'في الطريق') {
      patch.departed_at = nowIso;
    }
  }
  if (input.passengerIds !== undefined) patch.passenger_ids = input.passengerIds;

  const { data: updated, error } = await supabase
    .from('transport_buses')
    .update(patch)
    .eq('id', busId)
    .select('*')
    .maybeSingle<DbBusRow>();
  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحديث بيانات الباص.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (updated) {
    const mapped = mapDbBus(updated);
    if (input.passengerIds && input.passengerIds.length > 0) {
      await assignStudentsTransport({
        studentIds: input.passengerIds,
        mode: 'bus',
        busId: mapped.id,
        busName: mapped.name,
        companionName: mapped.driverName,
        companionPhone: mapped.driverPhone,
        tripDirection: mapped.tripDirection,
      });
    }
    broadcastComplexTableEvent(mapped.complexId, 'transport_buses', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

export async function deleteTransportBus(busId: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data: deleted, error } = await supabase
    .from('transport_buses')
    .delete()
    .eq('id', busId)
    .select('complex_id')
    .maybeSingle<{ complex_id: string }>();
  if (error) return { error: formatDbError(error, 'تعذر حذف الباص.') };
  if (deleted?.complex_id) {
    broadcastComplexTableEvent(deleted.complex_id, 'transport_buses', 'delete', { id: busId });
  }
  return {};
}

export async function isQuranDayLiveForComplex(complexId: string): Promise<boolean> {
  if (!supabase || !complexId) return false;
  const { data: sched } = await supabase
    .from('quran_day_schedules')
    .select('starts_at, ends_at')
    .eq('complex_id', complexId)
    .maybeSingle<{ starts_at: string; ends_at: string }>();
  if (!sched) return false;
  const nowMs = Date.now();
  const startMs = new Date(sched.starts_at).getTime();
  const endMs = new Date(sched.ends_at).getTime();
  return Number.isFinite(startMs) && Number.isFinite(endMs) && nowMs >= startMs && nowMs < endMs;
}

export async function isQuranDayEndedForComplex(complexId: string): Promise<boolean> {
  if (!supabase || !complexId) return false;
  return !(await isQuranDayLiveForComplex(complexId));
}

/**
 * Outside the live Quran Day window (before start, ended, or unscheduled):
 * - Immediately stops & removes ALL operational 'pending' and 'doing' tasks (preserving completed 'done' tasks & historical failures).
 * - Cleans up active 'transferring' rows in student_transfers and resets students stuck in 'transferring'/'returning' to 'idle'.
 */
export async function finalizeEndedQuranDayTasks(
  complexId: string
): Promise<
  ServiceResult<{
    deletedPendingCount: number;
    remainingDoingCount: number;
  }>
> {
  if (!supabase || !complexId) {
    return { data: { deletedPendingCount: 0, remainingDoingCount: 0 } };
  }

  const isLive = await isQuranDayLiveForComplex(complexId);
  if (isLive) {
    return { data: { deletedPendingCount: 0, remainingDoingCount: 0 } };
  }

  const { data: activeTasks } = await supabase
    .from('supervisor_tasks')
    .select('id, status')
    .eq('complex_id', complexId)
    .in('status', ['pending', 'doing']);

  const activeRows = (activeTasks || []) as Array<{ id: string; status: TaskStatus }>;
  const activeTaskIds = activeRows.map((r) => r.id);
  let deletedCount = 0;

  if (activeTaskIds.length > 0) {
    // Detach any completed student_transfers FK reference before deleting active tasks
    await supabase
      .from('student_transfers')
      .update({ task_id: null })
      .in('task_id', activeTaskIds);

    const { data: deletedRows, error: delErr } = await supabase
      .from('supervisor_tasks')
      .delete()
      .in('id', activeTaskIds)
      .in('status', ['pending', 'doing'])
      .select('id');

    if (!delErr) {
      deletedCount = (deletedRows || []).length || activeTaskIds.length;
      for (const taskId of activeTaskIds) {
        broadcastComplexTaskEvent(complexId, 'delete', { taskId });
      }
      broadcastComplexTableEvent(complexId, 'supervisor_tasks', 'refresh');
    }
  }

  // Stop & remove any open 'transferring' transfers and reset students stuck in transit
  const { data: openTransfers } = await supabase
    .from('student_transfers')
    .select('id, student_id')
    .eq('complex_id', complexId)
    .eq('status', 'transferring');

  const openList = (openTransfers || []) as Array<{ id: string; student_id: string }>;
  if (openList.length > 0) {
    const trIds = openList.map((tr) => tr.id);
    await supabase.from('student_transfers').delete().in('id', trIds);
    for (const trId of trIds) {
      broadcastComplexTableEvent(complexId, 'student_transfers', 'delete', { id: trId });
    }
    broadcastComplexTableEvent(complexId, 'student_transfers', 'refresh');
  }

  await supabase
    .from('platform_users')
    .update({ committee_transfer_status: 'idle' })
    .eq('complex_id', complexId)
    .in('committee_transfer_status', ['transferring', 'returning']);
  broadcastComplexTableEvent(complexId, 'platform_users', 'refresh');

  return {
    data: {
      deletedPendingCount: deletedCount,
      remainingDoingCount: 0,
    },
  };
}

export async function createSupervisorTask(input: {
  complexId: string;
  title: string;
  description?: string;
  assignedToId?: string | null;
  createdById?: string | null;
  status?: TaskStatus;
  durationMinutes?: number | null;
}): Promise<ServiceResult<SupervisorTaskRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const title = input.title.trim();
  if (!title) return { error: 'يرجى كتابة عنوان المهمة.' };

  if (!(await isQuranDayLiveForComplex(input.complexId))) {
    return { error: 'خارج وقت اليوم القرآني — جميع المهام متوقفة حالياً حتى بدء اليوم القرآني.' };
  }

  const normalizedDuration =
    input.durationMinutes !== undefined &&
    input.durationMinutes !== null &&
    Number.isFinite(Number(input.durationMinutes)) &&
    Number(input.durationMinutes) > 0
      ? Math.round(Number(input.durationMinutes))
      : null;

  const status = input.status || 'pending';
  const nowIso = new Date().toISOString();
  const dueAtIso = status === 'doing' ? computeTaskDueAt(nowIso, normalizedDuration) : null;

  const fullInsert: Record<string, unknown> = {
    complex_id: input.complexId,
    title,
    description: input.description?.trim() || '',
    assigned_to_id: input.assignedToId || null,
    created_by_id: input.createdById || null,
    status,
    claimed_at: status === 'doing' ? nowIso : null,
    completed_at: status === 'done' ? nowIso : null,
  };
  if (normalizedDuration !== null) {
    fullInsert.duration_minutes = normalizedDuration;
    fullInsert.due_at = dueAtIso;
  }

  let res = await supabase
    .from('supervisor_tasks')
    .insert(fullInsert)
    .select('*')
    .single<DbTaskRow>();

  if (res.error && isSchemaError(res.error)) {
    const { duration_minutes: _d, due_at: _due, ...fallbackInsert } = fullInsert;
    res = await supabase
      .from('supervisor_tasks')
      .insert(fallbackInsert)
      .select('*')
      .single<DbTaskRow>();
  }

  if (res.error || !res.data) {
    return {
      error: formatDbError(res.error, 'تعذر إنشاء المهمة.'),
      schemaMissing: isSchemaError(res.error),
    };
  }

  if (normalizedDuration !== null) {
    await saveTaskDurationEntry(input.complexId, res.data.id, normalizedDuration);
  }

  const mapped: SupervisorTaskRecord = {
    ...mapDbTask(res.data),
    durationMinutes: normalizedDuration ?? mapDbTask(res.data).durationMinutes ?? null,
    dueAt: dueAtIso || mapDbTask(res.data).dueAt || null,
  };
  broadcastComplexTaskEvent(mapped.complexId, 'upsert', { task: mapped });
  return { data: mapped };
}

function normalizeIdleTargetName(val?: string | null): string {
  return (val || '').trim().replace(/^حلقة\s+/, '').replace(/^لجنة\s+/, '').trim();
}

export async function resolveOpenIdleTasksForTargets(
  complexId: string,
  rawTargets: Array<string | null | undefined>
): Promise<void> {
  if (!supabase || !complexId) return;
  const targets = Array.from(
    new Set(
      rawTargets
        .flatMap((t) => {
          const clean = (t || '').trim();
          const norm = normalizeIdleTargetName(clean);
          return [clean, norm, norm ? `حلقة ${norm}` : '', norm ? `لجنة ${norm}` : ''];
        })
        .filter(Boolean)
    )
  );
  if (targets.length === 0) return;

  const { data: openIdleRows } = await supabase
    .from('supervisor_tasks')
    .select('*')
    .eq('complex_id', complexId)
    .eq('task_type', 'idle_sheikh')
    .neq('status', 'done');

  const rows = (openIdleRows || []) as DbTaskRow[];
  const matchingIds = rows
    .filter((r) => {
      const th = (r.target_halqa_name || '').trim();
      const norm = normalizeIdleTargetName(th);
      return targets.includes(th) || (Boolean(norm) && targets.includes(norm));
    })
    .map((r) => r.id);

  if (matchingIds.length === 0) return;

  const nowIso = new Date().toISOString();
  const { data: updatedRows } = await supabase
    .from('supervisor_tasks')
    .update({ status: 'done', completed_at: nowIso })
    .in('id', matchingIds)
    .select('*');

  for (const row of (updatedRows || []) as DbTaskRow[]) {
    const mapped = mapDbTask(row);
    broadcastComplexTaskEvent(mapped.complexId, 'upsert', { task: mapped });
  }
}

function normalizeArabicHalqaLabel(val?: string | null): string {
  return (val || '')
    .trim()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^(?:حلقة|لجنة)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function closeOpenStudentTransfers(
  complexId: string,
  studentId: string,
  nowIso: string = new Date().toISOString()
): Promise<void> {
  if (!supabase || !complexId || !studentId) return;
  const { data: closedRows } = await supabase
    .from('student_transfers')
    .update({ status: 'completed', completed_at: nowIso })
    .eq('complex_id', complexId)
    .eq('student_id', studentId)
    .eq('status', 'transferring')
    .select('*');

  for (const tr of (closedRows || []) as DbTransferRow[]) {
    const mappedTr = mapDbTransfer(tr);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }
}

function extractSheikhHint(text?: string | null): string {
  if (!text) return '';
  const match = text.match(/(?:الشيخ|المعلم|مع)\s+([^\)\n«»—\.،]+)/);
  return match?.[1] ? normalizeArabicHalqaLabel(match[1]) : '';
}

function extractDestHalqaHint(text?: string | null): string {
  if (!text) return '';
  const match = text.match(/إلى\s+«?((?:حلقة|لجنة)\s+[^»\n\(]+)/);
  return match?.[1] ? match[1].trim() : '';
}

export async function resetStudentPaceTelemetryAndClearStumble(input: {
  complexId: string;
  studentId: string;
  stopPage?: number | null;
}): Promise<void> {
  if (!supabase || !input.complexId || !input.studentId) return;
  const nowIso = new Date().toISOString();

  // 1. Clear any teacher currently marked as actively reciting with this student
  const { data: activeTeachers } = await supabase
    .from('platform_users')
    .select('id')
    .eq('complex_id', input.complexId)
    .eq('active_reciting_student_id', input.studentId);

  if (activeTeachers && activeTeachers.length > 0) {
    const tIds = (activeTeachers as Array<{ id: string }>).map((t) => t.id);
    const { data: clearedTeachers } = await supabase
      .from('platform_users')
      .update({
        active_reciting_student_id: null,
        active_reciting_surah: null,
        active_reciting_page: null,
      })
      .in('id', tIds)
      .select('*');

    for (const tRow of (clearedTeachers || []) as DbUserRow[]) {
      const mappedT = mapDbUser(tRow);
      broadcastComplexTableEvent(mappedT.complexId, 'platform_users', 'upsert', {
        id: mappedT.id,
        record: mappedT,
      });
    }
  }

  // 2. Reset the face/page pace timer & telemetry back to 0 so the next Sheikh starts fresh
  const zeroTelemetry: StudentRecitationTelemetry = {
    furthestPage:
      typeof input.stopPage === 'number' && Number.isFinite(input.stopPage)
        ? input.stopPage
        : null,
    visitedForwardPages: [],
    totalPagesRecited: 0,
    totalDurationSeconds: 0,
    activeSessionStartedAt: null,
    activeSessionStartPage: null,
    lastSessionDurationSeconds: null,
    lastSessionPagesCount: null,
    lastSessionEndedAt: null,
    avgMinutesPerPage: null,
    sessions: [],
    updatedAt: nowIso,
  };

  await updateStudentRecitationTelemetry({
    complexId: input.complexId,
    studentId: input.studentId,
    telemetry: zeroTelemetry,
    markCleared: true,
  });

  // 3. Close any open stumble/idle tasks previously raised for this student
  const { data: openIdleStuTasks } = await supabase
    .from('supervisor_tasks')
    .update({ status: 'done', completed_at: nowIso })
    .eq('complex_id', input.complexId)
    .eq('target_student_id', input.studentId)
    .eq('task_type', 'idle_sheikh')
    .neq('status', 'done')
    .select('*');

  for (const tRow of (openIdleStuTasks || []) as DbTaskRow[]) {
    const mappedT = mapDbTask(tRow);
    broadcastComplexTaskEvent(mappedT.complexId, 'upsert', { task: mappedT });
  }
}

async function ensureStudentDeliveredToDestinationHalqa(input: {
  complexId: string;
  studentId: string;
  targetHalqaName?: string | null;
  toHalqaId?: string | null;
  targetTeacherId?: string | null;
  taskTitle?: string | null;
  taskDescription?: string | null;
  updatePermanentHalqa?: boolean;
  excludeTaskId?: string | null;
  nowIso?: string;
}): Promise<{ error?: string; schemaMissing?: boolean; user?: UserProfile }> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = input.nowIso || new Date().toISOString();

  const { data: currentStuRow, error: stuFetchErr } = await supabase
    .from('platform_users')
    .select('*')
    .eq('id', input.studentId)
    .maybeSingle<DbUserRow>();

  if (stuFetchErr || !currentStuRow) {
    return {
      error: formatDbError(stuFetchErr, 'تعذر العثور على بيانات الطالب عند تأكيد النقل.'),
      schemaMissing: isSchemaError(stuFetchErr),
    };
  }

  const rawTargetText =
    (input.targetHalqaName || '').trim() ||
    extractDestHalqaHint(input.taskDescription || input.taskTitle);
  const strippedTarget = rawTargetText.replace(/\([^)]*\)/g, '').trim();
  const cleanTargetName = strippedTarget
    .replace(/^(?:حلقة|لجنة)\s+/, '')
    .trim();
  const normTargetName = normalizeArabicHalqaLabel(cleanTargetName);
  const sheikhHintNorm =
    extractSheikhHint(input.targetHalqaName) ||
    extractSheikhHint(input.taskDescription) ||
    extractSheikhHint(input.taskTitle);

  const [{ data: complexHalaqat }, { data: complexTeachers }] = await Promise.all([
    supabase
      .from('halaqat')
      .select('id, mosque_id, name, teacher_id')
      .eq('complex_id', input.complexId),
    supabase
      .from('platform_users')
      .select('id, name, temporary_halqa_name, halqa_id')
      .eq('complex_id', input.complexId)
      .eq('role', 'teacher')
      .eq('is_active', true),
  ]);

  const halaqatList = (complexHalaqat || []) as Array<{
    id: string;
    mosque_id: string;
    name: string;
    teacher_id: string | null;
  }>;
  const teachersList = (complexTeachers || []) as Array<{
    id: string;
    name: string;
    temporary_halqa_name: string | null;
    halqa_id: string | null;
  }>;

  // Resolve target permanent halqa if specified by ID or name
  let targetHalqaRow: { id: string; mosque_id: string; name: string; teacher_id: string | null } | null = null;
  if (input.toHalqaId) {
    targetHalqaRow = halaqatList.find((h) => h.id === input.toHalqaId) || null;
    if (!targetHalqaRow) {
      const { data: hRow } = await supabase
        .from('halaqat')
        .select('id, mosque_id, name, teacher_id')
        .eq('id', input.toHalqaId)
        .maybeSingle<{ id: string; mosque_id: string; name: string; teacher_id: string | null }>();
      if (hRow) targetHalqaRow = hRow;
    }
  }
  if (!targetHalqaRow && normTargetName) {
    targetHalqaRow =
      halaqatList.find((h) => normalizeArabicHalqaLabel(h.name) === normTargetName) || null;
  }

  // Resolve destination teacher from explicit targetTeacherId, target halqa, normalized Sahaba name, or sheikh name hint
  let resolvedTeacherId: string | null =
    input.targetTeacherId || targetHalqaRow?.teacher_id || null;
  let resolvedTempHalqaName: string | null = cleanTargetName || null;

  if (!resolvedTeacherId && normTargetName) {
    const teacherByTemp =
      teachersList.find(
        (t) =>
          t.temporary_halqa_name &&
          normalizeArabicHalqaLabel(t.temporary_halqa_name) === normTargetName
      ) || null;
    if (teacherByTemp) {
      resolvedTeacherId = teacherByTemp.id;
      resolvedTempHalqaName = teacherByTemp.temporary_halqa_name || cleanTargetName;
    }
  }

  if (!resolvedTeacherId && sheikhHintNorm) {
    const teacherByName =
      teachersList.find((t) => {
        const tn = normalizeArabicHalqaLabel(t.name);
        return tn === sheikhHintNorm || tn.includes(sheikhHintNorm) || sheikhHintNorm.includes(tn);
      }) || null;
    if (teacherByName) {
      resolvedTeacherId = teacherByName.id;
      if (teacherByName.temporary_halqa_name && !cleanTargetName) {
        resolvedTempHalqaName = teacherByName.temporary_halqa_name;
      }
    }
  }

  // Fallback: inspect other students currently assigned to the destination temporary_halqa_name
  if (!resolvedTeacherId && normTargetName) {
    const { data: halqaPeers } = await supabase
      .from('platform_users')
      .select('temporary_halqa_name, temporary_teacher_id')
      .eq('complex_id', input.complexId)
      .eq('role', 'student')
      .eq('is_active', true)
      .not('temporary_teacher_id', 'is', null);

    const peerMatch = ((halqaPeers || []) as Array<{
      temporary_halqa_name: string | null;
      temporary_teacher_id: string | null;
    }>).find(
      (s) =>
        s.temporary_teacher_id &&
        s.temporary_halqa_name &&
        normalizeArabicHalqaLabel(s.temporary_halqa_name) === normTargetName
    );
    if (peerMatch?.temporary_teacher_id) {
      resolvedTeacherId = peerMatch.temporary_teacher_id;
      if (peerMatch.temporary_halqa_name && !cleanTargetName) {
        resolvedTempHalqaName = peerMatch.temporary_halqa_name;
      }
    }
  }

  const hasExplicitDestination = Boolean(
    input.targetTeacherId || input.toHalqaId || targetHalqaRow || normTargetName || sheikhHintNorm
  );

  // Only fall back to existing student halqa/teacher when NO explicit destination was given (e.g. failed return or delivery verification)
  if (!resolvedTeacherId && !hasExplicitDestination && currentStuRow.temporary_teacher_id) {
    resolvedTeacherId = currentStuRow.temporary_teacher_id;
  }

  if (!resolvedTeacherId && !hasExplicitDestination && currentStuRow.halqa_id) {
    const origHalqa = halaqatList.find((h) => h.id === currentStuRow.halqa_id);
    if (origHalqa?.teacher_id) {
      resolvedTeacherId = origHalqa.teacher_id;
    }
  }

  if (resolvedTeacherId) {
    const teacherRow =
      teachersList.find((t) => t.id === resolvedTeacherId) ||
      (
        await supabase
          .from('platform_users')
          .select('id, name, temporary_halqa_name, halqa_id')
          .eq('id', resolvedTeacherId)
          .maybeSingle<{ id: string; name: string; temporary_halqa_name: string | null; halqa_id: string | null }>()
      ).data ||
      null;

    if (teacherRow?.temporary_halqa_name) {
      if (
        !normTargetName ||
        normalizeArabicHalqaLabel(teacherRow.temporary_halqa_name) === normTargetName
      ) {
        resolvedTempHalqaName = teacherRow.temporary_halqa_name;
      }
    } else if (teacherRow && !teacherRow.temporary_halqa_name) {
      const anchorName =
        resolvedTempHalqaName ||
        targetHalqaRow?.name ||
        (!hasExplicitDestination ? currentStuRow.temporary_halqa_name : null) ||
        null;
      if (anchorName) {
        resolvedTempHalqaName = anchorName;
        const { data: updatedTeacher } = await supabase
          .from('platform_users')
          .update({ temporary_halqa_name: anchorName })
          .eq('id', teacherRow.id)
          .select('*')
          .maybeSingle<DbUserRow>();
        if (updatedTeacher) {
          const mappedT = mapDbUser(updatedTeacher);
          broadcastComplexTableEvent(mappedT.complexId, 'platform_users', 'upsert', {
            id: mappedT.id,
            record: mappedT,
          });
        }
      }
    }
  }

  if (!resolvedTempHalqaName) {
    resolvedTempHalqaName =
      cleanTargetName || targetHalqaRow?.name || currentStuRow.temporary_halqa_name || null;
  }

  const titleText = (input.taskTitle || '').trim();
  const isFailedReturn =
    titleText.includes('إرجاع') ||
    currentStuRow.committee_transfer_status === 'returning' ||
    (Array.isArray(currentStuRow.failed_parts) && currentStuRow.failed_parts.length > 0);
  const isTransferIntoHalqa =
    Boolean(input.targetTeacherId || input.toHalqaId || cleanTargetName || targetHalqaRow) ||
    currentStuRow.committee_transfer_status === 'transferring' ||
    currentStuRow.committee_transfer_status === 'arrived';

  const isPermanentHalqaTarget = Boolean(
    targetHalqaRow &&
      (input.updatePermanentHalqa ||
        !SAHABA_HALQA_NAMES.some(
          (n) => normalizeArabicHalqaLabel(n) === normalizeArabicHalqaLabel(targetHalqaRow!.name)
        ))
  );

  const shouldResetFinishedFlags =
    isFailedReturn ||
    isTransferIntoHalqa ||
    Boolean(currentStuRow.has_tested) ||
    currentStuRow.recitation_status === 'سمّع كاملاً';

  const teacherChanged = Boolean(
    resolvedTeacherId &&
      currentStuRow.temporary_teacher_id &&
      resolvedTeacherId !== currentStuRow.temporary_teacher_id
  );
  const wasInTransferOrReturning =
    currentStuRow.committee_transfer_status === 'transferring' ||
    currentStuRow.committee_transfer_status === 'returning';

  const stuPatch: Record<string, unknown> = {
    committee_transfer_status: 'idle',
    late_delivered: true,
    delivery_verified_at: nowIso,
    returned_at: null,
    trip_approved: true,
    quran_committee_id: null,
    assigned_committee: resolvedTempHalqaName ? `حلقة ${resolvedTempHalqaName}` : null,
  };

  if (currentStuRow.attendance_status === 'غائب') {
    stuPatch.attendance_status = 'حاضر';
  }
  if (resolvedTeacherId) {
    stuPatch.temporary_teacher_id = resolvedTeacherId;
  }
  if (resolvedTempHalqaName) {
    stuPatch.temporary_halqa_name = resolvedTempHalqaName;
  }
  if (isPermanentHalqaTarget && targetHalqaRow) {
    stuPatch.halqa_id = targetHalqaRow.id;
    stuPatch.mosque_id = targetHalqaRow.mosque_id;
    stuPatch.halqa_name = targetHalqaRow.name;
  }
  if (shouldResetFinishedFlags) {
    stuPatch.has_tested = false;
    if (
      isFailedReturn ||
      teacherChanged ||
      wasInTransferOrReturning ||
      currentStuRow.recitation_status === 'سمّع كاملاً' ||
      currentStuRow.committee_transfer_status === 'arrived'
    ) {
      stuPatch.recitation_status = 'لم يبدأ';
    }
  }

  let stuRes = await supabase
    .from('platform_users')
    .update(stuPatch)
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (stuRes.error && isSchemaError(stuRes.error)) {
    const fallbackPatch: Record<string, unknown> = {
      late_delivered: true,
      delivery_verified_at: nowIso,
      returned_at: null,
      trip_approved: true,
      quran_committee_id: null,
      assigned_committee: resolvedTempHalqaName ? `حلقة ${resolvedTempHalqaName}` : null,
    };
    if (currentStuRow.attendance_status === 'غائب') {
      fallbackPatch.attendance_status = 'حاضر';
    }
    if (resolvedTeacherId) fallbackPatch.temporary_teacher_id = resolvedTeacherId;
    if (resolvedTempHalqaName) fallbackPatch.temporary_halqa_name = resolvedTempHalqaName;
    if (isPermanentHalqaTarget && targetHalqaRow) {
      fallbackPatch.halqa_id = targetHalqaRow.id;
      fallbackPatch.mosque_id = targetHalqaRow.mosque_id;
      fallbackPatch.halqa_name = targetHalqaRow.name;
    }
    if (shouldResetFinishedFlags) {
      fallbackPatch.has_tested = false;
      if (
        isFailedReturn ||
        teacherChanged ||
        wasInTransferOrReturning ||
        currentStuRow.recitation_status === 'سمّع كاملاً'
      ) {
        fallbackPatch.recitation_status = 'لم يبدأ';
      }
    }
    stuRes = await supabase
      .from('platform_users')
      .update(fallbackPatch)
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
  }

  if (stuRes.error || !stuRes.data) {
    return {
      error: formatDbError(stuRes.error, 'تعذر تحديث بيانات الطالب عند النقل.'),
      schemaMissing: isSchemaError(stuRes.error),
    };
  }

  const mappedUser = mapDbUser(stuRes.data);
  broadcastComplexTableEvent(mappedUser.complexId, 'platform_users', 'upsert', {
    id: mappedUser.id,
    record: mappedUser,
  });

  if (teacherChanged || isFailedReturn || wasInTransferOrReturning) {
    await resetStudentPaceTelemetryAndClearStumble({
      complexId: input.complexId,
      studentId: input.studentId,
      stopPage: currentStuRow.recitation_stop_page ?? null,
    });
  }

  // Ensure any remaining active student_transfers for this student are marked completed
  const { data: openTransfers } = await supabase
    .from('student_transfers')
    .update({ status: 'completed', completed_at: nowIso })
    .eq('student_id', input.studentId)
    .eq('status', 'transferring')
    .select('*');

  for (const tr of (openTransfers || []) as DbTransferRow[]) {
    const mappedTr = mapDbTransfer(tr);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }

  // Ensure any remaining open transfer/delivery tasks for this student are marked done
  const { data: openTasks } = await supabase
    .from('supervisor_tasks')
    .select('id')
    .eq('complex_id', input.complexId)
    .eq('target_student_id', input.studentId)
    .neq('status', 'done')
    .in('task_type', ['committee_transfer', 'late_student', 'early_return_replace', 'general']);

  const closeIds = ((openTasks || []) as Array<{ id: string }>)
    .map((t) => t.id)
    .filter((id) => id !== input.excludeTaskId);

  if (closeIds.length > 0) {
    const { data: closedTasks } = await supabase
      .from('supervisor_tasks')
      .update({ status: 'done', completed_at: nowIso })
      .in('id', closeIds)
      .select('*');
    for (const tRow of (closedTasks || []) as DbTaskRow[]) {
      const mappedT = mapDbTask(tRow);
      broadcastComplexTaskEvent(mappedT.complexId, 'upsert', { task: mappedT });
    }
  }

  return { user: mappedUser };
}

export async function updateSupervisorTask(
  taskId: string,
  input: {
    status?: TaskStatus;
    assignedToId?: string | null;
    title?: string;
    description?: string;
  }
): Promise<
  ServiceResult<SupervisorTaskRecord> & {
    failedTimeout?: boolean;
    failedPreviously?: boolean;
    failureReason?: string;
    failureRecord?: TaskFailureRecord;
    updatedStudent?: UserProfile;
  }
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { data: existingTask, error: fetchTaskErr } = await supabase
    .from('supervisor_tasks')
    .select('*')
    .eq('id', taskId)
    .maybeSingle<DbTaskRow>();

  if (fetchTaskErr || !existingTask) {
    return {
      error: formatDbError(fetchTaskErr, 'تعذر العثور على المهمة.'),
      schemaMissing: isSchemaError(fetchTaskErr),
    };
  }

  // Enforce strict 4-minute limit on student transfer tasks even when the admin presses "تم"
  if (
    input.status === 'done' &&
    existingTask.status === 'doing' &&
    existingTask.claimed_at &&
    existingTask.assigned_to_id &&
    isStudentTransferTask({
      taskType: existingTask.task_type,
      targetStudentId: existingTask.target_student_id,
      title: existingTask.title,
    })
  ) {
    const claimedMs = new Date(existingTask.claimed_at).getTime();
    if (Number.isFinite(claimedMs) && Date.now() - claimedMs > STUDENT_TRANSFER_TIMEOUT_MS) {
      const failRes = await failTimedOutTransferTask({
        taskId,
        complexId: existingTask.complex_id,
        adminId: existingTask.assigned_to_id,
        claimedAt: existingTask.claimed_at,
        forceImmediate: true,
      });
      return {
        data: failRes.data,
        failedTimeout: true,
        failureRecord: failRes.failureRecord,
        failureReason: STUDENT_TRANSFER_TIMEOUT_REASON,
        error: `فشلت المهمة لأنه ${STUDENT_TRANSFER_TIMEOUT_REASON} — أُعيدت المهمة للإداريين ومُنع من استلامها مجدداً.`,
      };
    }
  }

  // Block claiming/starting tasks outside live Quran Day
  if (input.status === 'doing' && !(await isQuranDayLiveForComplex(existingTask.complex_id))) {
    await finalizeEndedQuranDayTasks(existingTask.complex_id);
    return {
      error: 'خارج وقت اليوم القرآني — تم إيقاف المهام الحالية حتى بدء اليوم القرآني.',
    };
  }

  // Enforce strict ban if supervisor tries to directly assign/claim a re-queued task back to an admin who already failed it
  if (input.status === 'doing' && input.assignedToId) {
    const existingFailures = await fetchComplexTaskFailuresOnly(existingTask.complex_id);
    const priorFailure = getAdminPriorTaskFailure(
      mapDbTask(existingTask),
      input.assignedToId,
      existingFailures
    );
    if (priorFailure) {
      return {
        failedPreviously: true,
        failureReason: priorFailure.reason,
        error: `ممنوع إسناد أو استلام هذه المهمة لهذا الإداري لأنه فشل فيها سابقاً — السبب: ${priorFailure.reason}`,
      };
    }
  }

  const resolvedDurationsMap = await fetchComplexTaskDurationsOnly(existingTask.complex_id);
  const existingDuration =
    typeof existingTask.duration_minutes === 'number' && existingTask.duration_minutes > 0
      ? Math.round(existingTask.duration_minutes)
      : resolvedDurationsMap[taskId] ?? null;

  const patch: Record<string, unknown> = {};
  const nowIso = new Date().toISOString();
  if (input.title !== undefined) {
    const clean = input.title.trim();
    if (!clean) return { error: 'يرجى كتابة عنوان المهمة.' };
    patch.title = clean;
  }
  if (input.description !== undefined) patch.description = input.description.trim();
  if (input.assignedToId !== undefined) patch.assigned_to_id = input.assignedToId || null;
  if (input.status !== undefined) {
    patch.status = input.status;
    if (input.status === 'doing') {
      patch.claimed_at = nowIso;
    } else if (input.status === 'pending') {
      patch.claimed_at = null;
    } else if (input.status === 'done') {
      patch.completed_at = nowIso;
    }
  }

  let updatedStudentForReturn: UserProfile | undefined;

  // Execute student delivery / arrival BEFORE closing the task so UI & DB never end up with a 'done' task whose student wasn't moved!
  if (input.status === 'done') {
    const isTransferOrDeliveryTask = isStudentTransferTask({
      taskType: existingTask.task_type,
      targetStudentId: existingTask.target_student_id,
      title: existingTask.title,
    });

    const { data: linkedByTask } = await supabase
      .from('student_transfers')
      .select('*')
      .eq('task_id', taskId)
      .order('requested_at', { ascending: false });

    let linkedTransfers = (linkedByTask || []) as DbTransferRow[];
    if (
      linkedTransfers.length === 0 &&
      isTransferOrDeliveryTask &&
      existingTask.target_student_id
    ) {
      const { data: linkedByStu } = await supabase
        .from('student_transfers')
        .select('*')
        .eq('student_id', existingTask.target_student_id)
        .eq('status', 'transferring')
        .order('requested_at', { ascending: false });
      linkedTransfers = (linkedByStu || []) as DbTransferRow[];
    }

    const primaryTransfer = linkedTransfers[0];
    const targetStudentId =
      existingTask.target_student_id || primaryTransfer?.student_id || null;

    if (targetStudentId && (isTransferOrDeliveryTask || linkedTransfers.length > 0)) {
      const { data: currentStuRow } = await supabase
        .from('platform_users')
        .select('*')
        .eq('id', targetStudentId)
        .maybeSingle<DbUserRow>();

      const destText = (existingTask.target_halqa_name || '').trim();
      const titleText = (existingTask.title || '').trim();
      const normCommLabel = (val?: string | null) =>
        (val || '')
          .trim()
          .replace(/^لجنة\s+/u, '')
          .replace(/^لجنه\s+/u, '')
          .replace(/[أإآ]/g, 'ا')
          .replace(/ى/g, 'ي')
          .replace(/ة/g, 'ه')
          .replace(/\s+/g, ' ')
          .trim();

      let matchedDestCommittee: { id: string; name: string } | null = null;
      if (destText && !destText.startsWith('حلقة ') && !primaryTransfer?.to_halqa_id) {
        const { data: complexComms } = await supabase
          .from('quran_committees')
          .select('id, name')
          .eq('complex_id', existingTask.complex_id);
        const targetNorm = normCommLabel(destText);
        const foundComm = ((complexComms || []) as Array<{ id: string; name: string }>).find(
          (c) =>
            normCommLabel(c.name) === targetNorm ||
            (currentStuRow?.quran_committee_id &&
              c.id === currentStuRow.quran_committee_id &&
              (destText.startsWith('لجنة') || titleText.includes('لجنة')))
        );
        if (foundComm) {
          matchedDestCommittee = foundComm;
        }
      }

      const isExplicitCommitteeTransfer =
        Boolean(matchedDestCommittee) &&
        !primaryTransfer?.to_halqa_id &&
        !destText.startsWith('حلقة ') &&
        !titleText.includes('إرجاع') &&
        !titleText.includes('نقل طالب متعثر');

      const isReturnToHalqa =
        !isExplicitCommitteeTransfer &&
        (titleText.includes('إرجاع') ||
          titleText.includes('بين الحلقات') ||
          titleText.includes('المعلم المتأخر') ||
          titleText.includes('معلم بديل') ||
          titleText.includes('لتعويض حلقة') ||
          titleText.includes('لتعويض') ||
          titleText.includes('نقل الطالب:') ||
          titleText.includes('نقل طالب متعثر') ||
          destText.startsWith('حلقة ') ||
          Boolean(primaryTransfer?.to_halqa_id) ||
          currentStuRow?.committee_transfer_status === 'returning');

      const isCommitteeDest =
        isExplicitCommitteeTransfer ||
        (!isReturnToHalqa &&
          !primaryTransfer?.to_halqa_id &&
          !destText.startsWith('حلقة ') &&
          (destText.startsWith('لجنة') ||
            titleText.includes('لجنة') ||
            titleText.includes('للاختبار')));

      if (isCommitteeDest) {
        const stuPatch: Record<string, unknown> = {
          committee_transfer_status: 'arrived',
          late_delivered: true,
          delivery_verified_at: nowIso,
        };
        if (matchedDestCommittee) {
          stuPatch.quran_committee_id = matchedDestCommittee.id;
          stuPatch.assigned_committee = matchedDestCommittee.name;
        }

        let stuRes = await supabase
          .from('platform_users')
          .update(stuPatch)
          .eq('id', targetStudentId)
          .select('*')
          .maybeSingle<DbUserRow>();

        if (stuRes.error && isSchemaError(stuRes.error)) {
          const fallbackStuPatch: Record<string, unknown> = {
            late_delivered: true,
            delivery_verified_at: nowIso,
          };
          if (matchedDestCommittee) {
            fallbackStuPatch.quran_committee_id = matchedDestCommittee.id;
            fallbackStuPatch.assigned_committee = matchedDestCommittee.name;
          }
          if (!currentStuRow?.recitation_status || currentStuRow.recitation_status === 'لم يبدأ') {
            fallbackStuPatch.recitation_status = 'سمّع كاملاً';
          }
          stuRes = await supabase
            .from('platform_users')
            .update(fallbackStuPatch)
            .eq('id', targetStudentId)
            .select('*')
            .maybeSingle<DbUserRow>();
        }

        if (stuRes.error || !stuRes.data) {
          return {
            error: formatDbError(stuRes.error, 'تعذر تأكيد وصول الطالب للجنة الاختبار.'),
            schemaMissing: isSchemaError(stuRes.error),
          };
        }

        const mappedStu = mapDbUser(stuRes.data);
        updatedStudentForReturn = mappedStu;
        broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
          id: mappedStu.id,
          record: mappedStu,
        });

        const resolvedCommitteeId = matchedDestCommittee?.id || mappedStu.quranCommitteeId;
        if (resolvedCommitteeId) {
          await touchCommitteeLastActivity(resolvedCommitteeId, nowIso);
        }
      } else {
        // Notice: sendStudentToCommitteeExam stores source teacher_id on student_transfers;
        // only trust primaryTransfer.teacher_id when linked directly to this task (and not returning from a committee).
        const safeTargetTeacherId =
          primaryTransfer?.teacher_id &&
          primaryTransfer.task_id === taskId &&
          !(titleText.includes('إرجاع') && currentStuRow?.committee_transfer_status === 'arrived')
            ? primaryTransfer.teacher_id
            : null;

        const deliveryRes = await ensureStudentDeliveredToDestinationHalqa({
          complexId: existingTask.complex_id,
          studentId: targetStudentId,
          targetHalqaName: existingTask.target_halqa_name || null,
          toHalqaId: primaryTransfer?.to_halqa_id || null,
          targetTeacherId: safeTargetTeacherId,
          taskTitle: existingTask.title,
          taskDescription: existingTask.description,
          updatePermanentHalqa: Boolean(primaryTransfer?.to_halqa_id),
          excludeTaskId: taskId,
          nowIso,
        });

        if (deliveryRes.error) {
          return {
            error: deliveryRes.error,
            schemaMissing: deliveryRes.schemaMissing,
          };
        }
        if (deliveryRes.user) {
          updatedStudentForReturn = deliveryRes.user;
        }
      }

      const activeTransferIds = linkedTransfers
        .filter((tr) => tr.status === 'transferring')
        .map((tr) => tr.id);

      if (activeTransferIds.length > 0) {
        const { data: completedRows } = await supabase
          .from('student_transfers')
          .update({ status: 'completed', completed_at: nowIso })
          .in('id', activeTransferIds)
          .select('*');

        for (const tr of (completedRows || []) as DbTransferRow[]) {
          const mappedTr = mapDbTransfer(tr);
          broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
            id: mappedTr.id,
            record: mappedTr,
          });
        }
      }

      // Safety cleanup: close any remaining open 'transferring' rows for this student in this complex
      await closeOpenStudentTransfers(existingTask.complex_id, targetStudentId, nowIso);
    }
  }

  const { data, error } = await supabase
    .from('supervisor_tasks')
    .update(patch)
    .eq('id', taskId)
    .select('*')
    .single<DbTaskRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر تحديث المهمة.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mappedBase = mapDbTask(data);
  const durations = await fetchComplexTaskDurationsOnly(mappedBase.complexId);
  const resolvedDuration = mappedBase.durationMinutes ?? durations[mappedBase.id] ?? null;
  const mapped: SupervisorTaskRecord = {
    ...mappedBase,
    durationMinutes: resolvedDuration,
    dueAt: mappedBase.dueAt || computeTaskDueAt(mappedBase.claimedAt, resolvedDuration),
  };
  broadcastComplexTaskEvent(mapped.complexId, 'upsert', { task: mapped });

  if (input.status === 'done' && (await isQuranDayEndedForComplex(mapped.complexId))) {
    await finalizeEndedQuranDayTasks(mapped.complexId);
  }

  return { data: mapped, updatedStudent: updatedStudentForReturn };
}

export async function deleteSupervisorTask(taskId: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data, error } = await supabase
    .from('supervisor_tasks')
    .delete()
    .eq('id', taskId)
    .select('complex_id')
    .maybeSingle<{ complex_id: string }>();
  if (error) {
    return {
      error: formatDbError(error, 'تعذر حذف المهمة.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (data?.complex_id) {
    broadcastComplexTaskEvent(data.complex_id, 'delete', { taskId });
  }
  return {};
}

export async function createAdminIncident(input: {
  complexId: string;
  type: IncidentType;
  severityLabel?: string;
  title: string;
  subLabel?: string;
  description?: string;
  contactName?: string;
  contactPhone?: string;
}): Promise<ServiceResult<AdminIncidentRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const title = input.title.trim();
  if (!title) return { error: 'يرجى إدخال عنوان التعثر.' };

  const { data, error } = await supabase
    .from('admin_incidents')
    .insert({
      complex_id: input.complexId,
      type: input.type,
      severity_label: input.severityLabel?.trim() || 'تنبيه ميداني',
      title,
      sub_label: input.subLabel?.trim() || '',
      description: input.description?.trim() || '',
      contact_name: input.contactName?.trim() || '',
      contact_phone: normalizePhoneInput(input.contactPhone),
      solved: false,
    })
    .select('*')
    .single<DbIncidentRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر تسجيل التعثر.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mapped = mapDbIncident(data);
  broadcastComplexTableEvent(mapped.complexId, 'admin_incidents', 'upsert', {
    id: mapped.id,
    record: mapped,
  });
  return { data: mapped };
}

export async function resolveAdminIncident(input: {
  incidentId?: string;
  complexId: string;
  type: IncidentType;
  severityLabel: string;
  title: string;
  subLabel: string;
  description: string;
  contactName: string;
  contactPhone: string;
  sourceKey?: string | null;
  assignedAdminId?: string | null;
  resolutionNote?: string;
}): Promise<ServiceResult<AdminIncidentRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const nowIso = new Date().toISOString();
  const safeTitle = (input.title || '').trim() || 'تعثر ميداني';
  const safeResolutionNote = input.resolutionNote?.trim() || 'تمت المعالجة';
  const safeAssignedAdminId = input.assignedAdminId || null;
  const safeContactPhone = normalizePhoneInput(input.contactPhone);

  if (input.incidentId && !input.incidentId.startsWith('auto:')) {
    const { data, error } = await supabase
      .from('admin_incidents')
      .update({
        solved: true,
        assigned_admin_id: safeAssignedAdminId,
        resolution_note: safeResolutionNote,
        solved_at: nowIso,
      })
      .eq('id', input.incidentId)
      .select('*')
      .single<DbIncidentRow>();

    if (error || !data) {
      return {
        error: formatDbError(error, 'تعذر إغلاق التعثر.'),
        schemaMissing: isSchemaError(error),
      };
    }
    const mapped = mapDbIncident(data);
    broadcastComplexTableEvent(mapped.complexId, 'admin_incidents', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    return { data: mapped };
  }

  if (input.sourceKey) {
    // Note: idx_admin_incidents_complex_source_key is a partial unique index (WHERE source_key IS NOT NULL),
    // so PostgREST .upsert({ onConflict: 'complex_id,source_key' }) triggers Postgres error 42P10.
    // Query then update/insert avoids partial-index ON CONFLICT failures cleanly.
    const { data: existingRow, error: lookupError } = await supabase
      .from('admin_incidents')
      .select('id')
      .eq('complex_id', input.complexId)
      .eq('source_key', input.sourceKey)
      .maybeSingle<{ id: string }>();

    if (lookupError) {
      return {
        error: formatDbError(lookupError, 'تعذر التحقق من سجل التعثر.'),
        schemaMissing: isSchemaError(lookupError),
      };
    }

    if (existingRow?.id) {
      const { data, error } = await supabase
        .from('admin_incidents')
        .update({
          type: input.type || 'field_issues',
          severity_label: input.severityLabel || 'متابعة',
          title: safeTitle,
          sub_label: input.subLabel || '',
          description: input.description || '',
          contact_name: input.contactName || '',
          contact_phone: safeContactPhone,
          solved: true,
          assigned_admin_id: safeAssignedAdminId,
          resolution_note: safeResolutionNote,
          solved_at: nowIso,
        })
        .eq('id', existingRow.id)
        .select('*')
        .single<DbIncidentRow>();

      if (error || !data) {
        return {
          error: formatDbError(error, 'تعذر تحديث حل التعثر.'),
          schemaMissing: isSchemaError(error),
        };
      }
      const mapped = mapDbIncident(data);
      broadcastComplexTableEvent(mapped.complexId, 'admin_incidents', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
      return { data: mapped };
    }

    const insertPayload = {
      complex_id: input.complexId,
      type: input.type || 'field_issues',
      severity_label: input.severityLabel || 'متابعة',
      title: safeTitle,
      sub_label: input.subLabel || '',
      description: input.description || '',
      contact_name: input.contactName || '',
      contact_phone: safeContactPhone,
      source_key: input.sourceKey,
      solved: true,
      assigned_admin_id: safeAssignedAdminId,
      resolution_note: safeResolutionNote,
      solved_at: nowIso,
    };

    const insertRes = await supabase
      .from('admin_incidents')
      .insert(insertPayload)
      .select('*')
      .single<DbIncidentRow>();

    if (insertRes.error?.code === '23505') {
      const { data: retryData, error: retryErr } = await supabase
        .from('admin_incidents')
        .update({
          solved: true,
          assigned_admin_id: safeAssignedAdminId,
          resolution_note: safeResolutionNote,
          solved_at: nowIso,
        })
        .eq('complex_id', input.complexId)
        .eq('source_key', input.sourceKey)
        .select('*')
        .single<DbIncidentRow>();

      if (retryErr || !retryData) {
        return {
          error: formatDbError(retryErr, 'تعذر حفظ حل التعثر.'),
          schemaMissing: isSchemaError(retryErr),
        };
      }
      const mapped = mapDbIncident(retryData);
      broadcastComplexTableEvent(mapped.complexId, 'admin_incidents', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
      return { data: mapped };
    }

    if (insertRes.error || !insertRes.data) {
      return {
        error: formatDbError(insertRes.error, 'تعذر حفظ حل التعثر.'),
        schemaMissing: isSchemaError(insertRes.error),
      };
    }

    const mapped = mapDbIncident(insertRes.data);
    broadcastComplexTableEvent(mapped.complexId, 'admin_incidents', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    return { data: mapped };
  }

  const { data, error } = await supabase
    .from('admin_incidents')
    .insert({
      complex_id: input.complexId,
      type: input.type || 'field_issues',
      severity_label: input.severityLabel || 'متابعة',
      title: safeTitle,
      sub_label: input.subLabel || '',
      description: input.description || '',
      contact_name: input.contactName || '',
      contact_phone: safeContactPhone,
      solved: true,
      assigned_admin_id: safeAssignedAdminId,
      resolution_note: safeResolutionNote,
      solved_at: nowIso,
    })
    .select('*')
    .single<DbIncidentRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر حفظ حل التعثر.'),
      schemaMissing: isSchemaError(error),
    };
  }
  const mapped = mapDbIncident(data);
  broadcastComplexTableEvent(mapped.complexId, 'admin_incidents', 'upsert', {
    id: mapped.id,
    record: mapped,
  });
  return { data: mapped };
}

export interface LateTeacherArrivalResult {
  teacherId: string;
  teacherName: string;
  sahabaName: string;
  movedCount: number;
  totalJuz: number;
  studentNames: string[];
  error?: string;
}

export interface LateCoordArrivalResult {
  coordinatorId: string;
  coordinatorName: string;
  committeeName: string;
  mode: 'paired' | 'solo';
  movedStudents: number;
  studentNames: string[];
  error?: string;
}

export interface LateStudentArrivalResult {
  studentId: string;
  studentName: string;
  sahabaName: string;
  teacherId: string;
  teacherName: string;
  mosqueId?: string;
  halqaName?: string;
  autoTaskCreated: boolean;
}

export interface LateArrivalBatchSummary {
  teachers: LateTeacherArrivalResult[];
  coordinators: LateCoordArrivalResult[];
  students: LateStudentArrivalResult[];
}

export async function dispatchLateStudentTaskToAdmins(input: {
  complexId: string;
  studentId: string;
  studentName: string;
  studentHalqaId?: string | null;
  sahabaName: string;
  teacherId: string;
  teacherName: string;
  createdById?: string | null;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();

  let upd = await supabase
    .from('platform_users')
    .update({
      committee_transfer_status: 'transferring',
      late_delivered: false,
      delivery_verified_at: nowIso,
    })
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (upd.error && isSchemaError(upd.error)) {
    upd = await supabase
      .from('platform_users')
      .update({
        late_delivered: false,
        delivery_verified_at: nowIso,
      })
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
  }

  if (upd.data) {
    const mapped = mapDbUser(upd.data);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }

  const targetHalqaLabel = `حلقة ${input.sahabaName}`;
  const { data: taskRow } = await supabase
    .from('supervisor_tasks')
    .insert({
      complex_id: input.complexId,
      title: `نقل طالب متأخر: ${input.studentName}`,
      description: `حضر الطالب المتأخر «${input.studentName}» وتم إسناده إلى ${targetHalqaLabel} (الشيخ ${input.teacherName}) — يرجى اصطحابه للحلقة.`,
      task_type: 'late_student',
      target_halqa_name: targetHalqaLabel,
      target_student_id: input.studentId,
      status: 'pending',
      created_by_id: input.createdById || null,
    })
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (taskRow) {
    const mappedTask = mapDbTask(taskRow);
    broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
  }

  await closeOpenStudentTransfers(input.complexId, input.studentId, nowIso);

  const { data: trRow } = await supabase
    .from('student_transfers')
    .insert({
      complex_id: input.complexId,
      student_id: input.studentId,
      from_halqa_id: input.studentHalqaId || null,
      to_halqa_id: null,
      teacher_id: input.teacherId,
      task_id: taskRow?.id || null,
      status: 'transferring',
      requested_at: nowIso,
    })
    .select('*')
    .maybeSingle<DbTransferRow>();

  if (trRow) {
    const mappedTr = mapDbTransfer(trRow);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }

  return {};
}

export async function batchUpdateAttendance(
  updates: Array<{ userId: string; attendanceStatus: AttendanceStatus }>,
  options?: {
    complexId?: string;
    markerRole?: UserRole;
    markerUserId?: string;
  }
): Promise<ServiceResult<LateArrivalBatchSummary>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const emptySummary: LateArrivalBatchSummary = {
    teachers: [],
    coordinators: [],
    students: [],
  };
  if (updates.length === 0) return { data: emptySummary };

  const targetIds = updates.map((u) => u.userId);
  const { data: beforeRows } = await supabase
    .from('platform_users')
    .select('*')
    .in('id', targetIds);
  const beforeMap = new Map<string, UserProfile>();
  for (const r of (beforeRows || []) as DbUserRow[]) {
    beforeMap.set(r.id, mapDbUser(r));
  }

  const groups: Record<AttendanceStatus, string[]> = {
    'حاضر': [],
    'متأخر': [],
    'غائب': [],
  };

  for (const item of updates) {
    groups[item.attendanceStatus].push(item.userId);
  }

  const affectedComplexIds = new Set<string>();
  if (options?.complexId) affectedComplexIds.add(options.complexId);

  for (const status of ['حاضر', 'متأخر', 'غائب'] as AttendanceStatus[]) {
    const ids = groups[status];
    if (ids.length === 0) continue;
    const { data: updatedRows, error } = await supabase
      .from('platform_users')
      .update({ attendance_status: status })
      .in('id', ids)
      .select('complex_id');
    if (error) {
      return {
        error: formatDbError(error, 'تعذر حفظ حالات الحضور والغياب.'),
        schemaMissing: isSchemaError(error),
      };
    }
    for (const row of (updatedRows || []) as Array<{ complex_id: string | null }>) {
      if (row.complex_id) affectedComplexIds.add(row.complex_id);
    }
  }

  // Detect live-day late arrivals (marked 'حاضر' or 'متأخر')
  const arrivedItems = updates.filter(
    (item) => item.attendanceStatus === 'حاضر' || item.attendanceStatus === 'متأخر'
  );

  if (arrivedItems.length > 0 && affectedComplexIds.size > 0) {
    for (const cid of Array.from(affectedComplexIds)) {
      const [{ data: schedRow }, { data: complexUserRows }, { data: commRows }, { data: mosqueRows }] =
        await Promise.all([
          supabase
            .from('quran_day_schedules')
            .select('*')
            .eq('complex_id', cid)
            .maybeSingle<DbScheduleRow>(),
          supabase
            .from('platform_users')
            .select('*')
            .eq('complex_id', cid),
          supabase
            .from('quran_committees')
            .select('*')
            .eq('complex_id', cid),
          supabase
            .from('mosques')
            .select('*')
            .eq('complex_id', cid),
        ]);

      const nowMs = Date.now();
      const isLiveSchedule =
        Boolean(schedRow) &&
        nowMs >= new Date(schedRow!.starts_at).getTime() &&
        nowMs <= new Date(schedRow!.ends_at).getTime();

      if (!isLiveSchedule) continue;

      let workingUsers = ((complexUserRows || []) as DbUserRow[]).map(mapDbUser);
      let workingCommittees = ((commRows || []) as DbCommitteeRow[]).map(mapDbCommittee);
      const mosques = ((mosqueRows || []) as DbMosqueRow[]).map(mapDbMosque);

      const distributionStarted =
        workingUsers.some(
          (u) => u.role === 'student' && !u.returnedAt && Boolean(u.temporaryTeacherId)
        ) ||
        workingUsers.some(
          (u) => u.role === 'teacher' && Boolean(u.temporaryHalqaName)
        ) ||
        workingCommittees.length > 0;

      if (!distributionStarted) continue;

      // 1. Arrived Teachers (marked حاضر or متأخر and not yet assigned active students)
      for (const item of arrivedItems) {
        const beforeUser = beforeMap.get(item.userId);
        const liveTeacher = workingUsers.find((u) => u.id === item.userId);
        if (!liveTeacher || liveTeacher.complexId !== cid || liveTeacher.role !== 'teacher') {
          continue;
        }
        const wasAbsent = !beforeUser || beforeUser.attendanceStatus === 'غائب';
        const alreadyHasStudents = workingUsers.some(
          (s) => s.role === 'student' && s.temporaryTeacherId === liveTeacher.id && !s.returnedAt
        );
        if (!alreadyHasStudents && (wasAbsent || !liveTeacher.temporaryHalqaName)) {
          const workingStudents = workingUsers.filter(
            (u) => u.role === 'student' && u.tripApproved !== false && !u.returnedAt
          );
          const workingTeachers = workingUsers.filter((u) => u.role === 'teacher');
          const res = await assignStudentsToNewlyArrivedTeacher({
            complexId: cid,
            arrivingTeacher: { ...liveTeacher, attendanceStatus: item.attendanceStatus },
            allStudents: workingStudents,
            allTeachers: workingTeachers,
            createdById: options?.markerUserId || null,
          });
          if (res.data) {
            emptySummary.teachers.push({
              teacherId: liveTeacher.id,
              teacherName: liveTeacher.name,
              sahabaName: res.data.sahabaName,
              movedCount: res.data.movedCount,
              totalJuz: res.data.totalJuz,
              studentNames: res.data.studentNames,
            });
            const { data: refreshed } = await supabase
              .from('platform_users')
              .select('*')
              .eq('complex_id', cid);
            if (refreshed) {
              workingUsers = (refreshed as DbUserRow[]).map(mapDbUser);
            }
          } else if (res.error) {
            emptySummary.teachers.push({
              teacherId: liveTeacher.id,
              teacherName: liveTeacher.name,
              sahabaName: liveTeacher.temporaryHalqaName || '—',
              movedCount: 0,
              totalJuz: 0,
              studentNames: [],
              error: res.error,
            });
          }
        }
      }

      // 2. Arrived Educational Coordinators (marked حاضر or متأخر and not in an active committee)
      for (const item of arrivedItems) {
        const beforeUser = beforeMap.get(item.userId);
        const liveCoord = workingUsers.find((u) => u.id === item.userId);
        if (
          !liveCoord ||
          liveCoord.complexId !== cid ||
          (liveCoord.role !== 'edu_coordinator' && liveCoord.role !== 'coordinator')
        ) {
          continue;
        }
        const wasAbsent = !beforeUser || beforeUser.attendanceStatus === 'غائب';
        const alreadyInActiveCommittee = workingCommittees.some(
          (c) =>
            c.supervisorDecision !== 'closed' &&
            ((c.memberIds || []).includes(liveCoord.id) || c.id === liveCoord.quranCommitteeId)
        );
        if (!alreadyInActiveCommittee && (wasAbsent || !liveCoord.quranCommitteeId)) {
          const res = await assignNewlyArrivedCoordinatorToCommittee({
            complexId: cid,
            arrivingCoordinator: { ...liveCoord, attendanceStatus: item.attendanceStatus },
            allUsers: workingUsers,
            existingCommittees: workingCommittees,
            mosques,
            createdById: options?.markerUserId || null,
          });
          if (res.data) {
            emptySummary.coordinators.push({
              coordinatorId: liveCoord.id,
              coordinatorName: liveCoord.name,
              committeeName: res.data.committeeName,
              mode: res.data.mode,
              movedStudents: res.data.movedStudents,
              studentNames: res.data.studentNames,
            });
            const [{ data: refUsers }, { data: refComms }] = await Promise.all([
              supabase.from('platform_users').select('*').eq('complex_id', cid),
              supabase.from('quran_committees').select('*').eq('complex_id', cid),
            ]);
            if (refUsers) workingUsers = (refUsers as DbUserRow[]).map(mapDbUser);
            if (refComms) workingCommittees = (refComms as DbCommitteeRow[]).map(mapDbCommittee);
          } else if (res.error) {
            emptySummary.coordinators.push({
              coordinatorId: liveCoord.id,
              coordinatorName: liveCoord.name,
              committeeName: '—',
              mode: 'solo',
              movedStudents: 0,
              studentNames: [],
              error: res.error,
            });
          }
        }
      }

      // 3. Arrived Unallocated Students (marked حاضر or متأخر without an assigned halqa yet)
      for (const item of arrivedItems) {
        const beforeUser = beforeMap.get(item.userId);
        const liveStu = workingUsers.find((u) => u.id === item.userId);
        if (
          !liveStu ||
          liveStu.complexId !== cid ||
          liveStu.role !== 'student' ||
          liveStu.tripApproved === false ||
          liveStu.returnedAt
        ) {
          continue;
        }
        const wasAbsent = !beforeUser || beforeUser.attendanceStatus === 'غائب';
        const hasNoHalqa = !liveStu.temporaryHalqaName && !liveStu.temporaryTeacherId;
        if (!hasNoHalqa && !wasAbsent) continue;
        if (!hasNoHalqa) continue;

        const workingApprovedStudents = workingUsers.filter(
          (u) => u.role === 'student' && u.tripApproved !== false && !u.returnedAt
        );
        const presentTeachers = workingUsers.filter(
          (u) =>
            u.role === 'teacher' &&
            (u.attendanceStatus === 'حاضر' || u.attendanceStatus === 'متأخر')
        );
        if (presentTeachers.length === 0) continue;

        const isAdminStaff = options?.markerRole === 'admin_staff';
        const res = await assignSingleLateStudent({
          complexId: cid,
          student: { ...liveStu, attendanceStatus: item.attendanceStatus },
          allStudents: workingApprovedStudents,
          presentTeachers,
          keepAttendanceStatus: item.attendanceStatus,
          markTransferring: false,
        });

        if (res.data) {
          emptySummary.students.push({
            studentId: liveStu.id,
            studentName: liveStu.name,
            sahabaName: res.data.sahabaName,
            teacherId: res.data.teacherId,
            teacherName: res.data.teacherName,
            mosqueId: liveStu.mosqueId,
            halqaName: liveStu.halqaName,
            autoTaskCreated: !isAdminStaff,
          });
          // Update workingUsers in-memory so the next student balances cleanly against this assignment
          workingUsers = workingUsers.map((u) =>
            u.id === liveStu.id
              ? {
                  ...u,
                  attendanceStatus: item.attendanceStatus,
                  temporaryHalqaName: res.data!.sahabaName,
                  temporaryTeacherId: res.data!.teacherId,
                  assignedCommittee: `حلقة ${res.data!.sahabaName}`,
                }
              : u
          );
        }
      }
    }
  }

  affectedComplexIds.forEach((cid) => {
    broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
  });
  return { data: emptySummary };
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

export async function syncTeacherHalaqatLinks(
  teacherId: string,
  halqaIds: string[]
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanIds = Array.from(new Set(halqaIds.filter(Boolean)));

  if (cleanIds.length > 0) {
    const { data: targets } = await supabase
      .from('halaqat')
      .select('id, name, mosque_id, teacher_id')
      .in('id', cleanIds);
    const rows = (targets || []) as Array<{
      id: string;
      name: string;
      mosque_id: string;
      teacher_id: string | null;
    }>;
    const seenMosques = new Set<string>();
    for (const r of rows) {
      if (r.teacher_id && r.teacher_id !== teacherId) {
        return { error: `الحلقة «${r.name}» مرتبطة بالفعل بمعلم آخر.` };
      }
      if (seenMosques.has(r.mosque_id)) {
        return { error: 'لا يمكن ربط المعلم بأكثر من حلقة واحدة في نفس المسجد.' };
      }
      seenMosques.add(r.mosque_id);
    }
  }

  const complexIds = new Set<string>();
  const { data: currentRows } = await supabase
    .from('halaqat')
    .select('id, complex_id')
    .eq('teacher_id', teacherId);

  for (const r of (currentRows || []) as Array<{ id: string; complex_id: string | null }>) {
    if (r.complex_id) complexIds.add(r.complex_id);
    if (!cleanIds.includes(r.id)) {
      await supabase.from('halaqat').update({ teacher_id: null }).eq('id', r.id);
    }
  }

  if (cleanIds.length > 0) {
    const { data: updatedRows, error } = await supabase
      .from('halaqat')
      .update({ teacher_id: teacherId })
      .in('id', cleanIds)
      .select('complex_id');
    if (error) {
      return { error: formatDbError(error, 'تعذر ربط المعلم بالحلقات.') };
    }
    for (const r of (updatedRows || []) as Array<{ complex_id: string | null }>) {
      if (r.complex_id) complexIds.add(r.complex_id);
    }
  }

  for (const cid of complexIds) {
    await refreshTeacherLinksAfterHalqaChange(cid, teacherId);
    broadcastComplexTableEvent(cid, 'halaqat', 'refresh');
    broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
  }

  return {};
}

export async function syncTeacherHalqaLink(
  teacherId: string,
  newHalqaId: string | null,
  scopeMosqueId?: string | null
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  if (newHalqaId) {
    const { data: existing } = await supabase
      .from('halaqat')
      .select('id, name, mosque_id, teacher_id')
      .eq('id', newHalqaId)
      .maybeSingle<{ id: string; name: string; mosque_id: string; teacher_id: string | null }>();
    if (existing?.teacher_id && existing.teacher_id !== teacherId) {
      return {
        error: `الحلقة «${existing.name}» مرتبطة بالفعل بمعلم آخر.`,
      };
    }
    if (!scopeMosqueId && existing?.mosque_id) {
      scopeMosqueId = existing.mosque_id;
    }
  }

  let clearQuery = supabase
    .from('halaqat')
    .update({ teacher_id: null })
    .eq('teacher_id', teacherId);
  if (scopeMosqueId) {
    clearQuery = clearQuery.eq('mosque_id', scopeMosqueId);
  }
  const { data: clearedRows } = await clearQuery.select('complex_id');

  const complexIds = new Set<string>();
  for (const r of (clearedRows || []) as Array<{ complex_id: string | null }>) {
    if (r.complex_id) complexIds.add(r.complex_id);
  }

  if (newHalqaId) {
    const { data: updatedHalqa, error } = await supabase
      .from('halaqat')
      .update({ teacher_id: teacherId })
      .eq('id', newHalqaId)
      .select('complex_id')
      .maybeSingle<{ complex_id: string }>();
    if (error) {
      return { error: formatDbError(error, 'تعذر ربط المعلم بالحلقة.') };
    }
    if (updatedHalqa?.complex_id) complexIds.add(updatedHalqa.complex_id);
  }

  for (const cid of complexIds) {
    await refreshTeacherLinksAfterHalqaChange(cid, teacherId);
    broadcastComplexTableEvent(cid, 'halaqat', 'refresh');
    broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
  }

  return {};
}

export async function createEvaluationCriterion(input: {
  complexId: string;
  name: string;
  mode: CriterionMode;
  maxValue: number;
}): Promise<ServiceResult<EvaluationCriterionRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى إدخال اسم المعيار.' };

  const safeMax = Math.max(1, Math.min(20, Math.round(input.maxValue || 5)));

  const { data, error } = await supabase
    .from('evaluation_criteria')
    .insert({
      complex_id: input.complexId,
      name: cleanName,
      mode: input.mode === 'stars' ? 'stars' : 'numbers',
      max_value: safeMax,
    })
    .select('*')
    .single<DbCriterionRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إضافة معيار التقييم.'),
      schemaMissing: isSchemaError(error),
    };
  }
  const mapped = mapDbCriterion(data);
  broadcastComplexTableEvent(mapped.complexId, 'evaluation_criteria', 'upsert', {
    id: mapped.id,
    record: mapped,
  });
  return { data: mapped };
}

export async function updateEvaluationCriterion(
  criterionId: string,
  input: {
    name: string;
    mode: CriterionMode;
    maxValue: number;
  }
): Promise<ServiceResult<EvaluationCriterionRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى إدخال اسم المعيار.' };

  const safeMax = Math.max(1, Math.min(20, Math.round(input.maxValue || 5)));

  const { data, error } = await supabase
    .from('evaluation_criteria')
    .update({
      name: cleanName,
      mode: input.mode === 'stars' ? 'stars' : 'numbers',
      max_value: safeMax,
    })
    .eq('id', criterionId)
    .select('*')
    .single<DbCriterionRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر تعديل معيار التقييم.'),
      schemaMissing: isSchemaError(error),
    };
  }
  const mapped = mapDbCriterion(data);
  broadcastComplexTableEvent(mapped.complexId, 'evaluation_criteria', 'upsert', {
    id: mapped.id,
    record: mapped,
  });
  return { data: mapped };
}

export async function deleteEvaluationCriterion(criterionId: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data: deleted, error } = await supabase
    .from('evaluation_criteria')
    .delete()
    .eq('id', criterionId)
    .select('complex_id')
    .maybeSingle<{ complex_id: string }>();
  if (error) {
    return {
      error: formatDbError(error, 'تعذر حذف معيار التقييم.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (deleted?.complex_id) {
    broadcastComplexTableEvent(deleted.complex_id, 'evaluation_criteria', 'delete', {
      id: criterionId,
    });
  }
  return {};
}

export async function updateStudentApprovedScore(
  studentId: string,
  score: number,
  overallNote?: string
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  if (!Number.isFinite(score) || score < 0 || score > 100) {
    return { error: 'يرجى إدخال درجة صحيحة بين 0 و 100.' };
  }

  const patch: Record<string, unknown> = {
    exam_score: Math.round(score * 10) / 10,
    has_tested: true,
  };
  if (overallNote !== undefined) {
    patch.exam_overall_note = overallNote.trim();
  }

  const { data: updated, error } = await supabase
    .from('platform_users')
    .update(patch)
    .eq('id', studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحديث درجة الطالب المعتمدة.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (updated) {
    const mapped = mapDbUser(updated);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

export async function initiateStudentHalqaTransfer(input: {
  complexId: string;
  studentId: string;
  studentName: string;
  fromHalqaId?: string | null;
  fromHalqaName?: string;
  toHalqaId?: string | null;
  toHalqaName?: string;
  toTeacherId?: string | null;
  toTemporaryHalqaName?: string | null;
  insideQuranDay?: boolean;
  teacherId?: string | null;
  adminStaffId?: string | null;
  createdById?: string | null;
}): Promise<ServiceResult<StudentTransferRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  let resolvedAdminId = input.adminStaffId || null;
  if (!resolvedAdminId) {
    const { data: admins } = await supabase
      .from('platform_users')
      .select('id')
      .eq('complex_id', input.complexId)
      .in('role', ['admin_staff', 'admin_supervisor'])
      .eq('is_active', true)
      .limit(1);
    resolvedAdminId = admins && admins[0] ? admins[0].id : null;
  }

  // Resolve destination teacher and halqa name cleanly
  let resolvedDestTeacherId = input.toTeacherId || null;
  let resolvedTempHalqaName = (input.toTemporaryHalqaName || '')
    .trim()
    .replace(/^حلقة\s+/, '')
    .trim();

  if (input.toHalqaId && (!resolvedDestTeacherId || !resolvedTempHalqaName)) {
    const { data: toHalqaRow } = await supabase
      .from('halaqat')
      .select('id, name, teacher_id')
      .eq('id', input.toHalqaId)
      .maybeSingle<{ id: string; name: string; teacher_id: string | null }>();
    if (toHalqaRow) {
      if (!resolvedDestTeacherId && toHalqaRow.teacher_id) {
        resolvedDestTeacherId = toHalqaRow.teacher_id;
      }
      if (!resolvedTempHalqaName && toHalqaRow.name && !input.toHalqaName) {
        resolvedTempHalqaName = toHalqaRow.name;
      }
    }
  }

  if (resolvedDestTeacherId && !resolvedTempHalqaName) {
    const { data: tRow } = await supabase
      .from('platform_users')
      .select('temporary_halqa_name')
      .eq('id', resolvedDestTeacherId)
      .maybeSingle<{ temporary_halqa_name: string | null }>();
    if (tRow?.temporary_halqa_name) {
      resolvedTempHalqaName = tRow.temporary_halqa_name;
    }
  }

  const targetLabel = resolvedTempHalqaName
    ? `حلقة ${resolvedTempHalqaName}`
    : input.toHalqaName || 'حلقة / لجنة أخرى';
  const sourceLabel = input.fromHalqaName || 'الحلقة الحالية';

  if (input.insideQuranDay || resolvedDestTeacherId || resolvedTempHalqaName || input.toHalqaId) {
    const stuPrePatch: Record<string, unknown> = {
      committee_transfer_status: 'transferring',
      late_delivered: false,
    };
    if (resolvedDestTeacherId) stuPrePatch.temporary_teacher_id = resolvedDestTeacherId;
    if (resolvedTempHalqaName) {
      stuPrePatch.temporary_halqa_name = resolvedTempHalqaName;
      stuPrePatch.assigned_committee = `حلقة ${resolvedTempHalqaName}`;
    } else if (targetLabel) {
      stuPrePatch.assigned_committee = targetLabel;
    }

    let stuUpd = await supabase
      .from('platform_users')
      .update(stuPrePatch)
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();

    if (stuUpd.error && isSchemaError(stuUpd.error)) {
      const fbPatch: Record<string, unknown> = { late_delivered: false };
      if (resolvedDestTeacherId) fbPatch.temporary_teacher_id = resolvedDestTeacherId;
      if (resolvedTempHalqaName) {
        fbPatch.temporary_halqa_name = resolvedTempHalqaName;
        fbPatch.assigned_committee = `حلقة ${resolvedTempHalqaName}`;
      }
      stuUpd = await supabase
        .from('platform_users')
        .update(fbPatch)
        .eq('id', input.studentId)
        .select('*')
        .maybeSingle<DbUserRow>();
    }
    if (stuUpd.data) {
      const mappedStu = mapDbUser(stuUpd.data);
      broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
        id: mappedStu.id,
        record: mappedStu,
      });
    }

    await resetStudentPaceTelemetryAndClearStumble({
      complexId: input.complexId,
      studentId: input.studentId,
      stopPage: stuUpd.data?.recitation_stop_page ?? null,
    });
  }

  let createdTaskId: string | null = null;
  const { data: taskRow } = await supabase
    .from('supervisor_tasks')
    .insert({
      complex_id: input.complexId,
      title: `نقل الطالب: ${input.studentName}`,
      description: `نقل مباشر من «${sourceLabel}» إلى «${targetLabel}» خلال اليوم القرآني.`,
      task_type: 'committee_transfer',
      target_halqa_name: targetLabel,
      target_student_id: input.studentId,
      assigned_to_id: resolvedAdminId,
      status: resolvedAdminId ? 'doing' : 'pending',
      created_by_id: input.createdById || null,
      claimed_at: resolvedAdminId ? new Date().toISOString() : null,
    })
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (taskRow) {
    createdTaskId = taskRow.id;
    const mappedTask = mapDbTask(taskRow);
    broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
  }

  const nowIso = new Date().toISOString();
  await closeOpenStudentTransfers(input.complexId, input.studentId, nowIso);

  const { data, error } = await supabase
    .from('student_transfers')
    .insert({
      complex_id: input.complexId,
      student_id: input.studentId,
      from_halqa_id: input.fromHalqaId || null,
      to_halqa_id: input.toHalqaId || null,
      teacher_id: resolvedDestTeacherId || input.teacherId || null,
      admin_staff_id: resolvedAdminId,
      task_id: createdTaskId,
      status: 'transferring',
      requested_at: nowIso,
    })
    .select('*')
    .single<DbTransferRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر بدء عملية نقل الطالب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mapped = mapDbTransfer(data);
  broadcastComplexTableEvent(mapped.complexId, 'student_transfers', 'upsert', {
    id: mapped.id,
    record: mapped,
  });

  return { data: mapped };
}

export async function completeStudentHalqaTransfer(
  transferId: string
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const nowIso = new Date().toISOString();
  const { data: tr, error: fetchErr } = await supabase
    .from('student_transfers')
    .select('*')
    .eq('id', transferId)
    .maybeSingle<DbTransferRow>();

  if (fetchErr || !tr) {
    return {
      error: formatDbError(fetchErr, 'تعذر العثور على سجل النقل.'),
      schemaMissing: isSchemaError(fetchErr),
    };
  }

  const { data: updatedTr, error } = await supabase
    .from('student_transfers')
    .update({ status: 'completed', completed_at: nowIso })
    .eq('id', transferId)
    .select('*')
    .maybeSingle<DbTransferRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تأكيد إتمام النقل.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (updatedTr) {
    const mappedTr = mapDbTransfer(updatedTr);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }

  let linkedTaskTitle: string | null = null;
  let linkedTargetHalqaName: string | null = null;

  if (tr.task_id) {
    const { data: updatedTask } = await supabase
      .from('supervisor_tasks')
      .update({ status: 'done', completed_at: nowIso })
      .eq('id', tr.task_id)
      .select('*')
      .maybeSingle<DbTaskRow>();
    if (updatedTask) {
      linkedTaskTitle = updatedTask.title;
      linkedTargetHalqaName = updatedTask.target_halqa_name || null;
      const mappedTask = mapDbTask(updatedTask);
      broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
    }
  }

  const destText = (linkedTargetHalqaName || '').trim();
  const titleText = (linkedTaskTitle || '').trim();
  const isCommitteeDest =
    !tr.to_halqa_id &&
    !destText.startsWith('حلقة ') &&
    !titleText.includes('إرجاع') &&
    !titleText.includes('بين الحلقات') &&
    !titleText.includes('لتعويض حلقة') &&
    (destText.startsWith('لجنة') || titleText.includes('لجنة'));

  if (isCommitteeDest) {
    await supabase
      .from('platform_users')
      .update({
        committee_transfer_status: 'arrived',
        late_delivered: true,
        delivery_verified_at: nowIso,
      })
      .eq('id', tr.student_id)
      .select('*')
      .maybeSingle<DbUserRow>()
      .then(({ data: stu }) => {
        if (stu) {
          const mappedStu = mapDbUser(stu);
          broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
            id: mappedStu.id,
            record: mappedStu,
          });
        }
      });
  } else {
    const deliveryRes = await ensureStudentDeliveredToDestinationHalqa({
      complexId: tr.complex_id,
      studentId: tr.student_id,
      targetHalqaName: linkedTargetHalqaName,
      toHalqaId: tr.to_halqa_id,
      targetTeacherId: tr.teacher_id,
      taskTitle: linkedTaskTitle,
      updatePermanentHalqa: Boolean(tr.to_halqa_id),
      excludeTaskId: tr.task_id,
      nowIso,
    });
    if (deliveryRes.error) {
      return {
        error: deliveryRes.error,
        schemaMissing: deliveryRes.schemaMissing,
      };
    }
  }

  return {};
}

// ============================================================================
// Operations Admin (الإداري) & 100-Language Driver Portal Services
// ============================================================================

export function generateDriverToken(): string {
  return 'drv_' + generateSecureHex(18);
}

export async function createMosqueStudent(input: {
  complexId: string;
  assignedComplex?: string;
  mosqueId: string;
  name: string;
  nationalId: string;
  age: number;
  parentPhone: string;
  studentPhone?: string;
  halqaId?: string | null;
  halqaName?: string | null;
  track?: string;
  planMode?: 'juz' | 'pages';
  planStartSurah?: number | null;
  planStartAyah?: number | null;
  planEndSurah?: number | null;
  planEndAyah?: number | null;
  planStartPage?: number | null;
  planEndPage?: number | null;
  planPagesCount?: number | null;
}): Promise<ServiceResult<UserProfile>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  const cleanNid = input.nationalId.trim();
  const cleanAge = Number(input.age);
  const cleanParentPhone = normalizePhoneInput(input.parentPhone);
  const cleanStudentPhone = normalizePhoneInput(input.studentPhone);

  if (!cleanName) return { error: 'يرجى إدخال اسم الطالب.' };
  if (!/^\d{10}$/.test(cleanNid)) {
    return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
  }
  if (!Number.isFinite(cleanAge) || cleanAge < 4 || cleanAge > 80) {
    return { error: 'عمر الطالب إلزامي (بين 4 و 80 سنة) للتوزيع المتقارب في العمر.' };
  }
  if (!cleanParentPhone || cleanParentPhone.replace(/\D/g, '').length < 9) {
    return { error: 'رقم جوال ولي الأمر إلزامي.' };
  }

  const assignment = await resolveAndValidateRoleAssignment({
    role: 'student',
    complexId: input.complexId,
    mosqueId: input.mosqueId,
    halqaId: input.halqaId,
    halqaName: input.halqaName,
  });
  if (assignment.error || !assignment.mosqueId || !assignment.halqaId) {
    return { error: assignment.error || 'إلحاق الطالب بمسجد وحلقة شرط إلزامي.' };
  }

  const baseRow: Record<string, unknown> = {
    name: cleanName,
    national_id: cleanNid,
    age: Math.round(cleanAge),
    phone: cleanStudentPhone,
    parent_phone: cleanParentPhone,
    role: 'student',
    role_title: ROLE_TO_LABEL.student,
    complex_id: input.complexId,
    assigned_complex: input.assignedComplex || null,
    mosque_id: assignment.mosqueId,
    halqa_id: assignment.halqaId,
    halqa_name: assignment.halqaName,
    track: input.track || '5 أجزاء',
    trip_approved: true,
    plan_approval_status: 'approved',
    transport_assignment: 'unassigned',
    trip_status: 'بانتظار الانطلاق',
    attendance_status: 'غائب',
    arrival_method: 'لم يحضر بعد',
    recitation_status: 'لم يبدأ',
    direct_token: generateDirectToken(),
    is_trial: false,
    is_active: true,
  };

  if (input.planMode) {
    baseRow.plan_mode = input.planMode;
  }

  const hasSurahRange =
    typeof input.planStartSurah === 'number' && typeof input.planEndSurah === 'number';
  const fullRow: Record<string, unknown> = hasSurahRange
    ? {
        ...baseRow,
        plan_start_surah: input.planStartSurah,
        plan_start_ayah: input.planStartAyah ?? 1,
        plan_end_surah: input.planEndSurah,
        plan_end_ayah: input.planEndAyah ?? null,
        plan_start_page: input.planStartPage ?? null,
        plan_end_page: input.planEndPage ?? null,
        plan_pages_count: input.planPagesCount ?? null,
        recitation_stop_surah: input.planStartSurah,
        recitation_stop_ayah: input.planStartAyah ?? 1,
        recitation_stop_page: input.planStartPage ?? null,
      }
    : baseRow;

  let { data, error } = await supabase
    .from('platform_users')
    .insert(fullRow)
    .select('*')
    .single<DbUserRow>();

  if (error && isSchemaError(error) && hasSurahRange) {
    const retry = await supabase
      .from('platform_users')
      .insert(baseRow)
      .select('*')
      .single<DbUserRow>();
    data = retry.data;
    error = retry.error;
  }

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إضافة الطالب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mapped = mapDbUser(data);
  if (hasSurahRange) {
    try {
      localStorage.setItem(
        `qd_plan_range_${mapped.id}`,
        JSON.stringify({
          startSurah: input.planStartSurah,
          startAyah: input.planStartAyah ?? 1,
          endSurah: input.planEndSurah,
          endAyah: input.planEndAyah ?? 1,
          startPage: input.planStartPage ?? 1,
          endPage: input.planEndPage ?? 1,
          pagesCount: input.planPagesCount ?? 1,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }
  broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
    id: mapped.id,
    record: mapped,
  });

  await ensureParentAccountForStudent(mapped);

  return { data: mapped };
}

export function isStudentEarlyReturnedOrExcluded(
  stu: Pick<
    UserProfile,
    'returnedAt' | 'returnedWith' | 'returnRecordedBy' | 'planApprovalStatus' | 'tripApproved'
  >
): boolean {
  if (stu.planApprovalStatus === 'excluded' || stu.tripApproved === false) {
    return true;
  }
  if (stu.returnedAt && (Boolean(stu.returnedWith?.trim()) || Boolean(stu.returnRecordedBy?.trim()))) {
    return true;
  }
  return false;
}

export async function assignStudentsTransport(input: {
  complexId?: string;
  studentIds: string[];
  mode: TransportAssignmentType;
  companionUserId?: string | null;
  companionName?: string;
  companionPhone?: string;
  busId?: string | null;
  busName?: string;
  tripDirection?: TripDirection;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  if (input.studentIds.length === 0) {
    return { error: 'يرجى تحديد طالب واحد على الأقل.' };
  }

  let arrivalMethod = 'لم يحضر بعد';
  if (input.mode === 'parent') {
    arrivalMethod = 'مع ولي الأمر';
  } else if (input.mode === 'teacher') {
    arrivalMethod = input.companionName
      ? `مع المعلم ${input.companionName}`
      : 'مع معلم';
  } else if (input.mode === 'edu_coordinator') {
    arrivalMethod = input.companionName
      ? `مع المنسق التعليمي ${input.companionName}`
      : 'مع منسق تعليمي';
  } else if (input.mode === 'admin_staff') {
    arrivalMethod = input.companionName
      ? `مع الإداري ${input.companionName}`
      : 'مع الإداري';
  } else if (input.mode === 'bus') {
    arrivalMethod = input.busName || 'باص المسجد';
  } else if (input.mode === 'unassigned') {
    arrivalMethod = 'بانتظار التصنيف';
  }

  const isUnassign = input.mode === 'unassigned';

  const { data: updatedStudents, error } = await supabase
    .from('platform_users')
    .update({
      transport_assignment: input.mode,
      companion_user_id: isUnassign ? null : input.companionUserId || null,
      companion_name: isUnassign ? '' : input.companionName || '',
      companion_phone: isUnassign ? '' : normalizePhoneInput(input.companionPhone),
      trip_status: 'بانتظار الانطلاق',
      arrival_method: arrivalMethod,
    })
    .in('id', input.studentIds)
    .select('complex_id');

  if (error) {
    return {
      error: formatDbError(error, 'تعذر حفظ وسيلة النقل للطلاب المحددين.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const affectedComplexIds = new Set<string>();
  if (input.complexId) affectedComplexIds.add(input.complexId);
  for (const r of (updatedStudents || []) as Array<{ complex_id: string | null }>) {
    if (r.complex_id) affectedComplexIds.add(r.complex_id);
  }

  if (input.busId && input.mode === 'bus') {
    const { data: busRow } = await supabase
      .from('transport_buses')
      .select('passenger_ids')
      .eq('id', input.busId)
      .maybeSingle<{ passenger_ids: unknown }>();
    const merged = Array.from(
      new Set([...parseStringArray(busRow?.passenger_ids), ...input.studentIds])
    );
    const { data: updatedBus } = await supabase
      .from('transport_buses')
      .update({ passenger_ids: merged })
      .eq('id', input.busId)
      .select('*')
      .maybeSingle<DbBusRow>();
    if (updatedBus) {
      const mappedBus = mapDbBus(updatedBus);
      broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
        id: mappedBus.id,
        record: mappedBus,
      });
    }
  } else if (input.mode !== 'bus') {
    // Ensure students moved out of bus (or unassigned) are cleanly removed from any bus passenger list
    const idSet = new Set(input.studentIds);
    for (const cid of affectedComplexIds) {
      const { data: busRows } = await supabase
        .from('transport_buses')
        .select('id, passenger_ids')
        .eq('complex_id', cid);
      if (Array.isArray(busRows)) {
        for (const row of busRows as Array<{ id: string; passenger_ids: unknown }>) {
          const curIds = parseStringArray(row.passenger_ids);
          if (curIds.some((id) => idSet.has(id))) {
            const nextIds = curIds.filter((id) => !idSet.has(id));
            const { data: updatedBus } = await supabase
              .from('transport_buses')
              .update({ passenger_ids: nextIds })
              .eq('id', row.id)
              .select('*')
              .maybeSingle<DbBusRow>();
            if (updatedBus) {
              const mappedBus = mapDbBus(updatedBus);
              broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
                id: mappedBus.id,
                record: mappedBus,
              });
            }
          }
        }
      }
    }
  }

  affectedComplexIds.forEach((cid) => {
    broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
  });

  return {};
}

export async function resetMosqueTransportForReturnTrip(input: {
  complexId: string;
  mosqueId: string;
  busId?: string | null;
  studentIds: string[];
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  if (input.busId) {
    const { data: updatedBus, error: busErr } = await supabase
      .from('transport_buses')
      .update({
        trip_direction: 'return',
        boarding_stage: 'idle',
        status: 'توّه يعبّي',
        passenger_ids: [],
        status_updated_at: new Date().toISOString(),
      })
      .eq('id', input.busId)
      .select('*')
      .maybeSingle<DbBusRow>();

    if (busErr) {
      return { error: formatDbError(busErr, 'تعذر تهيئة الباص لرحلة العودة.') };
    }
    if (updatedBus) {
      const mappedBus = mapDbBus(updatedBus);
      broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
        id: mappedBus.id,
        record: mappedBus,
      });
    }
  } else {
    await supabase
      .from('transport_buses')
      .update({
        trip_direction: 'return',
        boarding_stage: 'idle',
        status: 'توّه يعبّي',
        passenger_ids: [],
        status_updated_at: new Date().toISOString(),
      })
      .eq('complex_id', input.complexId)
      .eq('mosque_id', input.mosqueId);
  }

  if (input.studentIds.length > 0) {
    const { error } = await supabase
      .from('platform_users')
      .update({
        transport_assignment: 'unassigned',
        companion_user_id: null,
        companion_name: '',
        companion_phone: '',
        trip_status: 'بانتظار الانطلاق',
        arrival_method: 'بانتظار تصنيف رحلة العودة',
      })
      .in('id', input.studentIds);

    if (error) {
      return { error: formatDbError(error, 'تعذر تهيئة قائمة الطلاب لرحلة العودة.') };
    }
    broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');
  }

  return {};
}

export async function prepareMosqueTransportForReturnTrip(input: {
  complexId: string;
  mosqueId: string;
  busId?: string | null;
}): Promise<ServiceResult<{ carriedCount: number; excludedCount: number }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [studentsRes, busesRes] = await Promise.all([
    supabase
      .from('platform_users')
      .select('*')
      .eq('complex_id', input.complexId)
      .eq('mosque_id', input.mosqueId)
      .eq('role', 'student')
      .eq('is_trial', false),
    input.busId
      ? supabase.from('transport_buses').select('*').eq('id', input.busId)
      : supabase
          .from('transport_buses')
          .select('*')
          .eq('complex_id', input.complexId)
          .eq('mosque_id', input.mosqueId),
  ]);

  if (studentsRes.error) {
    return { error: formatDbError(studentsRes.error, 'تعذر تحميل قائمة طلاب المسجد لرحلة العودة.') };
  }
  if (busesRes.error) {
    return { error: formatDbError(busesRes.error, 'تعذر تحميل بيانات الباص لرحلة العودة.') };
  }

  const busRows = (busesRes.data || []) as DbBusRow[];
  const primaryBus = busRows[0] || null;
  const existingBusPassengerIds = new Set<string>(
    busRows.flatMap((b) => parseStringArray(b.passenger_ids))
  );

  const mappedStudents = ((studentsRes.data || []) as DbUserRow[]).map(mapDbUser);
  const excusedStudents = mappedStudents.filter((s) => isStudentEarlyReturnedOrExcluded(s));
  const activeStudents = mappedStudents.filter((s) => !isStudentEarlyReturnedOrExcluded(s));

  const assignedActiveIds: string[] = [];
  const busFallbackIds: string[] = [];
  const activeBusPassengerIds: string[] = [];

  for (const stu of activeStudents) {
    const mode = stu.transportAssignment || 'unassigned';
    if (mode === 'bus' || (mode === 'unassigned' && existingBusPassengerIds.has(stu.id))) {
      activeBusPassengerIds.push(stu.id);
      if (mode === 'unassigned') {
        busFallbackIds.push(stu.id);
      } else {
        assignedActiveIds.push(stu.id);
      }
    } else if (mode !== 'unassigned') {
      assignedActiveIds.push(stu.id);
    } else {
      // Unassigned students stay in unassigned list ready for return trip
      assignedActiveIds.push(stu.id);
    }
  }

  if (assignedActiveIds.length > 0) {
    const { error: resetStatusErr } = await supabase
      .from('platform_users')
      .update({
        trip_status: 'بانتظار الانطلاق',
      })
      .in('id', assignedActiveIds);
    if (resetStatusErr) {
      return { error: formatDbError(resetStatusErr, 'تعذر تهيئة حالات طلاب رحلة العودة.') };
    }
  }

  if (busFallbackIds.length > 0) {
    const { error: busStuErr } = await supabase
      .from('platform_users')
      .update({
        transport_assignment: 'bus',
        companion_user_id: null,
        companion_name: primaryBus?.driver_name || '',
        companion_phone: primaryBus?.driver_phone ? normalizePhoneInput(primaryBus.driver_phone) : '',
        trip_status: 'بانتظار الانطلاق',
        arrival_method: primaryBus?.name || 'باص المسجد',
      })
      .in('id', busFallbackIds);
    if (busStuErr) {
      return { error: formatDbError(busStuErr, 'تعذر ربط ركاب الباص لرحلة العودة.') };
    }
  }

  const nowIso = new Date().toISOString();
  if (input.busId) {
    const { data: updatedBus, error: busErr } = await supabase
      .from('transport_buses')
      .update({
        trip_direction: 'return',
        boarding_stage: 'idle',
        status: 'توّه يعبّي',
        passenger_ids: activeBusPassengerIds,
        status_updated_at: nowIso,
      })
      .eq('id', input.busId)
      .select('*')
      .maybeSingle<DbBusRow>();

    if (busErr) {
      return { error: formatDbError(busErr, 'تعذر تهيئة الباص لرحلة العودة.') };
    }
    if (updatedBus) {
      const mappedBus = mapDbBus(updatedBus);
      broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
        id: mappedBus.id,
        record: mappedBus,
      });
    }
  } else if (busRows.length > 0) {
    for (const b of busRows) {
      const { data: updatedBus } = await supabase
        .from('transport_buses')
        .update({
          trip_direction: 'return',
          boarding_stage: 'idle',
          status: 'توّه يعبّي',
          passenger_ids: b.id === primaryBus?.id ? activeBusPassengerIds : [],
          status_updated_at: nowIso,
        })
        .eq('id', b.id)
        .select('*')
        .maybeSingle<DbBusRow>();
      if (updatedBus) {
        const mappedBus = mapDbBus(updatedBus);
        broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
          id: mappedBus.id,
          record: mappedBus,
        });
      }
    }
  }

  broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');

  return {
    data: {
      carriedCount: activeStudents.length,
      excludedCount: excusedStudents.length,
    },
  };
}

export async function upsertMosqueBus(input: {
  busId?: string | null;
  complexId: string;
  mosqueId: string;
  mosqueName: string;
  driverName: string;
  driverNationalId: string;
  driverPhone: string;
  passengerIds?: string[];
  tripDirection?: TripDirection;
  isAccompanied?: boolean;
}): Promise<ServiceResult<TransportBusRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanDriver = input.driverName.trim();
  const cleanNid = input.driverNationalId.trim();
  const cleanPhone = normalizePhoneInput(input.driverPhone);
  if (!cleanDriver) return { error: 'يرجى إدخال اسم السائق.' };
  if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
    return { error: 'رقم هوية السائق يجب أن يتكون من 10 أرقام.' };
  }
  if (!cleanPhone) return { error: 'يرجى إدخال رقم تواصل السائق.' };

  const autoBusName = `باص ${input.mosqueName}`;
  const nowIso = new Date().toISOString();

  if (input.busId) {
    const { data: existing } = await supabase
      .from('transport_buses')
      .select('driver_token, passenger_ids')
      .eq('id', input.busId)
      .maybeSingle<{ driver_token: string | null; passenger_ids: unknown }>();

    const nextToken = existing?.driver_token || generateDriverToken();
    const nextPassengers = input.passengerIds
      ? Array.from(
          new Set([...parseStringArray(existing?.passenger_ids), ...input.passengerIds])
        )
      : parseStringArray(existing?.passenger_ids);

    const { data, error } = await supabase
      .from('transport_buses')
      .update({
        name: autoBusName,
        driver_name: cleanDriver,
        driver_national_id: cleanNid,
        driver_phone: cleanPhone,
        trip_direction: input.tripDirection || 'go',
        is_accompanied: input.isAccompanied ?? true,
        driver_token: nextToken,
        passenger_ids: nextPassengers,
        status_updated_at: nowIso,
      })
      .eq('id', input.busId)
      .select('*')
      .single<DbBusRow>();

    if (error || !data) {
      return {
        error: formatDbError(error, 'تعذر تحديث بيانات الباص.'),
        schemaMissing: isSchemaError(error),
      };
    }
    const mapped = mapDbBus(data);
    broadcastComplexTableEvent(mapped.complexId, 'transport_buses', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    return { data: mapped };
  }

  const { data, error } = await supabase
    .from('transport_buses')
    .insert({
      complex_id: input.complexId,
      mosque_id: input.mosqueId,
      name: autoBusName,
      driver_name: cleanDriver,
      driver_national_id: cleanNid,
      driver_phone: cleanPhone,
      trip_direction: input.tripDirection || 'go',
      is_accompanied: input.isAccompanied ?? true,
      boarding_stage: 'idle',
      driver_token: generateDriverToken(),
      status: 'توّه يعبّي',
      passenger_ids: input.passengerIds || [],
      status_updated_at: nowIso,
      filling_started_at: nowIso,
    })
    .select('*')
    .single<DbBusRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إنشاء سجل الباص.'),
      schemaMissing: isSchemaError(error),
    };
  }
  const mapped = mapDbBus(data);
  broadcastComplexTableEvent(mapped.complexId, 'transport_buses', 'upsert', {
    id: mapped.id,
    record: mapped,
  });
  return { data: mapped };
}

export async function updateBusWorkflow(
  busId: string,
  input: {
    boardingStage?: 'idle' | 'boarding' | 'ready';
    isAccompanied?: boolean;
    tripDirection?: TripDirection;
    action?: 'depart' | 'arrive';
    regenerateToken?: boolean;
  }
): Promise<ServiceResult<TransportBusRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();

  const { data: currentBus, error: fetchErr } = await supabase
    .from('transport_buses')
    .select('*')
    .eq('id', busId)
    .maybeSingle<DbBusRow>();

  if (fetchErr || !currentBus) {
    return {
      error: formatDbError(fetchErr, 'تعذر العثور على سجل الباص.'),
      schemaMissing: isSchemaError(fetchErr),
    };
  }

  const patch: Record<string, unknown> = {
    status_updated_at: nowIso,
  };

  if (input.boardingStage !== undefined) {
    patch.boarding_stage = input.boardingStage;
    if (input.boardingStage === 'boarding') {
      patch.status = 'توّه يعبّي';
      patch.filling_started_at = nowIso;
    } else if (input.boardingStage === 'ready' && currentBus.status === 'وصل للمقر') {
      patch.status = 'توّه يعبّي';
    }
  }
  if (input.isAccompanied !== undefined) {
    patch.is_accompanied = input.isAccompanied;
    if (!input.isAccompanied && !currentBus.driver_token) {
      patch.driver_token = generateDriverToken();
      patch.driver_link_expires_at = null;
    }
  }
  if (input.regenerateToken) {
    patch.driver_token = generateDriverToken();
    patch.driver_link_expires_at = null;
  }
  if (input.tripDirection !== undefined) {
    patch.trip_direction = input.tripDirection;
    if (
      input.tripDirection !== currentBus.trip_direction &&
      !input.action &&
      input.boardingStage === undefined
    ) {
      patch.boarding_stage = 'idle';
      patch.status = 'توّه يعبّي';
    }
  }

  if (input.action === 'depart') {
    if (currentBus.boarding_stage !== 'ready' && input.boardingStage !== 'ready') {
      return { error: 'يرجى تحديد مرحلة «تم التعبئة (عبوا وخلصوا)» أولاً قبل الانطلاق.' };
    }
    patch.status = 'في الطريق';
    patch.departed_at = nowIso;
    patch.boarding_stage = 'ready';
  } else if (input.action === 'arrive') {
    if (currentBus.status !== 'في الطريق') {
      return { error: 'يجب الضغط على «انطلق» أولاً قبل تأكيد الوصول.' };
    }
    patch.status = 'وصل للمقر';
  }

  const { data: updated, error } = await supabase
    .from('transport_buses')
    .update(patch)
    .eq('id', busId)
    .select('*')
    .single<DbBusRow>();

  if (error || !updated) {
    return {
      error: formatDbError(error, 'تعذر تحديث حالة الباص.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mappedBus = mapDbBus(updated);
  broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
    id: mappedBus.id,
    record: mappedBus,
  });

  const passengerIds = parseStringArray(updated.passenger_ids);
  if (passengerIds.length > 0 && input.action) {
    const dir = updated.trip_direction === 'return' ? 'return' : 'go';
    if (input.action === 'depart') {
      await supabase
        .from('platform_users')
        .update({ trip_status: dir === 'return' ? 'عائد' : 'في الطريق' })
        .in('id', passengerIds);
      broadcastComplexTableEvent(mappedBus.complexId, 'platform_users', 'refresh');
    } else if (input.action === 'arrive') {
      await supabase
        .from('platform_users')
        .update({
          trip_status: dir === 'return' ? 'عاد' : 'وصل للمقر',
          delivery_verified_at: nowIso,
        })
        .in('id', passengerIds);
      broadcastComplexTableEvent(mappedBus.complexId, 'platform_users', 'refresh');
    }
  }

  return { data: mappedBus };
}

export interface DriverPortalContext {
  bus: TransportBusRecord;
  originMosque: MosqueRecord | null;
  destinationMosque: MosqueRecord | null;
  expired: boolean;
}

export async function authenticateDriverByToken(
  token: string
): Promise<ServiceResult<DriverPortalContext>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanToken = token.trim();
  if (!cleanToken) return { error: 'الرابط غير صالح.' };

  const { data: busRow, error } = await supabase
    .from('transport_buses')
    .select('*')
    .eq('driver_token', cleanToken)
    .maybeSingle<DbBusRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر التحقق من رابط السائق.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (!busRow) {
    return { error: 'هذا الرابط غير متوفر أو غير صحيح.' };
  }

  const bus = mapDbBus(busRow);
  const expired = Boolean(
    bus.driverLinkExpiresAt && Date.now() > new Date(bus.driverLinkExpiresAt).getTime()
  );

  const [mosquesRes, schedRes] = await Promise.all([
    supabase.from('mosques').select('*').eq('complex_id', bus.complexId),
    supabase
      .from('quran_day_schedules')
      .select('*')
      .eq('complex_id', bus.complexId)
      .maybeSingle<DbScheduleRow>(),
  ]);

  const mosques = ((mosquesRes.data || []) as DbMosqueRow[]).map(mapDbMosque);
  const primaryMosque = bus.mosqueId ? mosques.find((m) => m.id === bus.mosqueId) || null : null;
  const hostMosque =
    (schedRes.data?.host_mosque_id &&
      mosques.find((m) => m.id === schedRes.data?.host_mosque_id)) ||
    mosques.find((m) => m.mosqueType === 'مسجد رئيسي') ||
    mosques[0] ||
    null;

  const isReturn = bus.tripDirection === 'return';
  return {
    data: {
      bus,
      originMosque: isReturn ? hostMosque : primaryMosque,
      destinationMosque: isReturn ? primaryMosque : hostMosque,
      expired,
    },
  };
}

export async function updateDriverLocationAndArrival(
  token: string,
  input: { markArrived?: boolean }
): Promise<ServiceResult<{ expiresAt?: string | null; expired?: boolean }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { data: busRow, error: fetchErr } = await supabase
    .from('transport_buses')
    .select('*')
    .eq('driver_token', token.trim())
    .maybeSingle<DbBusRow>();

  if (fetchErr || !busRow) {
    return { error: 'هذا الرابط غير متوفر.' };
  }

  if (
    busRow.driver_link_expires_at &&
    Date.now() > new Date(busRow.driver_link_expires_at).getTime()
  ) {
    return { data: { expired: true }, error: 'هذا الرابط غير متوفر.' };
  }

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { status_updated_at: nowIso };

  let expiresAt: string | null = busRow.driver_link_expires_at || null;
  if (input.markArrived) {
    patch.status = 'وصل للمقر';
    expiresAt = new Date(Date.now() + 60 * 1000).toISOString();
    patch.driver_link_expires_at = expiresAt;
  } else if (busRow.status === 'توّه يعبّي') {
    patch.status = 'في الطريق';
    patch.departed_at = nowIso;
  }

  const { data: updatedBus, error } = await supabase
    .from('transport_buses')
    .update(patch)
    .eq('id', busRow.id)
    .select('*')
    .maybeSingle<DbBusRow>();

  if (error) {
    return { error: formatDbError(error, 'تعذر تحديث حالة الباص.') };
  }

  if (updatedBus) {
    const mappedBus = mapDbBus(updatedBus);
    broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
      id: mappedBus.id,
      record: mappedBus,
    });
  }

  const pIds = parseStringArray(busRow.passenger_ids);
  if (pIds.length > 0 && input.markArrived) {
    const dir = busRow.trip_direction === 'return' ? 'return' : 'go';
    await supabase
      .from('platform_users')
      .update({
        trip_status: dir === 'return' ? 'عاد' : 'وصل للمقر',
        delivery_verified_at: nowIso,
      })
      .in('id', pIds);
    broadcastComplexTableEvent(busRow.complex_id, 'platform_users', 'refresh');
  }

  return { data: { expiresAt, expired: false } };
}

export async function updateStudentTripProgress(input: {
  studentIds: string[];
  tripStatus: StudentTripStatus;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  if (input.studentIds.length === 0) return {};

  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = { trip_status: input.tripStatus };
  if (input.tripStatus === 'وصل للمقر' || input.tripStatus === 'عاد') {
    patch.delivery_verified_at = nowIso;
  }

  const { data: updatedRows, error } = await supabase
    .from('platform_users')
    .update(patch)
    .in('id', input.studentIds)
    .select('complex_id');

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحديث حالة الرحلة.'),
      schemaMissing: isSchemaError(error),
    };
  }
  const cids = new Set<string>();
  for (const r of (updatedRows || []) as Array<{ complex_id: string | null }>) {
    if (r.complex_id) cids.add(r.complex_id);
  }
  cids.forEach((cid) => {
    broadcastComplexTableEvent(cid, 'platform_users', 'refresh');
  });
  return {};
}

export async function setMosqueAttendanceFinalized(
  mosqueId: string,
  finalized: boolean
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data: updatedMosque, error } = await supabase
    .from('mosques')
    .update({ attendance_finalized: finalized })
    .eq('id', mosqueId)
    .select('*')
    .maybeSingle<DbMosqueRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحديث اعتماد تحضير المسجد.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (updatedMosque) {
    const mapped = mapDbMosque(updatedMosque);
    broadcastComplexTableEvent(mapped.complexId, 'mosques', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

export async function runJuzBalancedAllocation(input: {
  complexId: string;
  students: UserProfile[];
  teachers: UserProfile[];
}): Promise<ServiceResult<number>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const eligibleTeachers = input.teachers.filter(
    (t) => t.attendanceStatus === 'حاضر' || t.attendanceStatus === 'متأخر'
  );
  if (eligibleTeachers.length === 0) {
    return { error: 'لا يوجد معلمون حاضرون حالياً لإجراء التوزيع.' };
  }

  const eligibleStudents = input.students.filter(
    (s) =>
      (s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر') &&
      s.tripApproved !== false &&
      !s.returnedAt
  );
  if (eligibleStudents.length === 0) {
    return { error: 'لا يوجد طلاب حاضرون ومعتمدون لتوزيعهم.' };
  }

  // Assign each teacher a unique Sahaba halqa name
  const teacherBuckets = eligibleTeachers.map((teacher, idx) => ({
    teacher,
    sahabaName: SAHABA_HALQA_NAMES[idx % SAHABA_HALQA_NAMES.length],
    totalJuz: 0,
    studentCount: 0,
    ages: [] as number[],
    mosqueSet: new Set<string>(),
  }));

  // Shuffle slightly within same age/juz bracket for organized randomness, then cluster by age proximity & Juz balance
  const withJitter = eligibleStudents.map((s) => ({
    student: s,
    age: typeof s.age === 'number' && Number.isFinite(s.age) ? s.age : 13,
    juz: parseJuzCount(s.track),
    jitter: Math.random() * 0.5,
  }));
  // Sort by age ascending first (so age cohorts naturally seed buckets), breaking ties by heaviest Juz
  withJitter.sort((a, b) => {
    const ageBandA = Math.floor(a.age / 2);
    const ageBandB = Math.floor(b.age / 2);
    if (ageBandA !== ageBandB) return ageBandA - ageBandB;
    if (b.juz !== a.juz) return b.juz - a.juz;
    return a.jitter - b.jitter;
  });

  const avgJuzTarget =
    Math.max(
      1,
      eligibleStudents.reduce((acc, s) => acc + parseJuzCount(s.track), 0) /
        eligibleTeachers.length
    );
  const maxStudentsPerTeacher = Math.ceil(eligibleStudents.length / eligibleTeachers.length) + 1;

  let updatedCount = 0;

  for (const entry of withJitter) {
    const stu = entry.student;
    const stuJuz = entry.juz;
    const stuAge = entry.age;
    const stuHalqaId = stu.halqaId || '';

    // Rule 1: Never assign to own regular halqa teacher unless no alternative exists
    let candidates = teacherBuckets.filter(
      (b) => !stuHalqaId || b.teacher.halqaId !== stuHalqaId
    );
    if (candidates.length === 0) candidates = teacherBuckets;

    // Rule 2: Prefer teachers from a different mosque (cross-mosque mixing)
    const crossMosque = candidates.filter(
      (b) => !stu.mosqueId || !getUserMosqueIds(b.teacher).includes(stu.mosqueId)
    );
    const pool = crossMosque.length > 0 ? crossMosque : candidates;

    // Rule 3: Combined score balancing Juz fairness + Age proximity + Mosque diversity
    const scoreBucket = (b: (typeof teacherBuckets)[number]) => {
      const juzRatio = (b.totalJuz + stuJuz) / avgJuzTarget;
      const overloadPenalty = b.studentCount >= maxStudentsPerTeacher ? 25 : 0;
      const mosquePenalty = stu.mosqueId && b.mosqueSet.has(stu.mosqueId) ? 1.4 : 0;
      let agePenalty = 0;
      if (b.ages.length > 0) {
        const meanAge = b.ages.reduce((x, y) => x + y, 0) / b.ages.length;
        // Closer in age = much better score!
        agePenalty = Math.abs(stuAge - meanAge) * 0.85;
      }
      return juzRatio * 2.2 + agePenalty + mosquePenalty + overloadPenalty + b.studentCount * 0.25;
    };

    pool.sort((a, b) => scoreBucket(a) - scoreBucket(b));

    const chosen = pool[0];
    chosen.totalJuz += stuJuz;
    chosen.studentCount += 1;
    chosen.ages.push(stuAge);
    if (stu.mosqueId) chosen.mosqueSet.add(stu.mosqueId);

    const { error } = await supabase
      .from('platform_users')
      .update({
        temporary_halqa_name: chosen.sahabaName,
        temporary_teacher_id: chosen.teacher.id,
        assigned_committee: `حلقة ${chosen.sahabaName}`,
        late_delivered: false,
      })
      .eq('id', stu.id);

    if (!error) updatedCount++;
  }

  // Persist temporary_halqa_name on each participating teacher so their halqa remains visible even if all students finish or transfer out
  await supabase
    .from('platform_users')
    .update({ temporary_halqa_name: null })
    .eq('complex_id', input.complexId)
    .eq('role', 'teacher');

  for (const bucket of teacherBuckets) {
    await supabase
      .from('platform_users')
      .update({ temporary_halqa_name: bucket.sahabaName })
      .eq('id', bucket.teacher.id);
  }

  if (updatedCount > 0 || teacherBuckets.length > 0) {
    broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');
  }

  return { data: updatedCount };
}

export async function markStudentDeliveredToHalqa(studentId: string): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();

  const { data: curStu, error: stuErr } = await supabase
    .from('platform_users')
    .select('id, complex_id, temporary_halqa_name, temporary_teacher_id')
    .eq('id', studentId)
    .maybeSingle<{
      id: string;
      complex_id: string | null;
      temporary_halqa_name: string | null;
      temporary_teacher_id: string | null;
    }>();

  if (stuErr || !curStu || !curStu.complex_id) {
    return {
      error: formatDbError(stuErr, 'تعذر العثور على بيانات الطالب لتأكيد تسليمه.'),
      schemaMissing: isSchemaError(stuErr),
    };
  }

  const { data: pendingTransfer } = await supabase
    .from('student_transfers')
    .select('*')
    .eq('student_id', studentId)
    .eq('status', 'transferring')
    .order('requested_at', { ascending: false })
    .limit(1)
    .maybeSingle<DbTransferRow>();

  const deliveryRes = await ensureStudentDeliveredToDestinationHalqa({
    complexId: curStu.complex_id,
    studentId,
    targetHalqaName: curStu.temporary_halqa_name,
    toHalqaId: pendingTransfer?.to_halqa_id || null,
    targetTeacherId: pendingTransfer?.teacher_id || curStu.temporary_teacher_id || null,
    updatePermanentHalqa: Boolean(pendingTransfer?.to_halqa_id),
    nowIso,
  });

  if (deliveryRes.error) {
    return {
      error: deliveryRes.error,
      schemaMissing: deliveryRes.schemaMissing,
    };
  }
  return {};
}

export async function transferStudentBetweenSahabaHalaqat(input: {
  complexId: string;
  student: UserProfile;
  toTeacher: UserProfile;
  toSahabaName: string;
  createdById: string;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const fromSahaba = input.student.temporaryHalqaName || input.student.halqaName || 'حلقته السابقة';

  let res = await supabase
    .from('platform_users')
    .update({
      temporary_halqa_name: input.toSahabaName,
      temporary_teacher_id: input.toTeacher.id,
      assigned_committee: `حلقة ${input.toSahabaName}`,
      late_delivered: false,
      committee_transfer_status: 'transferring',
    })
    .eq('id', input.student.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (res.error && isSchemaError(res.error)) {
    res = await supabase
      .from('platform_users')
      .update({
        temporary_halqa_name: input.toSahabaName,
        temporary_teacher_id: input.toTeacher.id,
        assigned_committee: `حلقة ${input.toSahabaName}`,
        late_delivered: false,
      })
      .eq('id', input.student.id)
      .select('*')
      .maybeSingle<DbUserRow>();
  }

  if (res.error) {
    return { error: formatDbError(res.error, 'تعذر نقل الطالب إلى الحلقة الجديدة.') };
  }
  if (res.data) {
    const mapped = mapDbUser(res.data);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }

  await resetStudentPaceTelemetryAndClearStumble({
    complexId: input.complexId,
    studentId: input.student.id,
    stopPage: input.student.recitationStopPage ?? null,
  });

  const { data: taskRow } = await supabase
    .from('supervisor_tasks')
    .insert({
      complex_id: input.complexId,
      title: `نقل طالب بين الحلقات: ${input.student.name}`,
      description: `وجّه المشرف التعليمي بنقل الطالب «${input.student.name}» من حلقة ${fromSahaba} إلى حلقة ${input.toSahabaName} (الشيخ ${input.toTeacher.name}).`,
      task_type: 'committee_transfer',
      target_halqa_name: `حلقة ${input.toSahabaName}`,
      target_student_id: input.student.id,
      status: 'pending',
      created_by_id: input.createdById,
    })
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (taskRow) {
    const mappedTask = mapDbTask(taskRow);
    broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
  }

  const nowIso = new Date().toISOString();
  await closeOpenStudentTransfers(input.complexId, input.student.id, nowIso);

  const { data: trRow } = await supabase
    .from('student_transfers')
    .insert({
      complex_id: input.complexId,
      student_id: input.student.id,
      from_halqa_id: input.student.halqaId || null,
      to_halqa_id: null,
      teacher_id: input.toTeacher.id,
      task_id: taskRow?.id || null,
      status: 'transferring',
      requested_at: nowIso,
    })
    .select('*')
    .maybeSingle<DbTransferRow>();

  if (trRow) {
    const mappedTr = mapDbTransfer(trRow);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }

  return {};
}

export async function assignStudentsToNewlyArrivedTeacher(input: {
  complexId: string;
  arrivingTeacher: UserProfile;
  allStudents: UserProfile[];
  allTeachers: UserProfile[];
  createdById?: string | null;
}): Promise<
  ServiceResult<{
    sahabaName: string;
    movedCount: number;
    totalJuz: number;
    studentNames: string[];
  }>
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const targetTeacherStatus: AttendanceStatus =
    input.arrivingTeacher.attendanceStatus === 'متأخر' ? 'متأخر' : 'حاضر';

  const activeAssigned = input.allStudents.filter(
    (s) => s.temporaryTeacherId && !s.returnedAt
  );
  const usedSahaba = new Set<string>([
    ...activeAssigned.map((s) => s.temporaryHalqaName || '').filter(Boolean),
    ...input.allTeachers.map((t) => t.temporaryHalqaName || '').filter(Boolean),
  ]);
  const existingForTeacher = activeAssigned.filter(
    (s) => s.temporaryTeacherId === input.arrivingTeacher.id
  );
  const sahabaName =
    existingForTeacher.find((s) => s.temporaryHalqaName)?.temporaryHalqaName ||
    input.arrivingTeacher.temporaryHalqaName ||
    SAHABA_HALQA_NAMES.find((n) => !usedSahaba.has(n)) ||
    SAHABA_HALQA_NAMES[usedSahaba.size % SAHABA_HALQA_NAMES.length];

  const teacherPatch: Record<string, unknown> = {};
  if (input.arrivingTeacher.attendanceStatus === 'غائب') {
    teacherPatch.attendance_status = targetTeacherStatus;
  }
  if (!input.arrivingTeacher.temporaryHalqaName || input.arrivingTeacher.temporaryHalqaName !== sahabaName) {
    teacherPatch.temporary_halqa_name = sahabaName;
  }
  if (Object.keys(teacherPatch).length > 0) {
    const { data: tRow } = await supabase
      .from('platform_users')
      .update(teacherPatch)
      .eq('id', input.arrivingTeacher.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (tRow) {
      const mappedT = mapDbUser(tRow);
      broadcastComplexTableEvent(mappedT.complexId, 'platform_users', 'upsert', {
        id: mappedT.id,
        record: mappedT,
      });
    }
  }

  if (existingForTeacher.length > 0) {
    const juz = existingForTeacher.reduce((acc, s) => acc + parseJuzCount(s.track), 0);
    return {
      data: {
        sahabaName,
        movedCount: 0,
        totalJuz: juz,
        studentNames: existingForTeacher.map((s) => s.name),
      },
    };
  }

  // Group current Sahaba buckets by teacher across the entire complex, tracking achievement progress
  const bucketMap = new Map<
    string,
    {
      teacherName: string;
      totalJuz: number;
      remainingJuz: number;
      completedCount: number;
      totalCount: number;
      students: UserProfile[];
    }
  >();

  for (const s of activeAssigned) {
    const tid = s.temporaryTeacherId!;
    if (tid === input.arrivingTeacher.id) continue;
    if (!bucketMap.has(tid)) {
      const tObj = input.allTeachers.find((t) => t.id === tid);
      bucketMap.set(tid, {
        teacherName: tObj?.name || 'معلم',
        totalJuz: 0,
        remainingJuz: 0,
        completedCount: 0,
        totalCount: 0,
        students: [],
      });
    }
    const b = bucketMap.get(tid)!;
    const stuJuz = parseJuzCount(s.track);
    const isFinished =
      Boolean(s.hasTested) ||
      s.recitationStatus === 'سمّع كاملاً' ||
      s.committeeTransferStatus === 'arrived';

    b.totalJuz += stuJuz;
    b.totalCount += 1;
    if (isFinished) {
      b.completedCount += 1;
    } else {
      b.remainingJuz += stuJuz;
    }
    b.students.push(s);
  }

  const activeBuckets = Array.from(bucketMap.entries());
  if (activeBuckets.length === 0) {
    return { error: 'تم تعيين اسم الحلقة بنجاح، ولا توجد حلقات أخرى مفعّلة حالياً لسحب طلاب منها.' };
  }

  const totalRemainingJuz = activeBuckets.reduce((acc, [, b]) => acc + b.remainingJuz, 0);
  const totalUnrecitedCount = activeBuckets.reduce(
    (acc, [, b]) =>
      acc +
      b.students.filter((s) => !s.hasTested && s.recitationStatus === 'لم يبدأ').length,
    0
  );
  const targetTeacherCount = activeBuckets.length + 1;
  const fairRemainingJuz = Math.max(1, totalRemainingJuz / targetTeacherCount);
  // Give the newly arrived fresh teacher slightly MORE than fair average (+18%) without overloading
  const desiredSlightlyHigherJuz = fairRemainingJuz * 1.18;
  const maxTakeCount = Math.max(
    1,
    Math.min(Math.ceil(totalUnrecitedCount / targetTeacherCount) + 1, totalUnrecitedCount)
  );

  let acquiredJuz = 0;
  let movedCount = 0;
  const movedNames: string[] = [];
  const pickedIds = new Set<string>();

  for (let round = 0; round < maxTakeCount && acquiredJuz < desiredSlightlyHigherJuz; round++) {
    // Rank donor halaqat by LEAST-PROGRESSED first (lowest achievement ratio, then highest remaining unrecited Juz)
    activeBuckets.sort(([, a], [, b]) => {
      const ratioA = a.totalCount > 0 ? a.completedCount / a.totalCount : 1;
      const ratioB = b.totalCount > 0 ? b.completedCount / b.totalCount : 1;
      if (Math.abs(ratioA - ratioB) > 0.08) return ratioA - ratioB;
      if (b.remainingJuz !== a.remainingJuz) return b.remainingJuz - a.remainingJuz;
      return b.students.length - a.students.length;
    });

    let pickedThisRound: UserProfile | null = null;
    let sourceBucket: (typeof activeBuckets)[number][1] | null = null;

    for (const [, bucket] of activeBuckets) {
      const transferable = bucket.students.filter(
        (s) =>
          !pickedIds.has(s.id) &&
          !s.hasTested &&
          s.recitationStatus === 'لم يبدأ' &&
          s.committeeTransferStatus !== 'transferring' &&
          s.committeeTransferStatus !== 'returning' &&
          (!input.arrivingTeacher.halqaId || s.halqaId !== input.arrivingTeacher.halqaId)
      );
      const remainingUnrecitedInDonor = bucket.students.filter(
        (s) => !pickedIds.has(s.id) && !s.hasTested && s.recitationStatus !== 'سمّع كاملاً'
      ).length;

      // Ensure donor halqa retains at least 1 active/unrecited student so we don't empty it
      if (transferable.length > 0 && remainingUnrecitedInDonor >= 2) {
        // Prefer cross-mosque students first and student whose Juz lands right around or slightly above fair target
        transferable.sort((a, b) => {
          const teacherMosqueIds = getUserMosqueIds(input.arrivingTeacher);
          const crossA = a.mosqueId && teacherMosqueIds.includes(a.mosqueId) ? 1 : 0;
          const crossB = b.mosqueId && teacherMosqueIds.includes(b.mosqueId) ? 1 : 0;
          if (crossA !== crossB) return crossA - crossB;
          const scoreA = Math.abs(
            acquiredJuz + parseJuzCount(a.track) - desiredSlightlyHigherJuz
          );
          const scoreB = Math.abs(
            acquiredJuz + parseJuzCount(b.track) - desiredSlightlyHigherJuz
          );
          return scoreA - scoreB;
        });
        pickedThisRound = transferable[0];
        sourceBucket = bucket;
        break;
      }
    }

    if (!pickedThisRound || !sourceBucket) break;
    pickedIds.add(pickedThisRound.id);
    const stuJuz = parseJuzCount(pickedThisRound.track);
    sourceBucket.remainingJuz = Math.max(0, sourceBucket.remainingJuz - stuJuz);
    acquiredJuz += stuJuz;

    const nowIso = new Date().toISOString();
    let upd = await supabase
      .from('platform_users')
      .update({
        temporary_halqa_name: sahabaName,
        temporary_teacher_id: input.arrivingTeacher.id,
        assigned_committee: `حلقة ${sahabaName}`,
        late_delivered: false,
        committee_transfer_status: 'transferring',
      })
      .eq('id', pickedThisRound.id)
      .select('*')
      .maybeSingle<DbUserRow>();

    if (upd.error && isSchemaError(upd.error)) {
      upd = await supabase
        .from('platform_users')
        .update({
          temporary_halqa_name: sahabaName,
          temporary_teacher_id: input.arrivingTeacher.id,
          assigned_committee: `حلقة ${sahabaName}`,
          late_delivered: false,
        })
        .eq('id', pickedThisRound.id)
        .select('*')
        .maybeSingle<DbUserRow>();
    }

    if (!upd.error && upd.data) {
      movedCount++;
      movedNames.push(pickedThisRound.name);
      const mapped = mapDbUser(upd.data);
      broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
        id: mapped.id,
        record: mapped,
      });

      await resetStudentPaceTelemetryAndClearStumble({
        complexId: input.complexId,
        studentId: pickedThisRound.id,
        stopPage: pickedThisRound.recitationStopPage ?? null,
      });

      const { data: taskRow } = await supabase
        .from('supervisor_tasks')
        .insert({
          complex_id: input.complexId,
          title: `توجيه طالب لحلقة المعلم المتأخر: ${pickedThisRound.name}`,
          description: `حضر الشيخ «${input.arrivingTeacher.name}»؛ يرجى نقل الطالب «${pickedThisRound.name}» إلى حلقة ${sahabaName}.`,
          task_type: 'late_student',
          target_halqa_name: `حلقة ${sahabaName}`,
          target_student_id: pickedThisRound.id,
          status: 'pending',
          created_by_id: input.createdById || null,
        })
        .select('*')
        .maybeSingle<DbTaskRow>();

      if (taskRow) {
        const mappedTask = mapDbTask(taskRow);
        broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
      }

      await closeOpenStudentTransfers(input.complexId, pickedThisRound.id, nowIso);

      const { data: trRow } = await supabase
        .from('student_transfers')
        .insert({
          complex_id: input.complexId,
          student_id: pickedThisRound.id,
          from_halqa_id: pickedThisRound.halqaId || null,
          to_halqa_id: null,
          teacher_id: input.arrivingTeacher.id,
          task_id: taskRow?.id || null,
          status: 'transferring',
          requested_at: nowIso,
        })
        .select('*')
        .maybeSingle<DbTransferRow>();

      if (trRow) {
        const mappedTr = mapDbTransfer(trRow);
        broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
          id: mappedTr.id,
          record: mappedTr,
        });
      }
    }
  }

  return {
    data: {
      sahabaName,
      movedCount,
      totalJuz: acquiredJuz,
      studentNames: movedNames,
    },
  };
}

export async function assignSingleLateStudent(input: {
  complexId: string;
  student: UserProfile;
  allStudents: UserProfile[];
  presentTeachers: UserProfile[];
  markTransferring?: boolean;
  keepAttendanceStatus?: AttendanceStatus;
}): Promise<ServiceResult<{ sahabaName: string; teacherName: string; teacherId: string }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const activeTeachers = input.presentTeachers.filter(
    (t) => t.attendanceStatus === 'حاضر' || t.attendanceStatus === 'متأخر'
  );
  if (activeTeachers.length === 0) {
    return { error: 'لا يوجد معلمون حاضرون متاحون حالياً.' };
  }

  const teacherStats = activeTeachers.map((teacher, idx) => {
    const currentAssigned = input.allStudents.filter(
      (s) => s.temporaryTeacherId === teacher.id && !s.returnedAt
    );
    const existingSahaba =
      teacher.temporaryHalqaName ||
      currentAssigned.find((s) => s.temporaryHalqaName)?.temporaryHalqaName ||
      SAHABA_HALQA_NAMES[idx % SAHABA_HALQA_NAMES.length];
    const remainingAssigned = currentAssigned.filter(
      (s) => !s.hasTested && s.recitationStatus !== 'سمّع كاملاً'
    );
    const juzSum = remainingAssigned.reduce((sum, s) => sum + parseJuzCount(s.track), 0);
    const ages = currentAssigned
      .map((s) => s.age)
      .filter((a): a is number => typeof a === 'number' && Number.isFinite(a));
    const meanAge = ages.length > 0 ? ages.reduce((x, y) => x + y, 0) / ages.length : null;
    return { teacher, sahabaName: existingSahaba, juzSum, meanAge };
  });

  let candidates = teacherStats.filter(
    (b) => !input.student.halqaId || b.teacher.halqaId !== input.student.halqaId
  );
  if (candidates.length === 0) candidates = teacherStats;

  const cross = candidates.filter(
    (b) => !input.student.mosqueId || !getUserMosqueIds(b.teacher).includes(input.student.mosqueId)
  );
  const pool = cross.length > 0 ? cross : candidates;
  const stuAge =
    typeof input.student.age === 'number' && Number.isFinite(input.student.age)
      ? input.student.age
      : null;
  pool.sort((a, b) => {
    const ageDiffA = stuAge !== null && a.meanAge !== null ? Math.abs(stuAge - a.meanAge) * 1.5 : 0;
    const ageDiffB = stuAge !== null && b.meanAge !== null ? Math.abs(stuAge - b.meanAge) * 1.5 : 0;
    return a.juzSum + ageDiffA - (b.juzSum + ageDiffB);
  });

  const chosen = pool[0];
  if (!chosen.teacher.temporaryHalqaName) {
    const { data: updatedTeacher } = await supabase
      .from('platform_users')
      .update({ temporary_halqa_name: chosen.sahabaName })
      .eq('id', chosen.teacher.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (updatedTeacher) {
      const mappedT = mapDbUser(updatedTeacher);
      broadcastComplexTableEvent(mappedT.complexId, 'platform_users', 'upsert', {
        id: mappedT.id,
        record: mappedT,
      });
    }
  }

  const nowIso = new Date().toISOString();
  const nextAttStatus: AttendanceStatus =
    input.keepAttendanceStatus ||
    (input.student.attendanceStatus === 'متأخر' ? 'متأخر' : 'حاضر');

  const basePatch: Record<string, unknown> = {
    attendance_status: nextAttStatus,
    temporary_halqa_name: chosen.sahabaName,
    temporary_teacher_id: chosen.teacher.id,
    assigned_committee: `حلقة ${chosen.sahabaName}`,
    late_delivered: false,
    delivery_verified_at: input.markTransferring ? null : nowIso,
  };
  const stuPatch: Record<string, unknown> = input.markTransferring
    ? { ...basePatch, committee_transfer_status: 'transferring' }
    : basePatch;

  let upd = await supabase
    .from('platform_users')
    .update(stuPatch)
    .eq('id', input.student.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (upd.error && isSchemaError(upd.error)) {
    upd = await supabase
      .from('platform_users')
      .update(basePatch)
      .eq('id', input.student.id)
      .select('*')
      .maybeSingle<DbUserRow>();
  }

  if (upd.error) {
    return { error: formatDbError(upd.error, 'تعذر توزيع الطالب المتأخر.') };
  }

  if (upd.data) {
    const mapped = mapDbUser(upd.data);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }

  return {
    data: {
      sahabaName: chosen.sahabaName,
      teacherName: chosen.teacher.name,
      teacherId: chosen.teacher.id,
    },
  };
}

export async function rebalanceLateTeacherStudents(input: {
  complexId: string;
  absentTeacher: UserProfile;
  allStudents: UserProfile[];
  presentTeachers: UserProfile[];
}): Promise<ServiceResult<number>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const affected = input.allStudents.filter(
    (s) => s.temporaryTeacherId === input.absentTeacher.id && !s.returnedAt
  );
  const poolTeachers = input.presentTeachers.filter((t) => t.id !== input.absentTeacher.id);
  if (affected.length === 0 || poolTeachers.length === 0) {
    return { data: 0 };
  }

  const workingStudents = [...input.allStudents];
  let moved = 0;
  for (const stu of affected) {
    const res = await assignSingleLateStudent({
      complexId: input.complexId,
      student: stu,
      allStudents: workingStudents,
      presentTeachers: poolTeachers,
      markTransferring: true,
    });
    if (res.data) {
      moved++;
      const nowIso = new Date().toISOString();
      const idx = workingStudents.findIndex((x) => x.id === stu.id);
      if (idx >= 0) {
        workingStudents[idx] = {
          ...workingStudents[idx],
          temporaryTeacherId: res.data.teacherId,
          temporaryHalqaName: res.data.sahabaName,
        };
      }

      await resetStudentPaceTelemetryAndClearStumble({
        complexId: input.complexId,
        studentId: stu.id,
        stopPage: stu.recitationStopPage ?? null,
      });

      await closeOpenStudentTransfers(input.complexId, stu.id, nowIso);

      const targetHalqaLabel = `حلقة ${res.data.sahabaName}`;
      const { data: taskRow } = await supabase
        .from('supervisor_tasks')
        .insert({
          complex_id: input.complexId,
          title: `توجيه طالب لمعلم بديل: ${stu.name}`,
          description: `بسبب تأخر ${input.absentTeacher.name}، وجّه الطالب إلى ${targetHalqaLabel} (الشيخ ${res.data.teacherName}).`,
          task_type: 'late_student',
          target_halqa_name: targetHalqaLabel,
          target_student_id: stu.id,
          status: 'pending',
        })
        .select('*')
        .maybeSingle<DbTaskRow>();
      if (taskRow) {
        const mappedTask = mapDbTask(taskRow);
        broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
      }

      const { data: trRow } = await supabase
        .from('student_transfers')
        .insert({
          complex_id: input.complexId,
          student_id: stu.id,
          from_halqa_id: stu.halqaId || null,
          to_halqa_id: null,
          teacher_id: res.data.teacherId,
          task_id: taskRow?.id || null,
          status: 'transferring',
          requested_at: nowIso,
        })
        .select('*')
        .maybeSingle<DbTransferRow>();
      if (trRow) {
        const mappedTr = mapDbTransfer(trRow);
        broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
          id: mappedTr.id,
          record: mappedTr,
        });
      }
    }
  }
  return { data: moved };
}

export async function recordEarlyStudentReturn(input: {
  complexId: string;
  student: UserProfile;
  mode: 'parent' | 'teacher' | 'bus';
  returnedWith: string;
  recordedByName: string;
  waitingReplacementStudent?: UserProfile | null;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();

  const patch: Record<string, unknown> = {
    returned_at: nowIso,
    returned_with: input.returnedWith,
    return_recorded_by: input.recordedByName,
    trip_status: 'عاد',
  };

  if (input.mode === 'parent') {
    patch.temporary_halqa_name = null;
    patch.temporary_teacher_id = null;
  }

  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update(patch)
    .eq('id', input.student.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تسجيل العودة المبكرة للطالب.'),
      schemaMissing: isSchemaError(error),
    };
  }

  if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }

  if (input.mode === 'parent' && input.waitingReplacementStudent) {
    const { data: taskRow } = await supabase
      .from('supervisor_tasks')
      .insert({
        complex_id: input.complexId,
        title: `إحضار طالب بديل بعد انصراف ${input.student.name}`,
        description: `غادر الطالب مبكراً مع ولي أمره؛ يرجى اصطحاب الطالب «${input.waitingReplacementStudent.name}» لاستكمال التسميع.`,
        task_type: 'early_return_replace',
        target_halqa_name: input.student.temporaryHalqaName || 'اللجنة',
        target_student_id: input.waitingReplacementStudent.id,
        status: 'pending',
      })
      .select('*')
      .maybeSingle<DbTaskRow>();
    if (taskRow) {
      const mappedTask = mapDbTask(taskRow);
      broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
    }
  }

  return {};
}

export const STUDENT_TRANSFER_TIMEOUT_MS = 4 * 60 * 1000;
export const STUDENT_TRANSFER_TIMEOUT_REASON = 'استغرق أكثر من 4 دقائق في نقل الطالب';

export function isStudentTransferTask(task: {
  taskType?: TaskType | null;
  targetStudentId?: string | null;
  title?: string | null;
}): boolean {
  const tType = task.taskType || 'general';
  if (tType === 'idle_sheikh' || tType === 'teacher_request') return false;
  if (
    tType === 'committee_transfer' ||
    tType === 'late_student' ||
    tType === 'early_return_replace'
  ) {
    return true;
  }
  const title = (task.title || '').trim();
  if (
    task.targetStudentId &&
    (title.includes('نقل') ||
      title.includes('توجيه طالب') ||
      title.includes('إحضار') ||
      title.includes('إرجاع'))
  ) {
    return true;
  }
  return title.includes('نقل') && title.includes('طالب');
}

function readLocalTaskFailures(complexId: string): TaskFailureRecord[] {
  try {
    const raw = localStorage.getItem(`qd_task_failures_${complexId}`);
    if (!raw) return [];
    return parseTaskFailureArray(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeLocalTaskFailures(complexId: string, list: TaskFailureRecord[]): void {
  try {
    localStorage.setItem(`qd_task_failures_${complexId}`, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export async function fetchComplexTaskFailuresOnly(
  complexId: string
): Promise<TaskFailureRecord[]> {
  if (!supabase || !complexId) return readLocalTaskFailures(complexId);
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', `supervisor_task_failures:${complexId}`)
    .maybeSingle<{ value: string }>();

  if (error) {
    return readLocalTaskFailures(complexId);
  }
  if (!data?.value) {
    writeLocalTaskFailures(complexId, []);
    return [];
  }
  try {
    const parsed = parseTaskFailureArray(JSON.parse(data.value));
    writeLocalTaskFailures(complexId, parsed);
    return parsed;
  } catch {
    return [];
  }
}

async function appendComplexTaskFailure(
  complexId: string,
  failure: TaskFailureRecord,
  existingTaskRow?: DbTaskRow
): Promise<TaskFailureRecord[]> {
  const currentList = await fetchComplexTaskFailuresOnly(complexId);
  const dedupKey = `${failure.taskId}::${failure.adminId}::${failure.claimedAt}`;
  const alreadyExists = currentList.some(
    (f) => `${f.taskId}::${f.adminId}::${f.claimedAt}` === dedupKey
  );
  const nextList = alreadyExists ? currentList : [failure, ...currentList];
  writeLocalTaskFailures(complexId, nextList);

  if (supabase) {
    await supabase.from('app_settings').upsert(
      {
        key: `supervisor_task_failures:${complexId}`,
        value: JSON.stringify(nextList),
        description: `Failed admin transfer task attempts for complex ${complexId}`,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );

    const existingOnRow = parseTaskFailureArray(existingTaskRow?.failed_attempts);
    const mergedRowList = existingOnRow.some(
      (f) => `${f.taskId}::${f.adminId}::${f.claimedAt}` === dedupKey
    )
      ? existingOnRow
      : [failure, ...existingOnRow];

    const colPatchRes = await supabase
      .from('supervisor_tasks')
      .update({ failed_attempts: mergedRowList })
      .eq('id', failure.taskId);
    if (colPatchRes.error && !isSchemaError(colPatchRes.error)) {
      // Ignore optional column errors gracefully; app_settings remains authoritative
    }
  }

  return nextList;
}

export function getAdminPriorTaskFailure(
  task: {
    id: string;
    taskType?: TaskType | null;
    targetStudentId?: string | null;
    targetHalqaName?: string | null;
    title?: string | null;
    failedAttempts?: TaskFailureRecord[];
  },
  adminId: string,
  allFailures: TaskFailureRecord[] = []
): TaskFailureRecord | null {
  if (!adminId) return null;
  const candidates = [...(task.failedAttempts || []), ...allFailures];
  const direct = candidates.find((f) => f.adminId === adminId && f.taskId === task.id);
  return direct || null;
}

export async function failTimedOutTransferTask(input: {
  taskId: string;
  complexId?: string;
  adminId?: string | null;
  claimedAt?: string | null;
  reason?: string;
  forceImmediate?: boolean;
}): Promise<
  ServiceResult<SupervisorTaskRecord> & {
    failureRecord?: TaskFailureRecord;
    alreadyHandled?: boolean;
  }
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { data: existingRow, error: fetchErr } = await supabase
    .from('supervisor_tasks')
    .select('*')
    .eq('id', input.taskId)
    .maybeSingle<DbTaskRow>();

  if (fetchErr || !existingRow) {
    return { alreadyHandled: true };
  }

  if (existingRow.status !== 'doing' || !existingRow.assigned_to_id || !existingRow.claimed_at) {
    return { alreadyHandled: true, data: mapDbTask(existingRow) };
  }

  if (input.adminId && existingRow.assigned_to_id !== input.adminId) {
    return { alreadyHandled: true, data: mapDbTask(existingRow) };
  }
  if (input.claimedAt && existingRow.claimed_at !== input.claimedAt) {
    return { alreadyHandled: true, data: mapDbTask(existingRow) };
  }

  if (
    !isStudentTransferTask({
      taskType: existingRow.task_type,
      targetStudentId: existingRow.target_student_id,
      title: existingRow.title,
    })
  ) {
    return { alreadyHandled: true, data: mapDbTask(existingRow) };
  }

  const claimedMs = new Date(existingRow.claimed_at).getTime();
  const elapsedMs = Date.now() - claimedMs;
  if (!input.forceImmediate && (!Number.isFinite(claimedMs) || elapsedMs < STUDENT_TRANSFER_TIMEOUT_MS - 300)) {
    return { alreadyHandled: true, data: mapDbTask(existingRow) };
  }

  const failingAdminId = existingRow.assigned_to_id;
  const failingClaimedAt = existingRow.claimed_at;
  const nowIso = new Date().toISOString();

  const { data: adminRow } = await supabase
    .from('platform_users')
    .select('name')
    .eq('id', failingAdminId)
    .maybeSingle<{ name: string }>();

  // Atomic conditional reset back to 'pending' so ONLY ONE client creates the failure record and re-queues the task
  const { data: resetRow, error: resetErr } = await supabase
    .from('supervisor_tasks')
    .update({
      status: 'pending',
      assigned_to_id: null,
      claimed_at: null,
    })
    .eq('id', existingRow.id)
    .eq('status', 'doing')
    .eq('assigned_to_id', failingAdminId)
    .eq('claimed_at', failingClaimedAt)
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (resetErr) {
    return {
      error: formatDbError(resetErr, 'تعذر تحديث حالة المهمة بعد انتهاء الوقت.'),
      schemaMissing: isSchemaError(resetErr),
    };
  }

  if (!resetRow) {
    // Another browser tab already revoked this timed-out task milliseconds earlier
    return { alreadyHandled: true };
  }

  // Release transfer ownership back to open queue while student remains 'transferring'
  if (existingRow.target_student_id || existingRow.task_type === 'committee_transfer') {
    const { data: releasedTransfers } = await supabase
      .from('student_transfers')
      .update({ admin_staff_id: null })
      .eq('complex_id', existingRow.complex_id)
      .eq('status', 'transferring')
      .eq('admin_staff_id', failingAdminId)
      .or(
        existingRow.target_student_id
          ? `task_id.eq.${existingRow.id},student_id.eq.${existingRow.target_student_id}`
          : `task_id.eq.${existingRow.id}`
      )
      .select('*');

    for (const tr of (releasedTransfers || []) as DbTransferRow[]) {
      const mappedTr = mapDbTransfer(tr);
      broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
        id: mappedTr.id,
        record: mappedTr,
      });
    }
  }

  const failureRecord: TaskFailureRecord = {
    id: `tf_${existingRow.id}_${failingAdminId}_${Date.now()}`,
    complexId: existingRow.complex_id,
    taskId: existingRow.id,
    taskTitle: existingRow.title,
    taskType: existingRow.task_type || 'committee_transfer',
    targetStudentId: existingRow.target_student_id ?? null,
    targetHalqaName: existingRow.target_halqa_name ?? null,
    adminId: failingAdminId,
    adminName: adminRow?.name || 'إداري بالمجمع',
    claimedAt: failingClaimedAt,
    failedAt: nowIso,
    durationSeconds: Math.max(241, Math.round(Math.max(elapsedMs, STUDENT_TRANSFER_TIMEOUT_MS) / 1000)),
    reason: input.reason || STUDENT_TRANSFER_TIMEOUT_REASON,
  };

  const allComplexFailures = await appendComplexTaskFailure(
    existingRow.complex_id,
    failureRecord,
    resetRow
  );

  const mappedTask = mapDbTask(resetRow);
  mappedTask.failedAttempts = allComplexFailures.filter((f) => f.taskId === mappedTask.id);

  broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
  broadcastComplexTableEvent(mappedTask.complexId, 'supervisor_tasks', 'refresh');

  return {
    data: mappedTask,
    failureRecord,
  };
}

export async function claimSupervisorTaskAtomically(
  taskId: string,
  adminId: string
): Promise<
  ServiceResult<SupervisorTaskRecord> & {
    conflict?: boolean;
    takenByName?: string;
    latestTask?: SupervisorTaskRecord;
    failedPreviously?: boolean;
    failureReason?: string;
  }
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  // Helper to resolve latest row & owner name on conflict
  const buildConflictResponse = async (fallbackMsg?: string) => {
    let takenByName = '';
    let latestTaskMapped: SupervisorTaskRecord | undefined;

    const { data: latestRow } = await supabase!
      .from('supervisor_tasks')
      .select('*')
      .eq('id', taskId)
      .maybeSingle<DbTaskRow>();

    if (latestRow) {
      latestTaskMapped = mapDbTask(latestRow);
      if (latestTaskMapped.assignedToId) {
        const { data: owner } = await supabase!
          .from('platform_users')
          .select('name')
          .eq('id', latestTaskMapped.assignedToId)
          .maybeSingle<{ name: string }>();
        if (owner?.name) takenByName = owner.name;
      }
      broadcastComplexTaskEvent(latestTaskMapped.complexId, 'upsert', {
        task: latestTaskMapped,
      });
    }

    return {
      conflict: true,
      takenByName: takenByName || undefined,
      latestTask: latestTaskMapped,
      error:
        fallbackMsg ||
        (latestTaskMapped?.status === 'done'
          ? 'تم إنجاز وإغلاق هذه المهمة بالفعل.'
          : takenByName
            ? `سبقك الإداري «${takenByName}» وأخذ هذه المهمة قبلك.`
            : 'سبقك إداري آخر وأخذ هذه المهمة قبلك.'),
    };
  };

  // Ensure the claiming admin does not already hold an active 'doing' task
  const { data: activeOwn } = await supabase
    .from('supervisor_tasks')
    .select('id')
    .eq('assigned_to_id', adminId)
    .eq('status', 'doing')
    .limit(1);

  if (activeOwn && activeOwn.length > 0) {
    return { error: 'لديك مهمة قيد التنفيذ حالياً. يرجى إنهاؤها أولاً.' };
  }

  // Check if another admin is already actively executing a transfer for the exact same student OR this admin failed it previously
  const { data: previewRow } = await supabase
    .from('supervisor_tasks')
    .select('*')
    .eq('id', taskId)
    .maybeSingle<DbTaskRow>();

  if (!previewRow) {
    return { conflict: true, error: 'هذه المهمة لم تعد متاحة.' };
  }

  const existingFailures = await fetchComplexTaskFailuresOnly(previewRow.complex_id);
  const mappedPreview = mapDbTask(previewRow);
  const priorFailure = getAdminPriorTaskFailure(mappedPreview, adminId, existingFailures);
  if (priorFailure) {
    return {
      conflict: true,
      failedPreviously: true,
      failureReason: priorFailure.reason,
      latestTask: {
        ...mappedPreview,
        failedAttempts: existingFailures.filter((f) => f.taskId === mappedPreview.id),
      },
      error: `ممنوع استلام هذه المهمة لأنك فشلت فيها سابقاً — السبب: ${priorFailure.reason}`,
    };
  }

  if (!(await isQuranDayLiveForComplex(previewRow.complex_id))) {
    await finalizeEndedQuranDayTasks(previewRow.complex_id);
    return {
      conflict: true,
      error: 'خارج وقت اليوم القرآني — تم إيقاف المهام الحالية حتى بدء اليوم القرآني.',
    };
  }

  if (previewRow.status !== 'pending' || (previewRow.assigned_to_id && previewRow.assigned_to_id !== adminId)) {
    return buildConflictResponse();
  }

  if (
    previewRow.target_student_id &&
    (previewRow.task_type === 'committee_transfer' || previewRow.task_type === 'late_student')
  ) {
    const { data: sameStudentDoing } = await supabase
      .from('supervisor_tasks')
      .select('id, assigned_to_id')
      .eq('complex_id', previewRow.complex_id)
      .eq('target_student_id', previewRow.target_student_id)
      .eq('status', 'doing')
      .neq('id', taskId)
      .limit(1)
      .maybeSingle<{ id: string; assigned_to_id: string | null }>();

    if (sameStudentDoing && sameStudentDoing.assigned_to_id !== adminId) {
      let otherName = '';
      if (sameStudentDoing.assigned_to_id) {
        const { data: owner } = await supabase
          .from('platform_users')
          .select('name')
          .eq('id', sameStudentDoing.assigned_to_id)
          .maybeSingle<{ name: string }>();
        if (owner?.name) otherName = owner.name;
      }
      // Close redundant duplicate pending task cleanly
      await supabase
        .from('supervisor_tasks')
        .update({ status: 'done', completed_at: new Date().toISOString() })
        .eq('id', taskId)
        .eq('status', 'pending');
      return buildConflictResponse(
        otherName
          ? `جاري نقل هذا الطالب حالياً مع الإداري «${otherName}» — ممنوع استلام نفس المهمة لاثنين.`
          : 'جاري نقل هذا الطالب حالياً مع إداري آخر — ممنوع استلام نفس المهمة لاثنين.'
      );
    }
  }

  const nowIso = new Date().toISOString();
  const durationsMap = await fetchComplexTaskDurationsOnly(previewRow.complex_id);
  const taskDuration =
    typeof previewRow.duration_minutes === 'number' && previewRow.duration_minutes > 0
      ? Math.round(previewRow.duration_minutes)
      : durationsMap[taskId] ?? null;
  const computedDueAt = computeTaskDueAt(nowIso, taskDuration);

  // 1. Atomic conditional claim for open/unassigned pending task (PostgreSQL serializes concurrent writers)
  const { data: openData, error: openError } = await supabase
    .from('supervisor_tasks')
    .update({
      assigned_to_id: adminId,
      status: 'doing',
      claimed_at: nowIso,
    })
    .eq('id', taskId)
    .is('assigned_to_id', null)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (openError) {
    return {
      error: formatDbError(openError, 'تعذر استلام المهمة.'),
      schemaMissing: isSchemaError(openError),
    };
  }

  if (openData) {
    const mapped: SupervisorTaskRecord = {
      ...mapDbTask(openData),
      durationMinutes: taskDuration,
      dueAt: computedDueAt || mapDbTask(openData).dueAt || null,
    };
    broadcastComplexTaskEvent(mapped.complexId, 'upsert', { task: mapped });

    // Lock matching active student_transfers ownership to this exact winning admin
    if (mapped.targetStudentId || mapped.taskType === 'committee_transfer') {
      const { data: claimedTr } = await supabase
        .from('student_transfers')
        .update({ admin_staff_id: adminId })
        .eq('complex_id', mapped.complexId)
        .eq('status', 'transferring')
        .is('admin_staff_id', null)
        .or(
          mapped.targetStudentId
            ? `task_id.eq.${mapped.id},student_id.eq.${mapped.targetStudentId}`
            : `task_id.eq.${mapped.id}`
        )
        .select('*')
        .maybeSingle<DbTransferRow>();
      if (claimedTr) {
        const mappedTr = mapDbTransfer(claimedTr);
        broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
          id: mappedTr.id,
          record: mappedTr,
        });
      }
    }

    return { data: mapped };
  }

  // 2. Atomic conditional claim for a pending task directly pre-assigned to this admin
  const { data: assignedData, error: assignedError } = await supabase
    .from('supervisor_tasks')
    .update({
      status: 'doing',
      claimed_at: nowIso,
    })
    .eq('id', taskId)
    .eq('assigned_to_id', adminId)
    .eq('status', 'pending')
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (assignedError) {
    return {
      error: formatDbError(assignedError, 'تعذر استلام المهمة.'),
      schemaMissing: isSchemaError(assignedError),
    };
  }

  if (assignedData) {
    const mapped: SupervisorTaskRecord = {
      ...mapDbTask(assignedData),
      durationMinutes: taskDuration,
      dueAt: computedDueAt || mapDbTask(assignedData).dueAt || null,
    };
    broadcastComplexTaskEvent(mapped.complexId, 'upsert', { task: mapped });
    return { data: mapped };
  }

  // 3. Lost race: task was already claimed or closed by another admin milliseconds earlier
  return buildConflictResponse();
}

export async function createLiveOperationalTask(input: {
  complexId: string;
  title: string;
  description: string;
  taskType: TaskType;
  targetHalqaName?: string;
  targetStudentId?: string | null;
  createdById?: string | null;
}): Promise<ServiceResult<SupervisorTaskRecord>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  if (!(await isQuranDayLiveForComplex(input.complexId))) {
    return { error: 'خارج وقت اليوم القرآني — تم إيقاف المهام اللحظية.' };
  }

  // Deduplicate automatic idle_sheikh / transfer tasks triggered concurrently from multiple clients
  if (input.taskType === 'idle_sheikh' && input.targetHalqaName) {
    const { data: existingIdle } = await supabase
      .from('supervisor_tasks')
      .select('*')
      .eq('complex_id', input.complexId)
      .eq('task_type', 'idle_sheikh')
      .eq('target_halqa_name', input.targetHalqaName)
      .neq('status', 'done')
      .limit(1)
      .maybeSingle<DbTaskRow>();
    if (existingIdle) {
      return { data: mapDbTask(existingIdle) };
    }
  } else if (input.targetStudentId && input.taskType === 'committee_transfer') {
    const { data: existingTransferTask } = await supabase
      .from('supervisor_tasks')
      .select('*')
      .eq('complex_id', input.complexId)
      .eq('task_type', 'committee_transfer')
      .eq('target_student_id', input.targetStudentId)
      .neq('status', 'done')
      .limit(1)
      .maybeSingle<DbTaskRow>();
    if (existingTransferTask) {
      return { data: mapDbTask(existingTransferTask) };
    }
  }

  const { data, error } = await supabase
    .from('supervisor_tasks')
    .insert({
      complex_id: input.complexId,
      title: input.title.trim(),
      description: input.description.trim(),
      task_type: input.taskType,
      target_halqa_name: input.targetHalqaName || null,
      target_student_id: input.targetStudentId || null,
      status: 'pending',
      created_by_id: input.createdById || null,
    })
    .select('*')
    .single<DbTaskRow>();

  if (error || !data) {
    return {
      error: formatDbError(error, 'تعذر إرسال المهمة اللحظية.'),
      schemaMissing: isSchemaError(error),
    };
  }
  const mapped = mapDbTask(data);
  broadcastComplexTaskEvent(mapped.complexId, 'upsert', { task: mapped });
  return { data: mapped };
}

// ============================================================================
// Educational Coordinator & Supervisor Passing Score / Ghazawat Committees
// ============================================================================

export async function updateComplexPassingPercentage(
  complexId: string,
  passingPercentage: number
): Promise<ServiceResult<number>> {
  const safe = Math.max(10, Math.min(100, Math.round(passingPercentage)));
  try {
    localStorage.setItem(`qd_pass_pct_${complexId}`, String(safe));
  } catch {
    // ignore storage errors
  }
  if (!supabase) return { data: safe };

  const { data: existing } = await supabase
    .from('quran_day_schedules')
    .select('id')
    .eq('complex_id', complexId)
    .maybeSingle();

  if (existing?.id) {
    const { data: updatedSched, error } = await supabase
      .from('quran_day_schedules')
      .update({ passing_percentage: safe, updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .select('*')
      .maybeSingle<DbScheduleRow>();
    if (error) {
      return {
        data: safe,
        error: isSchemaError(error) ? undefined : formatDbError(error, 'تعذر حفظ نسبة النجاح.'),
        schemaMissing: isSchemaError(error),
      };
    }
    if (updatedSched) {
      const mapped = mapDbSchedule(updatedSched);
      broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }
  } else {
    const now = new Date();
    const later = new Date(now.getTime() + 4 * 3600 * 1000);
    const { data: insertedSched } = await supabase
      .from('quran_day_schedules')
      .insert({
        complex_id: complexId,
        starts_at: now.toISOString(),
        ends_at: later.toISOString(),
        passing_percentage: safe,
        updated_at: now.toISOString(),
      })
      .select('*')
      .maybeSingle<DbScheduleRow>();
    if (insertedSched) {
      const mapped = mapDbSchedule(insertedSched);
      broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }
  }
  return { data: safe };
}

export function getSavedPassingPercentage(complexId: string, schedulePct?: number): number {
  if (typeof schedulePct === 'number' && Number.isFinite(schedulePct) && schedulePct >= 10) {
    return schedulePct;
  }
  try {
    const raw = localStorage.getItem(`qd_pass_pct_${complexId}`);
    if (raw) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 10 && n <= 100) return n;
    }
  } catch {
    // ignore
  }
  return 50;
}

export async function approveOrRejectStudentPlan(input: {
  studentId: string;
  decision: 'approved' | 'rejected';
  rejectionNote?: string;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const isApprove = input.decision === 'approved';
  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update({
      trip_approved: isApprove,
      plan_approval_status: input.decision,
      plan_rejection_note: isApprove ? '' : (input.rejectionNote || '').trim(),
    })
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error) {
    return {
      error: formatDbError(error, 'تعذر تحديث حالة موافقة الطالب.'),
      schemaMissing: isSchemaError(error),
    };
  }
  if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

/**
 * Automatically pairs educational coordinators into committees of 2 from DIFFERENT mosques,
 * assigns unique famous Ghazawat names (never duplicated), and suspends any unpaired
 * coordinator pending Educational Supervisor decision + sends an alert task.
 */
export async function autoDistributeCoordinatorCommittees(input: {
  complexId: string;
  coordinators: UserProfile[];
  existingCommittees: QuranCommitteeRecord[];
  mosques: MosqueRecord[];
  createdById?: string;
}): Promise<ServiceResult<{ created: number; suspended: number }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const activeCoords = input.coordinators.filter(
    (c) =>
      (c.role === 'edu_coordinator' || c.role === 'coordinator') &&
      c.isActive &&
      (c.attendanceStatus === 'حاضر' || c.attendanceStatus === 'متأخر')
  );
  if (activeCoords.length === 0) {
    return { error: 'لا يوجد منسقون تعليميون حاضرون متاحون للتوزيع حالياً.' };
  }

  const usedNames = new Set(
    input.existingCommittees.map((c) => c.name.trim().toLowerCase())
  );
  const pickCommitteeImamName = (): string => pickNextImamCommitteeName(usedNames);

  // Already assigned coordinator IDs
  const alreadyAssigned = new Set<string>();
  for (const c of input.existingCommittees) {
    if (c.status === 'متوقفة' && c.supervisorDecision === 'closed') continue;
    for (const id of c.memberIds || []) alreadyAssigned.add(id);
  }

  const pool = activeCoords.filter((c) => !alreadyAssigned.has(c.id));
  if (pool.length === 0) {
    return { error: 'جميع المنسقين التعليميين موزّعون بالفعل على لجان.' };
  }

  const mosqueNameById = new Map(input.mosques.map((m) => [m.id, m.name]));
  const pairs: UserProfile[][] = [];
  const unmatched: UserProfile[] = [];
  const remaining = [...pool];

  while (remaining.length > 0) {
    const first = remaining.shift()!;
    const firstMosqueIds = getUserMosqueIds(first);
    // Strictly prefer pairing with a coordinator whose mosques do not overlap
    const diffIdx = remaining.findIndex((other) => {
      const otherMosqueIds = getUserMosqueIds(other);
      return (
        firstMosqueIds.length > 0 &&
        otherMosqueIds.length > 0 &&
        !firstMosqueIds.some((id) => otherMosqueIds.includes(id))
      );
    });
    if (diffIdx >= 0) {
      const second = remaining.splice(diffIdx, 1)[0];
      pairs.push([first, second]);
    } else {
      unmatched.push(first);
    }
  }

  let created = 0;
  let suspended = 0;

  for (const [c1, c2] of pairs) {
    const cName = pickCommitteeImamName();
    const branchIds = Array.from(
      new Set([...getUserMosqueIds(c1), ...getUserMosqueIds(c2)])
    );
    const { data, error } = await supabase
      .from('quran_committees')
      .insert({
        complex_id: input.complexId,
        mosque_id: c1.mosqueId || branchIds[0] || null,
        name: cName,
        sheikh_names: `${c1.name}، ${c2.name}`,
        member_ids: [c1.id, c2.id],
        branch_mosque_ids: branchIds,
        lead_teacher_id: c1.id,
        supervisor_decision: 'assigned_partner',
        avg_exam_seconds: 510,
        tested_count: 0,
        status: 'نشطة',
      })
      .select('id')
      .single();

    if (!error && data) {
      created++;
      await supabase
        .from('platform_users')
        .update({ quran_committee_id: data.id, assigned_committee: cName })
        .in('id', [c1.id, c2.id]);
    }
  }

  for (const solo of unmatched) {
    const cName = pickCommitteeImamName();
    const soloMosqueIds = getUserMosqueIds(solo);
    const mName =
      soloMosqueIds.length > 0
        ? soloMosqueIds.map((id) => mosqueNameById.get(id) || 'مسجد').join('، ')
        : 'غير محدد';
    const branchIds = soloMosqueIds;
    const { data, error } = await supabase
      .from('quran_committees')
      .insert({
        complex_id: input.complexId,
        mosque_id: solo.mosqueId || null,
        name: cName,
        sheikh_names: solo.name,
        member_ids: [solo.id],
        branch_mosque_ids: branchIds,
        lead_teacher_id: solo.id,
        supervisor_decision: 'pending',
        avg_exam_seconds: 510,
        tested_count: 0,
        status: 'متوقفة',
      })
      .select('id')
      .single();

    if (!error && data) {
      created++;
      suspended++;
      await supabase
        .from('platform_users')
        .update({ quran_committee_id: data.id, assigned_committee: cName })
        .eq('id', solo.id);

      // Direct notification/alert for Educational Supervisor
      const { data: taskRow } = await supabase
        .from('supervisor_tasks')
        .insert({
          complex_id: input.complexId,
          title: `تعليق ${cName} — نقص منسق ثانٍ`,
          description: `المنسق ${solo.name} (${mName}) بدون منسق شريك من مسجد آخر. اللجنة معطلة حتى يصدر المشرف التعليمي قراراً (إكمال بمنسق واحد، تعيين كادر بديل، أو إغلاق اللجنة).`,
          task_type: 'general',
          target_halqa_name: cName,
          status: 'pending',
          created_by_id: input.createdById || null,
        })
        .select('*')
        .maybeSingle<DbTaskRow>();
      if (taskRow) {
        const mappedTask = mapDbTask(taskRow);
        broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
      }
    }
  }

  if (created > 0) {
    broadcastComplexTableEvent(input.complexId, 'quran_committees', 'refresh');
    broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');
  }

  return { data: { created, suspended } };
}

export async function assignNewlyArrivedCoordinatorToCommittee(input: {
  complexId: string;
  arrivingCoordinator: UserProfile;
  allUsers: UserProfile[];
  existingCommittees: QuranCommitteeRecord[];
  mosques: MosqueRecord[];
  createdById?: string | null;
}): Promise<
  ServiceResult<{
    committeeName: string;
    mode: 'paired' | 'solo';
    movedStudents: number;
    studentNames: string[];
  }>
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();
  const nextCoordStatus: AttendanceStatus =
    input.arrivingCoordinator.attendanceStatus === 'متأخر' ? 'متأخر' : 'حاضر';

  // 1. Mark coordinator arrived while preserving حاضر/متأخر status
  if (input.arrivingCoordinator.attendanceStatus === 'غائب') {
    const { data: uRow } = await supabase
      .from('platform_users')
      .update({ attendance_status: nextCoordStatus })
      .eq('id', input.arrivingCoordinator.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (uRow) {
      const mappedU = mapDbUser(uRow);
      broadcastComplexTableEvent(mappedU.complexId, 'platform_users', 'upsert', {
        id: mappedU.id,
        record: mappedU,
      });
    }
  }

  // 2. Check if already assigned to an active non-closed committee
  const alreadyComm = input.existingCommittees.find(
    (c) =>
      c.supervisorDecision !== 'closed' &&
      (c.memberIds || []).includes(input.arrivingCoordinator.id)
  );
  if (alreadyComm) {
    return {
      data: {
        committeeName: alreadyComm.name,
        mode: (alreadyComm.memberIds?.length || 0) >= 2 ? 'paired' : 'solo',
        movedStudents: 0,
        studentNames: [],
      },
    };
  }

  // 3. Look for an unpaired pending committee from a DIFFERENT mosque to pair
  const arrivingMosqueIds = getUserMosqueIds(input.arrivingCoordinator);
  const openSoloCommittee = input.existingCommittees.find((c) => {
    if (c.supervisorDecision === 'closed' || c.supervisorDecision === 'continue_solo') return false;
    const members = c.memberIds || [];
    if (members.length !== 1) return false;
    const soloMember = input.allUsers.find((u) => u.id === members[0]);
    const soloMosqueIds = soloMember
      ? getUserMosqueIds(soloMember)
      : c.mosqueId
        ? [c.mosqueId]
        : [];
    if (soloMosqueIds.length === 0 || arrivingMosqueIds.length === 0) return true;
    return !soloMosqueIds.some((id) => arrivingMosqueIds.includes(id));
  });

  if (openSoloCommittee) {
    const nextIds = Array.from(
      new Set([...(openSoloCommittee.memberIds || []), input.arrivingCoordinator.id])
    );
    const nextNames = openSoloCommittee.sheikhNames
      ? `${openSoloCommittee.sheikhNames}، ${input.arrivingCoordinator.name}`
      : input.arrivingCoordinator.name;
    const nextBranches = Array.from(
      new Set(
        [
          ...(openSoloCommittee.branchMosqueIds || []),
          ...(openSoloCommittee.mosqueId ? [openSoloCommittee.mosqueId] : []),
          ...arrivingMosqueIds,
        ].filter((id): id is string => Boolean(id))
      )
    );
    const nextStatus: CommitteeStatus =
      openSoloCommittee.status === 'تسميع جارٍ' ? 'تسميع جارٍ' : 'نشطة';

    const { data: updatedC, error } = await updateQuranCommitteeWithActivityFallback(
      openSoloCommittee.id,
      {
        member_ids: nextIds,
        sheikh_names: nextNames,
        branch_mosque_ids: nextBranches,
        status: nextStatus,
        supervisor_decision: 'assigned_partner',
        last_activity_at: nowIso,
      }
    );

    if (error) return { error: formatDbError(error, 'تعذر ضم المنسق للجنة القائمة.') };

    if (updatedC) {
      const mappedC = mapDbCommittee(updatedC);
      broadcastComplexTableEvent(mappedC.complexId, 'quran_committees', 'upsert', {
        id: mappedC.id,
        record: mappedC,
      });
    }

    const { data: updatedCoord } = await supabase
      .from('platform_users')
      .update({
        attendance_status: nextCoordStatus,
        quran_committee_id: openSoloCommittee.id,
        assigned_committee: openSoloCommittee.name,
      })
      .eq('id', input.arrivingCoordinator.id)
      .select('*')
      .maybeSingle<DbUserRow>();

    if (updatedCoord) {
      const mappedCoord = mapDbUser(updatedCoord);
      broadcastComplexTableEvent(mappedCoord.complexId, 'platform_users', 'upsert', {
        id: mappedCoord.id,
        record: mappedCoord,
      });
    }

    return {
      data: {
        committeeName: openSoloCommittee.name,
        mode: 'paired',
        movedStudents: 0,
        studentNames: [],
      },
    };
  }

  // 4. Create a standalone solo Four-Imams committee & evenly relieve the most crowded committees
  //    while STRICTLY blocking any students from coordinator's own mosque OR halqa.
  const usedNames = new Set(
    input.existingCommittees.map((c) => c.name.trim().toLowerCase())
  );
  const cName = pickNextImamCommitteeName(usedNames);

  const branchIds = arrivingMosqueIds;

  const { data: newCommRow, error: commErr } = await supabase
    .from('quran_committees')
    .insert({
      complex_id: input.complexId,
      mosque_id: arrivingMosqueIds[0] || input.arrivingCoordinator.mosqueId || null,
      name: cName,
      sheikh_names: input.arrivingCoordinator.name,
      member_ids: [input.arrivingCoordinator.id],
      branch_mosque_ids: branchIds,
      lead_teacher_id: input.arrivingCoordinator.id,
      supervisor_decision: 'continue_solo',
      avg_exam_seconds: 510,
      tested_count: 0,
      status: 'نشطة',
      last_activity_at: nowIso,
    })
    .select('*')
    .single<DbCommitteeRow>();

  if (commErr || !newCommRow) {
    return { error: formatDbError(commErr, 'تعذر إنشاء لجنة للمنسق المتأخر.') };
  }

  const mappedNewComm = mapDbCommittee(newCommRow);
  broadcastComplexTableEvent(mappedNewComm.complexId, 'quran_committees', 'upsert', {
    id: mappedNewComm.id,
    record: mappedNewComm,
  });

  const { data: updatedCoord } = await supabase
    .from('platform_users')
    .update({
      attendance_status: nextCoordStatus,
      quran_committee_id: mappedNewComm.id,
      assigned_committee: cName,
    })
    .eq('id', input.arrivingCoordinator.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (updatedCoord) {
    const mappedCoord = mapDbUser(updatedCoord);
    broadcastComplexTableEvent(mappedCoord.complexId, 'platform_users', 'upsert', {
      id: mappedCoord.id,
      record: mappedCoord,
    });
  }

  const activeTestingIds = new Set(
    input.existingCommittees
      .map((c) => c.currentlyRecitingStudentId)
      .filter((id): id is string => Boolean(id))
  );

  const coordMosqueIdSet = new Set(arrivingMosqueIds);
  const coordHalqaId = input.arrivingCoordinator.halqaId || '';

  // Count total load across all existing active committees for fair round-robin relief
  const donorTotalLoadMap = new Map<string, number>();
  for (const s of input.allUsers) {
    if (
      s.role === 'student' &&
      s.isActive &&
      (s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر') &&
      s.tripApproved !== false &&
      !s.returnedAt &&
      !s.hasTested &&
      s.quranCommitteeId
    ) {
      donorTotalLoadMap.set(s.quranCommitteeId, (donorTotalLoadMap.get(s.quranCommitteeId) || 0) + 1);
    }
  }

  // Pull students ready for exam STRICTLY from OTHER mosques AND OTHER halaqat (never coordinator's own!)
  const otherMosqueWaiting = input.allUsers.filter(
    (s) =>
      s.role === 'student' &&
      s.isActive &&
      (s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر') &&
      s.tripApproved !== false &&
      !s.returnedAt &&
      !s.hasTested &&
      s.recitationStatus === 'سمّع كاملاً' &&
      s.committeeTransferStatus !== 'transferring' &&
      !activeTestingIds.has(s.id) &&
      (!s.mosqueId || !coordMosqueIdSet.has(s.mosqueId)) &&
      (!coordHalqaId || s.halqaId !== coordHalqaId)
  );

  const activeCommCount =
    input.existingCommittees.filter((c) => c.supervisorDecision !== 'closed').length + 1;
  const maxMove = Math.max(
    1,
    Math.min(4, Math.floor(otherMosqueWaiting.length / Math.max(1, activeCommCount)) || 1)
  );

  // Even round-robin relief: on each step pick 1 student from whichever donor committee currently has the highest load
  const pickedStudentIds = new Set<string>();
  const studentsToMove: UserProfile[] = [];

  for (let round = 0; round < maxMove; round++) {
    const candidates = otherMosqueWaiting.filter((s) => {
      if (pickedStudentIds.has(s.id)) return false;
      if (s.quranCommitteeId) {
        return (donorTotalLoadMap.get(s.quranCommitteeId) || 0) >= 2;
      }
      return true;
    });
    if (candidates.length === 0) break;

    candidates.sort((a, b) => {
      const loadA = a.quranCommitteeId ? donorTotalLoadMap.get(a.quranCommitteeId) || 0 : 99;
      const loadB = b.quranCommitteeId ? donorTotalLoadMap.get(b.quranCommitteeId) || 0 : 99;
      return loadB - loadA;
    });

    const chosenStu = candidates[0];
    pickedStudentIds.add(chosenStu.id);
    if (chosenStu.quranCommitteeId) {
      donorTotalLoadMap.set(
        chosenStu.quranCommitteeId,
        Math.max(0, (donorTotalLoadMap.get(chosenStu.quranCommitteeId) || 1) - 1)
      );
    }
    studentsToMove.push(chosenStu);
  }

  let movedStudents = 0;
  const studentNames: string[] = [];

  for (const stu of studentsToMove) {
    const fromLabel =
      stu.assignedCommittee && !stu.assignedCommittee.startsWith('حلقة')
        ? stu.assignedCommittee.startsWith('لجنة ')
          ? stu.assignedCommittee
          : `لجنة ${stu.assignedCommittee}`
        : stu.temporaryHalqaName
          ? `حلقة ${stu.temporaryHalqaName}`
          : 'مقره الحالي';

    let stuRes = await supabase
      .from('platform_users')
      .update({
        quran_committee_id: mappedNewComm.id,
        assigned_committee: cName,
        committee_transfer_status: 'transferring',
        late_delivered: false,
      })
      .eq('id', stu.id)
      .select('*')
      .maybeSingle<DbUserRow>();

    if (stuRes.error && isSchemaError(stuRes.error)) {
      stuRes = await supabase
        .from('platform_users')
        .update({
          quran_committee_id: mappedNewComm.id,
          assigned_committee: cName,
          late_delivered: false,
        })
        .eq('id', stu.id)
        .select('*')
        .maybeSingle<DbUserRow>();
    }

    if (stuRes.data) {
      movedStudents++;
      studentNames.push(stu.name);
      const mappedStu = mapDbUser(stuRes.data);
      broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
        id: mappedStu.id,
        record: mappedStu,
      });

      const { data: taskRow } = await supabase
        .from('supervisor_tasks')
        .insert({
          complex_id: input.complexId,
          title: `نقل طالب إلى ${cName}: ${stu.name}`,
          description: `تم تفعيل «${cName}» للمنسق المتأخر «${input.arrivingCoordinator.name}»؛ يرجى نقل الطالب «${stu.name}» من ${fromLabel} إلى ${cName}.`,
          task_type: 'committee_transfer',
          target_halqa_name: cName,
          target_student_id: stu.id,
          status: 'pending',
          created_by_id: input.createdById || null,
        })
        .select('*')
        .maybeSingle<DbTaskRow>();

      if (taskRow) {
        const mappedTask = mapDbTask(taskRow);
        broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
      }

      await closeOpenStudentTransfers(input.complexId, stu.id, nowIso);

      const { data: trRow } = await supabase
        .from('student_transfers')
        .insert({
          complex_id: input.complexId,
          student_id: stu.id,
          from_halqa_id: stu.halqaId || null,
          to_halqa_id: null,
          task_id: taskRow?.id || null,
          status: 'transferring',
          requested_at: nowIso,
        })
        .select('*')
        .maybeSingle<DbTransferRow>();

      if (trRow) {
        const mappedTr = mapDbTransfer(trRow);
        broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
          id: mappedTr.id,
          record: mappedTr,
        });
      }
    }
  }

  return {
    data: {
      committeeName: cName,
      mode: 'solo',
      movedStudents,
      studentNames,
    },
  };
}

export async function applyCommitteeSupervisorDecision(input: {
  committee: QuranCommitteeRecord;
  decision: 'continue_solo' | 'assigned_partner' | 'closed';
  partnerUser?: UserProfile;
  otherActiveCommittees?: QuranCommitteeRecord[];
  committeeStudents?: UserProfile[];
}): Promise<ServiceResult<{ reassignedStudents: number }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  if (input.decision === 'continue_solo') {
    const nowIso = new Date().toISOString();
    const { data: updatedC, error } = await updateQuranCommitteeWithActivityFallback(
      input.committee.id,
      {
        status: 'نشطة',
        supervisor_decision: 'continue_solo',
        last_activity_at: nowIso,
      }
    );
    if (error) return { error: formatDbError(error, 'تعذر تفعيل اللجنة بمنسق واحد.') };
    const updatedCommittee = updatedC ? mapDbCommittee(updatedC) : {
      ...input.committee,
      status: 'نشطة' as CommitteeStatus,
      supervisorDecision: 'continue_solo' as const,
    };
    if (updatedC) {
      broadcastComplexTableEvent(updatedCommittee.complexId, 'quran_committees', 'upsert', {
        id: updatedCommittee.id,
        record: updatedCommittee,
      });
    }
    void resolveOpenIdleTasksForTargets(input.committee.complexId, [input.committee.name]);

    // Enforce strict solo isolation: relocate any unfinished students from own mosque/halqa out of this solo committee
    let reassignedCount = 0;
    const [{ data: complexUserRows }, { data: complexCommRows }] = await Promise.all([
      supabase.from('platform_users').select('*').eq('complex_id', input.committee.complexId),
      supabase.from('quran_committees').select('*').eq('complex_id', input.committee.complexId),
    ]);
    const allComplexUsers = ((complexUserRows || []) as DbUserRow[]).map(mapDbUser);
    const allComplexComms = ((complexCommRows || []) as DbCommitteeRow[]).map(mapDbCommittee);

    const conflictingStudents = allComplexUsers.filter(
      (s) =>
        s.role === 'student' &&
        !s.returnedAt &&
        !s.hasTested &&
        s.committeeTransferStatus !== 'returning' &&
        (s.quranCommitteeId === input.committee.id ||
          (!s.quranCommitteeId && s.assignedCommittee === input.committee.name)) &&
        isStudentBlockedFromCommittee(s, updatedCommittee, allComplexUsers)
    );

    if (conflictingStudents.length > 0) {
      const candidateTargets = allComplexComms.filter((c) => {
        if (c.id === input.committee.id) return false;
        if (c.supervisorDecision === 'closed' || c.status === 'متوقفة') return false;
        const info = resolveSoloCommitteeConstraints(c, allComplexUsers);
        if (c.supervisorDecision === 'pending' && info.memberCount < 2) return false;
        return true;
      });

      const loadByCommId = new Map<string, number>();
      for (const c of candidateTargets) {
        const cnt = allComplexUsers.filter(
          (u) =>
            u.role === 'student' &&
            !u.returnedAt &&
            !u.hasTested &&
            u.quranCommitteeId === c.id
        ).length;
        loadByCommId.set(c.id, cnt);
      }

      for (const stu of conflictingStudents) {
        const eligibleTargets = candidateTargets
          .filter((t) => !isStudentBlockedFromCommittee(stu, t, allComplexUsers))
          .sort((a, b) => {
            const infoA = resolveSoloCommitteeConstraints(a, allComplexUsers);
            const infoB = resolveSoloCommitteeConstraints(b, allComplexUsers);
            if (infoA.isSolo !== infoB.isSolo) return infoA.isSolo ? 1 : -1;
            return (loadByCommId.get(a.id) || 0) - (loadByCommId.get(b.id) || 0);
          });
        const dest = eligibleTargets[0] || null;
        if (dest) {
          loadByCommId.set(dest.id, (loadByCommId.get(dest.id) || 0) + 1);
          const nextTransferStatus =
            stu.committeeTransferStatus === 'arrived' || stu.committeeTransferStatus === 'transferring'
              ? 'transferring'
              : stu.committeeTransferStatus;
          const updRes = await supabase
            .from('platform_users')
            .update({
              quran_committee_id: dest.id,
              assigned_committee: dest.name,
              ...(nextTransferStatus ? { committee_transfer_status: nextTransferStatus } : {}),
            })
            .eq('id', stu.id)
            .select('*')
            .maybeSingle<DbUserRow>();
          if (!updRes.error && updRes.data) {
            reassignedCount++;
            const mappedStu = mapDbUser(updRes.data);
            broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
              id: mappedStu.id,
              record: mappedStu,
            });
            if (nextTransferStatus === 'transferring') {
              await closeOpenStudentTransfers(input.committee.complexId, stu.id, nowIso);
              const destLabel = dest.name.startsWith('لجنة') ? dest.name : `لجنة ${dest.name}`;
              const fromLabel = input.committee.name.startsWith('لجنة')
                ? input.committee.name
                : `لجنة ${input.committee.name}`;
              const { data: taskRow } = await supabase
                .from('supervisor_tasks')
                .insert({
                  complex_id: input.committee.complexId,
                  title: `نقل طالب من ${fromLabel} إلى ${destLabel}: ${stu.name}`,
                  description: `أصبحت ${fromLabel} فردية، ويُمنع اختبار الطالب من نفس مسجده بها؛ يرجى نقل الطالب «${stu.name}» إلى ${destLabel}.`,
                  task_type: 'committee_transfer',
                  target_halqa_name: destLabel,
                  target_student_id: stu.id,
                  status: 'pending',
                })
                .select('*')
                .maybeSingle<DbTaskRow>();
              if (taskRow) {
                const mappedTask = mapDbTask(taskRow);
                broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
              }
            }
          }
        }
      }
      if (reassignedCount > 0) {
        broadcastComplexTableEvent(input.committee.complexId, 'platform_users', 'refresh');
      }
    }

    return { data: { reassignedStudents: reassignedCount } };
  }

  if (input.decision === 'assigned_partner') {
    if (!input.partnerUser) return { error: 'يرجى اختيار الكادر البديل لتعيينه في اللجنة.' };
    const nextIds = Array.from(new Set([...(input.committee.memberIds || []), input.partnerUser.id]));
    const nextNames = input.committee.sheikhNames
      ? `${input.committee.sheikhNames}، ${input.partnerUser.name}`
      : input.partnerUser.name;
    const nextBranches = Array.from(
      new Set(
        [
          ...(input.committee.branchMosqueIds || []),
          ...(input.committee.mosqueId ? [input.committee.mosqueId] : []),
          ...getUserMosqueIds(input.partnerUser),
        ].filter((id): id is string => Boolean(id))
      )
    );

    const { data: updatedC, error } = await updateQuranCommitteeWithActivityFallback(
      input.committee.id,
      {
        member_ids: nextIds,
        sheikh_names: nextNames,
        branch_mosque_ids: nextBranches,
        status: 'نشطة',
        supervisor_decision: 'assigned_partner',
        last_activity_at: new Date().toISOString(),
      }
    );
    if (error) return { error: formatDbError(error, 'تعذر تعيين الكادر البديل.') };
    if (updatedC) {
      const mapped = mapDbCommittee(updatedC);
      broadcastComplexTableEvent(mapped.complexId, 'quran_committees', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }

    const { data: updatedPartner } = await supabase
      .from('platform_users')
      .update({
        quran_committee_id: input.committee.id,
        assigned_committee: input.committee.name,
      })
      .eq('id', input.partnerUser.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (updatedPartner) {
      const mappedU = mapDbUser(updatedPartner);
      broadcastComplexTableEvent(mappedU.complexId, 'platform_users', 'upsert', {
        id: mappedU.id,
        record: mappedU,
      });
    }

    void resolveOpenIdleTasksForTargets(input.committee.complexId, [input.committee.name]);
    return { data: { reassignedStudents: 0 } };
  }

  // decision === 'closed' -> close committee & redistribute waiting students across active committees
  const { data: closedC, error } = await updateQuranCommitteeWithActivityFallback(
    input.committee.id,
    {
      status: 'متوقفة',
      supervisor_decision: 'closed',
      currently_reciting_student_id: null,
      live_session: null,
      last_activity_at: new Date().toISOString(),
    }
  );
  if (error) return { error: formatDbError(error, 'تعذر إغلاق اللجنة.') };
  if (closedC) {
    const mapped = mapDbCommittee(closedC);
    broadcastComplexTableEvent(mapped.complexId, 'quran_committees', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  void resolveOpenIdleTasksForTargets(input.committee.complexId, [input.committee.name]);

  const [{ data: complexUserRows }, { data: complexCommRows }] = await Promise.all([
    supabase.from('platform_users').select('*').eq('complex_id', input.committee.complexId),
    supabase.from('quran_committees').select('*').eq('complex_id', input.committee.complexId),
  ]);
  const allComplexUsers = ((complexUserRows || []) as DbUserRow[]).map(mapDbUser);
  const dbActiveTargets = ((complexCommRows || []) as DbCommitteeRow[])
    .map(mapDbCommittee)
    .filter((c) => {
      if (c.id === input.committee.id) return false;
      if (c.supervisorDecision === 'closed' || c.status === 'متوقفة') return false;
      const info = resolveSoloCommitteeConstraints(c, allComplexUsers);
      if (c.supervisorDecision === 'pending' && info.memberCount < 2) return false;
      return true;
    });

  const waiting = (
    allComplexUsers.length > 0
      ? allComplexUsers.filter(
          (s) =>
            s.role === 'student' &&
            !s.returnedAt &&
            !s.hasTested &&
            s.committeeTransferStatus !== 'returning' &&
            (s.quranCommitteeId === input.committee.id ||
              (!s.quranCommitteeId && s.assignedCommittee === input.committee.name))
        )
      : (input.committeeStudents || []).filter(
          (s) => !s.hasTested && !s.returnedAt && s.committeeTransferStatus !== 'returning'
        )
  );
  const targets =
    dbActiveTargets.length > 0
      ? dbActiveTargets
      : (input.otherActiveCommittees || []).filter(
          (c) => c.id !== input.committee.id && c.supervisorDecision !== 'closed'
        );

  let reassigned = 0;
  if (waiting.length > 0 && targets.length > 0) {
    for (let i = 0; i < waiting.length; i++) {
      const stu = waiting[i];
      // Strictly exclude any solo committee from the student's own mosque/halqa
      const eligibleTargets = targets.filter(
        (t) => !isStudentBlockedFromCommittee(stu, t, allComplexUsers)
      );
      if (eligibleTargets.length === 0) continue;
      // Prefer paired committees or a committee whose branches include this student's mosque
      const matchingBranch = eligibleTargets.find(
        (t) => stu.mosqueId && (t.branchMosqueIds || []).includes(stu.mosqueId)
      );
      const dest = matchingBranch || eligibleTargets[i % eligibleTargets.length];
      const { data: uRow, error: uErr } = await supabase
        .from('platform_users')
        .update({
          quran_committee_id: dest.id,
          assigned_committee: dest.name,
        })
        .eq('id', stu.id)
        .select('*')
        .maybeSingle<DbUserRow>();
      if (!uErr) {
        reassigned++;
        if (uRow) {
          const mappedStu = mapDbUser(uRow);
          broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
            id: mappedStu.id,
            record: mappedStu,
          });
        }
      }
    }
    if (reassigned > 0) {
      broadcastComplexTableEvent(input.committee.complexId, 'platform_users', 'refresh');
    }
  }

  return { data: { reassignedStudents: reassigned } };
}

export async function updateCommitteeLiveSession(
  committeeId: string,
  session: CommitteeLiveSession | null,
  meta?: {
    currentlyRecitingStudentId?: string | null;
    currentAskerName?: string;
    currentQuestion?: string;
    status?: CommitteeStatus;
    examStartedAt?: string | null;
  }
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const patch: Record<string, unknown> = {
    live_session: session,
    last_activity_at: new Date().toISOString(),
  };
  if (meta?.currentlyRecitingStudentId !== undefined) {
    patch.currently_reciting_student_id = meta.currentlyRecitingStudentId;
  }
  if (meta?.currentAskerName !== undefined) {
    patch.current_asker_name = meta.currentAskerName;
  }
  if (meta?.currentQuestion !== undefined) {
    patch.current_question = meta.currentQuestion;
  }
  if (meta?.status !== undefined) {
    patch.status = meta.status;
  }

  const { data: updatedC, error, schemaMissing } =
    await updateQuranCommitteeWithActivityFallback(committeeId, patch);
  if (error) {
    return {
      error: formatDbError(error, 'تعذر مزامنة جلسة الاختبار.'),
      schemaMissing,
    };
  }
  if (updatedC) {
    const mapped = mapDbCommittee(updatedC);
    broadcastComplexTableEvent(mapped.complexId, 'quran_committees', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
    if (meta?.status !== 'متوقفة') {
      void resolveOpenIdleTasksForTargets(mapped.complexId, [mapped.name]);
    }
    if (meta?.currentlyRecitingStudentId && (meta?.examStartedAt || session?.startedAt)) {
      const startedAt = meta?.examStartedAt || session?.startedAt || new Date().toISOString();
      await saveStudentHonorTiming({
        complexId: mapped.complexId,
        studentId: meta.currentlyRecitingStudentId,
        examStartedAt: startedAt,
      });
    }
  }
  return {};
}

export async function finalizeCommitteeExamResult(input: {
  complexId: string;
  committee: QuranCommitteeRecord;
  student: UserProfile;
  session: CommitteeLiveSession;
  passedAll: boolean;
  finalPercent: number;
  failedUnits: string[];
  durationSeconds: number;
  createdById: string;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const nowIso = new Date().toISOString();
  const prevCount = input.committee.testedCount || 0;
  const prevAvg = input.committee.avgExamSeconds || 510;
  const exactDur = Math.max(1, Math.round(input.durationSeconds));
  const clampedDur = Math.max(60, Math.min(3600, exactDur));
  const nextCount = prevCount + 1;
  const nextAvg = Math.round((prevAvg * prevCount + clampedDur) / nextCount);
  const examStartedAt = input.student.examStartedAt || input.session.startedAt || nowIso;

  const destHalqaRaw = (input.student.temporaryHalqaName || input.student.halqaName || '').trim();
  const destHalqaDisplay = destHalqaRaw
    ? destHalqaRaw.startsWith('حلقة ')
      ? destHalqaRaw
      : `حلقة ${destHalqaRaw}`
    : 'حلقته';

  const summaryNote = input.passedAll
    ? `اجتاز جميع أجزاء/أوجه الاختبار بنجاح (${input.finalPercent}%).`
    : `لم يجتز في: ${input.failedUnits.join('، ')} (${input.finalPercent}%) — يُراجع فقط ما تعثر فيه.`;

  const stuUpdatePatch: Record<string, unknown> = {
    has_tested: true,
    recitation_status: input.passedAll ? 'سمّع كاملاً' : 'لم يبدأ',
    exam_score: input.finalPercent,
    exam_questions: input.session.recordedQuestions,
    exam_mistakes: input.session.recordedMistakes,
    exam_evaluations: input.session.recordedEvaluations,
    exam_overall_note: summaryNote,
    failed_parts: input.passedAll ? [] : input.failedUnits,
    committee_transfer_status: input.passedAll ? 'idle' : 'returning',
    assigned_committee: input.passedAll ? input.committee.name : destHalqaDisplay,
    exam_started_at: examStartedAt,
    exam_ended_at: nowIso,
    exam_duration_seconds: exactDur,
  };

  let { data: updatedStu, error: stuErr } = await supabase
    .from('platform_users')
    .update(stuUpdatePatch)
    .eq('id', input.student.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (stuErr && isSchemaError(stuErr)) {
    delete stuUpdatePatch.exam_started_at;
    delete stuUpdatePatch.exam_ended_at;
    delete stuUpdatePatch.exam_duration_seconds;
    const fbStu = await supabase
      .from('platform_users')
      .update(stuUpdatePatch)
      .eq('id', input.student.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    updatedStu = fbStu.data;
    stuErr = fbStu.error;
  }

  if (stuErr) {
    return { error: formatDbError(stuErr, 'تعذر حفظ نتيجة اختبار الطالب.') };
  }

  await saveStudentHonorTiming({
    complexId: input.complexId,
    studentId: input.student.id,
    examStartedAt,
    examEndedAt: nowIso,
    examDurationSeconds: exactDur,
    skipUserUpdate: true,
  });

  if (updatedStu) {
    const mappedStu = mapDbUser(updatedStu);
    mappedStu.examStartedAt = mappedStu.examStartedAt || examStartedAt;
    mappedStu.examEndedAt = mappedStu.examEndedAt || nowIso;
    mappedStu.examDurationSeconds = mappedStu.examDurationSeconds ?? exactDur;
    broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
      id: mappedStu.id,
      record: mappedStu,
    });
  }

  const { data: updatedC } = await updateQuranCommitteeWithActivityFallback(
    input.committee.id,
    {
      currently_reciting_student_id: null,
      current_question: '',
      avg_exam_seconds: nextAvg,
      tested_count: nextCount,
      status: 'نشطة',
      live_session: {
        ...input.session,
        finished: true,
        finishedAt: nowIso,
        passedAll: input.passedAll,
        failedUnits: input.failedUnits,
        finalPercent: input.finalPercent,
      },
      last_activity_at: nowIso,
    }
  );
  if (updatedC) {
    const mappedC = mapDbCommittee(updatedC);
    broadcastComplexTableEvent(mappedC.complexId, 'quran_committees', 'upsert', {
      id: mappedC.id,
      record: mappedC,
    });
  }

  void resolveOpenIdleTasksForTargets(input.complexId, [input.committee.name]);

  // If failed in any part, dispatch automatic Admin Staff transfer task back to the student's halqa
  if (!input.passedAll) {
    const { data: taskRow } = await supabase
      .from('supervisor_tasks')
      .insert({
        complex_id: input.complexId,
        title: `إرجاع طالب متعثر لحلقته: ${input.student.name}`,
        description: `لم يجتز الطالب «${input.student.name}» في ${input.committee.name} — الأجزاء/الأوجه المطلوب مراجعتها فقط: ${input.failedUnits.join('، ')}. يرجى نقله إلى ${destHalqaDisplay}.`,
        task_type: 'committee_transfer',
        target_halqa_name: destHalqaDisplay,
        target_student_id: input.student.id,
        status: 'pending',
        created_by_id: input.createdById,
      })
      .select('*')
      .maybeSingle<DbTaskRow>();
    if (taskRow) {
      const mappedTask = mapDbTask(taskRow);
      broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
    }

    await closeOpenStudentTransfers(input.complexId, input.student.id, nowIso);

    const { data: trRow } = await supabase
      .from('student_transfers')
      .insert({
        complex_id: input.complexId,
        student_id: input.student.id,
        from_halqa_id: input.student.halqaId || null,
        to_halqa_id: null,
        teacher_id: input.student.temporaryTeacherId || null,
        task_id: taskRow?.id || null,
        status: 'transferring',
        requested_at: nowIso,
      })
      .select('*')
      .maybeSingle<DbTransferRow>();
    if (trRow) {
      const mappedTr = mapDbTransfer(trRow);
      broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
        id: mappedTr.id,
        record: mappedTr,
      });
    }
  }

  return {};
}

export async function markStudentCommitteeTransfer(
  studentId: string,
  status: 'idle' | 'transferring' | 'arrived' | 'returning'
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update({ committee_transfer_status: status })
    .eq('id', studentId)
    .select('*')
    .maybeSingle<DbUserRow>();
  if (error) return { error: formatDbError(error, 'تعذر تحديث حالة نقل الطالب للجنة.') };
  if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}




// ============================================================================
// Teacher Workspace — Nominations, Recitation Bookmarks, Live Broadcast,
// Schedule End/Extend & Distribution Lock
// ============================================================================

export function getSavedDistributionConfirmed(complexId: string): boolean {
  try {
    return localStorage.getItem(`qd_dist_confirmed_${complexId}`) === '1';
  } catch {
    return false;
  }
}

export async function setQuranDayDistributionStatus(
  complexId: string,
  status: DistributionStatus
): Promise<ServiceResult> {
  try {
    localStorage.setItem(`qd_dist_status_${complexId}`, status);
    if (status === 'ready') {
      localStorage.setItem(`qd_dist_confirmed_${complexId}`, '1');
    } else if (status === 'idle') {
      localStorage.setItem(`qd_dist_confirmed_${complexId}`, '0');
    }
  } catch {
    // ignore storage errors
  }
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();
  const [schedRes] = await Promise.all([
    supabase
      .from('quran_day_schedules')
      .update({
        distribution_status: status,
        ...(status === 'ready' ? { distribution_confirmed: true } : {}),
        updated_at: nowIso,
      })
      .eq('complex_id', complexId)
      .select('*')
      .maybeSingle<DbScheduleRow>(),
    supabase.from('app_settings').upsert(
      {
        key: `complex_dist_status:${complexId}`,
        value: status,
        description: `Distribution status state for complex ${complexId}`,
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    ),
  ]);

  const { data: updatedSched, error } = schedRes;
  if (error && !isSchemaError(error)) {
    return { error: formatDbError(error, 'تعذر تحديث حالة التوزيع.') };
  }
  if (updatedSched) {
    const mapped = mapDbSchedule(updatedSched);
    mapped.distributionStatus = status;
    broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  } else {
    broadcastComplexTableEvent(complexId, 'quran_day_schedules', 'refresh');
  }
  return {};
}

export async function setQuranDayDistributionConfirmed(
  complexId: string,
  confirmed: boolean
): Promise<ServiceResult> {
  const nextStatus: DistributionStatus = confirmed ? 'ready' : 'idle';
  try {
    localStorage.setItem(`qd_dist_confirmed_${complexId}`, confirmed ? '1' : '0');
    localStorage.setItem(`qd_dist_status_${complexId}`, nextStatus);
  } catch {
    // ignore storage errors
  }
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();
  const [schedUpdateRes] = await Promise.all([
    supabase
      .from('quran_day_schedules')
      .update({
        distribution_confirmed: confirmed,
        distribution_status: nextStatus,
        updated_at: nowIso,
      })
      .eq('complex_id', complexId)
      .select('*')
      .maybeSingle<DbScheduleRow>(),
    supabase.from('app_settings').upsert(
      [
        {
          key: `complex_dist_confirmed:${complexId}`,
          value: confirmed ? '1' : '0',
          description: `Distribution confirmed state for complex ${complexId}`,
          updated_at: nowIso,
        },
        {
          key: `complex_dist_status:${complexId}`,
          value: nextStatus,
          description: `Distribution status state for complex ${complexId}`,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'key' }
    ),
  ]);

  let { data: updatedSched, error } = schedUpdateRes;
  if (error && isSchemaError(error)) {
    const fb = await supabase
      .from('quran_day_schedules')
      .update({
        distribution_confirmed: confirmed,
        updated_at: nowIso,
      })
      .eq('complex_id', complexId)
      .select('*')
      .maybeSingle<DbScheduleRow>();
    updatedSched = fb.data;
    error = fb.error;
  }

  if (error && !isSchemaError(error)) {
    return { error: formatDbError(error, 'تعذر تحديث حالة تأكيد التوزيع.') };
  }
  if (updatedSched) {
    const mapped = mapDbSchedule(updatedSched);
    mapped.distributionConfirmed = confirmed;
    mapped.distributionStatus = nextStatus;
    broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  } else {
    broadcastComplexTableEvent(complexId, 'quran_day_schedules', 'refresh');
  }
  return {};
}

export async function endQuranDayNow(
  complexId: string
): Promise<ServiceResult<QuranDayArchiveRecord | null>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowMinusSec = new Date(Date.now() - 1000).toISOString();

  // Archive the current day snapshot before closing the schedule (keep all operational data intact)
  const archiveRes = await archiveCurrentQuranDay(complexId, {
    endsAt: nowMinusSec,
  });

  await setGlobalActiveQuranDayArchive(complexId, null, { broadcast: false });

  const { data: updatedSched, error } = await supabase
    .from('quran_day_schedules')
    .update({
      ends_at: nowMinusSec,
      updated_at: new Date().toISOString(),
    })
    .eq('complex_id', complexId)
    .select('*')
    .maybeSingle<DbScheduleRow>();

  if (error) {
    return { error: formatDbError(error, 'تعذر إنهاء اليوم القرآني.') };
  }
  if (updatedSched) {
    const mapped = mapDbSchedule(updatedSched);
    broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  await finalizeEndedQuranDayTasks(complexId);
  broadcastComplexTableEvent(complexId, 'quran_day_archives', 'refresh');
  return { data: archiveRes.data ?? null };
}

export async function extendQuranDaySchedule(
  complexId: string,
  currentEndsAtIso: string,
  addMinutes: number
): Promise<ServiceResult<{ endsAt: string }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const mins = Math.max(1, Math.min(720, Math.round(addMinutes)));
  const baseMs = Math.max(Date.now(), new Date(currentEndsAtIso).getTime());
  const nextEndsAt = new Date(baseMs + mins * 60000).toISOString();

  const { data: updatedSched, error } = await supabase
    .from('quran_day_schedules')
    .update({
      ends_at: nextEndsAt,
      updated_at: new Date().toISOString(),
    })
    .eq('complex_id', complexId)
    .select('*')
    .maybeSingle<DbScheduleRow>();

  if (error) {
    return { error: formatDbError(error, 'تعذر تمديد وقت اليوم القرآني.') };
  }
  if (updatedSched) {
    const mapped = mapDbSchedule(updatedSched);
    broadcastComplexTableEvent(mapped.complexId, 'quran_day_schedules', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return { data: { endsAt: nextEndsAt } };
}

export async function submitTeacherStudentNomination(input: {
  studentId: string;
  trackLabel: string;
  planMode: 'juz' | 'pages';
  startSurah: number;
  startAyah: number;
  endSurah: number;
  endAyah: number;
  startPage: number;
  endPage: number;
  pagesCount: number;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const fullPayload = {
    track: input.trackLabel,
    plan_mode: input.planMode,
    plan_approval_status: 'pending' as const,
    plan_rejection_note: null,
    trip_approved: false,
    plan_start_surah: input.startSurah,
    plan_start_ayah: input.startAyah,
    plan_end_surah: input.endSurah,
    plan_end_ayah: input.endAyah,
    plan_start_page: input.startPage,
    plan_end_page: input.endPage,
    plan_pages_count: input.pagesCount,
    recitation_stop_surah: input.startSurah,
    recitation_stop_ayah: input.startAyah,
    recitation_stop_page: input.startPage,
  };

  try {
    localStorage.setItem(
      `qd_plan_range_${input.studentId}`,
      JSON.stringify({
        startSurah: input.startSurah,
        startAyah: input.startAyah,
        endSurah: input.endSurah,
        endAyah: input.endAyah,
        startPage: input.startPage,
        endPage: input.endPage,
        pagesCount: input.pagesCount,
      })
    );
  } catch {
    // ignore
  }

  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update(fullPayload)
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error && isSchemaError(error)) {
    const fb = await supabase
      .from('platform_users')
      .update({
        track: input.trackLabel,
        plan_mode: input.planMode,
        plan_approval_status: 'pending',
        plan_rejection_note: null,
        trip_approved: false,
      })
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (fb.error) {
      return { error: formatDbError(fb.error, 'تعذر إرسال ترشيح الطالب للمنسق التعليمي.') };
    }
    if (fb.data) {
      const mapped = mapDbUser(fb.data);
      broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }
    return {};
  }

  if (error) {
    return { error: formatDbError(error, 'تعذر إرسال ترشيح الطالب للمنسق التعليمي.') };
  }
  if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

export async function excludeTeacherStudentNomination(
  studentId: string
): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update({
      plan_approval_status: 'excluded',
      trip_approved: false,
    })
    .eq('id', studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error) {
    const fb = await supabase
      .from('platform_users')
      .update({ trip_approved: false })
      .eq('id', studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (fb.error) {
      return { error: formatDbError(fb.error, 'تعذر إلغاء ترشيح الطالب.') };
    }
    if (fb.data) {
      const mapped = mapDbUser(fb.data);
      broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }
  } else if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

export async function setTeacherActiveRecitation(input: {
  teacherId: string;
  studentId: string | null;
  surahName?: string;
  pageNumber?: number | null;
  recitationStartedAt?: string | null;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { data: updatedTeacher, error } = await supabase
    .from('platform_users')
    .update({
      active_reciting_student_id: input.studentId,
      active_reciting_surah: input.studentId ? input.surahName || '' : null,
      active_reciting_page: input.studentId ? input.pageNumber ?? null : null,
    })
    .eq('id', input.teacherId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error && !isSchemaError(error)) {
    return { error: formatDbError(error, 'تعذر تحديث حالة التسميع المباشر.') };
  }
  let resolvedComplexId = '';
  if (updatedTeacher) {
    const mappedT = mapDbUser(updatedTeacher);
    resolvedComplexId = mappedT.complexId || '';
    broadcastComplexTableEvent(mappedT.complexId, 'platform_users', 'upsert', {
      id: mappedT.id,
      record: mappedT,
    });
    if (input.studentId) {
      const halqaTargets: Array<string | null | undefined> = [
        mappedT.temporaryHalqaName,
        mappedT.halqaName,
      ];
      if (mappedT.complexId) {
        const { data: stuRow } = await supabase
          .from('platform_users')
          .select('temporary_halqa_name, halqa_name')
          .eq('id', input.studentId)
          .maybeSingle<{ temporary_halqa_name?: string | null; halqa_name?: string | null }>();
        if (stuRow) {
          halqaTargets.push(stuRow.temporary_halqa_name, stuRow.halqa_name);
        }
        void resolveOpenIdleTasksForTargets(mappedT.complexId, halqaTargets);
      }
    }
  }

  if (input.studentId) {
    const startIso = input.recitationStartedAt || new Date().toISOString();
    const stuPatch: Record<string, unknown> = {
      recitation_status: 'قيد التسميع',
      recitation_started_at: startIso,
    };
    let stuRes = await supabase
      .from('platform_users')
      .update(stuPatch)
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();

    if (stuRes.error && isSchemaError(stuRes.error)) {
      stuRes = await supabase
        .from('platform_users')
        .update({ recitation_status: 'قيد التسميع' })
        .eq('id', input.studentId)
        .select('*')
        .maybeSingle<DbUserRow>();
    }
    if (stuRes.data) {
      const mappedS = mapDbUser(stuRes.data);
      mappedS.recitationStartedAt = mappedS.recitationStartedAt || startIso;
      const cid = mappedS.complexId || resolvedComplexId;
      if (cid) {
        await saveStudentHonorTiming({
          complexId: cid,
          studentId: input.studentId,
          recitationStartedAt: startIso,
          preserveExistingStart: true,
          skipUserUpdate: true,
        });
      }
      broadcastComplexTableEvent(mappedS.complexId, 'platform_users', 'upsert', {
        id: mappedS.id,
        record: mappedS,
      });
    }
  }

  return {};
}

export async function saveStudentRecitationReview(input: {
  teacherId: string;
  studentId: string;
  stopSurah: number;
  stopAyah: number;
  stopPage: number;
  recitationStartedAt?: string | null;
  recitationEndedAt?: string | null;
  recitationDurationSeconds?: number | null;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  try {
    localStorage.setItem(
      `qd_stop_${input.studentId}`,
      JSON.stringify({
        stopSurah: input.stopSurah,
        stopAyah: input.stopAyah,
        stopPage: input.stopPage,
      })
    );
  } catch {
    // ignore
  }

  const endedAt = input.recitationEndedAt || new Date().toISOString();
  const patch: Record<string, unknown> = {
    recitation_stop_surah: input.stopSurah,
    recitation_stop_ayah: input.stopAyah,
    recitation_stop_page: input.stopPage,
    recitation_status: 'قيد التسميع',
    recitation_ended_at: endedAt,
  };
  if (input.recitationStartedAt) {
    patch.recitation_started_at = input.recitationStartedAt;
  }
  if (
    typeof input.recitationDurationSeconds === 'number' &&
    Number.isFinite(input.recitationDurationSeconds)
  ) {
    patch.recitation_duration_seconds = Math.max(
      1,
      Math.round(input.recitationDurationSeconds)
    );
  }

  let { data: updatedStu, error } = await supabase
    .from('platform_users')
    .update(patch)
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error && isSchemaError(error)) {
    delete patch.recitation_started_at;
    delete patch.recitation_ended_at;
    delete patch.recitation_duration_seconds;
    const fb = await supabase
      .from('platform_users')
      .update(patch)
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
    updatedStu = fb.data;
    error = fb.error;
  }

  if (error && !isSchemaError(error)) {
    return { error: formatDbError(error, 'تعذر حفظ موضع الوقوف للطالب.') };
  }
  if (updatedStu) {
    const mappedS = mapDbUser(updatedStu);
    if (input.recitationStartedAt && !mappedS.recitationStartedAt) {
      mappedS.recitationStartedAt = input.recitationStartedAt;
    }
    mappedS.recitationEndedAt = mappedS.recitationEndedAt || endedAt;
    if (
      typeof input.recitationDurationSeconds === 'number' &&
      (mappedS.recitationDurationSeconds === null ||
        mappedS.recitationDurationSeconds === undefined)
    ) {
      mappedS.recitationDurationSeconds = Math.max(
        1,
        Math.round(input.recitationDurationSeconds)
      );
    }
    if (mappedS.complexId) {
      await saveStudentHonorTiming({
        complexId: mappedS.complexId,
        studentId: mappedS.id,
        recitationStartedAt: input.recitationStartedAt || mappedS.recitationStartedAt || undefined,
        recitationEndedAt: endedAt,
        recitationDurationSeconds:
          typeof input.recitationDurationSeconds === 'number'
            ? Math.max(1, Math.round(input.recitationDurationSeconds))
            : undefined,
        preserveExistingStart: true,
        skipUserUpdate: true,
      });
      void resolveOpenIdleTasksForTargets(mappedS.complexId, [
        mappedS.temporaryHalqaName,
        mappedS.halqaName,
      ]);
    }
    broadcastComplexTableEvent(mappedS.complexId, 'platform_users', 'upsert', {
      id: mappedS.id,
      record: mappedS,
    });
  }

  await setTeacherActiveRecitation({ teacherId: input.teacherId, studentId: null });
  return {};
}

async function fetchComplexRecitationTelemetryState(complexId: string): Promise<{
  telemetryMap: Record<string, StudentRecitationTelemetry>;
  clearedAtMs: Record<string, number>;
}> {
  const result: Record<string, StudentRecitationTelemetry> = {};
  const clearedAtMs: Record<string, number> = {};
  let resetMs = 0;

  const mergeClearedMap = (rawCleared: unknown) => {
    if (!rawCleared || typeof rawCleared !== 'object' || Array.isArray(rawCleared)) return;
    for (const [sid, iso] of Object.entries(rawCleared as Record<string, unknown>)) {
      if (typeof iso !== 'string') continue;
      const ms = new Date(iso).getTime();
      if (!Number.isFinite(ms)) continue;
      if (resetMs > 0 && ms < resetMs) continue;
      if (!clearedAtMs[sid] || ms > clearedAtMs[sid]) {
        clearedAtMs[sid] = ms;
      }
    }
  };

  if (supabase) {
    try {
      const { data: settingsRows } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', [
          `complex_recitation_telemetry:${complexId}`,
          `quran_day_reset_epoch:${complexId}`,
        ]);

      const epochRow = (settingsRows || []).find(
        (r) => r.key === `quran_day_reset_epoch:${complexId}`
      );
      if (epochRow?.value) {
        resetMs = new Date(epochRow.value).getTime() || 0;
        try {
          const localEpoch = localStorage.getItem(`qd_reset_epoch_${complexId}`);
          if (localEpoch !== epochRow.value) {
            clearComplexLocalOperationalCaches(complexId, epochRow.value);
          }
        } catch {
          // ignore
        }
      }

      const telRow = (settingsRows || []).find(
        (r) => r.key === `complex_recitation_telemetry:${complexId}`
      );
      if (telRow?.value) {
        const parsedDb = JSON.parse(telRow.value) as Record<string, unknown>;
        if (parsedDb && typeof parsedDb === 'object') {
          mergeClearedMap(parsedDb.__clearedAt);
          for (const [sid, val] of Object.entries(parsedDb)) {
            if (sid.startsWith('__')) continue;
            const parsed = parseRecitationTelemetry(val);
            if (!parsed) continue;
            const updMs = new Date(parsed.updatedAt).getTime();
            if (resetMs > 0 && updMs < resetMs) continue;
            if (clearedAtMs[sid] && updMs < clearedAtMs[sid]) continue;
            result[sid] = parsed;
          }
        }
      }
    } catch {
      // ignore app_settings fallback failures
    }
  }

  try {
    const rawLocal = localStorage.getItem(`qd_telemetry_${complexId}`);
    if (rawLocal) {
      const parsedLocal = JSON.parse(rawLocal) as Record<string, unknown>;
      if (parsedLocal && typeof parsedLocal === 'object') {
        mergeClearedMap(parsedLocal.__clearedAt);
        for (const [sid, val] of Object.entries(parsedLocal)) {
          if (sid.startsWith('__')) continue;
          const parsed = parseRecitationTelemetry(val);
          if (!parsed) continue;
          const updMs = new Date(parsed.updatedAt).getTime();
          if (resetMs > 0 && updMs < resetMs) continue;
          if (clearedAtMs[sid] && updMs < clearedAtMs[sid]) continue;
          const prev = result[sid];
          if (!prev || updMs >= new Date(prev.updatedAt).getTime()) {
            result[sid] = parsed;
          }
        }
      }
    }
  } catch {
    // ignore local parse issues
  }

  return { telemetryMap: result, clearedAtMs };
}

async function fetchComplexRecitationTelemetryMap(
  complexId: string
): Promise<Record<string, StudentRecitationTelemetry>> {
  const { telemetryMap } = await fetchComplexRecitationTelemetryState(complexId);
  return telemetryMap;
}

export async function updateStudentRecitationTelemetry(input: {
  complexId: string;
  studentId: string;
  telemetry: StudentRecitationTelemetry;
  markCleared?: boolean;
}): Promise<ServiceResult<StudentRecitationTelemetry>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const { telemetryMap, clearedAtMs } = await fetchComplexRecitationTelemetryState(input.complexId);
  const nextCleared: Record<string, string> = {};
  for (const [sid, ms] of Object.entries(clearedAtMs)) {
    if (ms > 0) nextCleared[sid] = new Date(ms).toISOString();
  }
  if (input.markCleared) {
    nextCleared[input.studentId] = input.telemetry.updatedAt || new Date().toISOString();
  }

  telemetryMap[input.studentId] = input.telemetry;
  const serializedPayload: Record<string, unknown> = {
    ...telemetryMap,
    ...(Object.keys(nextCleared).length > 0 ? { __clearedAt: nextCleared } : {}),
  };

  try {
    localStorage.setItem(`qd_telemetry_${input.complexId}`, JSON.stringify(serializedPayload));
  } catch {
    // ignore storage quota errors
  }

  // 2. Persist into app_settings (guaranteed cross-device availability without migration dependency)
  await supabase.from('app_settings').upsert(
    {
      key: `complex_recitation_telemetry:${input.complexId}`,
      value: JSON.stringify(serializedPayload),
      description: `Recitation pace telemetry for complex ${input.complexId}`,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );

  // 3. Persist directly onto platform_users.recitation_telemetry when schema exists
  const userUpd = await supabase
    .from('platform_users')
    .update({ recitation_telemetry: input.telemetry })
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  let broadcastRecord: UserProfile | null = null;
  if (!userUpd.error && userUpd.data) {
    broadcastRecord = mapDbUser(userUpd.data);
  } else {
    const { data: rowFallback } = await supabase
      .from('platform_users')
      .select('*')
      .eq('id', input.studentId)
      .maybeSingle<DbUserRow>();
    if (rowFallback) {
      broadcastRecord = mapDbUser(rowFallback);
    }
  }

  if (broadcastRecord) {
    broadcastRecord = {
      ...broadcastRecord,
      recitationTelemetry: input.telemetry,
    };
    broadcastComplexTableEvent(input.complexId, 'platform_users', 'upsert', {
      id: broadcastRecord.id,
      record: broadcastRecord,
    });
  }

  return { data: input.telemetry };
}

export interface HonorTimingEntry {
  recitationStartedAt?: string | null;
  recitationEndedAt?: string | null;
  recitationDurationSeconds?: number | null;
  examStartedAt?: string | null;
  examEndedAt?: string | null;
  examDurationSeconds?: number | null;
  updatedAt: string;
}

function readLocalHonorTimings(complexId: string): Record<string, HonorTimingEntry> {
  try {
    const raw = localStorage.getItem(`qd_honor_timings_${complexId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, HonorTimingEntry>)
      : {};
  } catch {
    return {};
  }
}

export async function fetchComplexHonorTimingsState(
  complexId: string,
  resetMsOverride?: number
): Promise<Record<string, HonorTimingEntry>> {
  const result: Record<string, HonorTimingEntry> = {};
  let resetMs = resetMsOverride || 0;

  if (supabase) {
    try {
      const keys = [`complex_honor_timings:${complexId}`];
      if (!resetMs) keys.push(`quran_day_reset_epoch:${complexId}`);
      const { data: rows } = await supabase
        .from('app_settings')
        .select('key, value')
        .in('key', keys);
      if (Array.isArray(rows)) {
        const epochRow = rows.find((r) => r.key === `quran_day_reset_epoch:${complexId}`);
        if (epochRow?.value) {
          const ms = new Date(epochRow.value).getTime();
          if (Number.isFinite(ms)) resetMs = ms;
        }
        const honorRow = rows.find((r) => r.key === `complex_honor_timings:${complexId}`);
        if (honorRow?.value) {
          const parsed = JSON.parse(honorRow.value);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            for (const [sid, val] of Object.entries(parsed as Record<string, unknown>)) {
              if (!val || typeof val !== 'object') continue;
              const entry = val as HonorTimingEntry;
              const updMs = entry.updatedAt ? new Date(entry.updatedAt).getTime() : 0;
              if (resetMs > 0 && updMs > 0 && updMs < resetMs) continue;
              result[sid] = entry;
            }
          }
        }
      }
    } catch {
      // fallback to localStorage
    }
  }

  const localMap = readLocalHonorTimings(complexId);
  for (const [sid, entry] of Object.entries(localMap)) {
    if (!entry || typeof entry !== 'object') continue;
    const updMs = entry.updatedAt ? new Date(entry.updatedAt).getTime() : 0;
    if (resetMs > 0 && updMs > 0 && updMs < resetMs) continue;
    const prev = result[sid];
    if (!prev || updMs >= new Date(prev.updatedAt || 0).getTime()) {
      result[sid] = entry;
    }
  }

  return result;
}

export async function saveStudentHonorTiming(input: {
  complexId: string;
  studentId: string;
  recitationStartedAt?: string | null;
  recitationEndedAt?: string | null;
  recitationDurationSeconds?: number | null;
  examStartedAt?: string | null;
  examEndedAt?: string | null;
  examDurationSeconds?: number | null;
  preserveExistingStart?: boolean;
  skipUserUpdate?: boolean;
}): Promise<void> {
  if (!input.complexId || !input.studentId) return;
  const map = await fetchComplexHonorTimingsState(input.complexId);
  const existing = map[input.studentId] || { updatedAt: new Date().toISOString() };
  const nowIso = new Date().toISOString();

  const nextEntry: HonorTimingEntry = {
    ...existing,
    recitationStartedAt:
      input.preserveExistingStart && existing.recitationStartedAt
        ? existing.recitationStartedAt
        : input.recitationStartedAt !== undefined
        ? input.recitationStartedAt
        : existing.recitationStartedAt,
    recitationEndedAt:
      input.recitationEndedAt !== undefined
        ? input.recitationEndedAt
        : existing.recitationEndedAt,
    recitationDurationSeconds:
      input.recitationDurationSeconds !== undefined
        ? input.recitationDurationSeconds
        : existing.recitationDurationSeconds,
    examStartedAt:
      input.examStartedAt !== undefined ? input.examStartedAt : existing.examStartedAt,
    examEndedAt:
      input.examEndedAt !== undefined ? input.examEndedAt : existing.examEndedAt,
    examDurationSeconds:
      input.examDurationSeconds !== undefined
        ? input.examDurationSeconds
        : existing.examDurationSeconds,
    updatedAt: nowIso,
  };

  map[input.studentId] = nextEntry;
  try {
    localStorage.setItem(`qd_honor_timings_${input.complexId}`, JSON.stringify(map));
  } catch {
    // ignore
  }

  if (!supabase) return;

  await supabase.from('app_settings').upsert(
    {
      key: `complex_honor_timings:${input.complexId}`,
      value: JSON.stringify(map),
      description: `Exact recitation & exam timings for complex ${input.complexId}`,
      updated_at: nowIso,
    },
    { onConflict: 'key' }
  );

  if (!input.skipUserUpdate) {
    const patch: Record<string, unknown> = {};
    if (nextEntry.recitationStartedAt) patch.recitation_started_at = nextEntry.recitationStartedAt;
    if (nextEntry.recitationEndedAt) patch.recitation_ended_at = nextEntry.recitationEndedAt;
    if (typeof nextEntry.recitationDurationSeconds === 'number') {
      patch.recitation_duration_seconds = nextEntry.recitationDurationSeconds;
    }
    if (nextEntry.examStartedAt) patch.exam_started_at = nextEntry.examStartedAt;
    if (nextEntry.examEndedAt) patch.exam_ended_at = nextEntry.examEndedAt;
    if (typeof nextEntry.examDurationSeconds === 'number') {
      patch.exam_duration_seconds = nextEntry.examDurationSeconds;
    }
    if (Object.keys(patch).length > 0) {
      const upd = await supabase
        .from('platform_users')
        .update(patch)
        .eq('id', input.studentId)
        .select('*')
        .maybeSingle<DbUserRow>();
      if (!upd.error && upd.data) {
        const mapped = mapDbUser(upd.data);
        broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
          id: mapped.id,
          record: mapped,
        });
      }
    }
  }
}

export async function sendStudentToCommitteeExam(input: {
  complexId: string;
  teacherId: string;
  teacherName: string;
  halqaName: string;
  student: UserProfile;
  recitationStartedAt?: string | null;
  recitationEndedAt?: string | null;
  recitationDurationSeconds?: number | null;
}): Promise<ServiceResult<{ committeeName?: string; compensatedStudentName?: string }>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = input.recitationEndedAt || new Date().toISOString();
  const startedIso =
    input.recitationStartedAt ||
    input.student.recitationStartedAt ||
    input.student.recitationTelemetry?.sessions?.[0]?.startedAt ||
    null;
  const computedDurationSeconds =
    typeof input.recitationDurationSeconds === 'number' &&
    Number.isFinite(input.recitationDurationSeconds) &&
    input.recitationDurationSeconds > 0
      ? Math.max(1, Math.round(input.recitationDurationSeconds))
      : typeof input.student.recitationTelemetry?.totalDurationSeconds === 'number' &&
        input.student.recitationTelemetry.totalDurationSeconds > 0
      ? Math.max(1, Math.round(input.student.recitationTelemetry.totalDurationSeconds))
      : startedIso
      ? Math.max(
          1,
          Math.round((new Date(nowIso).getTime() - new Date(startedIso).getTime()) / 1000)
        )
      : null;

  await setTeacherActiveRecitation({ teacherId: input.teacherId, studentId: null });
  void resolveOpenIdleTasksForTargets(input.complexId, [
    input.halqaName,
    input.student.temporaryHalqaName,
  ]);

  const [{ data: commRows }, { data: complexUserRows }] = await Promise.all([
    supabase
      .from('quran_committees')
      .select('*')
      .eq('complex_id', input.complexId),
    supabase
      .from('platform_users')
      .select('*')
      .eq('complex_id', input.complexId),
  ]);

  const allCommittees = ((commRows || []) as DbCommitteeRow[]).map(mapDbCommittee);
  const allUsers = ((complexUserRows || []) as DbUserRow[]).map(mapDbUser);

  // Select eligible active committee (NEVER route a student to a solo coordinator from his own mosque or halqa!)
  const activeCommittees = allCommittees.filter((c) => {
    if (c.status === 'متوقفة' || c.supervisorDecision === 'closed') return false;
    const info = resolveSoloCommitteeConstraints(c, allUsers);
    if (c.supervisorDecision === 'pending' && info.memberCount < 2) return false;
    return true;
  });

  const eligibleCommittees = activeCommittees.filter(
    (c) => !isStudentBlockedFromCommittee(input.student, c, allUsers)
  );
  if (activeCommittees.length > 0 && eligibleCommittees.length === 0) {
    return {
      error:
        'تعذر توجيه الطالب للاختبار: اللجنة المتاحة حالياً فردية وتخص نفس مسجد أو حلقة الطالب، ويُمنع اختبار الطالب لدى منسق من مسجده في النظام الفردي.',
    };
  }

  const queueLoad = new Map<string, number>();
  for (const c of eligibleCommittees) {
    const waitingLen = allUsers.filter(
      (u) =>
        u.role === 'student' &&
        u.isActive &&
        !u.returnedAt &&
        !u.hasTested &&
        u.recitationStatus === 'سمّع كاملاً' &&
        u.quranCommitteeId === c.id
    ).length;
    queueLoad.set(c.id, waitingLen);
  }

  let targetCommittee: QuranCommitteeRecord | null = null;
  if (eligibleCommittees.length > 0) {
    const sorted = [...eligibleCommittees].sort((a, b) => {
      const loadA = queueLoad.get(a.id) || 0;
      const loadB = queueLoad.get(b.id) || 0;
      const infoA = resolveSoloCommitteeConstraints(a, allUsers);
      const infoB = resolveSoloCommitteeConstraints(b, allUsers);
      const matchA =
        input.student.mosqueId && (a.branchMosqueIds || []).includes(input.student.mosqueId)
          ? 0
          : 1;
      const matchB =
        input.student.mosqueId && (b.branchMosqueIds || []).includes(input.student.mosqueId)
          ? 0
          : 1;
      if (loadA !== loadB) return loadA - loadB;
      if (infoA.isSolo !== infoB.isSolo) return infoA.isSolo ? 1 : -1;
      return matchA - matchB;
    });
    targetCommittee = sorted[0] || null;
  }

  const destLabel = targetCommittee ? `لجنة ${targetCommittee.name}` : 'لجنة الاختبار';
  const stuPatch: Record<string, unknown> = {
    recitation_status: 'سمّع كاملاً',
    committee_transfer_status: 'transferring',
    has_tested: false,
    late_delivered: false,
    recitation_ended_at: nowIso,
  };
  if (startedIso) stuPatch.recitation_started_at = startedIso;
  if (computedDurationSeconds !== null) {
    stuPatch.recitation_duration_seconds = computedDurationSeconds;
  }
  if (targetCommittee) {
    stuPatch.quran_committee_id = targetCommittee.id;
    stuPatch.assigned_committee = targetCommittee.name;
  }

  const { data: updatedStu, error } = await supabase
    .from('platform_users')
    .update(stuPatch)
    .eq('id', input.student.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error && isSchemaError(error)) {
    const fb = await supabase
      .from('platform_users')
      .update({
        recitation_status: 'سمّع كاملاً',
        ...(targetCommittee
          ? { quran_committee_id: targetCommittee.id, assigned_committee: targetCommittee.name }
          : {}),
      })
      .eq('id', input.student.id)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (fb.error) {
      return { error: formatDbError(fb.error, 'تعذر إرسال الطالب للاختبار.') };
    }
    if (fb.data) {
      const mapped = mapDbUser(fb.data);
      mapped.recitationStartedAt = mapped.recitationStartedAt || startedIso;
      mapped.recitationEndedAt = mapped.recitationEndedAt || nowIso;
      mapped.recitationDurationSeconds = mapped.recitationDurationSeconds ?? computedDurationSeconds;
      broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }
  } else if (error) {
    return { error: formatDbError(error, 'تعذر إرسال الطالب للاختبار.') };
  } else if (updatedStu) {
    const mapped = mapDbUser(updatedStu);
    mapped.recitationStartedAt = mapped.recitationStartedAt || startedIso;
    mapped.recitationEndedAt = mapped.recitationEndedAt || nowIso;
    mapped.recitationDurationSeconds = mapped.recitationDurationSeconds ?? computedDurationSeconds;
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }

  await saveStudentHonorTiming({
    complexId: input.complexId,
    studentId: input.student.id,
    recitationStartedAt: startedIso,
    recitationEndedAt: nowIso,
    recitationDurationSeconds: computedDurationSeconds,
    preserveExistingStart: true,
    skipUserUpdate: true,
  });

  if (targetCommittee) {
    await touchCommitteeLastActivity(targetCommittee.id, nowIso);
  }

  if (await isQuranDayEndedForComplex(input.complexId)) {
    await finalizeEndedQuranDayTasks(input.complexId);
    return {};
  }

  const { data: taskRow } = await supabase
    .from('supervisor_tasks')
    .insert({
      complex_id: input.complexId,
      title: `نقل طالب إلى ${destLabel}: ${input.student.name}`,
      description: `أنهى الطالب التسميع في حلقة ${input.halqaName} مع ${input.teacherName} (${
        input.student.track || 'المقرر'
      }) — يُرجى نقله إلى ${destLabel}.`,
      task_type: 'committee_transfer',
      target_halqa_name: destLabel,
      target_student_id: input.student.id,
      status: 'pending',
      created_by_id: input.teacherId,
    })
    .select('*')
    .maybeSingle<DbTaskRow>();

  if (taskRow) {
    const mappedTask = mapDbTask(taskRow);
    broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
  }

  await closeOpenStudentTransfers(input.complexId, input.student.id, nowIso);

  const { data: trRow } = await supabase
    .from('student_transfers')
    .insert({
      complex_id: input.complexId,
      student_id: input.student.id,
      from_halqa_id: input.student.halqaId || null,
      to_halqa_id: null,
      teacher_id: input.teacherId,
      task_id: taskRow?.id || null,
      status: 'transferring',
      requested_at: nowIso,
    })
    .select('*')
    .maybeSingle<DbTransferRow>();

  if (trRow) {
    const mappedTr = mapDbTransfer(trRow);
    broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
      id: mappedTr.id,
      record: mappedTr,
    });
  }

  // Smart Halqa Compensation: check if source teacher has <= 1 unrecited student left,
  // and whether another active halqa has delayed/overloaded queue (>= 3 remaining or heavy load)
  let compensatedStudentName: string | undefined;
  const sourceRemaining = allUsers.filter(
    (u) =>
      u.role === 'student' &&
      u.isActive &&
      (u.attendanceStatus === 'حاضر' || u.attendanceStatus === 'متأخر') &&
      u.tripApproved !== false &&
      !u.returnedAt &&
      !u.hasTested &&
      u.id !== input.student.id &&
      u.temporaryTeacherId === input.teacherId &&
      u.recitationStatus !== 'سمّع كاملاً'
  );

  if (sourceRemaining.length <= 1) {
    const destTeacher = allUsers.find((u) => u.id === input.teacherId);
    const otherBuckets = new Map<
      string,
      {
        teacherName: string;
        sahabaName: string;
        remaining: UserProfile[];
        notStarted: UserProfile[];
        remainingJuz: number;
      }
    >();

    for (const u of allUsers) {
      if (
        u.role !== 'student' ||
        !u.isActive ||
        (u.attendanceStatus !== 'حاضر' && u.attendanceStatus !== 'متأخر') ||
        u.tripApproved === false ||
        u.returnedAt ||
        u.hasTested ||
        u.recitationStatus === 'سمّع كاملاً' ||
        !u.temporaryTeacherId ||
        u.temporaryTeacherId === input.teacherId ||
        u.committeeTransferStatus === 'transferring'
      ) {
        continue;
      }
      const tid = u.temporaryTeacherId;
      if (!otherBuckets.has(tid)) {
        const tObj = allUsers.find((t) => t.id === tid);
        otherBuckets.set(tid, {
          teacherName: tObj?.name || 'معلم',
          sahabaName: u.temporaryHalqaName || 'حلقة',
          remaining: [],
          notStarted: [],
          remainingJuz: 0,
        });
      }
      const b = otherBuckets.get(tid)!;
      b.remaining.push(u);
      b.remainingJuz += parseJuzCount(u.track);
      if (u.recitationStatus === 'لم يبدأ') {
        b.notStarted.push(u);
      }
    }

    const overloaded = Array.from(otherBuckets.values())
      .filter(
        (b) =>
          b.notStarted.length > 0 &&
          (b.remaining.length >= 3 || (b.remaining.length >= 2 && b.remainingJuz >= 10))
      )
      .sort((a, b) => {
        if (b.remaining.length !== a.remaining.length) {
          return b.remaining.length - a.remaining.length;
        }
        return b.remainingJuz - a.remainingJuz;
      });

    if (overloaded.length > 0) {
      const donor = overloaded[0];
      const candidates = donor.notStarted.filter(
        (s) => !destTeacher?.halqaId || s.halqaId !== destTeacher.halqaId
      );
      const picked = candidates[0] || donor.notStarted[0];
      if (picked) {
        let compRes = await supabase
          .from('platform_users')
          .update({
            temporary_teacher_id: input.teacherId,
            temporary_halqa_name: input.halqaName,
            assigned_committee: `حلقة ${input.halqaName}`,
            committee_transfer_status: 'transferring',
            late_delivered: false,
          })
          .eq('id', picked.id)
          .select('*')
          .maybeSingle<DbUserRow>();

        if (compRes.error && isSchemaError(compRes.error)) {
          compRes = await supabase
            .from('platform_users')
            .update({
              temporary_teacher_id: input.teacherId,
              temporary_halqa_name: input.halqaName,
              assigned_committee: `حلقة ${input.halqaName}`,
              late_delivered: false,
            })
            .eq('id', picked.id)
            .select('*')
            .maybeSingle<DbUserRow>();
        }

        if (compRes.data) {
          const mappedComp = mapDbUser(compRes.data);
          compensatedStudentName = mappedComp.name;
          broadcastComplexTableEvent(mappedComp.complexId, 'platform_users', 'upsert', {
            id: mappedComp.id,
            record: mappedComp,
          });

          await resetStudentPaceTelemetryAndClearStumble({
            complexId: input.complexId,
            studentId: picked.id,
            stopPage: picked.recitationStopPage ?? null,
          });

          const { data: compTask } = await supabase
            .from('supervisor_tasks')
            .insert({
              complex_id: input.complexId,
              title: `نقل طالب لتعويض حلقة ${input.halqaName}: ${picked.name}`,
              description: `بقيت أعداد قليلة في حلقة ${input.halqaName} مقابل ضغط وتأخر في حلقة ${donor.sahabaName}؛ يُرجى نقل الطالب «${picked.name}» من حلقة ${donor.sahabaName} (${donor.teacherName}) إلى حلقة ${input.halqaName} (${input.teacherName}).`,
              task_type: 'committee_transfer',
              target_halqa_name: `حلقة ${input.halqaName}`,
              target_student_id: picked.id,
              status: 'pending',
              created_by_id: input.teacherId,
            })
            .select('*')
            .maybeSingle<DbTaskRow>();

          if (compTask) {
            const mappedTask = mapDbTask(compTask);
            broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
          }

          await closeOpenStudentTransfers(input.complexId, picked.id, nowIso);

          const { data: compTr } = await supabase
            .from('student_transfers')
            .insert({
              complex_id: input.complexId,
              student_id: picked.id,
              from_halqa_id: picked.halqaId || null,
              to_halqa_id: null,
              teacher_id: input.teacherId,
              task_id: compTask?.id || null,
              status: 'transferring',
              requested_at: nowIso,
            })
            .select('*')
            .maybeSingle<DbTransferRow>();

          if (compTr) {
            const mappedTr = mapDbTransfer(compTr);
            broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
              id: mappedTr.id,
              record: mappedTr,
            });
          }
        }
      }
    }
  }

  return {
    data: {
      committeeName: targetCommittee?.name,
      compensatedStudentName,
    },
  };
}

export async function pullBusyHalqaStudentForIdleTeacher(input: {
  complexId: string;
  teacherId: string;
  teacherName: string;
  halqaName: string;
  teacherHalqaId?: string | null;
}): Promise<
  ServiceResult<{
    studentName: string;
    fromHalqaName: string;
  }>
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const nowIso = new Date().toISOString();

  const { data: complexUserRows, error: usersErr } = await supabase
    .from('platform_users')
    .select('*')
    .eq('complex_id', input.complexId)
    .eq('is_trial', false);

  if (usersErr) {
    return { error: formatDbError(usersErr, 'تعذر فحص بقية الحلقات المتاحة.') };
  }

  const allUsersSnapshot = ((complexUserRows || []) as DbUserRow[]).map(mapDbUser);
  const teacherSnapshot = allUsersSnapshot.find((u) => u.id === input.teacherId);
  const activeStuIdsToReset = new Set<string>();
  if (teacherSnapshot?.activeRecitingStudentId) {
    activeStuIdsToReset.add(teacherSnapshot.activeRecitingStudentId);
  }
  for (const u of allUsersSnapshot) {
    if (
      u.role === 'student' &&
      !u.hasTested &&
      u.recitationStatus === 'قيد التسميع' &&
      u.committeeTransferStatus !== 'transferring' &&
      u.committeeTransferStatus !== 'arrived' &&
      u.committeeTransferStatus !== 'returning' &&
      (u.temporaryTeacherId === input.teacherId || activeStuIdsToReset.has(u.id))
    ) {
      activeStuIdsToReset.add(u.id);
    }
  }

  await setTeacherActiveRecitation({ teacherId: input.teacherId, studentId: null });

  if (activeStuIdsToReset.size > 0) {
    const resetIds = Array.from(activeStuIdsToReset);
    const { data: resetRows } = await supabase
      .from('platform_users')
      .update({ recitation_status: 'لم يبدأ' })
      .in('id', resetIds)
      .select('*');

    if (Array.isArray(resetRows)) {
      for (const row of resetRows as DbUserRow[]) {
        const mappedReset = mapDbUser(row);
        broadcastComplexTableEvent(mappedReset.complexId, 'platform_users', 'upsert', {
          id: mappedReset.id,
          record: mappedReset,
        });
      }
    }
  }

  const allUsers = allUsersSnapshot.map((u) =>
    activeStuIdsToReset.has(u.id) ? { ...u, recitationStatus: 'لم يبدأ' as const } : u
  );
  const buckets = new Map<
    string,
    {
      teacherId: string;
      teacherName: string;
      halqaName: string;
      remaining: UserProfile[];
      notStarted: UserProfile[];
      remainingJuz: number;
    }
  >();

  for (const u of allUsers) {
    if (
      u.role !== 'student' ||
      !u.isActive ||
      (u.attendanceStatus !== 'حاضر' && u.attendanceStatus !== 'متأخر') ||
      u.tripApproved === false ||
      u.returnedAt ||
      u.hasTested ||
      u.recitationStatus === 'سمّع كاملاً' ||
      !u.temporaryTeacherId ||
      u.temporaryTeacherId === input.teacherId ||
      u.committeeTransferStatus === 'transferring' ||
      u.committeeTransferStatus === 'returning'
    ) {
      continue;
    }

    const tid = u.temporaryTeacherId;
    if (!buckets.has(tid)) {
      const donorTeacher = allUsers.find((t) => t.id === tid);
      buckets.set(tid, {
        teacherId: tid,
        teacherName: donorTeacher?.name || 'معلم',
        halqaName: u.temporaryHalqaName || 'حلقة',
        remaining: [],
        notStarted: [],
        remainingJuz: 0,
      });
    }
    const b = buckets.get(tid)!;
    b.remaining.push(u);
    b.remainingJuz += parseJuzCount(u.track);
    if (u.recitationStatus === 'لم يبدأ') {
      b.notStarted.push(u);
    }
  }

  // Prefer overloaded/busy halaqat (>= 2 remaining & >= 1 notStarted), falling back to any other halqa that has >= 2 remaining
  const candidateBuckets = Array.from(buckets.values())
    .filter((b) => b.notStarted.length > 0 && b.remaining.length >= 2)
    .sort((a, b) => {
      if (b.remaining.length !== a.remaining.length) {
        return b.remaining.length - a.remaining.length;
      }
      if (b.notStarted.length !== a.notStarted.length) {
        return b.notStarted.length - a.notStarted.length;
      }
      return b.remainingJuz - a.remainingJuz;
    });

  const donor = candidateBuckets[0];
  if (!donor) {
    return {
      error: 'لا توجد حالياً حلقة مضغوطة بها طلاب منتظرون لم يبدؤوا التسميع بعد.',
    };
  }

  const picked =
    donor.notStarted.find(
      (s) => !input.teacherHalqaId || s.halqaId !== input.teacherHalqaId
    ) || donor.notStarted[0];

  if (!picked) {
    return { error: 'لم يتم العثور على طالب متاح للنقل في الحلقات الأخرى.' };
  }

  const destHalqaDisplay = input.halqaName.trim()
    ? input.halqaName.trim()
    : 'الحلقة المتفرغة';

  let updRes = await supabase
    .from('platform_users')
    .update({
      temporary_teacher_id: input.teacherId,
      temporary_halqa_name: destHalqaDisplay,
      assigned_committee: `حلقة ${destHalqaDisplay}`,
      committee_transfer_status: 'transferring',
      late_delivered: false,
    })
    .eq('id', picked.id)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (updRes.error && isSchemaError(updRes.error)) {
    updRes = await supabase
      .from('platform_users')
      .update({
        temporary_teacher_id: input.teacherId,
        temporary_halqa_name: destHalqaDisplay,
        assigned_committee: `حلقة ${destHalqaDisplay}`,
        late_delivered: false,
      })
      .eq('id', picked.id)
      .select('*')
      .maybeSingle<DbUserRow>();
  }

  if (updRes.error) {
    return { error: formatDbError(updRes.error, 'تعذر نقل الطالب من الحلقة المضغوطة.') };
  }

  if (updRes.data) {
    const mappedStu = mapDbUser(updRes.data);
    broadcastComplexTableEvent(mappedStu.complexId, 'platform_users', 'upsert', {
      id: mappedStu.id,
      record: mappedStu,
    });
  }

  await resetStudentPaceTelemetryAndClearStumble({
    complexId: input.complexId,
    studentId: picked.id,
    stopPage: picked.recitationStopPage ?? null,
  });

  if (!(await isQuranDayEndedForComplex(input.complexId))) {
    const { data: taskRow } = await supabase
      .from('supervisor_tasks')
      .insert({
        complex_id: input.complexId,
        title: `نقل طالب لتفرغ المعلم (حلقة ${destHalqaDisplay}): ${picked.name}`,
        description: `تم طلب طالب لعدم وجود طالب جاهز حالياً في حلقة ${destHalqaDisplay}؛ يُرجى نقل الطالب «${picked.name}» من حلقة ${donor.halqaName} (${donor.teacherName}) إلى حلقة ${destHalqaDisplay} (${input.teacherName}).`,
        task_type: 'committee_transfer',
        target_halqa_name: `حلقة ${destHalqaDisplay}`,
        target_student_id: picked.id,
        status: 'pending',
        created_by_id: input.teacherId,
      })
      .select('*')
      .maybeSingle<DbTaskRow>();

    if (taskRow) {
      const mappedTask = mapDbTask(taskRow);
      broadcastComplexTaskEvent(mappedTask.complexId, 'upsert', { task: mappedTask });
    }

    await closeOpenStudentTransfers(input.complexId, picked.id, nowIso);

    const { data: trRow } = await supabase
      .from('student_transfers')
      .insert({
        complex_id: input.complexId,
        student_id: picked.id,
        from_halqa_id: picked.halqaId || null,
        to_halqa_id: null,
        teacher_id: input.teacherId,
        task_id: taskRow?.id || null,
        status: 'transferring',
        requested_at: nowIso,
      })
      .select('*')
      .maybeSingle<DbTransferRow>();

    if (trRow) {
      const mappedTr = mapDbTransfer(trRow);
      broadcastComplexTableEvent(mappedTr.complexId, 'student_transfers', 'upsert', {
        id: mappedTr.id,
        record: mappedTr,
      });
    }
  }

  return {
    data: {
      studentName: picked.name,
      fromHalqaName: donor.halqaName,
    },
  };
}

// ============================================================================
// Parent Self-Delivery Choice & Admin Supervisor Student Return / Un-nomination
// ============================================================================

async function removeStudentFromAllComplexBuses(
  complexId: string,
  studentId: string
): Promise<void> {
  if (!supabase) return;
  const { data: busRows } = await supabase
    .from('transport_buses')
    .select('id, passenger_ids')
    .eq('complex_id', complexId);

  if (!Array.isArray(busRows)) return;

  for (const row of busRows as Array<{ id: string; passenger_ids: unknown }>) {
    const ids = Array.isArray(row.passenger_ids)
      ? row.passenger_ids.filter((x): x is string => typeof x === 'string')
      : [];
    if (ids.includes(studentId)) {
      const nextIds = ids.filter((x) => x !== studentId);
      const { data: updatedBus } = await supabase
        .from('transport_buses')
        .update({ passenger_ids: nextIds })
        .eq('id', row.id)
        .select('*')
        .maybeSingle<DbBusRow>();
      if (updatedBus) {
        const mappedBus = mapDbBus(updatedBus);
        broadcastComplexTableEvent(mappedBus.complexId, 'transport_buses', 'upsert', {
          id: mappedBus.id,
          record: mappedBus,
        });
      }
    }
  }
}

export async function setParentChildTransportChoice(input: {
  complexId: string;
  studentId: string;
  parent: UserProfile;
  mode: 'parent' | 'mosque';
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  if (input.mode === 'parent') {
    const { data: updatedUser, error } = await supabase
      .from('platform_users')
      .update({
        transport_assignment: 'parent',
        companion_user_id: input.parent.id,
        companion_name: input.parent.name,
        companion_phone: input.parent.phone || '',
        arrival_method: 'مع ولي الأمر',
        trip_status: 'بانتظار الانطلاق',
      })
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();

    if (error) {
      return { error: formatDbError(error, 'تعذر تحديث اختيار التوصيل بنفسك.') };
    }
    if (updatedUser) {
      const mapped = mapDbUser(updatedUser);
      broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }

    await removeStudentFromAllComplexBuses(input.complexId, input.studentId);
    return {};
  }

  // Return to mosque-managed transport so Admin Staff can assign bus/teacher
  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update({
      transport_assignment: 'unassigned',
      companion_user_id: null,
      companion_name: '',
      companion_phone: '',
      arrival_method: 'عبر الجامع (بانتظار تحديد الوسيلة)',
      trip_status: 'بانتظار الانطلاق',
    })
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error) {
    return { error: formatDbError(error, 'تعذر تحديث اختيار التوصيل عبر الجامع.') };
  }
  if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }
  return {};
}

export async function adminSupervisorUnnominateStudent(input: {
  complexId: string;
  studentId: string;
  recordedByName: string;
  reason?: string;
}): Promise<ServiceResult> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const note = input.reason?.trim()
    ? `إرجاع من المشرف الإداري: ${input.reason.trim()}`
    : 'إرجاع وإلغاء ترشيح من المشرف الإداري';

  const { data: updatedUser, error } = await supabase
    .from('platform_users')
    .update({
      plan_approval_status: 'excluded',
      trip_approved: false,
      transport_assignment: 'unassigned',
      companion_user_id: null,
      companion_name: '',
      companion_phone: '',
      temporary_halqa_name: null,
      temporary_teacher_id: null,
      late_delivered: false,
      returned_at: new Date().toISOString(),
      returned_with: note,
      return_recorded_by: input.recordedByName,
      plan_rejection_note: note,
    })
    .eq('id', input.studentId)
    .select('*')
    .maybeSingle<DbUserRow>();

  if (error) {
    // Graceful fallback if check constraint doesn't yet accept 'excluded'
    const fb = await supabase
      .from('platform_users')
      .update({
        trip_approved: false,
        transport_assignment: 'unassigned',
        companion_user_id: null,
        companion_name: '',
        companion_phone: '',
        temporary_halqa_name: null,
        temporary_teacher_id: null,
        returned_at: new Date().toISOString(),
        returned_with: note,
        return_recorded_by: input.recordedByName,
      })
      .eq('id', input.studentId)
      .select('*')
      .maybeSingle<DbUserRow>();
    if (fb.error) {
      return { error: formatDbError(fb.error, 'تعذر إرجاع الطالب وإلغاء ترشيحه.') };
    }
    if (fb.data) {
      const mapped = mapDbUser(fb.data);
      broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
        id: mapped.id,
        record: mapped,
      });
    }
  } else if (updatedUser) {
    const mapped = mapDbUser(updatedUser);
    broadcastComplexTableEvent(mapped.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
    });
  }

  await removeStudentFromAllComplexBuses(input.complexId, input.studentId);
  return {};
}

export interface DirectLinkGroupItem {
  userId: string;
  name: string;
  nationalId: string;
  token: string;
  role: UserRole;
  roleTitle: string;
  scopeLabel: string;
}

export interface DirectLinkGroupRecord {
  id: string;
  createdAt: string;
  label?: string;
  items: DirectLinkGroupItem[];
}

const DIRECT_GROUP_LOCAL_PREFIX = 'qd_direct_link_group:';

export function buildDirectGroupUrl(groupId: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quranday.app';
  return `${origin}/?group=${encodeURIComponent(groupId)}`;
}

function writeLocalDirectLinkGroup(record: DirectLinkGroupRecord): void {
  try {
    localStorage.setItem(
      `${DIRECT_GROUP_LOCAL_PREFIX}${record.id}`,
      JSON.stringify(record)
    );
  } catch {
    // ignore storage quota errors
  }
}

function readLocalDirectLinkGroup(groupId: string): DirectLinkGroupRecord | null {
  try {
    const raw = localStorage.getItem(`${DIRECT_GROUP_LOCAL_PREFIX}${groupId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DirectLinkGroupRecord>;
    if (!parsed || !Array.isArray(parsed.items)) return null;
    return {
      id: parsed.id || groupId,
      createdAt: parsed.createdAt || new Date().toISOString(),
      label: parsed.label,
      items: parsed.items,
    };
  } catch {
    return null;
  }
}

export async function createDirectLinkGroup(
  users: UserProfile[],
  label?: string
): Promise<ServiceResult<{ groupId: string; url: string; record: DirectLinkGroupRecord }>> {
  if (!users.length) {
    return { error: 'يرجى تحديد حساب واحد على الأقل لإنشاء الرابط الخاص.' };
  }

  const ensuredLinks = await ensureDirectLoginLinksForUsers(users);
  const items: DirectLinkGroupItem[] = [];

  for (const user of users) {
    const info = ensuredLinks.get(user.id);
    const token = info?.token || '';
    const loginId = info?.loginId || user.nationalId;
    if (!token || !loginId) continue;
    const scopeParts = [user.assignedComplex, user.halqaName].filter(Boolean);
    items.push({
      userId: info?.userId || user.id,
      name: user.name,
      nationalId: loginId,
      token,
      role: user.role,
      roleTitle: ROLE_TO_LABEL[user.role] || user.roleTitle || '',
      scopeLabel: scopeParts.join(' — '),
    });
  }

  if (!items.length) {
    return { error: 'تعذر توليد روابط الدخول للحسابات المحددة (تحقق من رقم الهوية).' };
  }

  const groupId = 'grp_' + generateSecureHex(8);
  const record: DirectLinkGroupRecord = {
    id: groupId,
    createdAt: new Date().toISOString(),
    label: label?.trim() || undefined,
    items,
  };

  writeLocalDirectLinkGroup(record);

  if (supabase) {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: `direct_link_group:${groupId}`,
        value: JSON.stringify(record),
        description: `Shared direct login link bundle (${items.length} users)`,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
    if (error) {
      return {
        error: formatDbError(error, 'تعذر حفظ الرابط الخاص بالمحددين في قاعدة البيانات.'),
      };
    }
  }

  return {
    data: {
      groupId,
      url: buildDirectGroupUrl(groupId),
      record,
    },
  };
}

export async function fetchDirectLinkGroup(
  groupId: string
): Promise<ServiceResult<DirectLinkGroupRecord>> {
  const cleanGroupId = groupId.trim();
  if (!cleanGroupId) {
    return { error: 'رمز رابط المجموعة غير صالح.' };
  }

  let baseRecord: DirectLinkGroupRecord | null = null;

  if (supabase) {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', `direct_link_group:${cleanGroupId}`)
      .maybeSingle<{ value: string }>();

    if (!error && data?.value) {
      try {
        const parsed = JSON.parse(data.value) as Partial<DirectLinkGroupRecord>;
        if (parsed && Array.isArray(parsed.items)) {
          baseRecord = {
            id: parsed.id || cleanGroupId,
            createdAt: parsed.createdAt || new Date().toISOString(),
            label: parsed.label,
            items: parsed.items,
          };
          writeLocalDirectLinkGroup(baseRecord);
        }
      } catch {
        baseRecord = null;
      }
    }
  }

  if (!baseRecord) {
    baseRecord = readLocalDirectLinkGroup(cleanGroupId);
  }

  if (!baseRecord || baseRecord.items.length === 0) {
    return { error: 'لم يتم العثور على هذا الرابط الخاص أو لم يعد متاحًا.' };
  }

  if (supabase) {
    const userIds = baseRecord.items.map((item) => item.userId).filter(Boolean);
    if (userIds.length > 0) {
      const { data: liveRows } = await supabase
        .from('platform_users')
        .select('id, name, national_id, direct_token, role, role_title, assigned_complex, halqa_name, is_active')
        .in('id', userIds);

      if (Array.isArray(liveRows) && liveRows.length > 0) {
        const byId = new Map<
          string,
          {
            id: string;
            name: string;
            national_id: string;
            direct_token: string | null;
            role: UserRole;
            role_title: string | null;
            assigned_complex: string | null;
            halqa_name: string | null;
            is_active: boolean | null;
          }
        >();
        for (const r of liveRows) {
          byId.set(r.id, r);
        }

        const refreshedItems: DirectLinkGroupItem[] = [];
        for (const item of baseRecord.items) {
          const live = byId.get(item.userId);
          if (!live) continue;
          if (live.is_active === false) continue;
          const liveToken = live.direct_token || item.token;
          if (!liveToken) continue;
          const scopeParts = [live.assigned_complex, live.halqa_name].filter(Boolean);
          refreshedItems.push({
            userId: live.id,
            name: live.name || item.name,
            nationalId: live.national_id || item.nationalId,
            token: liveToken,
            role: normalizeLegacyAdminRole(live.role || item.role),
            roleTitle:
              ROLE_TO_LABEL[normalizeLegacyAdminRole(live.role || item.role)] ||
              live.role_title ||
              item.roleTitle,
            scopeLabel: scopeParts.length ? scopeParts.join(' — ') : item.scopeLabel,
          });
        }

        return {
          data: {
            ...baseRecord,
            items: refreshedItems,
          },
        };
      }
    }
  }

  return { data: baseRecord };
}

export interface SelfRegistrationLinkRecord {
  token: string;
  targetRole: UserRole;
  complexId: string;
  complexName: string;
  mosqueId: string;
  mosqueIds?: string[];
  mosqueName: string;
  isActive: boolean;
  createdAt: string;
  createdById?: string | null;
}

export type StudentRegistrationLinkRecord = SelfRegistrationLinkRecord;

export interface PublicRegistrationHalqa {
  id: string;
  name: string;
  mosqueId: string;
  mosqueName: string;
  teacherId: string | null;
  teacherName: string | null;
  hasTeacher: boolean;
}

export type PublicStudentRegistrationHalqa = PublicRegistrationHalqa;

export interface PublicRegistrationContext {
  record: SelfRegistrationLinkRecord;
  targetRole: UserRole;
  complexName: string;
  mosqueName: string;
  mosqueLocation: string;
  mosques: Array<{ id: string; name: string; location: string }>;
  halaqat: PublicRegistrationHalqa[];
}

export type PublicStudentRegistrationContext = PublicRegistrationContext;

const STUDENT_REG_MOSQUE_PREFIX = 'qd_student_reg_mosque:';
const STUDENT_REG_TOKEN_PREFIX = 'qd_student_reg_token:';
const SELF_REG_LINK_PREFIX = 'qd_reg_link:';
const SELF_REG_TOKEN_PREFIX = 'qd_reg_token:';

function normalizeRegMosqueIds(mosqueId?: string | null, mosqueIds?: string[] | null): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of [...(mosqueIds || []), mosqueId || '']) {
    const clean = (id || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out.sort();
}

function buildRegScopeKey(
  complexId: string,
  targetRole: UserRole,
  mosqueIds: string[]
): string {
  const scope = mosqueIds.length > 0 ? mosqueIds.join(',') : 'complex';
  return `${complexId}:${scope}:${targetRole}`;
}

export function buildSelfRegistrationUrl(token: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quranday.app';
  return `${origin}/?reg=${encodeURIComponent(token)}`;
}

export const buildStudentRegistrationUrl = buildSelfRegistrationUrl;

function normalizeParsedSelfRegRecord(
  parsed: Partial<SelfRegistrationLinkRecord> | null | undefined,
  fallback?: { complexId?: string; complexName?: string; mosqueName?: string }
): SelfRegistrationLinkRecord | null {
  if (!parsed?.token || !parsed.complexId) return null;
  const targetRole: UserRole = parsed.targetRole || 'student';
  const normMosqueIds = normalizeRegMosqueIds(parsed.mosqueId, parsed.mosqueIds);
  return {
    token: parsed.token,
    targetRole,
    complexId: parsed.complexId || fallback?.complexId || '',
    complexName: parsed.complexName || fallback?.complexName || '',
    mosqueId: normMosqueIds[0] || parsed.mosqueId || '',
    mosqueIds: normMosqueIds,
    mosqueName: parsed.mosqueName || fallback?.mosqueName || '',
    isActive: parsed.isActive !== false,
    createdAt: parsed.createdAt || new Date().toISOString(),
    createdById: parsed.createdById ?? null,
  };
}

function writeLocalSelfRegRecord(record: SelfRegistrationLinkRecord): void {
  try {
    const normIds = normalizeRegMosqueIds(record.mosqueId, record.mosqueIds);
    const scopeKey = buildRegScopeKey(record.complexId, record.targetRole, normIds);
    const json = JSON.stringify(record);
    localStorage.setItem(`${SELF_REG_LINK_PREFIX}${scopeKey}`, json);
    localStorage.setItem(`${SELF_REG_TOKEN_PREFIX}${record.token}`, json);
    if (record.targetRole === 'student' && normIds.length === 1) {
      localStorage.setItem(`${STUDENT_REG_MOSQUE_PREFIX}${normIds[0]}`, json);
      localStorage.setItem(`${STUDENT_REG_TOKEN_PREFIX}${record.token}`, json);
    }
  } catch {
    // ignore storage errors
  }
}

function readLocalSelfRegByScope(
  complexId: string,
  targetRole: UserRole,
  mosqueIds: string[]
): SelfRegistrationLinkRecord | null {
  try {
    const scopeKey = buildRegScopeKey(complexId, targetRole, mosqueIds);
    const raw =
      localStorage.getItem(`${SELF_REG_LINK_PREFIX}${scopeKey}`) ||
      (targetRole === 'student' && mosqueIds.length === 1
        ? localStorage.getItem(`${STUDENT_REG_MOSQUE_PREFIX}${mosqueIds[0]}`)
        : null);
    if (!raw) return null;
    return normalizeParsedSelfRegRecord(JSON.parse(raw) as Partial<SelfRegistrationLinkRecord>);
  } catch {
    return null;
  }
}

function readLocalSelfRegByToken(token: string): SelfRegistrationLinkRecord | null {
  try {
    const raw =
      localStorage.getItem(`${SELF_REG_TOKEN_PREFIX}${token}`) ||
      localStorage.getItem(`${STUDENT_REG_TOKEN_PREFIX}${token}`);
    if (!raw) return null;
    return normalizeParsedSelfRegRecord(JSON.parse(raw) as Partial<SelfRegistrationLinkRecord>);
  } catch {
    return null;
  }
}

async function persistSelfRegRecord(record: SelfRegistrationLinkRecord): Promise<ServiceResult> {
  writeLocalSelfRegRecord(record);
  if (!supabase) return {};

  const nowIso = new Date().toISOString();
  const payload = JSON.stringify(record);
  const normIds = normalizeRegMosqueIds(record.mosqueId, record.mosqueIds);
  const scopeKey = buildRegScopeKey(record.complexId, record.targetRole, normIds);

  const rows: Array<{
    key: string;
    value: string;
    description: string;
    updated_at: string;
  }> = [
    {
      key: `reg_link:${scopeKey}`,
      value: payload,
      description: `Self-registration link (${record.targetRole}) for ${record.complexName}`,
      updated_at: nowIso,
    },
    {
      key: `reg_token:${record.token}`,
      value: payload,
      description: `Self-registration token (${record.targetRole}) for ${record.complexName}`,
      updated_at: nowIso,
    },
  ];

  if (record.targetRole === 'student' && normIds.length === 1) {
    rows.push(
      {
        key: `student_reg_mosque:${normIds[0]}`,
        value: payload,
        description: `Student self-registration link for mosque ${record.mosqueName}`,
        updated_at: nowIso,
      },
      {
        key: `student_reg_token:${record.token}`,
        value: payload,
        description: `Student self-registration token for mosque ${record.mosqueName}`,
        updated_at: nowIso,
      }
    );
  }

  const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' });

  if (error) {
    return {
      error: formatDbError(error, 'تعذر حفظ رابط التسجيل في قاعدة البيانات.'),
      schemaMissing: isSchemaError(error),
    };
  }
  return {};
}

export async function getOrCreateSelfRegistrationLink(input: {
  complexId: string;
  complexName: string;
  targetRole: UserRole;
  mosqueId?: string;
  mosqueIds?: string[];
  mosqueName?: string;
  createdById?: string | null;
  forceRegenerate?: boolean;
}): Promise<ServiceResult<{ record: SelfRegistrationLinkRecord; url: string }>> {
  const complexId = input.complexId.trim();
  if (!complexId) {
    return { error: 'معرف المجمع غير متوفر.' };
  }

  const normIds = normalizeRegMosqueIds(input.mosqueId, input.mosqueIds);
  const needsMosque =
    input.targetRole === 'student' ||
    input.targetRole === 'teacher' ||
    input.targetRole === 'admin_staff' ||
    input.targetRole === 'edu_coordinator' ||
    input.targetRole === 'coordinator';

  if (needsMosque && normIds.length === 0) {
    return { error: 'يرجى تحديد مسجد واحد على الأقل لرابط التسجيل.' };
  }

  const scopeKey = buildRegScopeKey(complexId, input.targetRole, normIds);
  let existing: SelfRegistrationLinkRecord | null = null;

  if (supabase) {
    const keysToTry = [`reg_link:${scopeKey}`];
    if (input.targetRole === 'student' && normIds.length === 1) {
      keysToTry.push(`student_reg_mosque:${normIds[0]}`);
    }
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value')
      .in('key', keysToTry);

    if (!error && data && data.length > 0) {
      const preferred =
        data.find((r) => r.key === `reg_link:${scopeKey}`) || data[0];
      if (preferred?.value) {
        try {
          existing = normalizeParsedSelfRegRecord(
            JSON.parse(preferred.value) as Partial<SelfRegistrationLinkRecord>,
            {
              complexId,
              complexName: input.complexName,
              mosqueName: input.mosqueName,
            }
          );
          if (existing) writeLocalSelfRegRecord(existing);
        } catch {
          existing = null;
        }
      }
    }
  }

  if (!existing) {
    existing = readLocalSelfRegByScope(complexId, input.targetRole, normIds);
  }

  if (existing && !input.forceRegenerate) {
    return {
      data: {
        record: existing,
        url: buildSelfRegistrationUrl(existing.token),
      },
    };
  }

  if (existing && input.forceRegenerate && supabase) {
    const deactivated: SelfRegistrationLinkRecord = { ...existing, isActive: false };
    writeLocalSelfRegRecord(deactivated);
    const revokeRows = [
      {
        key: `reg_token:${existing.token}`,
        value: JSON.stringify(deactivated),
        description: `Revoked registration token (${existing.targetRole})`,
        updated_at: new Date().toISOString(),
      },
    ];
    if (existing.targetRole === 'student' && normIds.length === 1) {
      revokeRows.push({
        key: `student_reg_token:${existing.token}`,
        value: JSON.stringify(deactivated),
        description: `Revoked student self-registration token for ${existing.mosqueName}`,
        updated_at: new Date().toISOString(),
      });
    }
    await supabase.from('app_settings').upsert(revokeRows, { onConflict: 'key' });
  }

  const nextRecord: SelfRegistrationLinkRecord = {
    token: 'reg_' + generateSecureHex(10),
    targetRole: input.targetRole,
    complexId,
    complexName: input.complexName,
    mosqueId: normIds[0] || '',
    mosqueIds: normIds,
    mosqueName: input.mosqueName || (normIds.length === 0 ? 'جميع مساجد المجمع' : ''),
    isActive: true,
    createdAt: new Date().toISOString(),
    createdById: input.createdById ?? null,
  };

  const saved = await persistSelfRegRecord(nextRecord);
  if (saved.error) {
    return { error: saved.error, schemaMissing: saved.schemaMissing };
  }

  return {
    data: {
      record: nextRecord,
      url: buildSelfRegistrationUrl(nextRecord.token),
    },
  };
}

export async function toggleSelfRegistrationLink(input: {
  complexId: string;
  complexName: string;
  targetRole: UserRole;
  mosqueId?: string;
  mosqueIds?: string[];
  mosqueName?: string;
  isActive: boolean;
}): Promise<ServiceResult<{ record: SelfRegistrationLinkRecord; url: string }>> {
  const current = await getOrCreateSelfRegistrationLink({
    complexId: input.complexId,
    complexName: input.complexName,
    targetRole: input.targetRole,
    mosqueId: input.mosqueId,
    mosqueIds: input.mosqueIds,
    mosqueName: input.mosqueName,
  });
  if (current.error || !current.data) {
    return { error: current.error || 'تعذر تحديث حالة رابط التسجيل.' };
  }

  const updated: SelfRegistrationLinkRecord = {
    ...current.data.record,
    isActive: input.isActive,
  };
  const saved = await persistSelfRegRecord(updated);
  if (saved.error) {
    return { error: saved.error, schemaMissing: saved.schemaMissing };
  }
  return {
    data: {
      record: updated,
      url: buildSelfRegistrationUrl(updated.token),
    },
  };
}

export async function getOrCreateMosqueStudentRegistrationLink(input: {
  complexId: string;
  complexName: string;
  mosqueId: string;
  mosqueName: string;
  createdById?: string | null;
  forceRegenerate?: boolean;
}): Promise<ServiceResult<{ record: SelfRegistrationLinkRecord; url: string }>> {
  return getOrCreateSelfRegistrationLink({
    ...input,
    targetRole: 'student',
    mosqueIds: input.mosqueId ? [input.mosqueId] : [],
  });
}

export async function toggleMosqueStudentRegistrationLink(input: {
  complexId: string;
  complexName: string;
  mosqueId: string;
  mosqueName: string;
  isActive: boolean;
}): Promise<ServiceResult<{ record: SelfRegistrationLinkRecord; url: string }>> {
  return toggleSelfRegistrationLink({
    ...input,
    targetRole: 'student',
    mosqueIds: input.mosqueId ? [input.mosqueId] : [],
  });
}

async function resolveSelfRegTokenRecord(
  token: string
): Promise<SelfRegistrationLinkRecord | null> {
  const cleanToken = token.trim();
  if (!cleanToken) return null;

  if (supabase) {
    const { data, error } = await supabase
      .from('app_settings')
      .select('key, value')
      .in('key', [`reg_token:${cleanToken}`, `student_reg_token:${cleanToken}`]);

    if (!error && data && data.length > 0) {
      const preferred =
        data.find((r) => r.key === `reg_token:${cleanToken}`) || data[0];
      if (preferred?.value) {
        try {
          const rec = normalizeParsedSelfRegRecord(
            JSON.parse(preferred.value) as Partial<SelfRegistrationLinkRecord>
          );
          if (rec) {
            writeLocalSelfRegRecord(rec);
            return rec;
          }
        } catch {
          // fallback below
        }
      }
    }
  }

  return readLocalSelfRegByToken(cleanToken);
}

export async function fetchPublicRegistrationContext(
  token: string
): Promise<ServiceResult<PublicRegistrationContext>> {
  const record = await resolveSelfRegTokenRecord(token);
  if (!record) {
    return { error: 'رابط التسجيل غير صالح أو لم يعد متوفراً.' };
  }
  if (!record.isActive) {
    return { error: 'تم إيقاف التسجيل الذاتي عبر هذا الرابط مؤقتاً من قِبل الإدارة.' };
  }

  let complexName = record.complexName;
  let mosqueName = record.mosqueName;
  let mosqueLocation = '';
  const targetMosqueIds = normalizeRegMosqueIds(record.mosqueId, record.mosqueIds);
  const mosquesList: Array<{ id: string; name: string; location: string }> = [];
  const halaqatList: PublicRegistrationHalqa[] = [];

  if (supabase) {
    const [complexRes, allMosquesRes, teachersRes] = await Promise.all([
      supabase
        .from('complexes')
        .select('id, name')
        .eq('id', record.complexId)
        .maybeSingle<{ id: string; name: string }>(),
      supabase
        .from('mosques')
        .select('id, name, location, complex_id')
        .eq('complex_id', record.complexId)
        .order('created_at', { ascending: true }),
      supabase
        .from('platform_users')
        .select('id, name, halqa_id, mosque_id')
        .eq('complex_id', record.complexId)
        .eq('role', 'teacher')
        .eq('is_trial', false),
    ]);

    if (complexRes.data?.name) complexName = complexRes.data.name;

    const allComplexMosques = (allMosquesRes.data || []) as Array<{
      id: string;
      name: string;
      location: string;
      complex_id: string;
    }>;

    const filteredMosques =
      targetMosqueIds.length > 0
        ? allComplexMosques.filter((m) => targetMosqueIds.includes(m.id))
        : allComplexMosques;

    if (targetMosqueIds.length > 0 && filteredMosques.length === 0) {
      return { error: 'تعذر العثور على المسجد المرتبط بهذا الرابط.' };
    }

    for (const m of filteredMosques) {
      mosquesList.push({
        id: m.id,
        name: m.name,
        location: m.location || '',
      });
    }

    if (filteredMosques.length === 1) {
      mosqueName = filteredMosques[0].name;
      mosqueLocation = filteredMosques[0].location || '';
    } else if (filteredMosques.length > 1) {
      mosqueName = filteredMosques.map((m) => m.name).join('، ');
      mosqueLocation = `${filteredMosques.length} مساجد`;
    } else {
      mosqueName = 'جميع مساجد المجمع';
    }

    const queryMosqueIds = filteredMosques.map((m) => m.id);
    if (queryMosqueIds.length > 0) {
      const halaqatRes = await supabase
        .from('halaqat')
        .select('id, name, teacher_id, mosque_id')
        .in('mosque_id', queryMosqueIds)
        .order('name', { ascending: true });

      const mosqueNameById = new Map(filteredMosques.map((m) => [m.id, m.name]));
      const teacherById = new Map<string, { id: string; name: string }>();
      const teacherByHalqaId = new Map<string, { id: string; name: string }>();

      for (const t of (teachersRes.data || []) as Array<{
        id: string;
        name: string;
        halqa_id: string | null;
      }>) {
        teacherById.set(t.id, { id: t.id, name: t.name });
        if (t.halqa_id) teacherByHalqaId.set(t.halqa_id, { id: t.id, name: t.name });
      }

      for (const h of (halaqatRes.data || []) as Array<{
        id: string;
        name: string;
        teacher_id: string | null;
        mosque_id: string;
      }>) {
        const directTeacher = h.teacher_id ? teacherById.get(h.teacher_id) : undefined;
        const linkedTeacher = teacherByHalqaId.get(h.id);
        const tId = directTeacher?.id || h.teacher_id || linkedTeacher?.id || null;
        const tName = directTeacher?.name || linkedTeacher?.name || null;
        halaqatList.push({
          id: h.id,
          name: h.name,
          mosqueId: h.mosque_id,
          mosqueName: mosqueNameById.get(h.mosque_id) || '',
          teacherId: tId,
          teacherName: tName,
          hasTeacher: Boolean(tId || tName),
        });
      }
    }
  }

  return {
    data: {
      record,
      targetRole: record.targetRole,
      complexName,
      mosqueName,
      mosqueLocation,
      mosques: mosquesList,
      halaqat: halaqatList,
    },
  };
}

export const fetchPublicStudentRegistrationContext = fetchPublicRegistrationContext;

export async function submitPublicRegistration(input: {
  token: string;
  name: string;
  nationalId: string;
  phone?: string;
  age?: number;
  parentPhone?: string;
  studentPhone?: string;
  halqaId?: string;
  halqaIdsByMosque?: Record<string, string>;
  mosqueId?: string;
  track?: string;
  planMode?: 'juz' | 'pages';
  planStartSurah?: number | null;
  planStartAyah?: number | null;
  planEndSurah?: number | null;
  planEndAyah?: number | null;
  planStartPage?: number | null;
  planEndPage?: number | null;
  planPagesCount?: number | null;
}): Promise<
  ServiceResult<{
    user: UserProfile;
    student?: UserProfile;
    targetRole: UserRole;
    halqaName: string;
    mosqueName: string;
    complexName: string;
  }>
> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const record = await resolveSelfRegTokenRecord(input.token);
  if (!record) {
    return { error: 'رابط التسجيل غير صالح أو لم يعد متوفراً.' };
  }
  if (!record.isActive) {
    return { error: 'تم إيقاف رابط التسجيل الذاتي مؤقتاً من قِبل الإدارة.' };
  }

  const targetRole: UserRole = record.targetRole || 'student';
  const allowedMosqueIds = normalizeRegMosqueIds(record.mosqueId, record.mosqueIds);
  const cleanName = input.name.trim();
  const cleanNid = normalizeJsonDigits(input.nationalId).replace(/\D/g, '');
  const cleanPhone = normalizePhoneInput(input.phone);

  if (!cleanName) {
    return {
      error:
        targetRole === 'student'
          ? 'يرجى إدخال اسم الطالب كاملاً.'
          : 'يرجى إدخال الاسم الكامل بشكل صحيح.',
    };
  }
  if (!/^\d{10}$/.test(cleanNid)) {
    return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' };
  }

  const { data: existingUser } = await supabase
    .from('platform_users')
    .select('id, name')
    .eq('national_id', cleanNid)
    .maybeSingle<{ id: string; name: string }>();

  if (existingUser) {
    return {
      error: `رقم الهوية (${cleanNid}) مسجل مسبقاً في المنصة باسم «${existingUser.name}».`,
    };
  }

  if (targetRole === 'student') {
    const cleanAge = Number(input.age);
    const cleanParentPhone = normalizePhoneInput(input.parentPhone);
    const cleanStudentPhone = normalizePhoneInput(input.studentPhone);
    const cleanHalqaId = (input.halqaId || '').trim();

    if (!Number.isFinite(cleanAge) || cleanAge < 4 || cleanAge > 80) {
      return { error: 'يرجى إدخال عمر صحيح للطالب (بين 4 و 80 سنة).' };
    }
    if (!cleanParentPhone || cleanParentPhone.replace(/\D/g, '').length < 9) {
      return { error: 'يرجى إدخال رقم جوال ولي الأمر بشكل صحيح.' };
    }
    if (!cleanHalqaId) {
      return { error: 'يرجى اختيار الحلقة التي ينتمي إليها الطالب.' };
    }

    const { data: halqaRow, error: halqaErr } = await supabase
      .from('halaqat')
      .select('id, name, mosque_id')
      .eq('id', cleanHalqaId)
      .eq('complex_id', record.complexId)
      .maybeSingle<{ id: string; name: string; mosque_id: string }>();

    if (
      halqaErr ||
      !halqaRow ||
      (allowedMosqueIds.length > 0 && !allowedMosqueIds.includes(halqaRow.mosque_id))
    ) {
      return { error: 'الحلقة المختارة غير تابعة للنطاق المحدد في هذا الرابط.' };
    }

    const { data: mRow } = await supabase
      .from('mosques')
      .select('name')
      .eq('id', halqaRow.mosque_id)
      .maybeSingle<{ name: string }>();

    const createRes = await createMosqueStudent({
      complexId: record.complexId,
      assignedComplex: record.complexName,
      mosqueId: halqaRow.mosque_id,
      name: cleanName,
      nationalId: cleanNid,
      age: cleanAge,
      parentPhone: cleanParentPhone,
      studentPhone: cleanStudentPhone,
      halqaId: halqaRow.id,
      halqaName: halqaRow.name,
      track: input.track?.trim() || '5 أجزاء',
      planMode: input.planMode,
      planStartSurah: input.planStartSurah,
      planStartAyah: input.planStartAyah,
      planEndSurah: input.planEndSurah,
      planEndAyah: input.planEndAyah,
      planStartPage: input.planStartPage,
      planEndPage: input.planEndPage,
      planPagesCount: input.planPagesCount,
    });

    if (createRes.error || !createRes.data) {
      return { error: createRes.error || 'تعذر إتمام التسجيل.' };
    }

    return {
      data: {
        user: createRes.data,
        student: createRes.data,
        targetRole: 'student',
        halqaName: halqaRow.name,
        mosqueName: mRow?.name || record.mosqueName,
        complexName: record.complexName,
      },
    };
  }

  if (targetRole !== 'display' && (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 9)) {
    return { error: 'يرجى إدخال رقم الجوال بشكل صحيح (مثال: 05XXXXXXXX).' };
  }

  if (targetRole === 'teacher') {
    const selectedHalqaIdsRaw = Object.values(input.halqaIdsByMosque || {})
      .map((v) => (v || '').trim())
      .filter(Boolean);
    if (input.halqaId?.trim() && !selectedHalqaIdsRaw.includes(input.halqaId.trim())) {
      selectedHalqaIdsRaw.push(input.halqaId.trim());
    }
    const selectedHalqaIds = Array.from(new Set(selectedHalqaIdsRaw));

    if (selectedHalqaIds.length === 0) {
      return { error: 'يرجى اختيار حلقة واحدة على الأقل غير مشغولة للتدريس بها.' };
    }

    const [halaqatRes, teachersRes, mosquesRes] = await Promise.all([
      supabase
        .from('halaqat')
        .select('id, name, mosque_id, teacher_id')
        .in('id', selectedHalqaIds)
        .eq('complex_id', record.complexId),
      supabase
        .from('platform_users')
        .select('id, name, halqa_id')
        .eq('complex_id', record.complexId)
        .eq('role', 'teacher')
        .eq('is_trial', false),
      supabase
        .from('mosques')
        .select('id, name')
        .eq('complex_id', record.complexId),
    ]);

    const fetchedHalaqat = (halaqatRes.data || []) as Array<{
      id: string;
      name: string;
      mosque_id: string;
      teacher_id: string | null;
    }>;

    if (fetchedHalaqat.length !== selectedHalqaIds.length) {
      return { error: 'إحدى الحلقات المختارة غير صالحة أو لم تعد موجودة.' };
    }

    const teacherById = new Map<string, string>();
    const teacherByHalqaId = new Map<string, string>();
    for (const t of (teachersRes.data || []) as Array<{
      id: string;
      name: string;
      halqa_id: string | null;
    }>) {
      teacherById.set(t.id, t.name);
      if (t.halqa_id) teacherByHalqaId.set(t.halqa_id, t.name);
    }

    for (const h of fetchedHalaqat) {
      if (allowedMosqueIds.length > 0 && !allowedMosqueIds.includes(h.mosque_id)) {
        return { error: `الحلقة «${h.name}» خارج المساجد المسموح بها في هذا الرابط.` };
      }
      const occupiedByName =
        (h.teacher_id ? teacherById.get(h.teacher_id) : undefined) ||
        teacherByHalqaId.get(h.id) ||
        null;
      if (h.teacher_id || occupiedByName) {
        return {
          error: `عذراً، الحلقة «${h.name}» مشغولة بالفعل${
            occupiedByName ? ` بالمعلم «${occupiedByName}»` : ''
          }. يرجى اختيار حلقة أخرى متاحة.`,
        };
      }
    }

    const seenMosqueIds = new Set<string>();
    const uniqueMosqueIds: string[] = [];
    for (const h of fetchedHalaqat) {
      if (!seenMosqueIds.has(h.mosque_id)) {
        seenMosqueIds.add(h.mosque_id);
        uniqueMosqueIds.push(h.mosque_id);
      } else {
        return { error: 'يمكن اختيار حلقة واحدة فقط للمعلم في كل مسجد.' };
      }
    }

    const mosqueNameMap = new Map(
      ((mosquesRes.data || []) as Array<{ id: string; name: string }>).map((m) => [
        m.id,
        m.name,
      ])
    );

    const createRes = await createAccount({
      name: cleanName,
      nationalId: cleanNid,
      phone: cleanPhone,
      role: 'teacher',
      roleTitle: ROLE_TO_LABEL.teacher,
      complexId: record.complexId,
      assignedComplex: record.complexName,
      mosqueId: uniqueMosqueIds[0],
      mosqueIds: uniqueMosqueIds,
      halqaId: fetchedHalaqat[0].id,
      halqaIds: fetchedHalaqat.map((h) => h.id),
      halqaName: fetchedHalaqat.map((h) => h.name).join('، '),
    });

    if (createRes.error || !createRes.data) {
      return { error: createRes.error || 'تعذر إتمام تسجيل المعلم.' };
    }

    return {
      data: {
        user: createRes.data,
        targetRole: 'teacher',
        halqaName: fetchedHalaqat.map((h) => h.name).join('، '),
        mosqueName: uniqueMosqueIds.map((mid) => mosqueNameMap.get(mid) || '').filter(Boolean).join('، ') || record.mosqueName,
        complexName: record.complexName,
      },
    };
  }

  // Staff / Coordinator / Supervisor / Complex Manager / Display
  const resolvedMosqueIds = isMultiMosqueRole(targetRole) || targetRole === 'display'
    ? allowedMosqueIds
    : [];

  const createRes = await createAccount({
    name: cleanName,
    nationalId: cleanNid,
    phone: cleanPhone,
    role: targetRole,
    roleTitle: ROLE_TO_LABEL[targetRole] || targetRole,
    complexId: record.complexId,
    assignedComplex: record.complexName,
    mosqueId: resolvedMosqueIds[0] || null,
    mosqueIds: resolvedMosqueIds,
  });

  if (createRes.error || !createRes.data) {
    return { error: createRes.error || 'تعذر إتمام التسجيل.' };
  }

  return {
    data: {
      user: createRes.data,
      targetRole,
      halqaName: ROLE_TO_LABEL[targetRole] || targetRole,
      mosqueName: record.mosqueName || 'جميع مساجد المجمع',
      complexName: record.complexName,
    },
  };
}

export async function submitPublicStudentRegistration(input: {
  token: string;
  name: string;
  nationalId: string;
  age: number;
  parentPhone: string;
  studentPhone?: string;
  halqaId: string;
  track?: string;
}): Promise<
  ServiceResult<{
    student: UserProfile;
    halqaName: string;
    mosqueName: string;
    complexName: string;
  }>
> {
  const res = await submitPublicRegistration(input);
  if (res.error || !res.data) {
    return { error: res.error || 'تعذر إتمام التسجيل.' };
  }
  return {
    data: {
      student: res.data.student || res.data.user,
      halqaName: res.data.halqaName,
      mosqueName: res.data.mosqueName,
      complexName: res.data.complexName,
    },
  };
}

// ============================================================================
// Live Complex Data Spreadsheet, Flexible Partial JSON Import & Ranked Share Links
// ============================================================================

function allocatePlaceholderNid(usedNids: Set<string>, prefix: '00' | '99' = '00'): string {
  for (let i = 0; i < 600; i++) {
    const num = String(Math.floor(10000000 + Math.random() * 89999999));
    const candidate = `${prefix}${num}`;
    if (!usedNids.has(candidate)) {
      usedNids.add(candidate);
      return candidate;
    }
  }
  const ts = String(Date.now()).slice(-8).padStart(8, '0');
  const fallback = `${prefix}${ts}`;
  usedNids.add(fallback);
  return fallback;
}

async function allocateFreshDbPlaceholderNid(prefix: '00' | '99' = '00'): Promise<string> {
  if (!supabase) return allocatePlaceholderNid(new Set(), prefix);
  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate = `${prefix}${String(Math.floor(10000000 + Math.random() * 89999999))}`;
    const { data } = await supabase
      .from('platform_users')
      .select('id')
      .eq('national_id', candidate)
      .limit(1);
    if (!data || data.length === 0) return candidate;
  }
  return `${prefix}${String(Date.now()).slice(-8).padStart(8, '0')}`;
}

const SPREADSHEET_DRAFTS_PREFIX = 'spreadsheet_drafts:';
const LOCAL_SPREADSHEET_DRAFTS_PREFIX = 'qd_spreadsheet_drafts_';
export const SPREADSHEET_DRAFT_ID_PREFIX = 'draft_';

export function isSpreadsheetDraftId(id?: string | null): boolean {
  return Boolean(id && id.startsWith(SPREADSHEET_DRAFT_ID_PREFIX));
}

function readLocalSpreadsheetDrafts(complexId: string): UserProfile[] {
  if (!complexId || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${LOCAL_SPREADSHEET_DRAFTS_PREFIX}${complexId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return (parsed as UserProfile[]).map((item) => ({ ...item, isDraft: true }));
  } catch {
    return [];
  }
}

function writeLocalSpreadsheetDrafts(complexId: string, drafts: UserProfile[]): void {
  if (!complexId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      `${LOCAL_SPREADSHEET_DRAFTS_PREFIX}${complexId}`,
      JSON.stringify(drafts.map((d) => ({ ...d, isDraft: true })))
    );
  } catch {
    // ignore storage errors
  }
}

export async function fetchComplexSpreadsheetDrafts(
  complexId: string
): Promise<ServiceResult<UserProfile[]>> {
  if (!complexId) return { data: [] };
  if (!supabase) return { data: readLocalSpreadsheetDrafts(complexId) };

  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', `${SPREADSHEET_DRAFTS_PREFIX}${complexId}`)
    .maybeSingle<{ value: string }>();

  if (error) {
    return {
      data: readLocalSpreadsheetDrafts(complexId),
      schemaMissing: isSchemaError(error),
    };
  }

  if (!data?.value) {
    writeLocalSpreadsheetDrafts(complexId, []);
    return { data: [] };
  }

  try {
    const parsed = JSON.parse(data.value) as unknown;
    if (!Array.isArray(parsed)) {
      writeLocalSpreadsheetDrafts(complexId, []);
      return { data: [] };
    }
    const clean = (parsed as UserProfile[])
      .filter((x) => Boolean(x && typeof x === 'object' && x.id))
      .map((x) => ({ ...x, isDraft: true }));
    writeLocalSpreadsheetDrafts(complexId, clean);
    return { data: clean };
  } catch {
    return { data: readLocalSpreadsheetDrafts(complexId) };
  }
}

async function saveComplexSpreadsheetDrafts(
  complexId: string,
  drafts: UserProfile[]
): Promise<ServiceResult> {
  const normalized = drafts.map((d) => ({ ...d, isDraft: true }));
  writeLocalSpreadsheetDrafts(complexId, normalized);

  if (!supabase) return {};
  const { error } = await supabase.from('app_settings').upsert(
    {
      key: `${SPREADSHEET_DRAFTS_PREFIX}${complexId}`,
      value: JSON.stringify(normalized),
      description: `Staged incomplete spreadsheet drafts for complex ${complexId}`,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );

  if (error) {
    return {
      error: formatDbError(error, 'تعذر حفظ مسودات الجدول في قاعدة البيانات.'),
      schemaMissing: isSchemaError(error),
    };
  }

  broadcastComplexTableEvent(complexId, 'spreadsheet_drafts', 'refresh');
  return {};
}

function buildSpreadsheetDraftUser(params: {
  id?: string;
  complexId: string;
  complexName: string;
  role: UserRole;
  name: string;
  nationalId?: string;
  phone?: string;
  parentPhone?: string;
  age?: number | null;
  mosqueId?: string | null;
  mosqueIds?: string[];
  halqaId?: string | null;
  halqaName?: string | null;
  track?: string | null;
}): UserProfile {
  const mosqueIds = normalizeMosqueIds(params.mosqueId, params.mosqueIds);
  return {
    id: params.id || `${SPREADSHEET_DRAFT_ID_PREFIX}${generateSecureHex(8)}`,
    nationalId: params.nationalId || '',
    name: params.name,
    age: params.age ?? null,
    phone: params.phone || '',
    parentPhone: params.parentPhone || '',
    role: params.role,
    roleTitle: ROLE_TO_LABEL[params.role] || params.role,
    assignedComplex: params.complexName,
    complexId: params.complexId,
    mosqueId: mosqueIds[0] || undefined,
    mosqueIds,
    halqaId: params.halqaId || undefined,
    halqaName: params.halqaName || undefined,
    track: params.track || undefined,
    attendanceStatus: 'غائب',
    arrivalMethod: 'لم يحضر بعد',
    recitationStatus: 'لم يبدأ',
    hasTested: false,
    examQuestions: [],
    examMistakes: [],
    examEvaluations: [],
    isOnline: false,
    isActive: true,
    redirectMessage: '',
    isDraft: true,
  };
}

export interface SpreadsheetRowMutationResult {
  user: UserProfile;
  promoted: boolean;
  promotedFromDraftId?: string;
  isDraft: boolean;
}

export async function createSpreadsheetAccountRow(input: {
  complexId: string;
  complexName: string;
  role: UserRole;
  name: string;
  nationalId?: string;
  phone?: string;
  parentPhone?: string;
  age?: number | null;
  mosqueId?: string | null;
  mosqueIds?: string[];
  halqaId?: string | null;
  track?: string | null;
}): Promise<ServiceResult<SpreadsheetRowMutationResult>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const cleanName = input.name.trim();
  if (!cleanName) return { error: 'يرجى كتابة الاسم الكامل.' };

  const existingDraftsRes = await fetchComplexSpreadsheetDrafts(input.complexId);
  const existingDrafts = existingDraftsRes.data || [];

  const cleanNidInput = normalizeArabicDigits(input.nationalId || '').replace(/\D/g, '').trim();
  if (cleanNidInput) {
    if (!/^\d{10}$/.test(cleanNidInput)) {
      return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام (أو اتركه فارغاً لإكماله لاحقاً).' };
    }
    const { data: dup } = await supabase
      .from('platform_users')
      .select('id, name')
      .eq('national_id', cleanNidInput)
      .limit(1);
    if (dup && dup.length > 0) {
      return { error: `رقم الهوية (${cleanNidInput}) مسجل بالفعل لحساب «${dup[0].name}».` };
    }
    const draftDup = existingDrafts.find(
      (d) => !isPlaceholderNationalId(d.nationalId, d.role) && d.nationalId === cleanNidInput
    );
    if (draftDup) {
      return { error: `رقم الهوية (${cleanNidInput}) موجود بالفعل في صف «${draftDup.name}».` };
    }
  }

  let cleanPhone = '';
  if (input.phone && input.phone.trim()) {
    const normalizedPhone = normalizePhoneInput(input.phone.trim());
    if (normalizedPhone.replace(/\D/g, '').length < 9) {
      return { error: 'يرجى إدخال رقم جوال صحيح (مثال: 05XXXXXXXX).' };
    }
    cleanPhone = normalizedPhone;
  }

  let cleanParentPhone = '';
  if (input.parentPhone && input.parentPhone.trim()) {
    const normalizedParent = normalizePhoneInput(input.parentPhone.trim());
    if (normalizedParent.replace(/\D/g, '').length < 9) {
      return { error: 'يرجى إدخال رقم جوال ولي أمر صحيح.' };
    }
    cleanParentPhone = normalizedParent;
  }

  let resolvedMosqueIds = normalizeMosqueIds(input.mosqueId, input.mosqueIds);
  let resolvedHalqaId: string | null = input.halqaId ? input.halqaId.trim() : null;
  let resolvedHalqaName: string | null = null;

  if (resolvedHalqaId) {
    const { data: halqaRow } = await supabase
      .from('halaqat')
      .select('id, name, mosque_id, teacher_id')
      .eq('id', resolvedHalqaId)
      .maybeSingle<{ id: string; name: string; mosque_id: string; teacher_id: string | null }>();
    if (!halqaRow) {
      return { error: 'الحلقة المختارة غير موجودة.' };
    }
    if (input.role === 'teacher') {
      if (halqaRow.teacher_id) {
        const { data: tRow } = await supabase
          .from('platform_users')
          .select('name')
          .eq('id', halqaRow.teacher_id)
          .maybeSingle<{ name: string }>();
        return {
          error: `الحلقة «${halqaRow.name}» مشغولة بالفعل بالمعلم «${tRow?.name || 'آخر'}» ولا يمكن ربط معلمين بنفس الحلقة.`,
        };
      }
      const draftHolder = existingDrafts.find(
        (d) => d.role === 'teacher' && d.halqaId === resolvedHalqaId
      );
      if (draftHolder) {
        return {
          error: `الحلقة «${halqaRow.name}» محجوزة بالفعل للمعلم «${draftHolder.name}» ولا يمكن ربط معلمين بنفس الحلقة.`,
        };
      }
    }
    resolvedHalqaName = halqaRow.name;
    if (!resolvedMosqueIds.includes(halqaRow.mosque_id)) {
      resolvedMosqueIds = normalizeMosqueIds(halqaRow.mosque_id, resolvedMosqueIds);
    }
  }

  const isComplexWide =
    input.role === 'complex_manager' ||
    input.role === 'edu_supervisor' ||
    input.role === 'admin_supervisor' ||
    input.role === 'supervisor';

  const finalMosqueIds = isComplexWide ? [] : resolvedMosqueIds;
  const finalMosqueId = isComplexWide ? null : finalMosqueIds[0] || null;
  const finalAge =
    input.age !== undefined && input.age !== null && Number.isFinite(Number(input.age))
      ? Math.round(Number(input.age))
      : null;

  const candidateUser = buildSpreadsheetDraftUser({
    complexId: input.complexId,
    complexName: input.complexName,
    role: input.role,
    name: cleanName,
    nationalId: cleanNidInput,
    phone: cleanPhone,
    parentPhone: input.role === 'student' ? cleanParentPhone : '',
    age: input.role === 'student' ? finalAge : null,
    mosqueId: finalMosqueId,
    mosqueIds: finalMosqueIds,
    halqaId: input.role === 'teacher' || input.role === 'student' ? resolvedHalqaId : null,
    halqaName: input.role === 'teacher' || input.role === 'student' ? resolvedHalqaName : null,
    track: input.role === 'student' ? (input.track?.trim() || '5 أجزاء') : null,
  });

  if (isAccountDataIncomplete(candidateUser)) {
    const saveRes = await saveComplexSpreadsheetDrafts(input.complexId, [
      candidateUser,
      ...existingDrafts,
    ]);
    if (saveRes.error) {
      return { error: saveRes.error, schemaMissing: saveRes.schemaMissing };
    }
    return {
      data: {
        user: candidateUser,
        promoted: false,
        isDraft: true,
      },
    };
  }

  const finalDbNid =
    cleanNidInput || (await allocateFreshDbPlaceholderNid(input.role === 'parent' ? '99' : '00'));

  const { data: inserted, error } = await insertPlatformUserSafe({
    name: cleanName,
    national_id: finalDbNid,
    age: input.role === 'student' ? finalAge : null,
    phone: cleanPhone,
    parent_phone: input.role === 'student' ? cleanParentPhone : '',
    role: input.role,
    role_title: ROLE_TO_LABEL[input.role] || input.role,
    complex_id: input.complexId,
    assigned_complex: input.complexName,
    mosque_id: finalMosqueId,
    mosque_ids: finalMosqueIds,
    halqa_id: input.role === 'teacher' || input.role === 'student' ? resolvedHalqaId : null,
    halqa_name: input.role === 'teacher' || input.role === 'student' ? resolvedHalqaName : null,
    track: input.role === 'student' ? (input.track?.trim() || '5 أجزاء') : null,
    direct_token: generateDirectToken(),
    is_trial: false,
    is_active: true,
  });

  if (error || !inserted) {
    return {
      error: formatDbError(error, 'تعذر إضافة الصف الجديد في قاعدة البيانات.'),
      schemaMissing: isSchemaError(error),
    };
  }

  const mapped = mapDbUser(inserted);
  if (isMultiMosqueRole(mapped.role) && finalMosqueIds.length > 0) {
    await saveUserMosqueMapEntries(input.complexId, { [mapped.id]: finalMosqueIds });
  }
  if (mapped.role === 'teacher' && resolvedHalqaId) {
    await syncTeacherHalaqatLinks(mapped.id, [resolvedHalqaId]);
  }
  if (mapped.role === 'student' && (cleanParentPhone || mapped.parentNationalId)) {
    await ensureParentAccountForStudent(mapped);
  }

  broadcastComplexTableEvent(input.complexId, 'platform_users', 'upsert', {
    id: mapped.id,
    record: mapped,
    label: mapped.name,
  });
  return {
    data: {
      user: mapped,
      promoted: true,
      isDraft: false,
    },
  };
}

export interface SpreadsheetRowPatch {
  name?: string;
  nationalId?: string;
  phone?: string;
  parentPhone?: string;
  age?: number | null;
  role?: UserRole;
  mosqueId?: string | null;
  mosqueIds?: string[];
  halqaId?: string | null;
  halqaIds?: string[];
  track?: string | null;
}

export async function deleteSpreadsheetAccountRow(
  id: string,
  complexId: string
): Promise<ServiceResult> {
  if (isSpreadsheetDraftId(id)) {
    const existing = (await fetchComplexSpreadsheetDrafts(complexId)).data || [];
    const remaining = existing.filter((d) => d.id !== id);
    return await saveComplexSpreadsheetDrafts(complexId, remaining);
  }
  return await deleteAccount(id);
}

export async function deleteSpreadsheetAccountRowsBulk(
  ids: string[],
  complexId: string,
  excludeUserId?: string | null
): Promise<
  ServiceResult<{
    deletedDraftsCount: number;
    deletedAccountsCount: number;
    totalDeleted: number;
  }>
> {
  const cleanIds = Array.from(
    new Set(
      ids
        .map((id) => id.trim())
        .filter((id) => Boolean(id) && (!excludeUserId || id !== excludeUserId))
    )
  );
  if (cleanIds.length === 0) {
    return { error: 'لا توجد سجلات محددة صالحة للحذف.' };
  }

  const draftIds = cleanIds.filter((id) => isSpreadsheetDraftId(id));
  const accountIds = cleanIds.filter((id) => !isSpreadsheetDraftId(id));

  let deletedDraftsCount = 0;
  let deletedAccountsCount = 0;

  if (draftIds.length > 0) {
    const draftIdSet = new Set(draftIds);
    const existing = (await fetchComplexSpreadsheetDrafts(complexId)).data || [];
    const remaining = existing.filter((d) => !draftIdSet.has(d.id));
    deletedDraftsCount = existing.length - remaining.length;
    if (deletedDraftsCount > 0) {
      const saveRes = await saveComplexSpreadsheetDrafts(complexId, remaining);
      if (saveRes.error) {
        return { error: saveRes.error, schemaMissing: saveRes.schemaMissing };
      }
    }
  }

  if (accountIds.length > 0) {
    const bulkRes = await deleteAccountsBulk(accountIds, excludeUserId || undefined);
    if (bulkRes.error) {
      return { error: bulkRes.error, schemaMissing: bulkRes.schemaMissing };
    }
    deletedAccountsCount = bulkRes.data || 0;
  }

  return {
    data: {
      deletedDraftsCount,
      deletedAccountsCount,
      totalDeleted: deletedDraftsCount + deletedAccountsCount,
    },
  };
}

export async function updateSpreadsheetAccountRow(input: {
  id: string;
  complexId: string;
  patch: SpreadsheetRowPatch;
}): Promise<ServiceResult<SpreadsheetRowMutationResult>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const allDrafts = (await fetchComplexSpreadsheetDrafts(input.complexId)).data || [];

  if (isSpreadsheetDraftId(input.id)) {
    const draftIndex = allDrafts.findIndex((d) => d.id === input.id);
    if (draftIndex === -1) {
      return { error: 'تعذر العثور على الصف المطلوب تعديله.' };
    }
    const existingDraft = allDrafts[draftIndex];
    const effectiveRole: UserRole = input.patch.role ?? existingDraft.role;
    const nextDraft: UserProfile = {
      ...existingDraft,
      role: effectiveRole,
      roleTitle: ROLE_TO_LABEL[effectiveRole] || effectiveRole,
      isDraft: true,
    };

    if (input.patch.name !== undefined) {
      const cleanName = input.patch.name.trim();
      if (!cleanName) return { error: 'لا يمكن ترك الاسم فارغاً.' };
      nextDraft.name = cleanName;
    }

    if (input.patch.nationalId !== undefined) {
      const cleanNid = normalizeArabicDigits(input.patch.nationalId).replace(/\D/g, '').trim();
      if (!cleanNid) {
        nextDraft.nationalId = '';
      } else {
        if (!/^\d{10}$/.test(cleanNid)) {
          return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام (أو اتركه فارغاً).' };
        }
        const { data: collision } = await supabase
          .from('platform_users')
          .select('id, name')
          .eq('national_id', cleanNid)
          .limit(1);
        if (collision && collision.length > 0) {
          return {
            error: `رقم الهوية (${cleanNid}) مستخدم بالفعل في حساب «${collision[0].name}».`,
          };
        }
        const draftCollision = allDrafts.find(
          (d) =>
            d.id !== input.id &&
            !isPlaceholderNationalId(d.nationalId, d.role) &&
            d.nationalId === cleanNid
        );
        if (draftCollision) {
          return {
            error: `رقم الهوية (${cleanNid}) مستخدم بالفعل في صف «${draftCollision.name}».`,
          };
        }
        nextDraft.nationalId = cleanNid;
      }
    }

    if (input.patch.phone !== undefined) {
      const trimmed = input.patch.phone.trim();
      if (!trimmed) {
        nextDraft.phone = '';
      } else {
        const normalized = normalizePhoneInput(trimmed);
        if (normalized.replace(/\D/g, '').length < 9) {
          return { error: 'يرجى إدخال رقم جوال صحيح (مثال: 05XXXXXXXX).' };
        }
        nextDraft.phone = normalized;
      }
    }

    if (input.patch.parentPhone !== undefined) {
      const trimmed = input.patch.parentPhone.trim();
      if (!trimmed) {
        nextDraft.parentPhone = '';
      } else {
        const normalized = normalizePhoneInput(trimmed);
        if (normalized.replace(/\D/g, '').length < 9) {
          return { error: 'يرجى إدخال رقم جوال ولي أمر صحيح.' };
        }
        nextDraft.parentPhone = normalized;
      }
    }

    if (input.patch.age !== undefined) {
      if (input.patch.age === null) {
        nextDraft.age = null;
      } else {
        const num = Math.round(Number(input.patch.age));
        if (!Number.isFinite(num) || num < 4 || num > 95) {
          return { error: 'العمر يجب أن يكون رقماً بين 4 و 95.' };
        }
        nextDraft.age = num;
      }
    }

    if (input.patch.track !== undefined) {
      nextDraft.track = input.patch.track ? input.patch.track.trim() : undefined;
    }

    const touchesAssignment =
      input.patch.role !== undefined ||
      input.patch.mosqueId !== undefined ||
      input.patch.mosqueIds !== undefined ||
      input.patch.halqaId !== undefined ||
      input.patch.halqaIds !== undefined;

    let nextMosqueIds = normalizeMosqueIds(nextDraft.mosqueId, nextDraft.mosqueIds);
    let nextTeacherHalqaIds: string[] = [];

    if (touchesAssignment) {
      const isComplexWide =
        effectiveRole === 'complex_manager' ||
        effectiveRole === 'edu_supervisor' ||
        effectiveRole === 'admin_supervisor' ||
        effectiveRole === 'supervisor';

      if (isComplexWide) {
        nextMosqueIds = [];
        nextDraft.mosqueId = undefined;
        nextDraft.mosqueIds = [];
        nextDraft.halqaId = undefined;
        nextDraft.halqaName = undefined;
      } else if (effectiveRole === 'teacher') {
        const { data: complexHalaqat } = await supabase
          .from('halaqat')
          .select('*')
          .eq('complex_id', input.complexId);
        const halaqat = ((complexHalaqat || []) as DbHalqaRow[]).map(mapDbHalqa);
        const halqaById = new Map(halaqat.map((h) => [h.id, h]));

        let requestedHalqaIds: string[];
        if (input.patch.halqaIds !== undefined) {
          requestedHalqaIds = Array.from(new Set(input.patch.halqaIds.filter(Boolean)));
        } else if (input.patch.halqaId !== undefined) {
          requestedHalqaIds = input.patch.halqaId ? [input.patch.halqaId] : [];
        } else {
          requestedHalqaIds = existingDraft.halqaId ? [existingDraft.halqaId] : [];
        }

        if (input.patch.mosqueIds !== undefined) {
          const targetMids = normalizeMosqueIds(undefined, input.patch.mosqueIds);
          requestedHalqaIds = requestedHalqaIds.filter((hid) => {
            const h = halqaById.get(hid);
            return h && targetMids.includes(h.mosqueId);
          });
          nextMosqueIds = targetMids;
        } else if (input.patch.mosqueId !== undefined) {
          const targetMid = input.patch.mosqueId || '';
          requestedHalqaIds = requestedHalqaIds.filter((hid) => {
            const h = halqaById.get(hid);
            return h && h.mosqueId === targetMid;
          });
          nextMosqueIds = targetMid ? [targetMid] : [];
        }

        const seenTeacherMosques = new Set<string>();
        const validHalqaObjs: HalqaRecord[] = [];
        for (const hid of requestedHalqaIds) {
          const h = halqaById.get(hid);
          if (!h) {
            return { error: 'إحدى الحلقات المختارة غير موجودة.' };
          }
          if (h.teacherId) {
            const { data: occTeacher } = await supabase
              .from('platform_users')
              .select('name')
              .eq('id', h.teacherId)
              .maybeSingle<{ name: string }>();
            return {
              error: `ممنوع: الحلقة «${h.name}» يشغلها المعلم «${occTeacher?.name || 'آخر'}» ولا يمكن الجمع بين معلمين في نفس الحلقة.`,
            };
          }
          const draftOcc = allDrafts.find(
            (d) => d.id !== input.id && d.role === 'teacher' && d.halqaId === h.id
          );
          if (draftOcc) {
            return {
              error: `ممنوع: الحلقة «${h.name}» محجوزة بالفعل للمعلم «${draftOcc.name}» ولا يمكن الجمع بين معلمين في نفس الحلقة.`,
            };
          }
          if (seenTeacherMosques.has(h.mosqueId)) {
            return { error: 'ممنوع: لا يمكن إسناد أكثر من حلقة واحدة للمعلم داخل نفس المسجد.' };
          }
          seenTeacherMosques.add(h.mosqueId);
          validHalqaObjs.push(h);
          if (!nextMosqueIds.includes(h.mosqueId)) {
            nextMosqueIds = normalizeMosqueIds(h.mosqueId, nextMosqueIds);
          }
        }

        nextTeacherHalqaIds = validHalqaObjs.map((h) => h.id);
        nextDraft.mosqueId = nextMosqueIds[0] || undefined;
        nextDraft.mosqueIds = nextMosqueIds;
        nextDraft.halqaId = validHalqaObjs[0]?.id || undefined;
        nextDraft.halqaName =
          validHalqaObjs.length > 0 ? validHalqaObjs.map((h) => h.name).join('، ') : undefined;
      } else if (effectiveRole === 'student') {
        const requestedHalqaId =
          input.patch.halqaId !== undefined ? input.patch.halqaId : existingDraft.halqaId;

        if (requestedHalqaId) {
          const { data: hRow } = await supabase
            .from('halaqat')
            .select('id, name, mosque_id')
            .eq('id', requestedHalqaId)
            .maybeSingle<{ id: string; name: string; mosque_id: string }>();

          if (!hRow) return { error: 'الحلقة المختارة غير موجودة.' };

          if (
            input.patch.mosqueId !== undefined &&
            input.patch.mosqueId &&
            input.patch.mosqueId !== hRow.mosque_id &&
            input.patch.halqaId === undefined
          ) {
            nextMosqueIds = [input.patch.mosqueId];
            nextDraft.mosqueId = input.patch.mosqueId;
            nextDraft.mosqueIds = nextMosqueIds;
            nextDraft.halqaId = undefined;
            nextDraft.halqaName = undefined;
          } else {
            nextMosqueIds = [hRow.mosque_id];
            nextDraft.mosqueId = hRow.mosque_id;
            nextDraft.mosqueIds = nextMosqueIds;
            nextDraft.halqaId = hRow.id;
            nextDraft.halqaName = hRow.name;
          }
        } else {
          const requestedMosque =
            input.patch.mosqueId !== undefined ? input.patch.mosqueId : existingDraft.mosqueId;
          nextMosqueIds = requestedMosque ? [requestedMosque] : [];
          nextDraft.mosqueId = requestedMosque || undefined;
          nextDraft.mosqueIds = nextMosqueIds;
          nextDraft.halqaId = undefined;
          nextDraft.halqaName = undefined;
        }
        if (!nextDraft.track) nextDraft.track = '5 أجزاء';
      } else {
        if (input.patch.mosqueIds !== undefined) {
          nextMosqueIds = normalizeMosqueIds(undefined, input.patch.mosqueIds);
        } else if (input.patch.mosqueId !== undefined) {
          nextMosqueIds = input.patch.mosqueId ? [input.patch.mosqueId] : [];
        }
        if (effectiveRole === 'display' && nextMosqueIds.length > 1) {
          nextMosqueIds = [nextMosqueIds[0]];
        }
        nextDraft.mosqueId = nextMosqueIds[0] || undefined;
        nextDraft.mosqueIds = nextMosqueIds;
        nextDraft.halqaId = undefined;
        nextDraft.halqaName = undefined;
      }
    }

    if (isAccountDataIncomplete(nextDraft)) {
      const nextDrafts = [...allDrafts];
      nextDrafts[draftIndex] = nextDraft;
      const saveRes = await saveComplexSpreadsheetDrafts(input.complexId, nextDrafts);
      if (saveRes.error) {
        return { error: saveRes.error, schemaMissing: saveRes.schemaMissing };
      }
      return {
        data: {
          user: nextDraft,
          promoted: false,
          isDraft: true,
        },
      };
    }

    // All required fields are now complete -> Promote draft to live platform account!
    if (effectiveRole === 'teacher' && nextDraft.halqaId && nextTeacherHalqaIds.length === 0) {
      nextTeacherHalqaIds = [nextDraft.halqaId];
    }

    const finalDbNid =
      nextDraft.nationalId && /^\d{10}$/.test(nextDraft.nationalId)
        ? nextDraft.nationalId
        : await allocateFreshDbPlaceholderNid(effectiveRole === 'parent' ? '99' : '00');

    const { data: inserted, error: insErr } = await insertPlatformUserSafe({
      name: nextDraft.name,
      national_id: finalDbNid,
      age: effectiveRole === 'student' ? (nextDraft.age ?? null) : null,
      phone: nextDraft.phone || '',
      parent_phone: effectiveRole === 'student' ? (nextDraft.parentPhone || '') : '',
      role: effectiveRole,
      role_title: ROLE_TO_LABEL[effectiveRole] || effectiveRole,
      complex_id: input.complexId,
      assigned_complex: nextDraft.assignedComplex || null,
      mosque_id: nextDraft.mosqueId || null,
      mosque_ids: nextMosqueIds,
      halqa_id:
        effectiveRole === 'teacher' || effectiveRole === 'student'
          ? nextDraft.halqaId || null
          : null,
      halqa_name:
        effectiveRole === 'teacher' || effectiveRole === 'student'
          ? nextDraft.halqaName || null
          : null,
      track: effectiveRole === 'student' ? (nextDraft.track || '5 أجزاء') : null,
      direct_token: generateDirectToken(),
      is_trial: false,
      is_active: true,
    });

    if (insErr || !inserted) {
      return {
        error: formatDbError(insErr, 'تعذر تفعيل الحساب في قاعدة البيانات.'),
        schemaMissing: isSchemaError(insErr),
      };
    }

    const mapped = mapDbUser(inserted);
    const remainingDrafts = allDrafts.filter((d) => d.id !== input.id);
    await saveComplexSpreadsheetDrafts(input.complexId, remainingDrafts);

    const extraTeacherHalqaIds = Array.isArray(nextDraft.roleAssignments)
      ? nextDraft.roleAssignments
          .filter((a) => a.role === 'teacher' && a.halqaId)
          .map((a) => a.halqaId as string)
      : [];
    const allTeacherHalqaIds = Array.from(
      new Set([...nextTeacherHalqaIds, ...extraTeacherHalqaIds])
    );

    if (Array.isArray(nextDraft.roleAssignments) && nextDraft.roleAssignments.length > 0) {
      await saveUserRoleAssignmentsMapEntries(input.complexId, {
        [mapped.id]: nextDraft.roleAssignments,
      });
    }
    if ((isMultiMosqueRole(mapped.role) || nextDraft.roleAssignments?.length) && nextMosqueIds.length > 0) {
      await saveUserMosqueMapEntries(input.complexId, { [mapped.id]: nextMosqueIds });
    }
    if (allTeacherHalqaIds.length > 0) {
      if (mapped.role === 'teacher') {
        await syncTeacherHalaqatLinks(mapped.id, allTeacherHalqaIds);
      } else {
        await supabase
          .from('halaqat')
          .update({ teacher_id: mapped.id })
          .in('id', allTeacherHalqaIds);
      }
    }
    if (mapped.role === 'student' && (mapped.parentPhone || mapped.parentNationalId)) {
      await ensureParentAccountForStudent(mapped);
    }

    broadcastComplexTableEvent(input.complexId, 'platform_users', 'upsert', {
      id: mapped.id,
      record: mapped,
      label: mapped.name,
    });

    return {
      data: {
        user: mapped,
        promoted: true,
        promotedFromDraftId: input.id,
        isDraft: false,
      },
    };
  }

  const { data: existingRow, error: fetchErr } = await supabase
    .from('platform_users')
    .select('*')
    .eq('id', input.id)
    .maybeSingle<DbUserRow>();

  if (fetchErr || !existingRow) {
    return { error: formatDbError(fetchErr, 'تعذر العثور على الحساب المطلوب تعديله.') };
  }

  const previousMappedUser = mapDbUser(existingRow);
  const wasIncomplete = isAccountDataIncomplete(previousMappedUser);

  const effectiveRole: UserRole = input.patch.role ?? existingRow.role;
  const dbPatch: Record<string, unknown> = {};

  if (input.patch.name !== undefined) {
    const cleanName = input.patch.name.trim();
    if (!cleanName) return { error: 'لا يمكن ترك الاسم فارغاً.' };
    dbPatch.name = cleanName;
  }

  if (input.patch.role !== undefined) {
    dbPatch.role = input.patch.role;
    dbPatch.role_title = ROLE_TO_LABEL[input.patch.role] || input.patch.role;
  }

  if (input.patch.nationalId !== undefined) {
    const cleanNid = normalizeArabicDigits(input.patch.nationalId).replace(/\D/g, '').trim();
    if (!cleanNid) {
      if (isPlaceholderNationalId(existingRow.national_id, effectiveRole)) {
        dbPatch.national_id = existingRow.national_id;
      } else {
        dbPatch.national_id = await allocateFreshDbPlaceholderNid(
          effectiveRole === 'parent' ? '99' : '00'
        );
      }
    } else {
      if (!/^\d{10}$/.test(cleanNid)) {
        return { error: 'رقم الهوية يجب أن يتكون من 10 أرقام (أو اتركه فارغاً).' };
      }
      if (cleanNid !== existingRow.national_id) {
        const { data: collision } = await supabase
          .from('platform_users')
          .select('id, name')
          .eq('national_id', cleanNid)
          .neq('id', input.id)
          .limit(1);
        if (collision && collision.length > 0) {
          return {
            error: `رقم الهوية (${cleanNid}) مستخدم بالفعل في حساب «${collision[0].name}».`,
          };
        }
        const draftCollision = allDrafts.find(
          (d) => !isPlaceholderNationalId(d.nationalId, d.role) && d.nationalId === cleanNid
        );
        if (draftCollision) {
          return {
            error: `رقم الهوية (${cleanNid}) مستخدم بالفعل في صف «${draftCollision.name}».`,
          };
        }
      }
      dbPatch.national_id = cleanNid;
    }
  }

  if (input.patch.phone !== undefined) {
    const trimmed = input.patch.phone.trim();
    if (!trimmed) {
      dbPatch.phone = '';
    } else {
      const normalized = normalizePhoneInput(trimmed);
      const digitsOnly = normalized.replace(/\D/g, '');
      if (digitsOnly.length < 9) {
        return { error: 'يرجى إدخال رقم جوال صحيح (مثال: 05XXXXXXXX).' };
      }
      dbPatch.phone = normalized;
    }
  }

  if (
    (input.patch.parentPhone !== undefined || input.patch.role !== undefined) &&
    effectiveRole === 'student' &&
    normalizePhoneInput(
      input.patch.parentPhone !== undefined
        ? input.patch.parentPhone
        : existingRow.parent_phone || ''
    ).replace(/\D/g, '').length < 9
  ) {
    return { error: 'رقم جوال ولي الأمر إلزامي لكل طالب ولا يمكن تركه فارغاً.' };
  }

  if (input.patch.parentPhone !== undefined) {
    const trimmed = input.patch.parentPhone.trim();
    if (!trimmed) {
      dbPatch.parent_phone = '';
    } else {
      const normalized = normalizePhoneInput(trimmed);
      const digitsOnly = normalized.replace(/\D/g, '');
      if (digitsOnly.length < 9) {
        return { error: 'يرجى إدخال رقم جوال ولي أمر صحيح.' };
      }
      dbPatch.parent_phone = normalized;
    }
  }

  if (input.patch.age !== undefined) {
    if (input.patch.age === null) {
      dbPatch.age = null;
    } else {
      const num = Math.round(Number(input.patch.age));
      if (!Number.isFinite(num) || num < 4 || num > 95) {
        return { error: 'العمر يجب أن يكون رقماً بين 4 و 95.' };
      }
      dbPatch.age = num;
    }
  }

  if (input.patch.track !== undefined) {
    dbPatch.track = input.patch.track ? input.patch.track.trim() : null;
  }

  const touchesAssignment =
    input.patch.role !== undefined ||
    input.patch.mosqueId !== undefined ||
    input.patch.mosqueIds !== undefined ||
    input.patch.halqaId !== undefined ||
    input.patch.halqaIds !== undefined;

  let nextMosqueIds: string[] = [];
  let nextTeacherHalqaIds: string[] = [];

  if (touchesAssignment) {
    const existingMap = await fetchComplexUserMosqueMap(input.complexId);
    const currentMosqueIds = normalizeMosqueIds(existingRow.mosque_id, [
      ...parseStringArray(existingRow.mosque_ids),
      ...(existingMap[input.id] || []),
    ]);

    const isComplexWide =
      effectiveRole === 'complex_manager' ||
      effectiveRole === 'edu_supervisor' ||
      effectiveRole === 'admin_supervisor' ||
      effectiveRole === 'supervisor';

    if (isComplexWide) {
      nextMosqueIds = [];
      dbPatch.mosque_id = null;
      dbPatch.mosque_ids = [];
      dbPatch.halqa_id = null;
      dbPatch.halqa_name = null;
    } else if (effectiveRole === 'teacher') {
      const { data: complexHalaqat } = await supabase
        .from('halaqat')
        .select('*')
        .eq('complex_id', input.complexId);
      const halaqat = ((complexHalaqat || []) as DbHalqaRow[]).map(mapDbHalqa);
      const halqaById = new Map(halaqat.map((h) => [h.id, h]));

      let requestedHalqaIds: string[];
      if (input.patch.halqaIds !== undefined) {
        requestedHalqaIds = Array.from(new Set(input.patch.halqaIds.filter(Boolean)));
      } else if (input.patch.halqaId !== undefined) {
        requestedHalqaIds = input.patch.halqaId ? [input.patch.halqaId] : [];
      } else {
        requestedHalqaIds = halaqat.filter((h) => h.teacherId === input.id).map((h) => h.id);
        if (requestedHalqaIds.length === 0 && existingRow.halqa_id) {
          requestedHalqaIds = [existingRow.halqa_id];
        }
      }

      if (input.patch.mosqueIds !== undefined) {
        const targetMids = normalizeMosqueIds(undefined, input.patch.mosqueIds);
        requestedHalqaIds = requestedHalqaIds.filter((hid) => {
          const h = halqaById.get(hid);
          return h && targetMids.includes(h.mosqueId);
        });
        nextMosqueIds = targetMids;
      } else if (input.patch.mosqueId !== undefined) {
        const targetMid = input.patch.mosqueId || '';
        requestedHalqaIds = requestedHalqaIds.filter((hid) => {
          const h = halqaById.get(hid);
          return h && h.mosqueId === targetMid;
        });
        nextMosqueIds = targetMid ? [targetMid] : [];
      } else {
        nextMosqueIds = currentMosqueIds;
      }

      const seenTeacherMosques = new Set<string>();
      const validHalqaObjs: HalqaRecord[] = [];
      for (const hid of requestedHalqaIds) {
        const h = halqaById.get(hid);
        if (!h) {
          return { error: 'إحدى الحلقات المختارة غير موجودة.' };
        }
        if (h.teacherId && h.teacherId !== input.id) {
          const { data: occTeacher } = await supabase
            .from('platform_users')
            .select('name')
            .eq('id', h.teacherId)
            .maybeSingle<{ name: string }>();
          return {
            error: `ممنوع: الحلقة «${h.name}» يشغلها المعلم «${occTeacher?.name || 'آخر'}» ولا يمكن الجمع بين معلمين في نفس الحلقة.`,
          };
        }
        const draftOcc = allDrafts.find(
          (d) => d.role === 'teacher' && d.halqaId === h.id
        );
        if (draftOcc) {
          return {
            error: `ممنوع: الحلقة «${h.name}» محجوزة بالفعل للمعلم «${draftOcc.name}» ولا يمكن الجمع بين معلمين في نفس الحلقة.`,
          };
        }
        if (seenTeacherMosques.has(h.mosqueId)) {
          return { error: 'ممنوع: لا يمكن إسناد أكثر من حلقة واحدة للمعلم داخل نفس المسجد.' };
        }
        seenTeacherMosques.add(h.mosqueId);
        validHalqaObjs.push(h);
        if (!nextMosqueIds.includes(h.mosqueId)) {
          nextMosqueIds = normalizeMosqueIds(h.mosqueId, nextMosqueIds);
        }
      }

      nextTeacherHalqaIds = validHalqaObjs.map((h) => h.id);
      dbPatch.mosque_id = nextMosqueIds[0] || null;
      dbPatch.mosque_ids = nextMosqueIds;
      dbPatch.halqa_id = validHalqaObjs[0]?.id || null;
      dbPatch.halqa_name =
        validHalqaObjs.length > 0 ? validHalqaObjs.map((h) => h.name).join('، ') : null;
    } else if (effectiveRole === 'student') {
      const requestedHalqaId =
        input.patch.halqaId !== undefined ? input.patch.halqaId : existingRow.halqa_id;

      if (requestedHalqaId) {
        const { data: hRow } = await supabase
          .from('halaqat')
          .select('id, name, mosque_id')
          .eq('id', requestedHalqaId)
          .maybeSingle<{ id: string; name: string; mosque_id: string }>();

        if (!hRow) return { error: 'الحلقة المختارة غير موجودة.' };

        if (
          input.patch.mosqueId !== undefined &&
          input.patch.mosqueId &&
          input.patch.mosqueId !== hRow.mosque_id &&
          input.patch.halqaId === undefined
        ) {
          nextMosqueIds = [input.patch.mosqueId];
          dbPatch.mosque_id = input.patch.mosqueId;
          dbPatch.mosque_ids = nextMosqueIds;
          dbPatch.halqa_id = null;
          dbPatch.halqa_name = null;
        } else {
          nextMosqueIds = [hRow.mosque_id];
          dbPatch.mosque_id = hRow.mosque_id;
          dbPatch.mosque_ids = nextMosqueIds;
          dbPatch.halqa_id = hRow.id;
          dbPatch.halqa_name = hRow.name;
        }
      } else {
        const requestedMosque =
          input.patch.mosqueId !== undefined ? input.patch.mosqueId : existingRow.mosque_id;
        nextMosqueIds = requestedMosque ? [requestedMosque] : [];
        dbPatch.mosque_id = requestedMosque || null;
        dbPatch.mosque_ids = nextMosqueIds;
        dbPatch.halqa_id = null;
        dbPatch.halqa_name = null;
      }
    } else {
      if (input.patch.mosqueIds !== undefined) {
        nextMosqueIds = normalizeMosqueIds(undefined, input.patch.mosqueIds);
      } else if (input.patch.mosqueId !== undefined) {
        nextMosqueIds = input.patch.mosqueId ? [input.patch.mosqueId] : [];
      } else {
        nextMosqueIds = currentMosqueIds;
      }
      if (effectiveRole === 'display' && nextMosqueIds.length > 1) {
        nextMosqueIds = [nextMosqueIds[0]];
      }
      dbPatch.mosque_id = nextMosqueIds[0] || null;
      dbPatch.mosque_ids = nextMosqueIds;
      dbPatch.halqa_id = null;
      dbPatch.halqa_name = null;
    }
  }

  const { data: updated, error: updErr } = await updatePlatformUserSafe(input.id, dbPatch);
  if (updErr || !updated) {
    return {
      error: formatDbError(updErr, 'تعذر حفظ التعديل في قاعدة البيانات.'),
      schemaMissing: isSchemaError(updErr),
    };
  }

  const mappedBase = mapDbUser(updated);
  const mapped: UserProfile = {
    ...mappedBase,
    mosqueId: touchesAssignment ? nextMosqueIds[0] ?? undefined : mappedBase.mosqueId,
    mosqueIds: touchesAssignment
      ? nextMosqueIds.length > 0
        ? nextMosqueIds
        : mappedBase.mosqueIds
      : mappedBase.mosqueIds,
  };

  if (touchesAssignment) {
    await saveUserMosqueMapEntries(input.complexId, {
      [mapped.id]:
        isMultiMosqueRole(mapped.role) && nextMosqueIds.length > 0 ? nextMosqueIds : null,
    });
    if (mapped.role === 'teacher') {
      await syncTeacherHalaqatLinks(mapped.id, nextTeacherHalqaIds);
    } else if (existingRow.role === 'teacher') {
      await syncTeacherHalaqatLinks(mapped.id, []);
    }
  }

  if (mapped.role === 'student' && (mapped.parentPhone || mapped.parentNationalId)) {
    await ensureParentAccountForStudent(mapped);
  }

  broadcastComplexTableEvent(input.complexId, 'platform_users', 'upsert', {
    id: mapped.id,
    record: mapped,
    label: mapped.name,
  });

  const nowComplete = !isAccountDataIncomplete(mapped);
  return {
    data: {
      user: mapped,
      promoted: wasIncomplete && nowComplete,
      isDraft: false,
    },
  };
}

export interface FlexibleJsonImportReport {
  totalImported: number;
  activatedAccountsCount?: number;
  stagedDraftsCount?: number;
  importedByRole: Record<string, number>;
  autoCreatedMosques: number;
  autoCreatedHalaqat: number;
  exactDuplicatesRemoved: number;
  duplicateNamesRemoved: number;
  skippedInvalid: number;
  warnings: string[];
}

function resolveFlexibleRole(rawRole: unknown, sectionHint?: string): UserRole | null {
  const hint = normalizeArabicLookup(sectionHint || '');
  const text = normalizeArabicLookup(String(rawRole || '')).trim();
  const check = text || hint;
  if (!check) return null;

  if (check === 'complex_manager' || check.includes('مدير مجمع') || check.includes('مدير المجمع') || check === 'مدير') {
    return 'complex_manager';
  }
  if (check === 'edu_supervisor' || check.includes('مشرف تعليمي')) {
    return 'edu_supervisor';
  }
  if (check === 'admin_supervisor' || check.includes('مشرف اداري')) {
    return 'admin_supervisor';
  }
  if (check === 'supervisor' || check.includes('مشرف عام') || check === 'مشرف' || check === 'المشرفين') {
    return 'edu_supervisor';
  }
  if (check === 'edu_coordinator' || check === 'coordinator' || check.includes('منسق')) {
    return 'edu_coordinator';
  }
  if (
    check === 'admin_staff' || check === 'mosque_admin' || check === 'mosque_manager' ||
    check.includes('اداري') || check === 'اداريين'
  ) {
    return 'admin_staff';
  }
  if (check === 'teacher' || check.includes('معلم') || check.includes('محفظ') || check.includes('استاذ') || check.includes('شيخ')) {
    return 'teacher';
  }
  if (check === 'student' || check.includes('طالب') || check.includes('طلاب')) {
    return 'student';
  }
  if (check === 'parent' || check.includes('ولي') || check.includes('اب') || check.includes('اولياء')) {
    return 'parent';
  }
  if (check === 'display' || check.includes('عارض') || check.includes('شاشه')) {
    return 'display';
  }
  return null;
}

export async function importFlexibleComplexJson(input: {
  complexId: string;
  complexName: string;
  rawPayload: unknown;
}): Promise<ServiceResult<FlexibleJsonImportReport>> {
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };
  const sb = supabase;

  // Flatten input into normalized raw entries regardless of JSON wrapper shape
  type RawEntry = { item: Record<string, unknown>; sectionHint?: string; mosqueHint?: string };
  const rawEntries: RawEntry[] = [];

  const pushEntry = (val: unknown, sectionHint?: string, mosqueHint?: string) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) rawEntries.push({ item: { name: trimmed }, sectionHint, mosqueHint });
      return;
    }
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      rawEntries.push({ item: val as Record<string, unknown>, sectionHint, mosqueHint });
    }
  };

  if (Array.isArray(input.rawPayload)) {
    input.rawPayload.forEach((v) => pushEntry(v));
  } else if (input.rawPayload && typeof input.rawPayload === 'object') {
    const root = input.rawPayload as Record<string, unknown>;
    if (root.complexManager && typeof root.complexManager === 'object') {
      pushEntry(root.complexManager, 'complex_manager');
    }
    if (root.manager && typeof root.manager === 'object') {
      pushEntry(root.manager, 'complex_manager');
    }
    if (Array.isArray(root.records)) root.records.forEach((v) => pushEntry(v));
    if (Array.isArray(root.data)) root.data.forEach((v) => pushEntry(v));
    if (Array.isArray(root.users)) root.users.forEach((v) => pushEntry(v));
    if (Array.isArray(root.members)) root.members.forEach((v) => pushEntry(v));
    if (Array.isArray(root.accounts)) root.accounts.forEach((v) => pushEntry(v));

    const sectionKeys: Array<[string, string]> = [
      ['managers', 'complex_manager'],
      ['complexManagers', 'complex_manager'],
      ['supervisors', 'edu_supervisor'],
      ['eduSupervisors', 'edu_supervisor'],
      ['adminSupervisors', 'admin_supervisor'],
      ['coordinators', 'edu_coordinator'],
      ['eduCoordinators', 'edu_coordinator'],
      ['admins', 'admin_staff'],
      ['adminStaff', 'admin_staff'],
      ['teachers', 'teacher'],
      ['students', 'student'],
      ['parents', 'parent'],
      ['displays', 'display'],
    ];
    for (const [k, hint] of sectionKeys) {
      if (Array.isArray(root[k])) {
        (root[k] as unknown[]).forEach((v) => pushEntry(v, hint));
      }
    }

    // Also support grouped-by-mosque objects in `mosques: [{ name, supervisors, coordinators, admins, teachers, students }]`
    if (Array.isArray(root.mosques)) {
      for (const mRaw of root.mosques as unknown[]) {
        if (!mRaw || typeof mRaw !== 'object') continue;
        const mObj = mRaw as Record<string, unknown>;
        const mName = String(mObj.name ?? mObj.mosque ?? mObj.mosqueName ?? '').trim();
        for (const [k, hint] of sectionKeys) {
          if (Array.isArray(mObj[k])) {
            (mObj[k] as unknown[]).forEach((v) => pushEntry(v, hint, mName));
          }
        }
        if (Array.isArray(mObj.records)) {
          mObj.records.forEach((v) => pushEntry(v, undefined, mName));
        }
        if (Array.isArray(mObj.members)) {
          mObj.members.forEach((v) => pushEntry(v, undefined, mName));
        }
      }
    }
  } else {
    return { error: 'صيغة JSON غير صالحة. يرجى لصق كائن أو مصفوفة JSON.' };
  }

  if (rawEntries.length === 0) {
    return { error: 'لم يتم العثور على أي سجلات صالحة داخل نص JSON المرفق.' };
  }

  // Load existing complex state + all NIDs globally
  const stateRes = await loadSmartImportState(
    input.complexId,
    input.complexName,
    rawEntries
      .map((e) =>
        normalizeJsonDigits(
          e.item.nationalId ??
            e.item.national_id ??
            e.item.nid ??
            e.item['الهوية'] ??
            e.item['رقم الهوية'] ??
            e.item['رقم_الهوية']
        ).replace(/\D/g, '')
      )
      .filter((n) => /^\d{10}$/.test(n))
  );
  if (stateRes.error || !stateRes.data) {
    return { error: stateRes.error || 'تعذر قراءة بيانات المجمع.', schemaMissing: stateRes.schemaMissing };
  }
  const state = stateRes.data;

  const report: FlexibleJsonImportReport = {
    totalImported: 0,
    activatedAccountsCount: 0,
    stagedDraftsCount: 0,
    importedByRole: {},
    autoCreatedMosques: 0,
    autoCreatedHalaqat: 0,
    exactDuplicatesRemoved: 0,
    duplicateNamesRemoved: 0,
    skippedInvalid: 0,
    warnings: [],
  };

  const existingDrafts = (await fetchComplexSpreadsheetDrafts(input.complexId)).data || [];
  const usedNids = new Set<string>(Array.from(state.existingAllNids.keys()));
  const allMosques: MosqueRecord[] = [...state.mosques];
  const allHalaqat: HalqaRecord[] = [...state.halaqat];
  const claimedHalqaIds = new Set<string>(allHalaqat.filter((h) => Boolean(h.teacherId)).map((h) => h.id));
  for (const d of existingDrafts) {
    if (!isPlaceholderNationalId(d.nationalId, d.role)) {
      usedNids.add(d.nationalId);
    }
    if (d.role === 'teacher' && d.halqaId) {
      claimedHalqaIds.add(d.halqaId);
    }
  }

  // Build deduplication indices for existing active records + staged drafts in this complex
  const existingExactSigs = new Set<string>();
  const existingNameRoleMosqueKeys = new Set<string>();
  const existingNameRoleWithUnknownNid = new Set<string>();

  for (const u of [...Array.from(state.existingAllNids.values()), ...existingDrafts]) {
    if (u.complexId !== input.complexId) continue;
    const normN = normalizeArabicLookup(u.name);
    const mName = allMosques.find((m) => m.id === u.mosqueId)?.name || '';
    const normM = normalizeArabicLookup(mName);
    const keyNoNid = `${u.role}|${normN}|${normM}`;
    existingNameRoleMosqueKeys.add(keyNoNid);
    if (isPlaceholderNationalId(u.nationalId, u.role)) {
      existingNameRoleWithUnknownNid.add(keyNoNid);
    }
    const exactSig = [
      u.role,
      normN,
      isPlaceholderNationalId(u.nationalId, u.role) ? '' : u.nationalId,
      normalizePhoneLookupKey(u.phone),
      normalizePhoneLookupKey(u.parentPhone),
      normM,
      normalizeArabicLookup(u.halqaName || ''),
      u.age ?? '',
    ].join('|');
    existingExactSigs.add(exactSig);
  }

  const batchRawJsonSeen = new Set<string>();
  const newDraftsToStage: UserProfile[] = [];
  const ensureMosque = async (mosqueName: string): Promise<MosqueRecord | null> => {
    const clean = mosqueName.trim();
    if (!clean) return null;
    const matched = findMosqueMatchByText(allMosques, clean);
    if (matched) return allMosques.find((m) => m.id === matched.id) || null;

    const { data: created, error } = await sb
      .from('mosques')
      .insert({
        complex_id: input.complexId,
        name: clean,
        location: 'غير محدد',
        mosque_type: 'تابع للمسجد الرئيسي',
        branch_name: '—',
        address: 'غير محدد',
      })
      .select('*')
      .single<DbMosqueRow>();
    if (error || !created) return null;
    const mapped = mapDbMosque(created);
    allMosques.push(mapped);
    report.autoCreatedMosques += 1;
    return mapped;
  };

  const ensureHalqa = async (mosque: MosqueRecord, halqaName: string): Promise<HalqaRecord | null> => {
    const clean = halqaName.trim();
    if (!clean) return null;
    const normTitle = normalizeArabicLookup(clean);
    const existing = allHalaqat.find(
      (h) => h.mosqueId === mosque.id && normalizeArabicLookup(h.name) === normTitle
    );
    if (existing) return existing;

    const { data: created, error } = await sb
      .from('halaqat')
      .insert({
        complex_id: input.complexId,
        mosque_id: mosque.id,
        name: clean,
        teacher_id: null,
      })
      .select('*')
      .single<DbHalqaRow>();
    if (error || !created) return null;
    const mapped = mapDbHalqa(created);
    allHalaqat.push(mapped);
    report.autoCreatedHalaqat += 1;
    return mapped;
  };

  const rowsToInsert: Array<{
    role: UserRole;
    row: Record<string, unknown>;
    claimHalqaIdForTeacher?: string | null;
  }> = [];

  for (let idx = 0; idx < rawEntries.length; idx++) {
    const { item, sectionHint, mosqueHint } = rawEntries[idx];

    const uName = String(item.name ?? item.fullName ?? item['الاسم'] ?? '').trim();
    const rawRole =
      item.role ??
      item.category ??
      item.cat ??
      item.classification ??
      item.roleTitle ??
      item['التصنيف'] ??
      item['الصفة'] ??
      item['الرتبة'] ??
      item['الفئة'];
    const role = resolveFlexibleRole(rawRole, sectionHint);

    if (!uName || !role) {
      report.skippedInvalid += 1;
      report.warnings.push(
        `تم تخطي السجل رقم ${idx + 1}: يلزم وجود الاسم والتصنيف/الرتبة على الأقل.`
      );
      continue;
    }

    const rawNid = normalizeJsonDigits(
      item.nationalId ??
        item.national_id ??
        item.nid ??
        item['الهوية'] ??
        item['رقم الهوية'] ??
        item['رقم_الهوية']
    ).replace(/\D/g, '');
    const rawPhone = normalizeJsonDigits(item.phone ?? item.mobile ?? item['الجوال'] ?? item['رقم_الجوال']);
    const rawParentPhone = normalizeJsonDigits(
      item.parentPhone ?? item.guardianPhone ?? item['جوال_ولي_الامر'] ?? item['جوال ولي الأمر']
    );
    const rawAge = normalizeJsonDigits(item.age ?? item['العمر']);
    const parsedAge = rawAge ? Math.round(Number(rawAge)) : null;
    const safeAge = parsedAge && Number.isFinite(parsedAge) && parsedAge >= 4 && parsedAge <= 95 ? parsedAge : null;
    const rawTrack = String(item.track ?? item['المسار'] ?? '').trim();

    const rawMosqueText = String(
      item.mosque ?? item.mosqueName ?? item['المسجد'] ?? mosqueHint ?? ''
    ).trim();
    const rawHalqaText = String(item.halqa ?? item.halqaName ?? item['الحلقة'] ?? '').trim();
    const parts = !rawMosqueText || !rawHalqaText ? extractMosqueAndHalqaParts(item) : null;
    const effectiveMosqueText = rawMosqueText || parts?.explicitMosque || '';
    const effectiveHalqaText = rawHalqaText || parts?.explicitHalqa || '';

    const cleanPhone = rawPhone && isValidPhoneInput(rawPhone) ? normalizePhoneInput(rawPhone) : '';
    const cleanParentPhone =
      rawParentPhone && isValidPhoneInput(rawParentPhone) ? normalizePhoneInput(rawParentPhone) : '';

    const normName = normalizeArabicLookup(uName);
    const normMosque = normalizeArabicLookup(effectiveMosqueText);
    const normHalqa = normalizeArabicLookup(effectiveHalqaText);

    // 1. Exact duplicate check inside batch + against DB (100% identical payload)
    const rawBatchSig = [
      role,
      normName,
      rawNid,
      cleanPhone,
      cleanParentPhone,
      normMosque,
      normHalqa,
      safeAge ?? '',
      normalizeArabicLookup(rawTrack),
    ].join('|');

    if (batchRawJsonSeen.has(rawBatchSig) || existingExactSigs.has(rawBatchSig)) {
      report.exactDuplicatesRemoved += 1;
      continue;
    }
    batchRawJsonSeen.add(rawBatchSig);

    // 2. Duplicate NID check
    const hasValidNid = /^\d{10}$/.test(rawNid);
    if (hasValidNid && usedNids.has(rawNid)) {
      report.exactDuplicatesRemoved += 1;
      continue;
    }

    // 3. Name + Role + Mosque deduplication (automatically removes repeated names in same mosque/rank unless distinct valid NIDs identify two individuals)
    const nameRoleMosqueKey = `${role}|${normName}|${normMosque}`;
    if (existingNameRoleMosqueKeys.has(nameRoleMosqueKey)) {
      if (!hasValidNid || existingNameRoleWithUnknownNid.has(nameRoleMosqueKey)) {
        report.duplicateNamesRemoved += 1;
        continue;
      }
    }

    // 4. Resolve or auto-create mosque & halqa
    let resolvedMosque: MosqueRecord | null = null;
    if (effectiveMosqueText && role !== 'complex_manager' && role !== 'edu_supervisor' && role !== 'admin_supervisor' && role !== 'supervisor') {
      resolvedMosque = await ensureMosque(effectiveMosqueText);
    }

    let resolvedHalqa: HalqaRecord | null = null;
    if (resolvedMosque && effectiveHalqaText && (role === 'teacher' || role === 'student')) {
      resolvedHalqa = await ensureHalqa(resolvedMosque, effectiveHalqaText);
    }

    // Enforce 1-teacher-per-halqa constraint cleanly
    let claimHalqaId: string | null = null;
    if (role === 'teacher' && resolvedHalqa) {
      if (claimedHalqaIds.has(resolvedHalqa.id)) {
        report.warnings.push(
          `تم إدراج المعلم «${uName}» تحت مسجد «${resolvedMosque?.name || ''}» بدون حلقة لأن حلقة «${resolvedHalqa.name}» مسندة بالفعل لمعلم آخر.`
        );
        resolvedHalqa = null;
      } else {
        claimedHalqaIds.add(resolvedHalqa.id);
        claimHalqaId = resolvedHalqa.id;
      }
    }

    if (hasValidNid) {
      usedNids.add(rawNid);
    }
    existingExactSigs.add(rawBatchSig);
    existingNameRoleMosqueKeys.add(nameRoleMosqueKey);
    if (!hasValidNid) {
      existingNameRoleWithUnknownNid.add(nameRoleMosqueKey);
    }

    const candidateUser = buildSpreadsheetDraftUser({
      complexId: input.complexId,
      complexName: input.complexName,
      role,
      name: uName,
      nationalId: hasValidNid ? rawNid : '',
      phone: cleanPhone,
      parentPhone: role === 'student' ? cleanParentPhone : '',
      age: role === 'student' ? safeAge : null,
      mosqueId: resolvedMosque ? resolvedMosque.id : null,
      mosqueIds: resolvedMosque ? [resolvedMosque.id] : [],
      halqaId: role === 'teacher' || role === 'student' ? resolvedHalqa?.id || null : null,
      halqaName: role === 'teacher' || role === 'student' ? resolvedHalqa?.name || null : null,
      track: role === 'student' ? rawTrack || '5 أجزاء' : null,
    });

    if (isAccountDataIncomplete(candidateUser)) {
      newDraftsToStage.push(candidateUser);
      continue;
    }

    const finalNid = hasValidNid
      ? rawNid
      : allocatePlaceholderNid(usedNids, role === 'parent' ? '99' : '00');
    usedNids.add(finalNid);

    rowsToInsert.push({
      role,
      claimHalqaIdForTeacher: claimHalqaId,
      row: {
        name: uName,
        national_id: finalNid,
        age: role === 'student' ? safeAge : null,
        phone: cleanPhone,
        parent_phone: role === 'student' ? cleanParentPhone : '',
        role,
        role_title: ROLE_TO_LABEL[role] || role,
        complex_id: input.complexId,
        assigned_complex: input.complexName,
        mosque_id: resolvedMosque ? resolvedMosque.id : null,
        mosque_ids: resolvedMosque ? [resolvedMosque.id] : [],
        halqa_id: role === 'teacher' || role === 'student' ? resolvedHalqa?.id || null : null,
        halqa_name: role === 'teacher' || role === 'student' ? resolvedHalqa?.name || null : null,
        track: role === 'student' ? rawTrack || '5 أجزاء' : null,
        direct_token: generateDirectToken(),
        is_trial: false,
        is_active: true,
      },
    });
  }

  let hasCompleteStudentWithParent = false;

  if (rowsToInsert.length > 0) {
    const teacherLinks = new Map<string, string>();
    const mosqueMapUpdates: Record<string, string[]> = {};
    for (let i = 0; i < rowsToInsert.length; i += 200) {
      const batch = rowsToInsert.slice(i, i + 200);
      const { data: insertedRows, error: insErr } = await sb
        .from('platform_users')
        .insert(batch.map((b) => b.row))
        .select('id, role, mosque_id, halqa_id, parent_phone');

      if (!insErr && Array.isArray(insertedRows)) {
        for (const r of insertedRows as Array<{
          id: string;
          role: UserRole;
          mosque_id?: string | null;
          halqa_id: string | null;
          parent_phone?: string | null;
        }>) {
          report.totalImported += 1;
          report.activatedAccountsCount = (report.activatedAccountsCount || 0) + 1;
          report.importedByRole[r.role] = (report.importedByRole[r.role] || 0) + 1;
          if (isMultiMosqueRole(r.role) && r.mosque_id) {
            mosqueMapUpdates[r.id] = [r.mosque_id];
          }
          if (r.role === 'teacher' && r.halqa_id) {
            teacherLinks.set(r.halqa_id, r.id);
          }
          if (r.role === 'student' && r.parent_phone) {
            hasCompleteStudentWithParent = true;
          }
        }
      } else {
        for (const entry of batch) {
          const { data: single, error: sErr } = await insertPlatformUserSafe(entry.row);
          if (!sErr && single) {
            report.totalImported += 1;
            report.activatedAccountsCount = (report.activatedAccountsCount || 0) + 1;
            report.importedByRole[single.role] = (report.importedByRole[single.role] || 0) + 1;
            if (isMultiMosqueRole(single.role) && single.mosque_id) {
              mosqueMapUpdates[single.id] = [single.mosque_id];
            }
            if (single.role === 'teacher' && single.halqa_id) {
              teacherLinks.set(single.halqa_id, single.id);
            }
            if (single.role === 'student' && single.parent_phone) {
              hasCompleteStudentWithParent = true;
            }
          } else {
            report.warnings.push(
              `تعذر حفظ «${String(entry.row.name || '')}»: ${formatDbError(sErr, 'خطأ غير متوقع')}`
            );
          }
        }
      }
    }

    if (Object.keys(mosqueMapUpdates).length > 0) {
      await saveUserMosqueMapEntries(input.complexId, mosqueMapUpdates);
    }

    if (teacherLinks.size > 0) {
      for (const [hid, tid] of teacherLinks.entries()) {
        await sb.from('halaqat').update({ teacher_id: tid }).eq('id', hid);
      }
    }

    if (hasCompleteStudentWithParent) {
      await syncMissingParentAccounts(input.complexId);
    }
  }

  if (newDraftsToStage.length > 0) {
    const saveDraftsRes = await saveComplexSpreadsheetDrafts(input.complexId, [
      ...newDraftsToStage,
      ...existingDrafts,
    ]);
    if (saveDraftsRes.error) {
      report.warnings.push(saveDraftsRes.error);
    } else {
      for (const d of newDraftsToStage) {
        report.totalImported += 1;
        report.stagedDraftsCount = (report.stagedDraftsCount || 0) + 1;
        report.importedByRole[d.role] = (report.importedByRole[d.role] || 0) + 1;
      }
    }
  }

  if (rowsToInsert.length > 0 || newDraftsToStage.length > 0 || report.autoCreatedMosques > 0 || report.autoCreatedHalaqat > 0) {
    broadcastComplexTableEvent(input.complexId, 'mosques', 'refresh');
    broadcastComplexTableEvent(input.complexId, 'halaqat', 'refresh');
    broadcastComplexTableEvent(input.complexId, 'platform_users', 'refresh');
    broadcastComplexTableEvent(input.complexId, 'spreadsheet_drafts', 'refresh');
  }

  return { data: report };
}

// ============================================================================
// Ranked Spreadsheet Share Links
// ============================================================================

const SHEET_SHARE_LIST_PREFIX = 'sheet_share_list:';
const SHEET_SHARE_TOKEN_PREFIX = 'sheet_share_token:';

export function buildSpreadsheetShareUrl(token: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quranday.app';
  return `${origin}/?sheet=${encodeURIComponent(token)}`;
}

function readLocalSheetLinks(complexId: string): SpreadsheetShareLinkRecord[] {
  try {
    const raw = localStorage.getItem(`qd_${SHEET_SHARE_LIST_PREFIX}${complexId}`);
    if (!raw) return [];
    const tokens = JSON.parse(raw) as string[];
    const list: SpreadsheetShareLinkRecord[] = [];
    for (const tk of tokens) {
      const itemRaw = localStorage.getItem(`qd_${SHEET_SHARE_TOKEN_PREFIX}${tk}`);
      if (!itemRaw) continue;
      try {
        list.push(JSON.parse(itemRaw) as SpreadsheetShareLinkRecord);
      } catch {
        // ignore invalid json
      }
    }
    return list;
  } catch {
    return [];
  }
}

function writeLocalSheetLink(record: SpreadsheetShareLinkRecord, tokenList?: string[]): void {
  try {
    localStorage.setItem(`qd_${SHEET_SHARE_TOKEN_PREFIX}${record.token}`, JSON.stringify(record));
    if (tokenList) {
      localStorage.setItem(
        `qd_${SHEET_SHARE_LIST_PREFIX}${record.complexId}`,
        JSON.stringify(tokenList)
      );
    } else {
      const existing = readLocalSheetLinks(record.complexId).map((l) => l.token);
      if (!existing.includes(record.token)) {
        localStorage.setItem(
          `qd_${SHEET_SHARE_LIST_PREFIX}${record.complexId}`,
          JSON.stringify([record.token, ...existing])
        );
      }
    }
  } catch {
    // ignore storage errors
  }
}

export async function fetchComplexSpreadsheetLinks(
  complexId: string
): Promise<ServiceResult<SpreadsheetShareLinkRecord[]>> {
  if (!supabase) return { data: readLocalSheetLinks(complexId) };

  const { data: listRow, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', `${SHEET_SHARE_LIST_PREFIX}${complexId}`)
    .maybeSingle<{ value: string }>();

  if (error) {
    return {
      data: readLocalSheetLinks(complexId),
      schemaMissing: isSchemaError(error),
    };
  }

  let tokens: string[] = [];
  if (listRow?.value) {
    try {
      const parsed = JSON.parse(listRow.value) as unknown;
      if (Array.isArray(parsed)) tokens = parsed.filter((t): t is string => typeof t === 'string');
    } catch {
      tokens = [];
    }
  }

  if (tokens.length === 0) {
    return { data: readLocalSheetLinks(complexId) };
  }

  const { data: itemRows } = await supabase
    .from('app_settings')
    .select('key, value')
    .in(
      'key',
      tokens.map((tk) => `${SHEET_SHARE_TOKEN_PREFIX}${tk}`)
    );

  const byToken = new Map<string, SpreadsheetShareLinkRecord>();
  for (const r of (itemRows || []) as Array<{ key: string; value: string }>) {
    try {
      const parsed = JSON.parse(r.value) as SpreadsheetShareLinkRecord;
      if (parsed?.token) byToken.set(parsed.token, parsed);
    } catch {
      // ignore invalid
    }
  }

  const result = tokens
    .map((tk) => byToken.get(tk))
    .filter((x): x is SpreadsheetShareLinkRecord => Boolean(x));

  result.forEach((item) => writeLocalSheetLink(item, tokens));
  return { data: result };
}

export async function createSpreadsheetShareLink(input: {
  complexId: string;
  complexName: string;
  targetRole: UserRole;
  mosqueIds?: string[];
  label?: string;
  expiresInMinutes?: number | null;
  customExpiresAt?: string | null;
  createdById?: string | null;
}): Promise<ServiceResult<{ record: SpreadsheetShareLinkRecord; url: string }>> {
  const normMosqueIds = normalizeMosqueIds(undefined, input.mosqueIds);
  if (isMosqueScopedViewerRole(input.targetRole) && normMosqueIds.length === 0) {
    return { error: 'يرجى تحديد مسجد واحد على الأقل لرتبة المنسق أو الإداري.' };
  }

  let expiresAt: string | null = null;
  if (input.customExpiresAt) {
    const dt = new Date(input.customExpiresAt);
    if (Number.isNaN(dt.getTime()) || dt.getTime() <= Date.now()) {
      return { error: 'يرجى اختيار وقت انتهاء مستقبلي صالح.' };
    }
    expiresAt = dt.toISOString();
  } else if (input.expiresInMinutes && input.expiresInMinutes > 0) {
    expiresAt = new Date(Date.now() + input.expiresInMinutes * 60_000).toISOString();
  }

  const roleLabel = ROLE_TO_LABEL[input.targetRole] || input.targetRole;
  const record: SpreadsheetShareLinkRecord = {
    token: 'sh_' + generateSecureHex(10),
    complexId: input.complexId,
    complexName: input.complexName,
    targetRole: input.targetRole,
    mosqueIds: isMosqueScopedViewerRole(input.targetRole) ? normMosqueIds : [],
    label: (input.label || '').trim() || `جدول صلاحية: ${roleLabel}`,
    isActive: true,
    expiresAt,
    createdAt: new Date().toISOString(),
    createdById: input.createdById ?? null,
  };

  const existing = (await fetchComplexSpreadsheetLinks(input.complexId)).data || [];
  const nextTokens = [record.token, ...existing.map((e) => e.token)];
  writeLocalSheetLink(record, nextTokens);

  if (supabase) {
    const nowIso = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert(
      [
        {
          key: `${SHEET_SHARE_TOKEN_PREFIX}${record.token}`,
          value: JSON.stringify(record),
          description: `Spreadsheet share link (${record.targetRole}) for ${record.complexName}`,
          updated_at: nowIso,
        },
        {
          key: `${SHEET_SHARE_LIST_PREFIX}${record.complexId}`,
          value: JSON.stringify(nextTokens),
          description: `Spreadsheet share links index for ${record.complexName}`,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'key' }
    );
    if (error) {
      return {
        error: formatDbError(error, 'تعذر حفظ رابط مشاركة الجدول في قاعدة البيانات.'),
        schemaMissing: isSchemaError(error),
      };
    }
  }

  return {
    data: {
      record,
      url: buildSpreadsheetShareUrl(record.token),
    },
  };
}

export async function toggleSpreadsheetShareLink(
  complexId: string,
  token: string,
  isActive: boolean
): Promise<ServiceResult<SpreadsheetShareLinkRecord>> {
  const existingList = (await fetchComplexSpreadsheetLinks(complexId)).data || [];
  const current = existingList.find((x) => x.token === token);
  if (!current) return { error: 'تعذر العثور على هذا الرابط.' };

  const updated: SpreadsheetShareLinkRecord = { ...current, isActive };
  writeLocalSheetLink(updated);

  if (supabase) {
    const { error } = await supabase.from('app_settings').upsert(
      {
        key: `${SHEET_SHARE_TOKEN_PREFIX}${token}`,
        value: JSON.stringify(updated),
        description: `Spreadsheet share link (${updated.targetRole})`,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
    if (error) return { error: formatDbError(error, 'تعذر تحديث حالة الرابط.') };
  }

  return { data: updated };
}

export async function deleteSpreadsheetShareLink(
  complexId: string,
  token: string
): Promise<ServiceResult> {
  const existingList = (await fetchComplexSpreadsheetLinks(complexId)).data || [];
  const nextTokens = existingList.filter((x) => x.token !== token).map((x) => x.token);
  try {
    localStorage.removeItem(`qd_${SHEET_SHARE_TOKEN_PREFIX}${token}`);
    localStorage.setItem(`qd_${SHEET_SHARE_LIST_PREFIX}${complexId}`, JSON.stringify(nextTokens));
  } catch {
    // ignore storage errors
  }

  if (supabase) {
    await supabase.from('app_settings').delete().eq('key', `${SHEET_SHARE_TOKEN_PREFIX}${token}`);
    await supabase.from('app_settings').upsert(
      {
        key: `${SHEET_SHARE_LIST_PREFIX}${complexId}`,
        value: JSON.stringify(nextTokens),
        description: 'Spreadsheet share links index',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'key' }
    );
  }
  return {};
}

export interface PublicSpreadsheetShareContext {
  link: SpreadsheetShareLinkRecord;
  complex: ComplexRecord;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  drafts: UserProfile[];
  allowedRoles: UserRole[];
  allowedMosqueIds: string[];
}

export async function fetchPublicSpreadsheetShareContext(
  token: string
): Promise<ServiceResult<PublicSpreadsheetShareContext>> {
  const cleanToken = token.trim();
  if (!cleanToken) return { error: 'رمز مشاركة الجدول غير صحيح.' };

  let link: SpreadsheetShareLinkRecord | null = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', `${SHEET_SHARE_TOKEN_PREFIX}${cleanToken}`)
      .maybeSingle<{ value: string }>();
    if (!error && data?.value) {
      try {
        link = JSON.parse(data.value) as SpreadsheetShareLinkRecord;
      } catch {
        link = null;
      }
    }
  }
  if (!link) {
    try {
      const localRaw = localStorage.getItem(`qd_${SHEET_SHARE_TOKEN_PREFIX}${cleanToken}`);
      if (localRaw) link = JSON.parse(localRaw) as SpreadsheetShareLinkRecord;
    } catch {
      link = null;
    }
  }

  if (!link) {
    return { error: 'رابط الجدول غير موجود أو تم حذفه.' };
  }
  if (!link.isActive) {
    return { error: 'تم إغلاق رابط مشاركة الجدول من قبل مدير المنصة.' };
  }
  if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
    return { error: 'انتهت مدة صلاحية هذا الرابط. تواصل مع مدير المنصة لإعادة تفعيله أو تمديده.' };
  }

  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const [complexRes, mosquesRes, halaqatRes, usersRes, draftsRes] = await Promise.all([
    supabase
      .from('complexes')
      .select('*')
      .eq('id', link.complexId)
      .maybeSingle<DbComplexRow>(),
    fetchComplexMosques(link.complexId),
    fetchComplexHalaqatOnly(link.complexId),
    fetchComplexUsers(link.complexId),
    fetchComplexSpreadsheetDrafts(link.complexId),
  ]);

  if (complexRes.error || !complexRes.data) {
    return { error: 'المجمع المرتبط بهذا الرابط لم يعد متاحاً.' };
  }

  const allMosques = mosquesRes.data || [];
  const allHalaqat = halaqatRes.data || [];
  const allUsers = usersRes.data || [];
  const allDrafts = draftsRes.data || [];
  const allowedRoles = getManageableRolesForViewer(link.targetRole);
  const viewerRank = getRoleHierarchyRank(link.targetRole);
  const scopedMosques = isMosqueScopedViewerRole(link.targetRole) && link.mosqueIds.length > 0;
  const allowedMosqueIds = scopedMosques
    ? link.mosqueIds
    : allMosques.map((m) => m.id);

  const visibleMosques = scopedMosques
    ? allMosques.filter((m) => allowedMosqueIds.includes(m.id))
    : allMosques;

  const visibleHalaqat = scopedMosques
    ? allHalaqat.filter((h) => allowedMosqueIds.includes(h.mosqueId))
    : allHalaqat;

  const filterVisibleRecord = (u: UserProfile) => {
    if (getRoleHierarchyRank(u.role) <= viewerRank) return false;
    if (!allowedRoles.includes(u.role)) return false;
    if (scopedMosques) {
      const userMids = getUserMosqueIds(u);
      return userMids.some((mid) => allowedMosqueIds.includes(mid));
    }
    return true;
  };

  const visibleUsers = allUsers.filter(filterVisibleRecord);
  const visibleDrafts = allDrafts.filter(filterVisibleRecord);

  const complexRecord: ComplexRecord = {
    id: complexRes.data.id,
    name: complexRes.data.name,
    managerId: complexRes.data.manager_id,
    mosquesCount: visibleMosques.length,
    supervisorsCount: 0,
    teachersCount: 0,
    parentsCount: 0,
    studentsCount: 0,
    createdAt: complexRes.data.created_at,
  };

  return {
    data: {
      link,
      complex: complexRecord,
      mosques: visibleMosques,
      halaqat: visibleHalaqat,
      users: visibleUsers,
      drafts: visibleDrafts,
      allowedRoles,
      allowedMosqueIds,
    },
  };
}

// ============================================================================
// Public Individual Profile Completion Links (Parents / Supervisors / Members)
// ============================================================================

const COMPLETION_LINK_PREFIX = 'completion_link:';
const COMPLETION_ROW_INDEX_PREFIX = 'completion_row:';

export interface ProfileCompletionLinkRecord {
  token: string;
  complexId: string;
  complexName: string;
  targetId: string;
  targetName: string;
  targetRole: UserRole;
  isDraft: boolean;
  createdAt: string;
  completedAt?: string | null;
  resolvedUserId?: string | null;
}

export interface PublicProfileCompletionContext {
  link: ProfileCompletionLinkRecord;
  complexName: string;
  targetUser: UserProfile;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  teacherNamesByHalqaId: Record<string, string>;
  reservedTeacherHalqaIds: string[];
  alreadyCompleted: boolean;
}

export function buildProfileCompletionUrl(token: string): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://quranday.app';
  return `${origin}/?complete=${encodeURIComponent(token)}`;
}

function generateCompletionToken(): string {
  const bytes = new Uint8Array(10);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readLocalCompletionLink(token: string): ProfileCompletionLinkRecord | null {
  try {
    const raw = localStorage.getItem(`qd_${COMPLETION_LINK_PREFIX}${token}`);
    return raw ? (JSON.parse(raw) as ProfileCompletionLinkRecord) : null;
  } catch {
    return null;
  }
}

function writeLocalCompletionLink(record: ProfileCompletionLinkRecord): void {
  try {
    localStorage.setItem(`qd_${COMPLETION_LINK_PREFIX}${record.token}`, JSON.stringify(record));
    localStorage.setItem(
      `qd_${COMPLETION_ROW_INDEX_PREFIX}${record.complexId}:${record.targetId}`,
      record.token
    );
  } catch {
    // ignore storage errors
  }
}

export async function getOrCreateProfileCompletionLink(input: {
  complexId: string;
  complexName: string;
  targetId: string;
  targetName: string;
  targetRole: UserRole;
  isDraft: boolean;
}): Promise<ServiceResult<{ record: ProfileCompletionLinkRecord; url: string }>> {
  const rowIndexKey = `${COMPLETION_ROW_INDEX_PREFIX}${input.complexId}:${input.targetId}`;

  let existingToken: string | null = null;
  if (supabase) {
    const { data: idxRow } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', rowIndexKey)
      .maybeSingle<{ value: string }>();
    if (idxRow?.value) existingToken = idxRow.value.trim();
  }
  if (!existingToken) {
    try {
      existingToken = localStorage.getItem(`qd_${rowIndexKey}`);
    } catch {
      existingToken = null;
    }
  }

  if (existingToken) {
    let existingRecord: ProfileCompletionLinkRecord | null = null;
    if (supabase) {
      const { data: recRow } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', `${COMPLETION_LINK_PREFIX}${existingToken}`)
        .maybeSingle<{ value: string }>();
      if (recRow?.value) {
        try {
          existingRecord = JSON.parse(recRow.value) as ProfileCompletionLinkRecord;
        } catch {
          existingRecord = null;
        }
      }
    }
    if (!existingRecord) {
      existingRecord = readLocalCompletionLink(existingToken);
    }

    if (
      existingRecord &&
      !existingRecord.completedAt &&
      existingRecord.complexId === input.complexId &&
      existingRecord.targetId === input.targetId
    ) {
      const refreshed: ProfileCompletionLinkRecord = {
        ...existingRecord,
        targetName: input.targetName || existingRecord.targetName,
        targetRole: input.targetRole || existingRecord.targetRole,
        isDraft: input.isDraft,
      };
      writeLocalCompletionLink(refreshed);
      return {
        data: {
          record: refreshed,
          url: buildProfileCompletionUrl(refreshed.token),
        },
      };
    }
  }

  const record: ProfileCompletionLinkRecord = {
    token: generateCompletionToken(),
    complexId: input.complexId,
    complexName: input.complexName,
    targetId: input.targetId,
    targetName: input.targetName,
    targetRole: input.targetRole,
    isDraft: input.isDraft,
    createdAt: new Date().toISOString(),
    completedAt: null,
    resolvedUserId: null,
  };

  writeLocalCompletionLink(record);

  if (supabase) {
    const nowIso = new Date().toISOString();
    const { error } = await supabase.from('app_settings').upsert(
      [
        {
          key: `${COMPLETION_LINK_PREFIX}${record.token}`,
          value: JSON.stringify(record),
          description: `Profile completion link for ${record.targetName} (${record.targetRole})`,
          updated_at: nowIso,
        },
        {
          key: rowIndexKey,
          value: record.token,
          description: `Active completion link index for ${record.targetId}`,
          updated_at: nowIso,
        },
      ],
      { onConflict: 'key' }
    );
    if (error) {
      return {
        error: formatDbError(error, 'تعذر إنشاء رابط إكمال البيانات.'),
        schemaMissing: isSchemaError(error),
      };
    }
  }

  return {
    data: {
      record,
      url: buildProfileCompletionUrl(record.token),
    },
  };
}

export async function fetchPublicProfileCompletionContext(
  token: string
): Promise<ServiceResult<PublicProfileCompletionContext>> {
  const cleanToken = token.trim();
  if (!cleanToken) return { error: 'رمز رابط إكمال البيانات غير صحيح.' };

  let link: ProfileCompletionLinkRecord | null = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', `${COMPLETION_LINK_PREFIX}${cleanToken}`)
      .maybeSingle<{ value: string }>();
    if (!error && data?.value) {
      try {
        link = JSON.parse(data.value) as ProfileCompletionLinkRecord;
      } catch {
        link = null;
      }
    }
  }
  if (!link) {
    link = readLocalCompletionLink(cleanToken);
  }
  if (!link) {
    return { error: 'رابط إكمال البيانات غير موجود أو لم يعد متاحاً.' };
  }
  if (!supabase) return { error: 'قاعدة البيانات غير مهيأة.' };

  const lookupId = link.resolvedUserId || link.targetId;

  const [mosquesRes, halaqatRes, draftsRes, complexRes] = await Promise.all([
    fetchComplexMosques(link.complexId),
    fetchComplexHalaqatOnly(link.complexId),
    fetchComplexSpreadsheetDrafts(link.complexId),
    supabase
      .from('complexes')
      .select('name')
      .eq('id', link.complexId)
      .maybeSingle<{ name: string }>(),
  ]);

  const mosques = mosquesRes.data || [];
  const halaqat = halaqatRes.data || [];
  const drafts = draftsRes.data || [];
  const complexName = complexRes.data?.name || link.complexName || '';

  let targetUser: UserProfile | null = null;
  if (!isSpreadsheetDraftId(lookupId)) {
    const { data: uRow } = await supabase
      .from('platform_users')
      .select('*')
      .eq('id', lookupId)
      .maybeSingle<DbUserRow>();
    if (uRow) {
      const mapped = mapDbUser(uRow);
      const userMosqueMap = await fetchComplexUserMosqueMap(link.complexId);
      const extraIds = userMosqueMap[mapped.id] || [];
      const mergedMosqueIds = normalizeMosqueIds(mapped.mosqueId, [
        ...(mapped.mosqueIds || []),
        ...extraIds,
      ]);
      targetUser = {
        ...mapped,
        mosqueId: mergedMosqueIds[0] || mapped.mosqueId,
        mosqueIds: mergedMosqueIds,
      };
    }
  }

  if (!targetUser) {
    targetUser = drafts.find((d) => d.id === lookupId || d.id === link.targetId) || null;
  }

  if (!targetUser) {
    if (link.completedAt) {
      targetUser = {
        id: lookupId,
        name: link.targetName,
        nationalId: '',
        phone: '',
        role: link.targetRole,
        roleTitle: ROLE_TO_LABEL[link.targetRole] || link.targetRole,
        complexId: link.complexId,
        assignedComplex: complexName,
        isOnline: false,
      } as UserProfile;
      return {
        data: {
          link,
          complexName,
          targetUser,
          mosques,
          halaqat,
          teacherNamesByHalqaId: {},
          reservedTeacherHalqaIds: [],
          alreadyCompleted: true,
        },
      };
    }
    return { error: 'تم حذف هذا السجل أو لم يعد بحاجة إلى إكمال البيانات.' };
  }

  const teacherNamesByHalqaId: Record<string, string> = {};
  const reservedTeacherHalqaIds: string[] = [];

  const teacherIds = Array.from(
    new Set(halaqat.map((h) => h.teacherId).filter((id): id is string => Boolean(id)))
  );
  const teacherNameById = new Map<string, string>();
  if (teacherIds.length > 0) {
    const { data: tRows } = await supabase
      .from('platform_users')
      .select('id, name')
      .in('id', teacherIds);
    for (const r of (tRows || []) as Array<{ id: string; name: string }>) {
      teacherNameById.set(r.id, r.name);
    }
  }

  for (const h of halaqat) {
    if (h.teacherId) {
      const tName = teacherNameById.get(h.teacherId);
      if (tName) teacherNamesByHalqaId[h.id] = tName;
      if (h.teacherId !== targetUser.id) {
        reservedTeacherHalqaIds.push(h.id);
      }
    }
  }

  for (const d of drafts) {
    if (d.role === 'teacher' && d.halqaId && d.id !== targetUser.id) {
      if (!reservedTeacherHalqaIds.includes(d.halqaId)) {
        reservedTeacherHalqaIds.push(d.halqaId);
      }
      if (!teacherNamesByHalqaId[d.halqaId]) {
        teacherNamesByHalqaId[d.halqaId] = d.name;
      }
    }
  }

  const alreadyCompleted =
    Boolean(link.completedAt) ||
    (!isSpreadsheetDraftId(targetUser.id) &&
      !targetUser.isDraft &&
      !isAccountDataIncomplete(targetUser));

  return {
    data: {
      link,
      complexName,
      targetUser,
      mosques,
      halaqat,
      teacherNamesByHalqaId,
      reservedTeacherHalqaIds,
      alreadyCompleted,
    },
  };
}

export async function submitPublicProfileCompletion(input: {
  token: string;
  patch: Parameters<typeof updateSpreadsheetAccountRow>[0]['patch'];
}): Promise<
  ServiceResult<{
    user: UserProfile;
    promoted: boolean;
    isStillIncomplete: boolean;
    remainingMissingFields: string[];
  }>
> {
  const cleanToken = input.token.trim();
  if (!cleanToken) return { error: 'رمز رابط إكمال البيانات غير صحيح.' };

  let link: ProfileCompletionLinkRecord | null = null;
  if (supabase) {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', `${COMPLETION_LINK_PREFIX}${cleanToken}`)
      .maybeSingle<{ value: string }>();
    if (!error && data?.value) {
      try {
        link = JSON.parse(data.value) as ProfileCompletionLinkRecord;
      } catch {
        link = null;
      }
    }
  }
  if (!link) link = readLocalCompletionLink(cleanToken);
  if (!link) return { error: 'رابط إكمال البيانات غير موجود أو تم إغلاقه.' };

  const targetRowId = link.resolvedUserId || link.targetId;
  const updRes = await updateSpreadsheetAccountRow({
    id: targetRowId,
    complexId: link.complexId,
    patch: input.patch,
  });

  if (updRes.error || !updRes.data) {
    return {
      error: updRes.error || 'تعذر حفظ البيانات، يرجى المحاولة مرة أخرى.',
      schemaMissing: updRes.schemaMissing,
    };
  }

  const updatedUser = updRes.data.user;
  const remainingMissingFields = getAccountMissingFields(updatedUser);
  const isStillIncomplete = remainingMissingFields.length > 0;

  if (!isStillIncomplete) {
    const completedLink: ProfileCompletionLinkRecord = {
      ...link,
      targetName: updatedUser.name,
      isDraft: false,
      completedAt: new Date().toISOString(),
      resolvedUserId: updatedUser.id,
    };
    writeLocalCompletionLink(completedLink);
    if (supabase) {
      await supabase.from('app_settings').upsert(
        {
          key: `${COMPLETION_LINK_PREFIX}${cleanToken}`,
          value: JSON.stringify(completedLink),
          description: `Completed profile link for ${updatedUser.name}`,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      );
    }
  }

  return {
    data: {
      user: updatedUser,
      promoted: updRes.data.promoted,
      isStillIncomplete,
      remainingMissingFields,
    },
  };
}




