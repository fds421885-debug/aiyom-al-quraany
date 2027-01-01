export type UserRole =
  | 'system_admin'
  | 'complex_manager'
  | 'edu_supervisor'
  | 'admin_supervisor'
  | 'edu_coordinator'
  | 'admin_staff'
  | 'display'
  | 'teacher'
  | 'parent'
  | 'student'
  | 'supervisor'
  | 'coordinator'
  | 'financial_officer'
  | 'equipment_officer'
  | 'media_officer';

export type SupervisorCategory = 'مشرف تعليمي' | 'مشرف إداري' | 'منسق تعليمي' | 'إداري';

export const SUPERVISOR_CATEGORY_TO_ROLE: Record<SupervisorCategory, UserRole> = {
  'مشرف تعليمي': 'edu_supervisor',
  'مشرف إداري': 'admin_supervisor',
  'منسق تعليمي': 'edu_coordinator',
  'إداري': 'admin_staff',
};

export const ROLE_TO_LABEL: Record<UserRole, string> = {
  system_admin: 'مدير منصة',
  complex_manager: 'مدير مجمع',
  edu_supervisor: 'مشرف تعليمي',
  admin_supervisor: 'مشرف إداري',
  edu_coordinator: 'منسق تعليمي',
  admin_staff: 'إداري',
  display: 'عارض',
  teacher: 'معلم',
  parent: 'ولي أمر',
  student: 'طالب',
  supervisor: 'مشرف عام',
  coordinator: 'منسق مجمع',
  financial_officer: 'مالي',
  equipment_officer: 'تجهيزات',
  media_officer: 'إعلام',
};

/**
 * «إداري» is the only admin role (Mohammed's correction): an admin bound
 * to one mosque is exactly the same function/interface as any other
 * admin, so there is no separate mosque-admin role. Legacy stored or
 * synced values (mosque_admin / mosque_manager / «إداري مسجد») normalize
 * to admin_staff for display, filtering and permissions; the stored
 * value itself is never rewritten by this helper.
 */
export const LEGACY_MOSQUE_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'mosque_admin',
  'mosque_manager',
  'إداري مسجد',
  'اداري مسجد',
]);

export function isLegacyMosqueAdminRole(role?: string | null): boolean {
  if (!role) return false;
  return LEGACY_MOSQUE_ADMIN_ROLES.has(
    String(role).trim().toLowerCase().replace(/[\s-]+/g, '_'),
  ) || LEGACY_MOSQUE_ADMIN_ROLES.has(String(role).trim());
}

/** Normalize a legacy mosque-admin value to «إداري» (admin_staff). */
export function normalizeLegacyAdminRole<T extends string>(role: T): UserRole | T {
  return isLegacyMosqueAdminRole(role) ? 'admin_staff' : role;
}

/**
 * مدير منصة is ONE role: Yawm stores system_admin, القاعدة الأساسية
 * syncs platform_admin, old rows may say «مدير النظام». Every variant
 * (role value or Arabic title) normalizes to system_admin / «مدير منصة»
 * so old and link-created platform managers stay login-capable.
 */
export const PLATFORM_MANAGER_ROLE_VALUES: ReadonlySet<string> = new Set([
  'system_admin', 'platform_admin', 'platform_manager', 'super_admin',
  'مدير منصة', 'مدير المنصة', 'مدير النظام',
]);

export function isPlatformManagerRole(
  role?: string | null,
  roleTitle?: string | null,
): boolean {
  const r = String(role ?? '').trim();
  if (PLATFORM_MANAGER_ROLE_VALUES.has(r) || PLATFORM_MANAGER_ROLE_VALUES.has(r.toLowerCase())) return true;
  return PLATFORM_MANAGER_ROLE_VALUES.has(String(roleTitle ?? '').trim());
}

export function normalizePlatformManagerRole<T extends string>(
  role: T,
  roleTitle?: string | null,
): UserRole | T {
  return isPlatformManagerRole(role, roleTitle) ? 'system_admin' : role;
}

/** مدير مجمع variants (complex_admin / Arabic titles) -> complex_manager. */
export function normalizeComplexManagerRole<T extends string>(role: T): UserRole | T {
  const r = String(role ?? '').trim();
  return r === 'complex_admin' || r === 'مدير مجمع' || r === 'مدير المجمع'
    ? 'complex_manager'
    : role;
}

