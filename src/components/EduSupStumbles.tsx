import React, { useEffect, useMemo, useRef, useState } from 'react';
import { parseJuzCount } from '../data/sahabaNames';
import { createLiveOperationalTask } from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  SupervisorTaskRecord,
  UserProfile,
} from '../types';
import {
  CommitteeIdleBaselineEntry,
  evaluateCommitteeIdleState,
} from '../utils/committeeIdleTracker';
import {
  HalqaPaceAnalysis,
  analyzeQuranDayHalaqatPace,
  formatMinutesDuration,
} from '../utils/quranDayPaceAnalyzer';
import { ToastMessage } from './AdminLayout';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { ModalShell } from './ModalShell';

interface EduSupStumblesProps {
  complexId: string;
  currentUserId: string;
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  schedule: QuranDayScheduleRecord | null;
  phaseInfo: QuranDayPhaseInfo;
  nowMs: number;
  onGoToHalqa: (sahabaName: string) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

interface HalqaStumbleRow {
  key: string;
  sahabaName?: string;
  name: string;
  teacherName: string;
  mosqueName: string;
  assignedCount: number;
  testedCount: number;
  waitingCount: number;
  totalJuz: number;
  progressPct: number;
  idleMinutes: number;
  isStalled: boolean;
  isExcelling?: boolean;
  isActivelyWorking?: boolean;
  isClosed?: boolean;
  waitingStudents: UserProfile[];
  activeTask?: SupervisorTaskRecord;
  paceAnalysis?: HalqaPaceAnalysis;
}

export const EduSupStumbles: React.FC<EduSupStumblesProps> = ({
  complexId,
  currentUserId,
  mosques,
  committees,
  users,
  tasks,
  schedule,
  phaseInfo,
  nowMs,
  onGoToHalqa,
  onRefresh,
  onShowToast,
}) => {
  const [dispatchRow, setDispatchRow] = useState<HalqaStumbleRow | null>(null);
  const [dispatchTitle, setDispatchTitle] = useState('');
  const [dispatchNote, setDispatchNote] = useState('');
  const [sending, setSending] = useState(false);
  const [localClockNowMs, setLocalClockNowMs] = useState<number>(() => Date.now());
  const commIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());
  const effectiveNowMs = Math.max(nowMs, localClockNowMs);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const students = useMemo(
    () =>
      users.filter(
        (u) => u.role === 'student' && u.tripApproved !== false && !u.returnedAt
      ),
    [users]
  );

  const scanSummary = useMemo(
    () =>
      analyzeQuranDayHalaqatPace({
        schedule,
        teachers,
        students,
        mosques,
        nowMs: effectiveNowMs,
      }),
    [schedule, teachers, students, mosques, effectiveNowMs]
  );

  const activeTasksByHalqa = useMemo(() => {
    const map = new Map<string, SupervisorTaskRecord>();
    for (const t of tasks) {
      if (t.status === 'done') continue;
      if (t.targetHalqaName && !map.has(t.targetHalqaName)) {
        map.set(t.targetHalqaName, t);
      }
    }
    return map;
  }, [tasks]);

