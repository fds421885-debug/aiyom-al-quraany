import { parseJuzCount } from '../data/sahabaNames';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  SupervisorTaskRecord,
  UserProfile,
} from '../types';
import {
  HalqaPaceAnalysis,
  QuranDayScanSummary,
  analyzeQuranDayHalaqatPace,
} from './quranDayPaceAnalyzer';

export const COMMITTEE_IDLE_ALERT_MS = 2 * 60 * 1000;

export interface CommitteeIdleBaselineEntry {
  idleSinceMs: number;
  sawActiveOrEmpty: boolean;
  lastActivityKey: string;
}

export interface CommitteeIdleEvaluation {
  isClosed: boolean;
  isActivelyWorking: boolean;
  isIdleWaiting: boolean;
  idleSinceMs: number;
  elapsedIdleMs: number;
  remainingToAlertMs: number;
  isOverTwoMinutes: boolean;
}

export function buildCommitteeActivityKey(comm: QuranCommitteeRecord): string {
  return [
    comm.lastActivityAt || '',
    comm.liveSession?.finishedAt || '',
    comm.liveSession?.startedAt || '',
    String(comm.testedCount || 0),
    comm.status || '',
  ].join('|');
}

/**
 * Evaluates whether a committee has been continuously stopped/idle WITH a waiting queue
 * for at least 2 full minutes (120,000 ms).
 *
 * Guarantees that transitioning from active testing or an empty queue into idle/stopped
 * ALWAYS resets the 2-minute countdown to `nowMs`, preventing instant 0-second alerts caused
 * by stale `lastActivityAt`/`createdAt` timestamps or cross-device clock skew.
 */
export function evaluateCommitteeIdleState(
  comm: QuranCommitteeRecord,
  hasWaitingQueue: boolean,
  nowMs: number,
  trackerMap: Map<string, CommitteeIdleBaselineEntry>,
  minBaselineMs?: number
): CommitteeIdleEvaluation {
  const isClosed = comm.status === 'متوقفة' || comm.supervisorDecision === 'closed';
  const isActivelyWorking =
    Boolean(comm.currentlyRecitingStudentId) || comm.status === 'تسميع جارٍ';
  const activityKey = buildCommitteeActivityKey(comm);
  const prev = trackerMap.get(comm.id);

  if (isClosed || isActivelyWorking || !hasWaitingQueue) {
    trackerMap.set(comm.id, {
      idleSinceMs: 0,
      sawActiveOrEmpty: true,
      lastActivityKey: activityKey,
    });
    return {
      isClosed,
      isActivelyWorking,
      isIdleWaiting: false,
      idleSinceMs: 0,
      elapsedIdleMs: 0,
      remainingToAlertMs: COMMITTEE_IDLE_ALERT_MS,
      isOverTwoMinutes: false,
    };
  }

  let idleSinceMs: number;
  if (!prev) {
    const candidateIso =
      comm.lastActivityAt || comm.liveSession?.finishedAt || comm.createdAt;
    const parsedMs = candidateIso ? new Date(candidateIso).getTime() : nowMs;
    const clampedParsed = Number.isFinite(parsedMs) ? Math.min(parsedMs, nowMs) : nowMs;
    const validMin =
      typeof minBaselineMs === 'number' && Number.isFinite(minBaselineMs) && minBaselineMs > 0
        ? Math.min(minBaselineMs, nowMs)
        : 0;
    idleSinceMs = Math.max(clampedParsed, validMin);
  } else if (prev.sawActiveOrEmpty || prev.lastActivityKey !== activityKey) {
    idleSinceMs = nowMs;
  } else {
    idleSinceMs = prev.idleSinceMs;
  }

  trackerMap.set(comm.id, {
    idleSinceMs,
    sawActiveOrEmpty: false,
    lastActivityKey: activityKey,
  });

  const elapsedIdleMs = Math.max(0, nowMs - idleSinceMs);
  const remainingToAlertMs = Math.max(0, COMMITTEE_IDLE_ALERT_MS - elapsedIdleMs);

  return {
    isClosed,
    isActivelyWorking,
    isIdleWaiting: true,
    idleSinceMs,
    elapsedIdleMs,
    remainingToAlertMs,
    isOverTwoMinutes: elapsedIdleMs >= COMMITTEE_IDLE_ALERT_MS,
  };
}

export interface HalqaIdleInput {
  halqaKey: string;
  isActivelyWorking: boolean;
  hasWaitingQueue: boolean;
  lastActivityIso?: string | null;
  activitySignature?: string;
  minBaselineMs?: number;
}