/**
 * «عارض» (viewer) is READ-ONLY, bound to ONE complex + ONE mosque, no
 * circle. Yawm's internal role value stays 'display' (existing display
 * accounts are the same role); القاعدة الأساسية calls it 'viewer'.
 * Every variant normalizes to 'display' / «عارض».
 */
export const VIEWER_ROLE_VALUES: ReadonlySet<string> = new Set([
  'display', 'viewer', 'display_screen', 'عارض', 'العارض',
]);

export function isViewerRole(
  role?: string | null,
  roleTitle?: string | null,
): boolean {
  const r = String(role ?? '').trim();
  if (VIEWER_ROLE_VALUES.has(r) || VIEWER_ROLE_VALUES.has(r.toLowerCase())) return true;
  return VIEWER_ROLE_VALUES.has(String(roleTitle ?? '').trim());
}

export function normalizeViewerRole<T extends string>(
  role: T,
  roleTitle?: string | null,
): UserRole | T {
  return isViewerRole(role, roleTitle) ? 'display' : role;
}

export const STAFF_PHONE_LOGIN_ROLES: readonly UserRole[] = [
  'system_admin',
  'complex_manager',
  'edu_supervisor',
  'admin_supervisor',
  'edu_coordinator',
  'admin_staff',
  'supervisor',
  'coordinator',
];

export const PHONE_LOGIN_ELIGIBLE_ROLES: readonly UserRole[] = [
  ...STAFF_PHONE_LOGIN_ROLES,
  'parent',
  // «عارض» signs in by phone/national id like other staff (read-only UI).
  'display',
];

export type AttendanceStatus = 'حاضر' | 'متأخر' | 'غائب';
export type RecitationStatus = 'لم يبدأ' | 'قيد التسميع' | 'سمّع كاملاً';
export type CommitteeStatus = 'نشطة' | 'تسميع جارٍ' | 'متوقفة';
export type BusStatus = 'وصل للمقر' | 'في الطريق' | 'توّه يعبّي' | 'معطل';
export type TaskStatus = 'pending' | 'doing' | 'done';
export type IncidentType = 'bus_fill' | 'route_delay' | 'unclaimed_task' | 'field_issues';
export type TripDirection = 'go' | 'return';
export type TransportAssignmentType =
  | 'parent'
  | 'teacher'
  | 'edu_coordinator'
  | 'admin_staff'
  | 'bus'
  | 'unassigned';
export type StudentTripStatus = 'بانتظار الانطلاق' | 'في الطريق' | 'وصل للمقر' | 'عائد' | 'عاد';
export type TaskType =
  | 'idle_sheikh'
  | 'teacher_request'
  | 'committee_transfer'
  | 'late_student'
  | 'early_return_replace'
  | 'general';

export type CriterionMode = 'numbers' | 'stars';

export interface EvaluationCriterionRecord {
  id: string;
  complexId: string;
  name: string;
  mode: CriterionMode;
  maxValue: number;
  sortOrder: number;
  createdAt: string;
}

export interface EvaluatorScoreEntry {
  criterionId?: string;
  criterionName: string;
  mode?: CriterionMode;
  score: number;
  maxValue: number;
}

export interface QuestionEvaluation {
  questionLabel: string;
  ayahPreview?: string;
  evaluator1Id?: string;
  evaluator1Name?: string;
  evaluator1MosqueId?: string;
  evaluator1Scores: EvaluatorScoreEntry[];
  evaluator2Id?: string;
  evaluator2Name?: string;
  evaluator2MosqueId?: string;
  evaluator2Scores: EvaluatorScoreEntry[];
  note?: string;
}

export type StudentTransferStatus = 'transferring' | 'completed';

export interface StudentRecitationSession {
  id: string;
  teacherId: string;
  startedAt: string;
  endedAt?: string | null;
  durationSeconds: number;
  pagesCount: number;
  startPage: number;
  maxPage: number;
}

