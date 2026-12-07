export type UserRole =
  | 'system_admin'
  | 'complex_manager'
  | 'edu_supervisor'
  | 'admin_supervisor'
  | 'edu_coordinator'
  | 'admin_staff'
  | 'teacher'
  | 'parent'
  | 'student'
  | 'supervisor'
  | 'judge'
  | 'coordinator';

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
  teacher: 'معلم',
  parent: 'ولي أمر',
  student: 'طالب',
  supervisor: 'مشرف عام',
  judge: 'رئيس لجنة تحكيم',
  coordinator: 'منسق مجمع',
};

export type AttendanceStatus = 'حاضر' | 'متأخر' | 'غائب';
export type RecitationStatus = 'لم يبدأ' | 'قيد التسميع' | 'سمّع كاملاً';
export type CommitteeStatus = 'نشطة' | 'تسميع جارٍ' | 'متوقفة';
export type BusStatus = 'وصل للمقر' | 'في الطريق' | 'توّه يعبّي' | 'معطل';
export type TaskStatus = 'pending' | 'doing' | 'done';
export type IncidentType = 'bus_fill' | 'route_delay' | 'unclaimed_task' | 'field_issues';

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

export interface UserProfile {
  id: string;
  nationalId: string;
  name: string;
  phone?: string;
  roleTitle: string;
  role: UserRole;
  assignedComplex?: string;
  assignedCommittee?: string;
  complexId?: string;
  mosqueId?: string;
  halqaId?: string;
  quranCommitteeId?: string;
  halqaName?: string;
  track?: string;
  parentNationalId?: string;
  childrenNames?: string;
  attendanceStatus: AttendanceStatus;
  arrivalMethod: string;
  recitationStatus: RecitationStatus;
  hasTested: boolean;
  examScore?: number | null;
  outsideExamScore?: number | null;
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
}

export interface ComplexRecord {
  id: string;
  name: string;
  managerId?: string | null;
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

export interface QuranCommitteeRecord {
  id: string;
  complexId: string;
  mosqueId?: string | null;
  name: string;
  sheikhNames: string;
  memberIds: string[];
  leadTeacherId?: string | null;
  currentlyRecitingStudentId?: string | null;
  currentAskerName?: string;
  currentQuestion?: string;
  currentLiveNotes?: string;
  status: CommitteeStatus;
  createdAt: string;
}

export interface QuranDayScheduleRecord {
  id: string;
  complexId: string;
  hostMosqueId?: string | null;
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
  status: BusStatus;
  passengerIds: string[];
  statusUpdatedAt?: string;
  fillingStartedAt?: string | null;
  departedAt?: string | null;
  currentLat?: number | null;
  currentLng?: number | null;
  createdAt: string;
}

export interface SupervisorTaskRecord {
  id: string;
  complexId: string;
  title: string;
  description: string;
  assignedToId?: string | null;
  status: TaskStatus;
  createdById?: string | null;
  claimedAt?: string | null;
  completedAt?: string | null;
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
  | 'mosques'
  | 'supervisors'
  | 'teachers'
  | 'parents'
  | 'students';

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
  | 'comparisons'
  | 'reports';

export type AdminSupTab =
  | 'home'
  | 'admins'
  | 'fleets'
  | 'attendance'
  | 'incidents'
  | 'tasks'
  | 'reports';

export type EduSupTab =
  | 'home'
  | 'committees'
  | 'approved_results'
  | 'criteria'
  | 'members_perf'
  | 'teachers'
  | 'mosques'
  | 'live_ops'
  | 'reports';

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