export function getLatestHalqaActivityIso(
  students: Array<{
    recitationTelemetry?: { updatedAt?: string | null; lastSessionEndedAt?: string | null } | null;
  }>
): string | null {
  let latestMs = 0;
  let latestIso: string | null = null;
  for (const stu of students) {
    const tel = stu.recitationTelemetry;
    if (!tel) continue;
    for (const cand of [tel.lastSessionEndedAt, tel.updatedAt]) {
      if (!cand) continue;
      const ms = new Date(cand).getTime();
      if (Number.isFinite(ms) && ms > latestMs) {
        latestMs = ms;
        latestIso = cand;
      }
    }
  }
  return latestIso;
}

/**
 * Evaluates whether a Sahaba Halqa has been continuously stopped/idle WITH waiting students
 * for at least 2 full minutes (120,000 ms).
 *
 * Strictly prevents instant 0-second alerts the moment a teacher stops reciting with a student:
 * counts 2 full minutes from the moment the teacher stops (or from the latest recorded session end).
 */
export function evaluateHalqaIdleState(
  input: HalqaIdleInput,
  nowMs: number,
  trackerMap: Map<string, CommitteeIdleBaselineEntry>
): CommitteeIdleEvaluation {
  const activityKey = [input.lastActivityIso || '', input.activitySignature || ''].join('|');
  const prev = trackerMap.get(input.halqaKey);

  if (input.isActivelyWorking || !input.hasWaitingQueue) {
    trackerMap.set(input.halqaKey, {
      idleSinceMs: 0,
      sawActiveOrEmpty: true,
      lastActivityKey: activityKey,
    });
    return {
      isClosed: false,
      isActivelyWorking: input.isActivelyWorking,
      isIdleWaiting: false,
      idleSinceMs: 0,
      elapsedIdleMs: 0,
      remainingToAlertMs: COMMITTEE_IDLE_ALERT_MS,
      isOverTwoMinutes: false,
    };
  }

  let idleSinceMs: number;
  if (!prev) {
    const parsedMs = input.lastActivityIso
      ? new Date(input.lastActivityIso).getTime()
      : nowMs;
    const clampedParsed = Number.isFinite(parsedMs) ? Math.min(parsedMs, nowMs) : nowMs;
    const validMin =
      typeof input.minBaselineMs === 'number' &&
      Number.isFinite(input.minBaselineMs) &&
      input.minBaselineMs > 0
        ? Math.min(input.minBaselineMs, nowMs)
        : 0;
    idleSinceMs = Math.max(clampedParsed, validMin);
  } else if (prev.sawActiveOrEmpty || prev.lastActivityKey !== activityKey) {
    idleSinceMs = nowMs;
  } else {
    idleSinceMs = prev.idleSinceMs;
  }

  trackerMap.set(input.halqaKey, {
    idleSinceMs,
    sawActiveOrEmpty: false,
    lastActivityKey: activityKey,
  });

  const elapsedIdleMs = Math.max(0, nowMs - idleSinceMs);
  const remainingToAlertMs = Math.max(0, COMMITTEE_IDLE_ALERT_MS - elapsedIdleMs);

  return {
    isClosed: false,
    isActivelyWorking: false,
    isIdleWaiting: true,
    idleSinceMs,
    elapsedIdleMs,
    remainingToAlertMs,
    isOverTwoMinutes: elapsedIdleMs >= COMMITTEE_IDLE_ALERT_MS,
  };
}

export interface HalqaStumbleRow {
  key: string;
  kind: 'halqa' | 'committee';
  sahabaName?: string;
  name: string;
  teacherName: string;
  teacherPhone?: string | null;
  mosqueName: string;
  assignedCount: number;
  testedCount: number;
  waitingCount: number;
  totalJuz: number;
  progressPct: number;
  idleMinutes: number;
  idleRemainingSeconds: number | null;
  isIdleOverTwoMinutes: boolean;
  isStalled: boolean;
  isExcelling?: boolean;
  isActivelyWorking?: boolean;
  isClosed?: boolean;
  alertReason: string | null;
  waitingStudents: UserProfile[];
  activeTask?: SupervisorTaskRecord;
  paceAnalysis?: HalqaPaceAnalysis;
}

export interface ComplexStumblesEvaluation {
  rows: HalqaStumbleRow[];
  stalledRows: HalqaStumbleRow[];
  scanSummary: QuranDayScanSummary;
  minRemainingMs: number | null;
}