export interface StudentRecitationTelemetry {
  furthestPage: number | null;
  visitedForwardPages: number[];
  totalPagesRecited: number;
  totalDurationSeconds: number;
  activeSessionStartedAt: string | null;
  activeSessionStartPage: number | null;
  lastSessionDurationSeconds: number | null;
  lastSessionPagesCount: number | null;
  lastSessionEndedAt: string | null;
  avgMinutesPerPage: number | null;
  sessions: StudentRecitationSession[];
  updatedAt: string;
}

export interface StudentTransferRecord {
  id: string;
  complexId: string;
  studentId: string;
  fromHalqaId?: string | null;
  toHalqaId?: string | null;
  adminStaffId?: string | null;
  teacherId?: string | null;
  taskId?: string | null;
  status: StudentTransferStatus;
  requestedAt: string;
  completedAt?: string | null;
}

export interface UserRoleAssignment {
  role: UserRole;
  /** null or undefined means complex-wide role (e.g. complex_manager, edu_supervisor, admin_supervisor) */
  mosqueId?: string | null;
  halqaId?: string | null;
  addedAt?: string;
}

export interface UserProfile {
  id: string;
  /** Mother-platform (data-azm) person_id when this person is synced from the mother; enables edit/disable links. */
  motherPersonId?: string | null;
  /** Mother-platform approval state when this row came from / matched the mother sync copy. */
  motherStatus?: 'pending' | 'active' | 'disabled';
  /** True for a synthetic row synthesized from the mother light copy (no local DB row yet). */
  fromMother?: boolean;
  nationalId: string;
  name: string;
  age?: number | null;
  phone?: string;
  parentPhone?: string;
  roleTitle: string;
  role: UserRole;
  roleAssignments?: UserRoleAssignment[];
  assignedComplex?: string;
  assignedCommittee?: string;
  complexId?: string;
  /** Mosque display name when known (synced viewer scope resolution). */
  mosqueName?: string;
  mosqueId?: string;
  mosqueIds?: string[];
  halqaId?: string;
  quranCommitteeId?: string;
  halqaName?: string;
  track?: string;
  planMode?: 'juz' | 'pages';
  planApprovalStatus?: 'pending' | 'approved' | 'rejected' | 'excluded';
  planRejectionNote?: string;
  planStartSurah?: number | null;
  planStartAyah?: number | null;
  planEndSurah?: number | null;
  planEndAyah?: number | null;
  planStartPage?: number | null;
  planEndPage?: number | null;
  planPagesCount?: number | null;
  recitationStopSurah?: number | null;
  recitationStopAyah?: number | null;
  recitationStopPage?: number | null;
  activeRecitingStudentId?: string | null;
  activeRecitingSurah?: string;
  activeRecitingPage?: number | null;
  recitationTelemetry?: StudentRecitationTelemetry | null;
  failedParts?: string[];
  committeeTransferStatus?: 'idle' | 'transferring' | 'arrived' | 'returning';
  parentNationalId?: string;
  childrenNames?: string;
  tripApproved?: boolean;
  transportAssignment?: TransportAssignmentType;
  companionUserId?: string | null;
  companionName?: string;
  companionPhone?: string;
  tripStatus?: StudentTripStatus;
  deliveryVerifiedAt?: string | null;
  returnedAt?: string | null;
  returnedWith?: string;
  returnRecordedBy?: string;
  temporaryHalqaName?: string;
  temporaryTeacherId?: string | null;
  lateDelivered?: boolean;
  attendanceStatus: AttendanceStatus;
  arrivalMethod: string;
  recitationStatus: RecitationStatus;
  hasTested: boolean;
  examScore?: number | null;
  outsideExamScore?: number | null;
  recitationStartedAt?: string | null;
  recitationEndedAt?: string | null;
  recitationDurationSeconds?: number | null;
  examStartedAt?: string | null;
  examEndedAt?: string | null;
  examDurationSeconds?: number | null;
  examQuestions: string[];
  examMistakes: string[];
  examEvaluations: QuestionEvaluation[];
  examOverallNote?: string;
  directToken?: string;
  isOnline: boolean;
  lastSeenAt?: string;
  isActive: boolean;
  lastLoginAt?: string;
  redirectMessage: string;
  isDraft?: boolean;
}

