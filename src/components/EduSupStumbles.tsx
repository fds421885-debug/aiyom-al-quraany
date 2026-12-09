import React, { useMemo, useState } from 'react';
import { parseJuzCount } from '../data/sahabaNames';
import { createLiveOperationalTask } from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  SupervisorTaskRecord,
  UserProfile,
} from '../types';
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
  phaseInfo: QuranDayPhaseInfo;
  nowMs: number;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

interface HalqaStumbleRow {
  key: string;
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
  isActivelyWorking?: boolean;
  isClosed?: boolean;
  waitingStudents: UserProfile[];
  activeTask?: SupervisorTaskRecord;
}

export const EduSupStumbles: React.FC<EduSupStumblesProps> = ({
  complexId,
  currentUserId,
  mosques,
  committees,
  users,
  tasks,
  phaseInfo,
  nowMs,
  onRefresh,
  onShowToast,
}) => {
  const [dispatchRow, setDispatchRow] = useState<HalqaStumbleRow | null>(null);
  const [dispatchTitle, setDispatchTitle] = useState('');
  const [dispatchNote, setDispatchNote] = useState('');
  const [sending, setSending] = useState(false);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const students = useMemo(
    () =>
      users.filter(
        (u) => u.role === 'student' && u.tripApproved !== false && !u.returnedAt
      ),
    [users]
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
        existing = {
          key: `sahaba:${hName}`,
          name: `حلقة ${hName}`,
          teacherName: tempTeacher?.name || 'غير محدد',
          mosqueName,
          assignedCount: 0,
          testedCount: 0,
          waitingCount: 0,
          totalJuz: 0,
          progressPct: 0,
          idleMinutes: 0,
          isStalled: false,
          isActivelyWorking: isTeacherActive,
          waitingStudents: [],
          activeTask: activeTasksByHalqa.get(hName) || activeTasksByHalqa.get(`حلقة ${hName}`),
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

    // Add live committee telemetry (clear stall immediately once committee resumes work!)
    for (const comm of committees) {
      const lastActMs = comm.lastActivityAt
        ? new Date(comm.lastActivityAt).getTime()
        : new Date(comm.createdAt).getTime();
      const idleMins = Math.max(0, Math.floor((nowMs - lastActMs) / 60000));
      const isClosedComm = comm.supervisorDecision === 'closed';
      const isCommWorking =
        Boolean(comm.currentlyRecitingStudentId) ||
        comm.status === 'تسميع جارٍ' ||
        idleMins < 2;

      const commStudents = students.filter((s) => s.quranCommitteeId === comm.id);
      const tested = commStudents.filter(
        (s) => s.hasTested && s.committeeTransferStatus !== 'returning'
      ).length;
      const waiting = commStudents.filter(
        (s) =>
          !s.hasTested &&
          s.committeeTransferStatus !== 'returning' &&
          s.id !== comm.currentlyRecitingStudentId &&
          s.committeeTransferStatus !== 'transferring' &&
          (s.committeeTransferStatus === 'arrived' || s.recitationStatus === 'سمّع كاملاً')
      );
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
        idleMinutes: isCommWorking || isClosedComm ? 0 : idleMins,
        isStalled:
          phaseInfo.phase === 'live' &&
          !isClosedComm &&
          !isCommWorking &&
          idleMins >= 2 &&
          waiting.length > 0,
        isActivelyWorking: !isClosedComm && isCommWorking,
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
      const stalled =
        !r.isClosed &&
        !r.isActivelyWorking &&
        hasWaitingQueue &&
        (r.isStalled || (isHalqaRow && phaseInfo.phase === 'live' && pct < 35));
      return {
        ...r,
        progressPct: pct,
        isStalled: stalled,
        activeTask: stalled || !r.isActivelyWorking ? r.activeTask : undefined,
      };
    });

    // Rank stalled/lowest progress first
    return rows.sort((a, b) => {
      if (a.isStalled !== b.isStalled) return a.isStalled ? -1 : 1;
      if (a.progressPct !== b.progressPct) return a.progressPct - b.progressPct;
      if (b.idleMinutes !== a.idleMinutes) return b.idleMinutes - a.idleMinutes;
      return b.waitingCount - a.waitingCount;
    });
  }, [students, committees, userById, mosqueById, activeTasksByHalqa, nowMs, phaseInfo.phase]);

  const openDispatch = (row: HalqaStumbleRow) => {
    const nextWaiting = row.waitingStudents[0];
    setDispatchRow(row);
    setDispatchTitle(
      nextWaiting
        ? `دعم عاجل وإحضار الطالب ${nextWaiting.name} إلى ${row.name}`
        : `متابعة تعثر سير التسميع في ${row.name}`
    );
    setDispatchNote(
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
    <div className="flex flex-col gap-6">
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              إجمالي الحلقات / اللجان المرصودة
            </span>
            <strong className="font-display text-display-md text-light-primary tabular-nums">
              {stumbleRows.length}
            </strong>
          </div>
          <span className="w-11 h-11 rounded-md bg-info-container text-on-info-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">groups</span>
          </span>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex items-center justify-between">
          <div>
            <span className="text-body-sm text-light-on-surface-variant block">
              حلقات ذات تعثر أو بطء إنجاز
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
              حالة اليوم القرآني
            </span>
            <strong className="font-headline text-title-md text-light-on-surface">
              {phaseInfo.pillText}
            </strong>
          </div>
          <span className="w-11 h-11 rounded-md bg-warning-container text-on-warning-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px]">schedule</span>
          </span>
        </div>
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
            عند بدء توزيع الطلاب على حلقات الصحابة أو فتح اللجان ستظهر هنا مرتبة من الأقل إنجازاً إلى الأعلى لتسهيل التدخل السريع.
          </p>
        </section>
      ) : (
        <section className="flex flex-col gap-3">
          {stumbleRows.map((row) => (
            <div
              key={row.key}
              className={`bg-light-surface-container-lowest/95 border rounded-md p-4 sm:p-5 flex flex-col gap-3 ${
                row.isStalled ? 'border-light-error/45' : 'border-light-outline-variant'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-headline text-title-md text-light-on-surface">
                      {row.name}
                    </h3>
                    {row.isActivelyWorking && !row.isStalled && (
                      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                        تعمل الآن
                      </span>
                    )}
                    {row.isStalled && (
                      <span className="px-2.5 py-0.5 rounded-full bg-light-error-container text-light-on-error-container font-label text-label-md">
                        تعثّر / أولوية دعم
                      </span>
                    )}
                    {!row.isActivelyWorking && row.idleMinutes >= 2 && row.waitingCount > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-mono text-label-md tabular-nums">
                        توقف {row.idleMinutes} د
                      </span>
                    )}
                  </div>
                  <span className="text-body-sm text-light-on-surface-variant">
                    المعلم/الشيخ: {row.teacherName} • {row.mosqueName} • إجمالي الأجزاء:{' '}
                    <span className="font-mono tabular-nums">{row.totalJuz}</span>
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {row.activeTask ? (
                    <span className="px-3 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-md">
                      {row.activeTask.status === 'doing'
                        ? `جاري التنفيذ لدى الإداري: ${row.activeTask.title}`
                        : 'بانتظار استلام إداري متاح'}
                    </span>
                  ) : row.waitingCount === 0 ? (
                    <span className="px-3 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant font-label text-label-sm">
                      لا يوجد طلاب في الانتظار
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openDispatch(row)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
                    >
                      <span className="material-symbols-outlined text-[18px]">send</span>
                      <span>توجيه إداري للدعم</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-body-sm">
                  <span className="text-light-on-surface-variant">
                    نسبة الإنجاز: سمّع <strong className="tabular-nums">{row.testedCount}</strong>{' '}
                    من <strong className="tabular-nums">{row.assignedCount}</strong> • في الانتظار{' '}
                    <strong className="text-light-error tabular-nums">{row.waitingCount}</strong>
                  </span>
                  <strong className="font-mono tabular-nums text-light-primary">
                    {row.progressPct}%
                  </strong>
                </div>
                <div className="h-2.5 w-full rounded-full bg-light-surface-container-high overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      row.progressPct < 35
                        ? 'bg-light-error'
                        : row.progressPct < 70
                        ? 'bg-warning'
                        : 'bg-success'
                    }`}
                    style={{ width: `${row.progressPct}%` }}
                  />
                </div>
              </div>

              {row.waitingStudents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-body-sm">
                  <span className="text-light-on-surface-variant ml-1">في الانتظار:</span>
                  {row.waitingStudents.slice(0, 6).map((stu) => (
                    <span
                      key={stu.id}
                      className="px-2 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant text-light-on-surface"
                    >
                      {stu.name}
                    </span>
                  ))}
                  {row.waitingStudents.length > 6 && (
                    <span className="text-light-on-surface-variant">
                      +{row.waitingStudents.length - 6} آخرين
                    </span>
                  )}
                </div>
              )}
            </div>
          ))}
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