export function evaluateComplexStumbles(input: {
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  schedule: QuranDayScheduleRecord | null;
  isLivePhase: boolean;
  distributionConfirmed?: boolean;
  nowMs: number;
  commIdleTracker: Map<string, CommitteeIdleBaselineEntry>;
  halqaIdleTracker: Map<string, CommitteeIdleBaselineEntry>;
}): ComplexStumblesEvaluation {
  const {
    mosques,
    committees,
    users,
    tasks,
    schedule,
    isLivePhase,
    nowMs,
    commIdleTracker,
    halqaIdleTracker,
  } = input;

  const isDistributionConfirmed =
    input.distributionConfirmed ?? Boolean(schedule?.distributionConfirmed);
  const canMonitorStumbles = isLivePhase && isDistributionConfirmed;

  if (!canMonitorStumbles) {
    commIdleTracker.clear();
    halqaIdleTracker.clear();
  }

  const rawStartMs = schedule?.startsAt ? new Date(schedule.startsAt).getTime() : 0;
  const rawUpdatedMs = schedule?.updatedAt ? new Date(schedule.updatedAt).getTime() : 0;
  const validStartMs = Number.isFinite(rawStartMs) && rawStartMs > 0 ? rawStartMs : 0;
  const validUpdatedMs = Number.isFinite(rawUpdatedMs) && rawUpdatedMs > 0 ? rawUpdatedMs : 0;
  const confirmBaselineMs = Math.max(validStartMs, validUpdatedMs);

  const userById = new Map(users.map((u) => [u.id, u]));
  const mosqueById = new Map(mosques.map((m) => [m.id, m]));
  const teachers = users.filter((u) => u.role === 'teacher');
  const students = users.filter(
    (u) => u.role === 'student' && u.tripApproved !== false && !u.returnedAt
  );

  const scanSummary = analyzeQuranDayHalaqatPace({
    schedule,
    teachers,
    students,
    mosques,
    nowMs,
    distributionConfirmed: canMonitorStumbles,
  });

  const activeTasksByHalqa = new Map<string, SupervisorTaskRecord>();
  for (const t of tasks) {
    if (t.status === 'done') continue;
    if (t.targetHalqaName && !activeTasksByHalqa.has(t.targetHalqaName)) {
      activeTasksByHalqa.set(t.targetHalqaName, t);
    }
  }

  let minRemainingMs: number | null = null;
  const trackCountdown = (remainingMs: number) => {
    if (minRemainingMs === null || remainingMs < minRemainingMs) {
      minRemainingMs = remainingMs;
    }
  };

  // Group Sahaba Halaqat (including teachers who have temporaryHalqaName assigned)
  const halqaBuckets = new Map<
    string,
    {
      teacher?: UserProfile;
      students: UserProfile[];
    }
  >();

  for (const t of teachers) {
    const hName = t.temporaryHalqaName?.trim();
    if (!hName) continue;
    if (!halqaBuckets.has(hName)) {
      halqaBuckets.set(hName, { teacher: t, students: [] });
    }
  }

  for (const stu of students) {
    const hName = stu.temporaryHalqaName?.trim();
    if (!hName) continue;
    let bucket = halqaBuckets.get(hName);
    if (!bucket) {
      const tempTeacher = stu.temporaryTeacherId
        ? userById.get(stu.temporaryTeacherId)
        : undefined;
      bucket = { teacher: tempTeacher, students: [] };
      halqaBuckets.set(hName, bucket);
    }
    bucket.students.push(stu);
  }

  const rawRows: HalqaStumbleRow[] = [];

  for (const [hName, bucket] of halqaBuckets.entries()) {
    const tempTeacher = bucket.teacher;
    const mosqueName =
      (tempTeacher?.mosqueId && mosqueById.get(tempTeacher.mosqueId)?.name) ||
      'حلقة مجمعة';
    const isTeacherActive = Boolean(tempTeacher?.activeRecitingStudentId);
    const paceAnalysis = scanSummary.halqaBySahabaName.get(hName);

    let testedCount = 0;
    let totalJuz = 0;
    const waitingStudents: UserProfile[] = [];

    for (const stu of bucket.students) {
      totalJuz = Number(
        (
          totalJuz +
          (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0
            ? stu.planPagesCount / 20
            : parseJuzCount(stu.track))
        ).toFixed(1)
      );
      const isFinished =
        (stu.hasTested && stu.committeeTransferStatus !== 'returning') ||
        stu.recitationStatus === 'سمّع كاملاً' ||
        stu.committeeTransferStatus === 'arrived';

      if (isFinished) {
        testedCount += 1;
      } else if (
        stu.committeeTransferStatus !== 'returning' &&
        stu.committeeTransferStatus !== 'transferring' &&
        stu.id !== tempTeacher?.activeRecitingStudentId
      ) {
        waitingStudents.push(stu);
      }
    }

    const latestHalqaActivityIso = getLatestHalqaActivityIso(bucket.students);
    const halqaIdleEval = canMonitorStumbles
      ? evaluateHalqaIdleState(
          {
            halqaKey: `halqa:${hName}`,
            isActivelyWorking: isTeacherActive,
            hasWaitingQueue: waitingStudents.length > 0,
            lastActivityIso: latestHalqaActivityIso,
            activitySignature: `${testedCount}:${bucket.students.length}`,
            minBaselineMs: latestHalqaActivityIso ? validStartMs : confirmBaselineMs,
          },
          nowMs,
          halqaIdleTracker
        )
      : {
          isClosed: false,
          isActivelyWorking: isTeacherActive,
          isIdleWaiting: false,
          idleSinceMs: 0,
          elapsedIdleMs: 0,
          remainingToAlertMs: COMMITTEE_IDLE_ALERT_MS,
          isOverTwoMinutes: false,
        };

    if (canMonitorStumbles && halqaIdleEval.isIdleWaiting && !halqaIdleEval.isOverTwoMinutes) {
      trackCountdown(halqaIdleEval.remainingToAlertMs);
    }

    const idleMinutes =
      canMonitorStumbles && halqaIdleEval.isIdleWaiting
        ? Math.floor(halqaIdleEval.elapsedIdleMs / 60000)
        : 0;
    const idleRemainingSeconds =
      canMonitorStumbles && halqaIdleEval.isIdleWaiting && !halqaIdleEval.isOverTwoMinutes
        ? Math.ceil(halqaIdleEval.remainingToAlertMs / 1000)
        : null;
    const isIdleOverTwoMinutes =
      canMonitorStumbles && waitingStudents.length > 0 && halqaIdleEval.isOverTwoMinutes;

    const paceStumbled = canMonitorStumbles && Boolean(paceAnalysis?.isStumbled);
    const isStalled = paceStumbled || isIdleOverTwoMinutes;
    const pct =
      bucket.students.length > 0
        ? Math.round((testedCount / bucket.students.length) * 100)
        : 0;

    let alertReason: string | null = canMonitorStumbles ? paceAnalysis?.stumbleReason || null : null;
    if (isIdleOverTwoMinutes) {
      const stopNotice = `توقفت الحلقة عن التسميع مع وجود ${waitingStudents.length} طلاب في الانتظار لأكثر من دقيقتين (${Math.max(
        2,
        idleMinutes
      )} د).`;
      alertReason = alertReason ? `${alertReason} • ${stopNotice}` : stopNotice;
    }

    const activeTask = activeTasksByHalqa.get(hName) || activeTasksByHalqa.get(`حلقة ${hName}`);

    rawRows.push({
      key: `sahaba:${hName}`,
      kind: 'halqa',
      sahabaName: hName,
      name: `حلقة ${hName}`,
      teacherName: tempTeacher?.name || 'غير محدد',
      teacherPhone: tempTeacher?.phone || null,
      mosqueName,
      assignedCount: bucket.students.length,
      testedCount,
      waitingCount: waitingStudents.length,
      totalJuz,
      progressPct: pct,
      idleMinutes,
      idleRemainingSeconds,
      isIdleOverTwoMinutes,
      isStalled,
      isExcelling: canMonitorStumbles && Boolean(paceAnalysis?.isExcelling) && !isIdleOverTwoMinutes,
      isActivelyWorking: canMonitorStumbles && isTeacherActive,
      alertReason,
      waitingStudents,
      activeTask: canMonitorStumbles && (isStalled || !isTeacherActive) ? activeTask : undefined,
      paceAnalysis,
    });
  }

  // Add Committees (2-min countdown from moment committee stopped)
  for (const comm of committees) {
    const commStudents = students.filter(
      (s) =>
        s.quranCommitteeId === comm.id &&
        s.committeeTransferStatus !== 'returning' &&
        !(s.hasTested && s.failedParts && s.failedParts.length > 0)
    );
    const tested = commStudents.filter((s) => s.hasTested).length;
    const waiting = commStudents.filter(
      (s) =>
        !s.hasTested &&
        s.id !== comm.currentlyRecitingStudentId &&
        s.committeeTransferStatus !== 'transferring' &&
        (s.committeeTransferStatus === 'arrived' || s.recitationStatus === 'سمّع كاملاً')
    );

    const commMinBaselineMs =
      !comm.lastActivityAt && !comm.liveSession?.finishedAt ? confirmBaselineMs : validStartMs;

    const idleEval = canMonitorStumbles
      ? evaluateCommitteeIdleState(
          comm,
          waiting.length > 0,
          nowMs,
          commIdleTracker,
          commMinBaselineMs
        )
      : {
          isClosed: comm.status === 'متوقفة' || comm.supervisorDecision === 'closed',
          isActivelyWorking: false,
          isIdleWaiting: false,
          idleSinceMs: 0,
          elapsedIdleMs: 0,
          remainingToAlertMs: COMMITTEE_IDLE_ALERT_MS,
          isOverTwoMinutes: false,
        };

    if (
      canMonitorStumbles &&
      !idleEval.isClosed &&
      idleEval.isIdleWaiting &&
      !idleEval.isOverTwoMinutes
    ) {
      trackCountdown(idleEval.remainingToAlertMs);
    }

    const idleMins =
      canMonitorStumbles && idleEval.isIdleWaiting
        ? Math.floor(idleEval.elapsedIdleMs / 60000)
        : 0;
    const idleRemainingSeconds =
      canMonitorStumbles &&
      !idleEval.isClosed &&
      idleEval.isIdleWaiting &&
      !idleEval.isOverTwoMinutes
        ? Math.ceil(idleEval.remainingToAlertMs / 1000)
        : null;
    const isClosedComm = idleEval.isClosed;
    const isIdleOverTwoMinutes =
      canMonitorStumbles && !isClosedComm && idleEval.isOverTwoMinutes && waiting.length > 0;
    const progressPct =
      commStudents.length > 0 ? Math.round((tested / commStudents.length) * 100) : 0;

    const leadUser = comm.leadTeacherId ? userById.get(comm.leadTeacherId) : undefined;
    const fallbackMember = (comm.memberIds || [])
      .map((id) => userById.get(id))
      .find((u) => Boolean(u?.phone));
    const commPhone = leadUser?.phone || fallbackMember?.phone || null;

    const alertReason = isIdleOverTwoMinutes
      ? `توقفت اللجنة عن التسميع لأكثر من دقيقتين مع وجود ${waiting.length} طلاب في الانتظار (${Math.max(
          2,
          idleMins
        )} د).`
      : null;

    rawRows.push({
      key: `comm:${comm.id}`,
      kind: 'committee',
      name: comm.name,
      teacherName: comm.sheikhNames || 'أعضاء اللجنة',
      teacherPhone: commPhone,
      mosqueName: (comm.mosqueId && mosqueById.get(comm.mosqueId)?.name) || 'المقر الرئيسي',
      assignedCount: commStudents.length,
      testedCount: tested,
      waitingCount: waiting.length,
      totalJuz: Number(
        commStudents
          .reduce(
            (acc, s) =>
              acc +
              (typeof s.planPagesCount === 'number' && s.planPagesCount > 0
                ? s.planPagesCount / 20
                : parseJuzCount(s.track)),
            0
          )
          .toFixed(1)
      ),
      progressPct,
      idleMinutes: !canMonitorStumbles || isClosedComm || idleEval.isActivelyWorking ? 0 : idleMins,
      idleRemainingSeconds,
      isIdleOverTwoMinutes,
      isStalled: isIdleOverTwoMinutes,
      isActivelyWorking: canMonitorStumbles && !isClosedComm && idleEval.isActivelyWorking,
      isClosed: isClosedComm,
      alertReason,
      waitingStudents: waiting,
      activeTask:
        canMonitorStumbles && (isIdleOverTwoMinutes || !idleEval.isActivelyWorking)
          ? activeTasksByHalqa.get(comm.name)
          : undefined,
    });
  }

  const rows = rawRows.sort((a, b) => {
    if (a.isStalled !== b.isStalled) return a.isStalled ? -1 : 1;
    if (
      Boolean(a.paceAnalysis?.isQuarterHourWeakest) !==
      Boolean(b.paceAnalysis?.isQuarterHourWeakest)
    ) {
      return a.paceAnalysis?.isQuarterHourWeakest ? -1 : 1;
    }
    if (Boolean(a.isExcelling) !== Boolean(b.isExcelling)) {
      return a.isExcelling ? 1 : -1;
    }
    const pagesA = a.paceAnalysis?.totalPagesRecited ?? a.testedCount * 20;
    const pagesB = b.paceAnalysis?.totalPagesRecited ?? b.testedCount * 20;
    if (pagesA !== pagesB) return pagesA - pagesB;
    if (a.progressPct !== b.progressPct) return a.progressPct - b.progressPct;
    return b.waitingCount - a.waitingCount;
  });

  const stalledRows = rows.filter((r) => r.isStalled);

  return {
    rows,
    stalledRows,
    scanSummary,
    minRemainingMs,
  };
}
