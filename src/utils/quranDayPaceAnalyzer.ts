import { parseJuzCount } from '../data/sahabaNames';
import { MosqueRecord, QuranDayScheduleRecord, UserProfile } from '../types';

export const PACE_THRESHOLD_MINUTES_PER_PAGE = 2.0;
export const SCAN_INTERVAL_MINUTES = 5;
export const QUARTER_HOUR_MINUTES = 15;

export type StudentPaceStatus = 'good' | 'stumbled' | 'idle';

export interface StudentPaceMetrics {
  studentId: string;
  isCurrentlyReciting: boolean;
  totalPagesRecited: number;
  totalDurationSeconds: number;
  activeSessionElapsedSeconds: number;
  activeSessionMinutes: number;
  lastSessionDurationSeconds: number | null;
  lastSessionMinutes: number | null;
  lastSessionPagesCount: number | null;
  avgMinutesPerPage: number | null;
  paceStatus: StudentPaceStatus;
  hasTelemetry: boolean;
}

export interface HalqaPaceAnalysis {
  sahabaName: string;
  teacherId: string | null;
  teacherName: string;
  mosqueName: string;
  assignedCount: number;
  remainingCount: number;
  finishedCount: number;
  totalJuz: number;
  totalPagesRecited: number;
  totalDurationSeconds: number;
  halqaAvgMinutesPerPage: number | null;
  activeRecitingStudent: UserProfile | null;
  activeStudentMetric: StudentPaceMetrics | null;
  fastStudentsCount: number;
  stumbledStudentsCount: number;
  isExcelling: boolean;
  isSlowPaceStumble: boolean;
  isQuarterHourWeakest: boolean;
  isStumbled: boolean;
  stumbleReason: string | null;
  studentMetricsById: Map<string, StudentPaceMetrics>;
}

export interface QuranDayScanSummary {
  elapsedMinutes: number;
  latestScanIndex: number;
  lastScanAtMinute: number;
  nextScanInMinutes: number;
  isFiveMinCheckActive: boolean;
  isQuarterHourActive: boolean;
  medianAssignedCount: number;
  medianPagesRecited: number;
  totalComplexPagesRecited: number;
  halqaBySahabaName: Map<string, HalqaPaceAnalysis>;
  stumbledHalaqat: HalqaPaceAnalysis[];
  excellingHalaqat: HalqaPaceAnalysis[];
}

export function formatMinutesDuration(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return '—';
  if (minutes < 1) {
    const secs = Math.max(1, Math.round(minutes * 60));
    return `${secs} ث`;
  }
  return `${Number(minutes.toFixed(1))} د`;
}

