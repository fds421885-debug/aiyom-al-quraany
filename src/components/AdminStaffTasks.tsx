import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  claimSupervisorTaskAtomically,
  updateSupervisorTask,
} from '../services/platformService';
import { SupervisorTaskRecord, TaskType, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';

interface AdminStaffTasksProps {
  currentUser: UserProfile;
  tasks: SupervisorTaskRecord[];
  users: UserProfile[];
  dayEnded?: boolean;
  onTaskUpsert?: (task: SupervisorTaskRecord) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const TASK_TYPE_LABEL: Record<TaskType, { label: string; badgeClass: string }> = {
  idle_sheikh: {
    label: 'تنبيه شيخ متوقف (> دقيقتين)',
    badgeClass: 'bg-light-error-container text-light-on-error-container',
  },
  teacher_request: {
    label: 'نداء مساعدة من معلم',
    badgeClass: 'bg-warning-container text-on-warning-container',
  },
  committee_transfer: {
    label: 'نقل طالب',
    badgeClass: 'bg-info-container text-on-info-container',
  },
  late_student: {
    label: 'توجيه طالب متأخر',
    badgeClass: 'bg-info-container text-on-info-container',
  },
  early_return_replace: {
    label: 'إحضار بديل بعد انصراف مبكر',
    badgeClass: 'bg-warning-container text-on-warning-container',
  },
  general: {
    label: 'مهمة ميدانية',
    badgeClass: 'bg-light-surface-container-high text-light-on-surface-variant',
  },
};

export const AdminStaffTasks: React.FC<AdminStaffTasksProps> = ({
  currentUser,
  tasks,
  users,
  dayEnded = false,
  onTaskUpsert,
  onRefresh,
  onShowToast,
}) => {
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [raceLostAlert, setRaceLostAlert] = useState<{
    title: string;
    takenByName?: string;
  } | null>(null);
  const claimingLockRef = useRef<Set<string>>(new Set());

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  const myDoingTask = useMemo(
    () =>
      tasks.find((t) => t.assignedToId === currentUser.id && t.status === 'doing') ||
      null,
    [tasks, currentUser.id]
  );

  const claimablePendingTasks = useMemo(
    () =>
      dayEnded
        ? []
        : tasks
            .filter(
              (t) =>
                t.status === 'pending' &&
                (!t.assignedToId || t.assignedToId === currentUser.id)
            )
            .sort(
              (a, b) =>
                new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            ),
    [tasks, currentUser.id, dayEnded]
  );

  const othersTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            t.assignedToId &&
            t.assignedToId !== currentUser.id &&
            (dayEnded ? t.status === 'doing' : t.status === 'doing' || t.status === 'pending')
        )
        .sort(
          (a, b) =>
            new Date(b.claimedAt || b.createdAt).getTime() -
            new Date(a.claimedAt || a.createdAt).getTime()
        ),
    [tasks, currentUser.id, dayEnded]
  );

  const handleClaim = async (task: SupervisorTaskRecord) => {
    if (dayEnded) return;
    if (claimingLockRef.current.has(task.id) || busyTaskId) return;
    claimingLockRef.current.add(task.id);
    setBusyTaskId(task.id);
    setRaceLostAlert(null);

    try {
      const res = await claimSupervisorTaskAtomically(task.id, currentUser.id);

      if (res.conflict) {
        if (res.latestTask && onTaskUpsert) {
          onTaskUpsert(res.latestTask);
        } else {
          await onRefresh();
        }
        const conflictMsg =
          res.error ||
          (res.takenByName
            ? `سبقك الإداري «${res.takenByName}» وأخذ هذه المهمة قبلك.`
            : 'سبقك إداري آخر وأخذ هذه المهمة قبلك.');
        setRaceLostAlert({
          title: task.title,
          takenByName: res.takenByName,
        });
        onShowToast({
          type: 'error',
          text: conflictMsg,
        });
        return;
      }

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      if (res.data && onTaskUpsert) {
        onTaskUpsert(res.data);
      }
      onShowToast({
        type: 'success',
        text: `تم استلام المهمة بنجاح: ${task.title}`,
      });
      await onRefresh();
    } finally {
      claimingLockRef.current.delete(task.id);
      setBusyTaskId(null);
    }
  };

  const handleCompleteDoing = async (task: SupervisorTaskRecord) => {
    setBusyTaskId(task.id);
    const res = await updateSupervisorTask(task.id, { status: 'done' });
    setBusyTaskId(null);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    if (res.data && onTaskUpsert) {
      onTaskUpsert(res.data);
    }
    onShowToast({
      type: 'success',
      text: 'تم إنجاز المهمة وإغلاقها بنجاح.',
    });
    await onRefresh();
  };

  return (
    <div className="flex flex-col gap-6">
      <AnimatePresence>
        {raceLostAlert && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            className="bg-light-error-container text-light-on-error-container border border-light-error/35 rounded-md p-4 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[22px] shrink-0">
                gavel
              </span>
              <div className="min-w-0">
                <strong className="font-headline text-title-sm block">
                  {raceLostAlert.takenByName
                    ? `أخذها الإداري «${raceLostAlert.takenByName}» قبلك`
                    : 'أخذها إداري آخر قبلك'}
                </strong>
                <span className="text-body-sm block truncate">
                  المهمة «{raceLostAlert.title}» ذهبت للأسرع، وممنوع استلام نفس المهمة لاثنين.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRaceLostAlert(null)}
              className="p-1 rounded-sm hover:bg-black/10 shrink-0"
              aria-label="إغلاق التنبيه"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {myDoingTask && (
        <section className="bg-warning-container text-on-warning-container border border-warning/40 rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-warning animate-pulse" />
              <span>مهمتك الجارية حالياً</span>
            </span>
            <h2 className="font-headline text-headline-sm">{myDoingTask.title}</h2>
            {myDoingTask.description && (
              <p className="text-body-md">{myDoingTask.description}</p>
            )}
            {myDoingTask.targetHalqaName && (
              <span className="self-start mt-1 px-2.5 py-0.5 rounded bg-light-surface-container-lowest/90 text-light-primary font-label text-[12px]">
                الوجهة:{' '}
                {myDoingTask.targetHalqaName.startsWith('لجنة ') ||
                myDoingTask.targetHalqaName.startsWith('حلقة ')
                  ? myDoingTask.targetHalqaName
                  : `حلقة ${myDoingTask.targetHalqaName}`}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={busyTaskId === myDoingTask.id}
            onClick={() => handleCompleteDoing(myDoingTask)}
            className="px-5 py-2.5 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md shrink-0 cursor-pointer disabled:opacity-60"
          >
            {busyTaskId === myDoingTask.id ? 'جارٍ الإغلاق...' : 'تم — إنهاء المهمة'}
          </button>
        </section>
      )}

      {/* Pending Claimable Tasks (Vanish Immediately Once Any Admin Claims) */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            المهام اللحظية المتاحة للاستلام ({claimablePendingTasks.length})
          </h2>
          <span className="text-body-sm text-light-on-surface-variant">
            الأولوية للأسرع — فور استلام أي إداري للمهمة تختفي من هنا وتُقفل باسمه فوراً
          </span>
        </div>

        {dayEnded ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[36px] text-light-primary">
              lock_clock
            </span>
            <h3 className="font-headline text-title-md text-light-on-surface">
              {myDoingTask || othersTasks.length > 0
                ? 'انتهى اليوم القرآني — تم إغلاق وحذف باقي المهام غير المستلمة'
                : 'انتهى اليوم القرآني — أُغلقت وحُذفت جميع المهام المتبقية'}
            </h3>
            <p className="text-body-md text-light-on-surface-variant max-w-lg">
              {myDoingTask || othersTasks.length > 0
                ? 'يجب على كل إداري لديه مهمة قيد التنفيذ الآن إتمام مهمته الجارية، بينما أُغلقت وحُذفت كافة المهام المتبقية ولن تُقبل أي مهام جديدة حتى بدء يوم قرآني جديد.'
                : 'لا توجد مهام متبقية مفتوحة الآن؛ وعند بدء يوم قرآني جديد سيبدأ كل شيء من الصفر.'}
            </p>
          </div>
        ) : claimablePendingTasks.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[36px] text-success">
              check_circle
            </span>
            <h3 className="font-headline text-title-md text-light-on-surface">
              لا توجد مهام متاحة للاستلام حالياً
            </h3>
            <p className="text-body-md text-light-on-surface-variant">
              ستظهر هنا تلقائياً ولحظياً أوامر نقل الطلاب وتنبيهات المشايخ ونداءات المعلمين.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <AnimatePresence initial={false}>
              {claimablePendingTasks.map((task) => {
                const badge =
                  TASK_TYPE_LABEL[task.taskType || 'general'] || TASK_TYPE_LABEL.general;
                const targetStu = task.targetStudentId
                  ? userById.get(task.targetStudentId)
                  : undefined;
                const isDirectToMe = task.assignedToId === currentUser.id;
                const isBusy = busyTaskId !== null;

                return (
                  <motion.div
                    layout
                    key={task.id}
                    initial={{ opacity: 0, scale: 0.96, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.9, y: -8 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className={`bg-light-surface-container-lowest/95 border rounded-md p-4 sm:p-5 flex flex-col justify-between gap-4 ${
                      isDirectToMe
                        ? 'border-light-primary/60 ring-1 ring-light-primary/20'
                        : 'border-light-outline-variant'
                    }`}
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label text-[12px] ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                          {isDirectToMe && (
                            <span className="px-2.5 py-0.5 rounded-full font-label text-[12px] bg-light-primary/15 text-light-primary">
                              مُسنَدة لك
                            </span>
                          )}
                        </div>
                        <span className="text-body-sm font-mono tabular-nums text-light-on-surface-variant">
                          {new Date(task.createdAt).toLocaleTimeString('ar-SA', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <h3 className="font-headline text-title-md text-light-on-surface">
                        {task.title}
                      </h3>
                      {task.description && (
                        <p className="text-body-md text-light-on-surface-variant">
                          {task.description}
                        </p>
                      )}

                      {(task.targetHalqaName || targetStu) && (
                        <div className="flex flex-wrap gap-2 text-body-sm pt-1">
                          {task.targetHalqaName && (
                            <span className="px-2 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant font-label text-light-primary">
                              الوجهة:{' '}
                              {task.targetHalqaName.startsWith('لجنة ') ||
                              task.targetHalqaName.startsWith('حلقة ')
                                ? task.targetHalqaName
                                : `حلقة ${task.targetHalqaName}`}
                            </span>
                          )}
                          {targetStu && (
                            <span className="px-2 py-0.5 rounded bg-light-surface-container-low border border-light-outline-variant">
                              الطالب: {targetStu.name}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={Boolean(myDoingTask) || isBusy}
                      onClick={() => handleClaim(task)}
                      className="w-full py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                    >
                      {busyTaskId === task.id
                        ? 'جارٍ حجز المهمة...'
                        : myDoingTask
                          ? 'أنهِ مهمتك الحالية أولاً'
                          : 'استلام المهمة'}
                    </button>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </section>

      {/* Tasks Taken / In Progress by Other Admins — Immediately Visible */}
      <AnimatePresence>
        {othersTasks.length > 0 && (
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-headline text-title-md text-light-on-surface flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] text-light-primary">
                  lock
                </span>
                <span>مهام تم أخذها بواسطة زملائك ({othersTasks.length})</span>
              </h3>
              <span className="text-body-sm text-light-on-surface-variant">
                تظهر هنا فقط للمتابعة — ممنوع أخذها من إداري آخر
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AnimatePresence initial={false}>
                {othersTasks.map((t) => {
                  const assignee = t.assignedToId ? userById.get(t.assignedToId) : undefined;
                  const badge =
                    TASK_TYPE_LABEL[t.taskType || 'general'] || TASK_TYPE_LABEL.general;
                  const isDoing = t.status === 'doing';

                  return (
                    <motion.div
                      layout
                      key={t.id}
                      initial={{ opacity: 0, scale: 0.96 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.94 }}
                      transition={{ duration: 0.18 }}
                      className="bg-light-surface-container-low/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label text-[12px] ${badge.badgeClass}`}
                          >
                            {badge.label}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label text-[12px] flex items-center gap-1.5 ${
                              isDoing
                                ? 'bg-info-container text-on-info-container'
                                : 'bg-light-surface-container-high text-light-on-surface-variant'
                            }`}
                          >
                            {isDoing && (
                              <span className="w-2 h-2 rounded-full bg-current animate-pulse" />
                            )}
                            <span>{isDoing ? 'أخذها إداري وجاري التنفيذ' : 'مُسنَدة لزميل'}</span>
                          </span>
                        </div>

                        <h4 className="font-headline text-title-md text-light-on-surface">
                          {t.title}
                        </h4>
                        {t.description && (
                          <p className="text-body-sm text-light-on-surface-variant">
                            {t.description}
                          </p>
                        )}
                        {t.targetHalqaName && (
                          <span className="self-start px-2 py-0.5 rounded bg-light-surface-container-lowest border border-light-outline-variant text-[12px] font-label text-light-primary">
                            الوجهة:{' '}
                            {t.targetHalqaName.startsWith('لجنة ') ||
                            t.targetHalqaName.startsWith('حلقة ')
                              ? t.targetHalqaName
                              : `حلقة ${t.targetHalqaName}`}
                          </span>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-1 text-body-sm text-light-on-surface">
                          <div className="flex items-center gap-2">
                            <span className="material-symbols-outlined text-[18px] text-light-primary">
                              person_check
                            </span>
                            <span>
                              {isDoing ? 'أخذها:' : 'مُسنَدة إلى:'}{' '}
                              <strong className="font-label text-light-primary">
                                {assignee?.name || 'إداري بالمجمع'}
                              </strong>
                            </span>
                          </div>
                          {t.claimedAt && (
                            <span className="text-[11px] font-mono tabular-nums text-light-on-surface-variant">
                              {new Date(t.claimedAt).toLocaleTimeString('ar-SA', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled
                        aria-disabled="true"
                        className="w-full py-2.5 min-h-[44px] rounded-sm bg-light-surface-container-high text-light-on-surface-variant border border-light-outline-variant font-label text-label-md cursor-not-allowed flex items-center justify-center gap-1.5"
                      >
                        <span className="material-symbols-outlined text-[18px]">lock</span>
                        <span>تم أخذ المهمة — غير متاحة</span>
                      </button>
                    </motion.div>
                  );
                })}
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
};