  const stumbleRows = useMemo(() => {
    const groups = new Map<string, HalqaStumbleRow>();

    // Group by temporary Sahaba halqa assigned in Quran Day allocation
    for (const stu of students) {
      const hName = stu.temporaryHalqaName?.trim();
      if (!hName) continue;

      let existing = groups.get(hName);
      if (!existing) {
        const tempTeacher = stu.temporaryTeacherId
          ? userById.get(stu.temporaryTeacherId)
          : undefined;
        const mosqueName =
          (tempTeacher?.mosqueId && mosqueById.get(tempTeacher.mosqueId)?.name) ||
          'حلقة مجمعة';
        const isTeacherActive = Boolean(tempTeacher?.activeRecitingStudentId);
        const paceAnalysis = scanSummary.halqaBySahabaName.get(hName);
        existing = {
          key: `sahaba:${hName}`,
          sahabaName: hName,
          name: `حلقة ${hName}`,
          teacherName: tempTeacher?.name || 'غير محدد',
          mosqueName,
          assignedCount: 0,
          testedCount: 0,
          waitingCount: 0,
          totalJuz: 0,
          progressPct: 0,
          idleMinutes: 0,
          isStalled: Boolean(paceAnalysis?.isStumbled),
          isExcelling: Boolean(paceAnalysis?.isExcelling),
          isActivelyWorking: isTeacherActive,
          waitingStudents: [],
          activeTask: activeTasksByHalqa.get(hName) || activeTasksByHalqa.get(`حلقة ${hName}`),
          paceAnalysis,
        };
        groups.set(hName, existing);
      }

      existing.assignedCount += 1;
      existing.totalJuz = Number(
        (
          existing.totalJuz +
          (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0
            ? stu.planPagesCount / 20
            : parseJuzCount(stu.track))
        ).toFixed(1)
      );
      if (
        (stu.hasTested && stu.committeeTransferStatus !== 'returning') ||
        stu.recitationStatus === 'سمّع كاملاً'
      ) {
        existing.testedCount += 1;
      } else if (stu.committeeTransferStatus !== 'returning') {
        existing.waitingCount += 1;
        existing.waitingStudents.push(stu);
      }
    }

    // Add live committee telemetry (start 2-min countdown from moment committee stopped!)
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
      const idleEval = evaluateCommitteeIdleState(
        comm,
        waiting.length > 0,
        effectiveNowMs,
        commIdleTrackerRef.current
      );
      const idleMins = idleEval.isIdleWaiting
        ? Math.floor(idleEval.elapsedIdleMs / 60000)
        : 0;
      const isClosedComm = idleEval.isClosed;
      const progressPct =
        commStudents.length > 0 ? Math.round((tested / commStudents.length) * 100) : 0;

      groups.set(`comm:${comm.id}`, {
        key: `comm:${comm.id}`,
        name: comm.name,
        teacherName: comm.sheikhNames || 'أعضاء اللجنة',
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
        idleMinutes: isClosedComm || idleEval.isActivelyWorking ? 0 : idleMins,
        isStalled:
          phaseInfo.phase === 'live' &&
          !isClosedComm &&
          idleEval.isOverTwoMinutes &&
          waiting.length > 0,
        isActivelyWorking: !isClosedComm && idleEval.isActivelyWorking,
        isClosed: isClosedComm,
        waitingStudents: waiting,
        activeTask: activeTasksByHalqa.get(comm.name),
      });
    }

    const rows = Array.from(groups.values()).map((r) => {
      const pct =
        r.assignedCount > 0 ? Math.round((r.testedCount / r.assignedCount) * 100) : 0;
      const hasWaitingQueue = r.waitingCount > 0;
      const isHalqaRow = r.key.startsWith('sahaba:');

      // If another halqa is running smoothly (< 2 min/page), keep it marked healthy!
      const paceStumbled = Boolean(r.paceAnalysis?.isStumbled);
      const paceExcelling = Boolean(r.paceAnalysis?.isExcelling);

      const stalled = isHalqaRow
        ? paceStumbled ||
          (!paceExcelling &&
            !r.isActivelyWorking &&
            hasWaitingQueue &&
            phaseInfo.phase === 'live' &&
            scanSummary.isFiveMinCheckActive &&
            pct < 25)
        : !r.isClosed && !r.isActivelyWorking && hasWaitingQueue && r.isStalled;

      return {
        ...r,
        progressPct: pct,
        isStalled: stalled,
        activeTask: stalled || !r.isActivelyWorking ? r.activeTask : undefined,
      };
    });

    // Rank: quarter-hour weakest & slow-pace stumbled first, then lowest pages/progress, excelling calm at bottom
    return rows.sort((a, b) => {
      if (a.isStalled !== b.isStalled) return a.isStalled ? -1 : 1;
      if (Boolean(a.paceAnalysis?.isQuarterHourWeakest) !== Boolean(b.paceAnalysis?.isQuarterHourWeakest)) {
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
  }, [
    students,
    committees,
    userById,
    mosqueById,
    activeTasksByHalqa,
    effectiveNowMs,
    phaseInfo.phase,
    scanSummary,
  ]);

  useEffect(() => {
    if (phaseInfo.phase !== 'live') return;
    let minRemainingMs: number | null = null;
    for (const comm of committees) {
      const waitingCount = students.filter(
        (s) =>
          s.quranCommitteeId === comm.id &&
          s.committeeTransferStatus !== 'returning' &&
          !(s.hasTested && s.failedParts && s.failedParts.length > 0) &&
          !s.hasTested &&
          s.id !== comm.currentlyRecitingStudentId &&
          s.committeeTransferStatus !== 'transferring' &&
          (s.committeeTransferStatus === 'arrived' || s.recitationStatus === 'سمّع كاملاً')
      ).length;
      const evalState = evaluateCommitteeIdleState(
        comm,
        waitingCount > 0,
        effectiveNowMs,
        commIdleTrackerRef.current
      );
      if (evalState.isIdleWaiting && !evalState.isOverTwoMinutes) {
        if (minRemainingMs === null || evalState.remainingToAlertMs < minRemainingMs) {
          minRemainingMs = evalState.remainingToAlertMs;
        }
      }
    }
    if (minRemainingMs !== null) {
      const timerId = window.setTimeout(
        () => setLocalClockNowMs(Date.now()),
        Math.max(250, minRemainingMs + 150)
      );
      return () => window.clearTimeout(timerId);
    }
  }, [committees, students, effectiveNowMs, phaseInfo.phase]);

  const openDispatch = (row: HalqaStumbleRow) => {
    const nextWaiting = row.waitingStudents[0];
    setDispatchRow(row);
    setDispatchTitle(
      nextWaiting
        ? `دعم عاجل ومتابعة أداء ${row.name}`
        : `متابعة تعثر سير التسميع في ${row.name}`
    );
    setDispatchNote(
      row.paceAnalysis?.stumbleReason ||
        `نسبة الإنجاز الحالية ${row.progressPct}% (${row.testedCount} من ${row.assignedCount}) مع ${row.waitingCount} طلاب في الانتظار.`
    );
  };

  const handleDispatchTask = async () => {
    if (!dispatchRow || !dispatchTitle.trim()) return;
    setSending(true);
    const nextStudent = dispatchRow.waitingStudents[0];
    const res = await createLiveOperationalTask({
      complexId,
      title: dispatchTitle.trim(),
      description: dispatchNote.trim(),
      taskType: 'idle_sheikh',
      targetHalqaName: dispatchRow.name.replace(/^حلقة\s+/, ''),
      targetStudentId: nextStudent?.id || null,
      createdById: currentUserId,
    });
    setSending(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    onShowToast({
      type: 'success',
      text: 'تم إرسال مهمة الدعم اللحظية للإداريين المتاحين.',
    });
    setDispatchRow(null);
    await onRefresh();
  };

  const stalledTotal = stumbleRows.filter((r) => r.isStalled).length;

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Overview */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              حلقات ذات تعثر أو بطء في الوجه
            </span>
            <strong className="font-display text-display-md text-light-error tabular-nums">
              {stalledTotal}
            </strong>
          </div>
          <span className="w-11 h-11 rounded-md bg-light-error-container text-light-on-error-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">trending_down</span>
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              حلقات تعمل بامتياز (&lt; دقيقتين/وجه)
            </span>
            <strong className="font-display text-display-md text-success tabular-nums">
              {scanSummary.excellingHalaqat.length}
            </strong>
          </div>
          <span className="w-11 h-11 rounded-md bg-success-container text-on-success-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">bolt</span>
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              إجمالي الأوجه المسمّعة باليوم
            </span>
            <strong className="font-display text-display-md text-light-primary tabular-nums">
              {scanSummary.totalComplexPagesRecited}
            </strong>
          </div>
          <span className="w-11 h-11 rounded-md bg-info-container text-on-info-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">auto_stories</span>
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              الفحص التلقائي كل 5 دقائق
            </span>
            <strong className="font-headline text-title-md text-light-on-surface">
              {phaseInfo.phase === 'live'
                ? scanSummary.isQuarterHourActive
                  ? `الربع ساعة مفعّل (د${scanSummary.elapsedMinutes})`
                  : scanSummary.isFiveMinCheckActive
                  ? `فحص د${scanSummary.lastScanAtMinute} • القادم بعد ${scanSummary.nextScanInMinutes} د`
                  : `أول فحص بعد ${scanSummary.nextScanInMinutes} د`
                : phaseInfo.pillText}
            </strong>
          </div>
          <span className="w-11 h-11 rounded-md bg-warning-container text-on-warning-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">radar</span>
          </span>
        </div>
      </section>

      {/* Smart 5-Minute & 15-Minute Rule Strip */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-body-sm">
        <div className="flex items-center gap-2 text-light-on-surface">
          <span className="material-symbols-outlined text-[20px] text-light-primary">
            psychology
          </span>
          <span>
            يفحص النظام الذكي كل <strong>5 دقائق</strong> تقدم الأوجه وسرعة كل حلقة (المعيار:{' '}
            <strong>أقل من دقيقتين للوجه</strong>)، وبعد <strong>15 دقيقة</strong> يقارن الحلقات متساوية العدد لرصد أضعفها وتسهيل نقل طلابها.
          </span>
        </div>
        <button
          type="button"
          onClick={() => void onRefresh()}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant font-label text-label-sm hover:border-light-primary shrink-0"
        >
          <span className="material-symbols-outlined text-[16px]">refresh</span>
          <span>فحص وتحديث الآن</span>
        </button>
      </section>

      {stumbleRows.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[38px] text-light-primary">
            analytics
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد حلقات أو لجان موزعة للمتابعة بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            عند بدء توزيع الطلاب على حلقات الصحابة أو فتح اللجان ستظهر هنا مرصودة آلياً مع عدد الأوجه ومتوسط الدقائق لكل وجه.
          </p>
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          {stumbleRows.map((row) => {
            const pace = row.paceAnalysis;
            const activeMetric = pace?.activeStudentMetric;

            return (
              <div
                key={row.key}
                className={`bg-light-surface-container-lowest/95 border rounded-md p-4 sm:p-5 flex flex-col gap-3 ${
                  row.isStalled
                    ? 'border-light-error/60 ring-1 ring-light-error/15'
                    : row.isExcelling
                    ? 'border-success/45'
                    : 'border-light-outline-variant'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-col gap-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-headline text-title-md text-light-on-surface">
                        {row.name}
                      </h3>
                      {pace?.isQuarterHourWeakest && (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-sm">
                          أضعف حلقة (فحص الربع ساعة)
                        </span>
                      )}
                      {row.isStalled && !pace?.isQuarterHourWeakest && (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-md">
                          تعثر في الأداء (&gt; دقيقتين/وجه)
                        </span>
                      )}
                      {row.isExcelling && !row.isStalled && (
                        <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                          تعمل بامتياز (&lt; دقيقتين/وجه)
                        </span>
                      )}
                      {row.isActivelyWorking && !row.isStalled && !row.isExcelling && (
                        <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-md">
                          تسميع جارٍ الآن
                        </span>
                      )}
                    </div>

                    <span className="text-body-sm text-light-on-surface-variant">
                      المعلم/الشيخ: {row.teacherName} • {row.mosqueName} • الطلاب:{' '}
                      <strong className="font-mono tabular-nums">{row.assignedCount}</strong> • إجمالي
                      الأجزاء:{' '}
                      <strong className="font-mono tabular-nums">{row.totalJuz}</strong>
                    </span>

                    {pace && (
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span className="px-2.5 py-0.5 rounded bg-info-container/70 text-on-info-container font-mono text-label-sm tabular-nums">
                          سمّعت: {pace.totalPagesRecited} وجه
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded font-mono text-label-sm tabular-nums ${
                            pace.halqaAvgMinutesPerPage === null
                              ? 'bg-light-surface-container-low text-light-on-surface-variant'
                              : pace.halqaAvgMinutesPerPage <= 2.0
                              ? 'bg-success-container text-on-success-container'
                              : 'bg-light-error-container text-light-on-error-container'
                          }`}
                        >
                          متوسط الوجه:{' '}
                          {pace.halqaAvgMinutesPerPage !== null
                            ? `${Number(pace.halqaAvgMinutesPerPage.toFixed(1))} د/وجه`
                            : 'بانتظار بدء القراءة'}
                        </span>
                        {pace.activeRecitingStudent && activeMetric && (
                          <span className="px-2.5 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface text-label-sm">
                            يسمّع الآن: <strong>{pace.activeRecitingStudent.name}</strong> (جلسة{' '}
                            <strong className="font-mono tabular-nums">
                              {formatMinutesDuration(activeMetric.activeSessionMinutes)}
                            </strong>
                            )
                          </span>
                        )}
                      </div>
                    )}

                    {pace?.stumbleReason && (
                      <div className="mt-1.5 px-3 py-2 rounded-sm bg-light-error-container/75 text-light-on-error-container text-body-sm font-label">
                        {pace.stumbleReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {row.sahabaName && (
                      <button
                        type="button"
                        onClick={() => onGoToHalqa(row.sahabaName!)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
                          row.isStalled
                            ? 'bg-light-error text-light-on-error hover:opacity-95'
                            : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[18px]">
                          open_in_new
                        </span>
                        <span>الذهاب للحلقة</span>
                      </button>
                    )}

                    {row.activeTask ? (
                      <span className="px-3 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-md">
                        {row.activeTask.status === 'doing'
                          ? `جاري التنفيذ لدى الإداري: ${row.activeTask.title}`
                          : 'بانتظار استلام إداري متاح'}
                      </span>
                    ) : row.waitingCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => openDispatch(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-low text-light-on-surface font-label text-label-md hover:border-light-primary"
                      >
                        <span className="material-symbols-outlined text-[18px]">send</span>
                        <span>توجيه إداري للدعم</span>
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Progress Strip */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-body-sm">
                    <span className="text-light-on-surface-variant">
                      الطلاب: أُرسل للاختبار <strong className="tabular-nums">{row.testedCount}</strong>{' '}
                      من <strong className="tabular-nums">{row.assignedCount}</strong> • متبقٍ{' '}
                      <strong className="text-light-error tabular-nums">{row.waitingCount}</strong>
                      {pace && (
                        <>
                          {' '}
                          • ماشي كويس:{' '}
                          <strong className="text-success tabular-nums">
                            {pace.fastStudentsCount}
                          </strong>{' '}
                          • متعثر:{' '}
                          <strong className="text-light-error tabular-nums">
                            {pace.stumbledStudentsCount}
                          </strong>
                        </>
                      )}
                    </span>
                    <strong className="font-mono tabular-nums text-light-primary">
                      {row.progressPct}%
                    </strong>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-light-surface-container-high overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        row.isStalled
                          ? 'bg-light-error'
                          : row.progressPct < 50 && !row.isExcelling
                          ? 'bg-warning'
                          : 'bg-success'
                      }`}
                      style={{ width: `${row.progressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <ModalShell
        open={Boolean(dispatchRow)}
        onClose={() => setDispatchRow(null)}
        title="توجيه مهمة لحظية للإداريين المتاحين"
        subtitle={dispatchRow?.name}
        footer={
          <>
            <button
              type="button"
              onClick={() => setDispatchRow(null)}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={sending}
              onClick={handleDispatchTask}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              {sending ? 'جارٍ الإرسال...' : 'إرسال المهمة اللحظية'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div>
            <label className="block font-label text-label-md mb-1">عنوان المهمة</label>
            <input
              type="text"
              value={dispatchTitle}
              onChange={(e) => setDispatchTitle(e.target.value)}
              className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
            />
          </div>
          <div>
            <label className="block font-label text-label-md mb-1">التفاصيل الميدانية</label>
            <textarea
              rows={3}
              value={dispatchNote}
              onChange={(e) => setDispatchNote(e.target.value)}
              className="w-full p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
            />
          </div>
        </div>
      </ModalShell>
    </div>
  );
};
