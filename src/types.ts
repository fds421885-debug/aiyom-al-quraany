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

export type AttendanceStatus = 'حاضر' | 'غائب';
export type RecitationStatus = 'لم يبدأ' | 'قيد التسميع' | 'سمّع كاملاً';
export type CommitteeStatus = 'نشطة' | 'تسميع جارٍ' | 'متوقفة';

export interface UserProfile {
  id: string;
  nationalId: string;
  name: string;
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
  examQuestions: string[];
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
  leadTeacherId?: string | null;
  currentlyRecitingStudentId?: string | null;
  status: CommitteeStatus;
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
  | 'mosques'
  | 'halaqat'
  | 'students'
  | 'teachers'
  | 'staff';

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