export interface ComplexRecord {
  id: string;
  name: string;
  /** Legacy single pointer (first manager); a complex may have MANY managers. */
  managerId?: string | null;
  /** All complex managers (platform_users role=complex_manager on this complex). */
  managerIds?: string[];
  managerNames?: string[];
  managerName?: string;
  managerNationalId?: string;
  mosquesCount: number;
  supervisorsCount: number;
  teachersCount: number;
  parentsCount: number;
  studentsCount: number;
  createdAt: string;
}

export type MosqueType = 'مسجد رئيسي' | 'تابع للمسجد الرئيسي';

export interface MosqueRecord {
  id: string;
  complexId: string;
  name: string;
  location: string;
  mosqueType: MosqueType;
  branchName: string;
  latitude?: number | null;
  longitude?: number | null;
  address?: string;
  attendanceFinalized?: boolean;
  createdAt: string;
}

export interface HalqaRecord {
  id: string;
  complexId: string;
  mosqueId: string;
  name: string;
  teacherId?: string | null;
  createdAt: string;
}

export type CommitteeSupervisorDecision =
  | 'pending'
  | 'continue_solo'
  | 'assigned_partner'
  | 'closed';

export interface LiveExamUnitResult {
  unitKey: string;
  unitLabel: string;
  earned: number;
  max: number;
  percent: number;
  passed: boolean;
  mistakesCount: number;
}

export interface LiveExamPassage {
  key: string;
  label: string;
  surahName: string;
  ayahRange: string;
  words: string[];
  charCount: number;
  estimatedLines: number;
}

export interface CommitteeLiveSession {
  studentId: string;
  studentName: string;
  studentMosqueId?: string;
  studentMosqueName?: string;
  joinedIds: string[];
  mode: 'juz' | 'pages';
  units: { key: string; label: string; juzNumber: number; pageNumber?: number }[];
  unitIndex: number;
  questionInUnit: 1 | 2;
  activeAskerId: string;
  activeAskerName: string;
  usedSuggestionKeys: string[];
  selectedPassage: LiveExamPassage | null;
  errorWordIndices: number[];
  confirmedIds: string[];
  scoresByEvaluator: Record<string, Record<string, number>>;
  currentUnitEarned: number;
  currentUnitMax: number;
  currentUnitMistakes: number;
  unitResults: LiveExamUnitResult[];
  recordedQuestions: string[];
  recordedMistakes: string[];
  recordedEvaluations: QuestionEvaluation[];
  startedAt: string;
  finishedAt?: string;
  finished: boolean;
  passedAll?: boolean;
  failedUnits?: string[];
  finalPercent?: number;
  startedSolo?: boolean;
}

export interface QuranCommitteeRecord {
  id: string;
  complexId: string;
  mosqueId?: string | null;
  name: string;
  sheikhNames: string;
  memberIds: string[];
  branchMosqueIds?: string[];
  leadTeacherId?: string | null;
  currentlyRecitingStudentId?: string | null;
  currentAskerName?: string;
  currentQuestion?: string;
  currentLiveNotes?: string;
  lastActivityAt?: string;
  supervisorDecision?: CommitteeSupervisorDecision | null;
  avgExamSeconds?: number;
  testedCount?: number;
  liveSession?: CommitteeLiveSession | null;
  status: CommitteeStatus;
  createdAt: string;
}

export type DistributionStatus = 'idle' | 'distributing' | 'ready';

export interface QuranDayScheduleRecord {
  id: string;
  complexId: string;
  hostMosqueId?: string | null;
  passingPercentage?: number;
  distributionConfirmed?: boolean;
  distributionStatus?: DistributionStatus;
  startsAt: string;
  endsAt: string;
  updatedAt: string;
}

export interface TransportBusRecord {
  id: string;
  complexId: string;
  mosqueId?: string | null;
  name: string;
  driverName: string;
  driverNationalId?: string;
  driverPhone?: string;
  tripDirection?: TripDirection;
  isAccompanied?: boolean;
  boardingStage?: 'idle' | 'boarding' | 'ready';
  driverToken?: string | null;
  driverLinkExpiresAt?: string | null;
  status: BusStatus;
  passengerIds: string[];
  statusUpdatedAt?: string;
  fillingStartedAt?: string | null;
  departedAt?: string | null;
  createdAt: string;
}

