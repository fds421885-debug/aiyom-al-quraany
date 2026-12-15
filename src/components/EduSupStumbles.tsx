import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  HalqaStumbleRow,
  evaluateComplexStumbles,
} from '../utils/committeeIdleTracker';
import { formatMinutesDuration } from '../utils/quranDayPaceAnalyzer';
import { ToastMessage } from './AdminLayout';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { ModalShell } from './ModalShell';
import { TeacherContactModal, TeacherContactTarget } from './TeacherContactModal';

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
  const [contactTarget, setContactTarget] = useState<TeacherContactTarget | null>(null);
  const [localClockNowMs, setLocalClockNowMs] = useState<number>(() => Date.now());
  const commIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());
  const halqaIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());
  const effectiveNowMs = Math.max(nowMs, localClockNowMs);

  const isDistributionConfirmed = Boolean(schedule?.distributionConfirmed);
  const scheduleEpochKey = `${schedule?.id || 'none'}:${schedule?.startsAt || 'none'}`;

  useEffect(() => {
    commIdleTrackerRef.current.clear();
    halqaIdleTrackerRef.current.clear();
  }, [scheduleEpochKey, isDistributionConfirmed]);

  const stumblesEval = useMemo(
    () =>
      evaluateComplexStumbles({
        mosques,
        committees,
        users,
        tasks,
        schedule,
        isLivePhase: phaseInfo.phase === 'live',
        distributionConfirmed: isDistributionConfirmed,
        nowMs: effectiveNowMs,
        commIdleTracker: commIdleTrackerRef.current,
        halqaIdleTracker: halqaIdleTrackerRef.current,
      }),
    [mosques, committees, users, tasks, schedule, phaseInfo.phase, isDistributionConfirmed, effectiveNowMs]
  );

  const { rows: stumbleRows, stalledRows, scanSummary, minRemainingMs } = stumblesEval;

  useEffect(() => {
    if (phaseInfo.phase !== 'live' || !isDistributionConfirmed || minRemainingMs === null) return;
    const timerId = window.setTimeout(
      () => setLocalClockNowMs(Date.now()),
      Math.max(250, minRemainingMs + 150)
    );
    return () => window.clearTimeout(timerId);
  }, [phaseInfo.phase, isDistributionConfirmed, minRemainingMs]);

  const openDispatch = (row: HalqaStumbleRow) => {
    const nextWaiting = row.waitingStudents[0];
    setDispatchRow(row);
    setDispatchTitle(
      row.isIdleOverTwoMinutes
        ? `متابعة توقف ${row.name} لأكثر من دقيقتين`
        : nextWaiting
        ? `دعم عاجل ومتابعة أداء ${row.name}`
        : `متابعة تعثر سير التسميع في ${row.name}`
    );
    setDispatchNote(
      row.alertReason ||
        `نسبة الإنجاز الحالية ${row.progressPct}% (${row.testedCount} من ${row.assignedCount}) مع ${row.waitingCount} طلاب في الانتظار.`
    );
  };

  const openContactForRow = (row: HalqaStumbleRow) => {
    setContactTarget({
      halqaLabel: row.name,
      teacherName: row.teacherName,
      phone: row.teacherPhone,
      mosqueName: row.mosqueName,
    });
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

  const stalledTotal = stalledRows.length;

  return (
    <div className="flex flex-col gap-5">
      {/* Top Notifications Panel for Stumbles & >2-Minute Stops */}
      <section
        aria-label="إشعارات التعثرات وتوقف الحلقات واللجان"
        className={`rounded-md border p-4 flex flex-col gap-3 ${
          stalledTotal > 0
            ? 'bg-light-error-container/55 border-light-error/45'
            : 'bg-light-surface-container-lowest/95 border-light-outline-variant'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${
                stalledTotal > 0
                  ? 'bg-light-error text-light-on-error'
                  : 'bg-success-container text-on-success-container'
              }`}
            >
              <span
                className={`material-symbols-outlined text-[21px] ${
                  stalledTotal > 0 ? 'animate-pulse' : ''
                }`}
              >
                {stalledTotal > 0 ? 'notifications_active' : 'notifications'}
              </span>
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-headline text-title-md text-light-on-surface">
                  إشعارات التعثرات وتوقف الحلقات واللجان
                </h2>
                <span
                  className={`px-2.5 py-0.5 rounded-full font-mono text-label-md font-bold tabular-nums ${
                    stalledTotal > 0
                      ? 'bg-light-error text-light-on-error'
                      : 'bg-success-container text-on-success-container'
                  }`}
                >
                  {stalledTotal}
                </span>
              </div>
              <span className="text-body-sm text-light-on-surface-variant block">
                {phaseInfo.phase === 'live' && !isDistributionConfirmed
                  ? 'رصد التعثرات وتوقف الحلقات متوقف مؤقتاً — بانتظار اعتماد التوزيع من قسم التوزيع.'
                  : stalledTotal > 0
                  ? 'يصدر الإشعار بعد مرور دقيقتين متواصلتين من التوقف مع وجود طلاب في الانتظار أو عند بطء متوسط الوجه.'
                  : 'لا توجد إشعارات تعثر أو توقف تتجاوز دقيقتين حالياً — جميع الحلقات واللجان منتظمة.'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void onRefresh()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm hover:border-light-primary shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">refresh</span>
            <span>تحديث الإشعارات</span>
          </button>
        </div>

        {stalledTotal > 0 && (
          <div className="flex flex-col gap-2">
            {stalledRows.map((row) => (
              <div
                key={`notif-${row.key}`}
                className="rounded-sm bg-light-surface-container-lowest/95 border border-light-error/30 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="font-headline text-title-sm text-light-error">
                      {row.name}
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">
                      • {row.teacherName} • في الانتظار:{' '}
                      <strong className="font-mono tabular-nums">{row.waitingCount}</strong>
                    </span>
                  </div>
                  {row.alertReason && (
                    <span className="text-body-sm text-light-on-surface block mt-0.5">
                      {row.alertReason}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openContactForRow(row)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-sm border border-success/40 bg-success-container/70 text-on-success-container font-label text-label-sm hover:bg-success-container"
                  >
                    <span className="material-symbols-outlined text-[16px]">call</span>
                    <span>تواصل مع المعلم</span>
                  </button>
                  {row.sahabaName && (
                    <button
                      type="button"
                      onClick={() => onGoToHalqa(row.sahabaName!)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-sm bg-light-error text-light-on-error font-label text-label-sm hover:opacity-95"
                    >
                      <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                      <span>الذهاب للحلقة</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* KPI Overview */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              حلقات/لجان متعثرة أو متوقفة (&gt; دقيقتين)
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
                ? !isDistributionConfirmed
                  ? 'بانتظار اعتماد التوزيع'
                  : scanSummary.isQuarterHourActive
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
            يُحتسب التوقف بعد <strong>دقيقتين متواصلتين</strong> من توقف الحلقة أو اللجنة مع وجود طلاب في الانتظار، ويفحص النظام كل <strong>5 دقائق</strong> سرعة الأوجه (المعيار: <strong>أقل من دقيقتين للوجه</strong>).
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
                      {row.isIdleOverTwoMinutes && (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-sm">
                          توقف لأكثر من دقيقتين ({Math.max(2, row.idleMinutes)} د)
                        </span>
                      )}
                      {pace?.isQuarterHourWeakest && (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-sm">
                          أضعف حلقة (فحص الربع ساعة)
                        </span>
                      )}
                      {row.isStalled && !row.isIdleOverTwoMinutes && !pace?.isQuarterHourWeakest && (
                        <span className="px-2.5 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-md">
                          تعثر في الأداء (&gt; دقيقتين/وجه)
                        </span>
                      )}
                      {!row.isStalled && row.idleRemainingSeconds !== null && (
                        <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                          متوقفة مؤقتاً (تُحسب دقيقتان من التوقف)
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

                    {row.alertReason && (
                      <div className="mt-1.5 px-3 py-2 rounded-sm bg-light-error-container/75 text-light-on-error-container text-body-sm font-label">
                        {row.alertReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(row.kind === 'halqa' || row.teacherPhone) && (
                      <button
                        type="button"
                        onClick={() => openContactForRow(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-sm border border-success/40 bg-success-container/65 text-on-success-container font-label text-label-md hover:bg-success-container transition-colors"
                      >
                        <span className="material-symbols-outlined text-[18px]">call</span>
                        <span>تواصل مع المعلم</span>
                      </button>
                    )}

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

      <TeacherContactModal target={contactTarget} onClose={() => setContactTarget(null)} />
    </div>
  );
};