export function formatSecondsClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const remSecs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(remSecs).padStart(2, '0')}`;
}

export function computeStudentPaceMetrics(
  student: UserProfile,
  teacher: UserProfile | undefined,
  nowMs: number
): StudentPaceMetrics {
  const tel = student.recitationTelemetry || null;
  const isCurrentlyReciting = Boolean(teacher && teacher.activeRecitingStudentId === student.id);

  let activeSessionElapsedSeconds = 0;
  if (isCurrentlyReciting && tel?.activeSessionStartedAt) {
    const startedMs = new Date(tel.activeSessionStartedAt).getTime();
    if (Number.isFinite(startedMs)) {
      activeSessionElapsedSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
    }
  }

  const closedDurationSeconds = tel?.totalDurationSeconds ?? 0;
  const totalDurationSeconds = closedDurationSeconds + activeSessionElapsedSeconds;
  const totalPagesRecited = tel?.totalPagesRecited ?? 0;
  const hasTelemetry =
    isCurrentlyReciting || totalPagesRecited > 0 || totalDurationSeconds > 0 || (tel?.sessions?.length ?? 0) > 0;

  let avgMinutesPerPage: number | null = null;
  if (totalPagesRecited > 0 && totalDurationSeconds > 0) {
    avgMinutesPerPage = Number((totalDurationSeconds / 60 / totalPagesRecited).toFixed(2));
  } else if (activeSessionElapsedSeconds >= 20 && totalPagesRecited === 0) {
    avgMinutesPerPage = Number((activeSessionElapsedSeconds / 60).toFixed(2));
  } else if (tel?.avgMinutesPerPage != null) {
    avgMinutesPerPage = tel.avgMinutesPerPage;
  }

  let paceStatus: StudentPaceStatus = 'idle';
  if (hasTelemetry) {
    if (avgMinutesPerPage !== null) {
      paceStatus = avgMinutesPerPage > PACE_THRESHOLD_MINUTES_PER_PAGE ? 'stumbled' : 'good';
    } else if (isCurrentlyReciting) {
      paceStatus =
        activeSessionElapsedSeconds > PACE_THRESHOLD_MINUTES_PER_PAGE * 60 ? 'stumbled' : 'good';
    }
  }

  const lastSessionDurationSeconds = tel?.lastSessionDurationSeconds ?? null;
  const lastSessionMinutes =
    lastSessionDurationSeconds !== null
      ? Number((lastSessionDurationSeconds / 60).toFixed(1))
      : null;

  return {
    studentId: student.id,
    isCurrentlyReciting,
    totalPagesRecited,
    totalDurationSeconds,
    activeSessionElapsedSeconds,
    activeSessionMinutes: Number((activeSessionElapsedSeconds / 60).toFixed(1)),
    lastSessionDurationSeconds,
    lastSessionMinutes,
    lastSessionPagesCount: tel?.lastSessionPagesCount ?? null,
    avgMinutesPerPage,
    paceStatus,
    hasTelemetry,
  };
}

function getMedian(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function analyzeQuranDayHalaqatPace(input: {
  schedule: QuranDayScheduleRecord | null;
  teachers: UserProfile[];
  students: UserProfile[];
  mosques: MosqueRecord[];
  nowMs: number;
  distributionConfirmed?: boolean;
}): QuranDayScanSummary {
  const { schedule, teachers, students, mosques, nowMs } = input;
  const isDistributionConfirmed =
    input.distributionConfirmed ?? Boolean(schedule?.distributionConfirmed);
  const mosqueById = new Map(mosques.map((m) => [m.id, m]));
  const teacherById = new Map(teachers.map((t) => [t.id, t]));

  const startMs = schedule ? new Date(schedule.startsAt).getTime() : nowMs;
  const elapsedMs = Math.max(0, nowMs - (Number.isFinite(startMs) ? startMs : nowMs));
  const elapsedMinutes = isDistributionConfirmed ? Math.floor(elapsedMs / 60000) : 0;
  const latestScanIndex = isDistributionConfirmed
    ? Math.floor(elapsedMinutes / SCAN_INTERVAL_MINUTES)
    : 0;
  const lastScanAtMinute = latestScanIndex * SCAN_INTERVAL_MINUTES;
  const nextScanInMinutes = SCAN_INTERVAL_MINUTES - (elapsedMinutes % SCAN_INTERVAL_MINUTES);
  const isFiveMinCheckActive =
    isDistributionConfirmed && elapsedMinutes >= SCAN_INTERVAL_MINUTES;
  const isQuarterHourActive =
    isDistributionConfirmed && elapsedMinutes >= QUARTER_HOUR_MINUTES;

  // Group inside-day students by Sahaba halqa
  const buckets = new Map<
    string,
    {
      sahabaName: string;
      teacher: UserProfile | undefined;
      students: UserProfile[];
    }
  >();

  for (const t of teachers) {
    if (!t.temporaryHalqaName) continue;
    buckets.set(t.temporaryHalqaName, {
      sahabaName: t.temporaryHalqaName,
      teacher: t,
      students: [],
    });
  }

  for (const stu of students) {
    if (stu.role !== 'student' || stu.tripApproved === false || stu.returnedAt || !stu.temporaryHalqaName) {
      continue;
    }
    const hName = stu.temporaryHalqaName.trim();
    if (!hName) continue;
    let bucket = buckets.get(hName);
    if (!bucket) {
      const t = stu.temporaryTeacherId ? teacherById.get(stu.temporaryTeacherId) : undefined;
      bucket = {
        sahabaName: hName,
        teacher: t,
        students: [],
      };
      buckets.set(hName, bucket);
    }
    bucket.students.push(stu);
  }

  const rawAnalyses: HalqaPaceAnalysis[] = [];

  for (const bucket of buckets.values()) {
    const t = bucket.teacher;
    const mosqueName = (t?.mosqueId && mosqueById.get(t.mosqueId)?.name) || 'حلقة مجمعة';

    let totalJuz = 0;
    let totalPagesRecited = 0;
    let totalDurationSeconds = 0;
    let remainingCount = 0;
    let finishedCount = 0;
    let fastStudentsCount = 0;
    let stumbledStudentsCount = 0;
    let activeRecitingStudent: UserProfile | null = null;
    let activeStudentMetric: StudentPaceMetrics | null = null;
    const studentMetricsById = new Map<string, StudentPaceMetrics>();

    for (const stu of bucket.students) {
      const juz =
        typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0
          ? stu.planPagesCount / 20
          : parseJuzCount(stu.track);
      totalJuz = Number((totalJuz + juz).toFixed(1));

      const isFinished = Boolean(
        stu.hasTested ||
          stu.recitationStatus === 'سمّع كاملاً' ||
          stu.committeeTransferStatus === 'arrived'
      );
      if (isFinished) finishedCount += 1;
      else if (stu.committeeTransferStatus !== 'returning') remainingCount += 1;

      const rawMetric = computeStudentPaceMetrics(stu, t, nowMs);
      const metric: StudentPaceMetrics = isDistributionConfirmed
        ? rawMetric
        : {
            ...rawMetric,
            isCurrentlyReciting: false,
            paceStatus: 'idle',
          };
      studentMetricsById.set(stu.id, metric);
      if (isDistributionConfirmed) {
        totalPagesRecited += metric.totalPagesRecited;
        totalDurationSeconds += metric.totalDurationSeconds;
      }

      if (metric.paceStatus === 'good') fastStudentsCount += 1;
      if (metric.paceStatus === 'stumbled') stumbledStudentsCount += 1;

      if (metric.isCurrentlyReciting) {
        activeRecitingStudent = stu;
        activeStudentMetric = metric;
      }
    }

    let halqaAvgMinutesPerPage: number | null = null;
    if (isDistributionConfirmed) {
      if (totalPagesRecited > 0 && totalDurationSeconds > 0) {
        halqaAvgMinutesPerPage = Number((totalDurationSeconds / 60 / totalPagesRecited).toFixed(2));
      } else if (totalDurationSeconds >= 120 && totalPagesRecited === 0) {
        halqaAvgMinutesPerPage = Number((totalDurationSeconds / 60).toFixed(2));
      }
    }

    const isExcelling =
      isDistributionConfirmed &&
      halqaAvgMinutesPerPage !== null &&
      halqaAvgMinutesPerPage <= PACE_THRESHOLD_MINUTES_PER_PAGE &&
      totalPagesRecited >= 1;

    const hasObservedPaceIssue =
      isDistributionConfirmed &&
      halqaAvgMinutesPerPage !== null &&
      halqaAvgMinutesPerPage > PACE_THRESHOLD_MINUTES_PER_PAGE;

    const isSlowPaceStumble =
      isDistributionConfirmed &&
      remainingCount > 0 &&
      !isExcelling &&
      hasObservedPaceIssue &&
      (isFiveMinCheckActive || totalDurationSeconds >= 120);

    let stumbleReason: string | null = null;
    if (isSlowPaceStumble && halqaAvgMinutesPerPage !== null) {
      stumbleReason = `متوسط التسميع في الحلقة ${Number(
        halqaAvgMinutesPerPage.toFixed(1)
      )} دقيقة للوجه (أكثر من دقيقتين للوجه).`;
    }

    rawAnalyses.push({
      sahabaName: bucket.sahabaName,
      teacherId: t?.id || null,
      teacherName: t?.name || 'غير محدد',
      mosqueName,
      assignedCount: bucket.students.length,
      remainingCount,
      finishedCount,
      totalJuz,
      totalPagesRecited,
      totalDurationSeconds,
      halqaAvgMinutesPerPage,
      activeRecitingStudent,
      activeStudentMetric,
      fastStudentsCount,
      stumbledStudentsCount,
      isExcelling,
      isSlowPaceStumble,
      isQuarterHourWeakest: false,
      isStumbled: isSlowPaceStumble,
      stumbleReason,
      studentMetricsById,
    });
  }

  const activeForStats = rawAnalyses.filter((a) => a.assignedCount > 0);
  const medianAssignedCount = getMedian(activeForStats.map((a) => a.assignedCount));
  const medianPagesRecited = getMedian(activeForStats.map((a) => a.totalPagesRecited));
  const totalComplexPagesRecited = rawAnalyses.reduce((s, a) => s + a.totalPagesRecited, 0);

  // After 15 minutes (ربع ساعة): identify weakest halqa with comparable/equal student count
  if (isQuarterHourActive && activeForStats.length >= 2) {
    const peerGroup = activeForStats.filter(
      (a) => a.assignedCount >= Math.max(1, Math.floor(medianAssignedCount) - 1)
    );
    const candidates = peerGroup.filter(
      (a) =>
        a.remainingCount > 0 &&
        !a.isExcelling &&
        (a.totalPagesRecited < medianPagesRecited * 0.85 ||
          (medianPagesRecited >= 3 && a.totalPagesRecited === 0) ||
          a.isSlowPaceStumble)
    );

    if (candidates.length > 0) {
      candidates.sort((a, b) => {
        if (a.totalPagesRecited !== b.totalPagesRecited) {
          return a.totalPagesRecited - b.totalPagesRecited;
        }
        return (b.halqaAvgMinutesPerPage ?? 99) - (a.halqaAvgMinutesPerPage ?? 99);
      });
      const weakest = candidates[0];
      const maxPeerPages = Math.max(...peerGroup.map((p) => p.totalPagesRecited));
      if (maxPeerPages > weakest.totalPagesRecited) {
        weakest.isQuarterHourWeakest = true;
        weakest.isStumbled = true;
        const avgLabel =
          weakest.halqaAvgMinutesPerPage !== null
            ? `${Number(weakest.halqaAvgMinutesPerPage.toFixed(1))} دقيقة للوجه`
            : 'تقدم بطيء جداً';
        weakest.stumbleReason = `فحص الربع ساعة (د${elapsedMinutes}): أضعف حلقة في الأوجه (${weakest.totalPagesRecited} وجه مقابل متوسط ${Math.round(
          medianPagesRecited
        )} وجه مع تساوي عدد الطلاب ${weakest.assignedCount}) — تأخذ تقريباً ${avgLabel}.`;
      }
    }
  }

  const halqaBySahabaName = new Map(rawAnalyses.map((a) => [a.sahabaName, a]));
  const stumbledHalaqat = rawAnalyses.filter((a) => a.isStumbled);
  const excellingHalaqat = rawAnalyses.filter((a) => a.isExcelling && !a.isStumbled);

  return {
    elapsedMinutes,
    latestScanIndex,
    lastScanAtMinute,
    nextScanInMinutes,
    isFiveMinCheckActive,
    isQuarterHourActive,
    medianAssignedCount: Math.round(medianAssignedCount),
    medianPagesRecited: Math.round(medianPagesRecited),
    totalComplexPagesRecited,
    halqaBySahabaName,
    stumbledHalaqat,
    excellingHalaqat,
  };
}