export interface TaskFailureRecord {
  id: string;
  complexId: string;
  taskId: string;
  taskTitle: string;
  taskType?: TaskType;
  targetStudentId?: string | null;
  targetHalqaName?: string | null;
  adminId: string;
  adminName: string;
  claimedAt: string;
  failedAt: string;
  durationSeconds: number;
  reason: string;
}

export interface SupervisorTaskRecord {
  id: string;
  complexId: string;
  title: string;
  description: string;
  taskType?: TaskType;
  targetHalqaName?: string;
  targetStudentId?: string | null;
  assignedToId?: string | null;
  status: TaskStatus;
  createdById?: string | null;
  claimedAt?: string | null;
  completedAt?: string | null;
  durationMinutes?: number | null;
  dueAt?: string | null;
  failedAttempts?: TaskFailureRecord[];
  createdAt: string;
}

export interface AdminIncidentRecord {
  id: string;
  complexId: string;
  type: IncidentType;
  severityLabel: string;
  title: string;
  subLabel: string;
  description: string;
  contactName: string;
  contactPhone: string;
  sourceKey?: string | null;
  solved: boolean;
  assignedAdminId?: string | null;
  resolutionNote: string;
  solvedAt?: string | null;
  createdAt: string;
}

export interface LivePlatformStats {
  studentsTotal: number;
  studentsOnline: number;
  teachersTotal: number;
  teachersOnline: number;
  supervisorsTotal: number;
  supervisorsOnline: number;
  managersTotal: number;
  managersOnline: number;
  complexesCount: number;
}

export type AdminNavTab = 'home' | 'complexes' | 'accounts';
export type ComplexSectionTab =
  | 'overview'
  | 'data_sheet'
  | 'mosques'
  | 'supervisors'
  | 'teachers'
  | 'parents'
  | 'students';

export interface SpreadsheetShareLinkRecord {
  token: string;
  complexId: string;
  complexName: string;
  targetRole: UserRole;
  mosqueIds: string[];
  label: string;
  isActive: boolean;
  expiresAt: string | null;
  createdAt: string;
  createdById?: string | null;
}

export type ComplexManagerTab =
  | 'home'
  | 'quran_day'
  | 'mosques'
  | 'halaqat'
  | 'students'
  | 'teachers'
  | 'staff'
  | 'transport'
  | 'attendance'
  | 'committees'
  | 'results'
  | 'honor_roll'
  | 'comparisons'
  | 'reports';

export type AdminSupTab =
  | 'home'
  | 'admins'
  | 'fleets'
  | 'attendance'
  | 'incidents'
  | 'tasks'
  | 'honor_roll'
  | 'accounts'
  | 'reports';

export type EduSupTab =
  | 'home'
  | 'committees'
  | 'attendance'
  | 'approved_results'
  | 'honor_roll'
  | 'criteria'
  | 'stumbles'
  | 'members_perf'
  | 'teachers'
  | 'mosques'
  | 'allocation'
  | 'live_ops'
  | 'accounts'
  | 'reports';

export type AdminStaffTab =
  | 'home'
  | 'students'
  | 'halaqat'
  | 'transport'
  | 'attendance'
  | 'allocation'
  | 'live_tasks'
  | 'history'
  | 'honor_roll'
  | 'accounts'
  | 'incidents';

export type EduCoordTab = 'home' | 'halaqat' | 'approvals' | 'honor_roll' | 'accounts' | 'committee';
export type TeacherTab = 'home' | 'students' | 'nominations' | 'recitation';

export type MosqueDetailTab =
  | 'halaqat'
  | 'supervisors'
  | 'coord'
  | 'admin'
  | 'teachers'
  | 'parents'
  | 'students';

export type QuranDayMode = 'outside' | 'inside';
export type HalqaDeleteDisposition = 'keep' | 'students' | 'teacher' | 'all';

export interface QuranDayArchiveSummary {
  totalStudents: number;
  presentStudents: number;
  testedStudents: number;
  avgScore: number | null;
  presentTeachers: number;
  committeesCount: number;
}

export interface QuranDayArchiveRecord {
  id: string;
  complexId: string;
  dayNumber: number;
  title: string;
  hostMosqueId?: string | null;
  hostMosqueName?: string;
  startsAt: string;
  endsAt: string;
  archivedAt: string;
  summary: QuranDayArchiveSummary;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
}
