import React, { useMemo, useState } from 'react';
import {
  STUDENT_TRANSFER_TIMEOUT_MS,
  buildWhatsAppLink,
  createSupervisorTask,
  deleteSupervisorTask,
  getAdminPriorTaskFailure,
  isStudentTransferTask,
  isUserOnlineAt,
  updateSupervisorTask,
} from '../services/platformService';
import { MosqueRecord, SupervisorTaskRecord, TaskFailureRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { AppSelect } from './AppSelect';

interface AdminSupTasksProps {
  complexId: string;
  currentUserId: string;
  mosques: MosqueRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  taskFailures?: TaskFailureRecord[];
  dayEnded?: boolean;
  nowMs?: number;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

function formatMmSs(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AdminSupTasks: React.FC<AdminSupTasksProps> = ({
  complexId,
  currentUserId,
  mosques,
  users,
  tasks,
  taskFailures = [],
  dayEnded = false,
  nowMs = Date.now(),
  onRefresh,
  onShowToast,
}) => {
  const [title, setTitle] = useState('');
  const [assignedToId, setAssignedToId] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [claimTargets, setClaimTargets] = useState<Record<string, string>>({});
  const [taskToDelete, setTaskToDelete] = useState<SupervisorTaskRecord | null>(null);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const adminStaffList = useMemo(
    () => users.filter((u) => u.role === 'admin_staff'),
    [users]
  );

  const activeAndPendingTasks = useMemo(
    () =>
      tasks.filter((t) =>
        dayEnded ? t.status === 'doing' : t.status === 'pending' || t.status === 'doing'
      ),
    [tasks, dayEnded]
  );
  const completedTasks = useMemo(
    () => tasks.filter((t) => t.status === 'done'),
    [tasks]
  );

  const handleAssignTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (dayEnded) {
      onShowToast({ type: 'error', text: 'انتهى اليوم القرآني — تم إغلاق إسناد المهام الجديدة.' });
      return;
    }
    if (!title.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة عنوان المهمة.' });
      return;
    }
    setSubmitting(true);
    const res = await createSupervisorTask({
      complexId,
      title,
      description,
      assignedToId: assignedToId || null,
      createdById: currentUserId,
      status: 'pending',
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setTitle('');
    setDescription('');
    setAssignedToId('');
    onShowToast({ type: 'success', text: 'تم إسناد المهمة وحفظها بنجاح.' });
    await onRefresh();
  };

  const handleClaimTask = async (task: SupervisorTaskRecord) => {
    const selectedTarget =
      claimTargets[task.id] || task.assignedToId || currentUserId;
    const priorFailure = getAdminPriorTaskFailure(task, selectedTarget, taskFailures);
    if (priorFailure) {
      onShowToast({
        type: 'error',
        text: `ممنوع إسناد هذه المهمة للإداري «${priorFailure.adminName}» لأنه فشل فيها سابقاً — السبب: ${priorFailure.reason}`,
      });
      return;
    }
    const res = await updateSupervisorTask(task.id, {
      status: 'doing',
      assignedToId: selectedTarget,
    });
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({ type: 'success', text: `تم استلام المهمة «${task.title}» وبدء التنفيذ.` });
    await onRefresh();
  };

  const handleCompleteTask = async (task: SupervisorTaskRecord) => {
    const res = await updateSupervisorTask(task.id, { status: 'done' });
    if (res.failedTimeout) {
      onShowToast({
        type: 'error',
        text: res.error || 'فشلت المهمة لتجاوز 4 دقائق وأُعيدت للإداريين.',
      });
      await onRefresh();
      return;
    }
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({ type: 'success', text: `تم إتمام المهمة «${task.title}» ونقلها للمهام التامة.` });
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (!taskToDelete) return;
    const res = await deleteSupervisorTask(taskToDelete.id);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setTaskToDelete(null);
    onShowToast({ type: 'success', text: 'تم حذف المهمة.' });
    await onRefresh();
  };

  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard?.writeText(phone);
      onShowToast({ type: 'success', text: `تم نسخ الرقم: ${phone}` });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر نسخ الرقم.' });
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
      {/* Main Column: Create Task + Active Tasks + Completed Tasks */}
      <div className="lg:col-span-2 flex flex-col gap-6">
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-light-primary">
              {dayEnded ? 'lock_clock' : 'assignment_add'}
            </span>
            <h2 className="font-title text-title-md text-light-on-surface">
              {dayEnded ? 'تم إغلاق المهام بنهاية اليوم القرآني' : 'إسناد مهمة جديدة للإداريين'}
            </h2>
          </div>

          {dayEnded ? (
            <div className="p-4 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-body-md text-light-on-surface-variant">
              انتهى اليوم القرآني — تم إغلاق وحذف المهام غير المستلمة. المهام الجارية الحالية فقط تبقى مفتوحة حتى يُنهيها الإداريون، وستبدأ القائمة من الصفر عند بدء يوم قرآني جديد.
            </div>
          ) : (

          <form onSubmit={handleAssignTask} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">عنوان المهمة *</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: تجهيز استقبال الباص الثاني عند البوابة"
                className="h-10 px-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
              />
            </label>

            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">الإداري المعني</span>
              <AppSelect
                value={assignedToId}
                onChange={setAssignedToId}
                placeholder="مهمة عامة (متاحة لأي إداري)"
                options={[
                  { value: '', label: 'مهمة عامة (متاحة لأي إداري)' },
                  ...adminStaffList.map((admin) => {
                    const mName = admin.mosqueId ? mosqueById.get(admin.mosqueId) : '';
                    return {
                      value: admin.id,
                      label: admin.name,
                      subLabel: mName || undefined,
                    };
                  }),
                ]}
              />
            </div>

            <label className="sm:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-md text-light-on-surface">تفاصيل المهمة</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="اكتب التعليمات أو الموقع بدقة..."
                className="p-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
              />
            </label>

            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]">send</span>
                <span>{submitting ? 'جارٍ الإسناد...' : 'أسند'}</span>
              </button>
            </div>
          </form>
          )}
        </section>

        {/* Active & Pending Tasks */}
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-title text-title-md text-light-on-surface">
              المهام الجارية وبانتظار الاستلام ({activeAndPendingTasks.length})
            </h2>
          </div>

          {activeAndPendingTasks.length === 0 ? (
            <p className="text-body-md text-light-on-surface-variant py-4 text-center">
              لا توجد مهام معلقة أو قيد التنفيذ حاليًا.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {activeAndPendingTasks.map((task) => {
                const assignee = task.assignedToId ? userById.get(task.assignedToId) : null;
                const priorFailuresForTask = taskFailures.filter((f) => f.taskId === task.id);
                const doingElapsedMs =
                  task.status === 'doing' && task.claimedAt && isStudentTransferTask(task)
                    ? Math.max(0, nowMs - new Date(task.claimedAt).getTime())
                    : null;

                return (
                  <div
                    key={task.id}
                    className="p-4 rounded-sm border border-light-outline-variant bg-light-surface-container-low/60 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-title text-title-sm text-light-on-surface">{task.title}</h3>
                        <span className="text-body-sm text-light-primary font-label">
                          {assignee ? `المسند إليه: ${assignee.name}` : 'مهمة عامة (أي إداري)'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {doingElapsedMs !== null && (
                          <span
                            className={`px-2 py-0.5 rounded-full font-mono text-[11px] tabular-nums ${
                              doingElapsedMs >= STUDENT_TRANSFER_TIMEOUT_MS - 60_000
                                ? 'bg-light-error text-light-on-error'
                                : 'bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant'
                            }`}
                          >
                            مضى {formatMmSs(doingElapsedMs)} / 04:00
                          </span>
                        )}
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-label-sm font-label ${
                            task.status === 'doing'
                              ? 'bg-info-container text-on-info-container'
                              : 'bg-warning-container text-on-warning-container'
                          }`}
                        >
                          {task.status === 'doing' ? 'قيد التنفيذ' : 'بانتظار الاستلام'}
                        </span>
                      </div>
                    </div>

                    {task.description && (
                      <p className="text-body-sm text-light-on-surface-variant">{task.description}</p>
                    )}

                    {priorFailuresForTask.length > 0 && (
                      <div className="px-3 py-2 rounded-sm bg-light-error-container/55 border border-light-error/35 text-body-sm text-light-on-error-container flex flex-col gap-0.5">
                        {priorFailuresForTask.map((pf) => (
                          <span key={pf.id} className="font-label">
                            <span className="text-light-error font-bold">فشل سابقاً:</span>{' '}
                            الإداري «{pf.adminName}» — {pf.reason} (ممنوع استلامها مجدداً؛ أُعيدت لبقية الإداريين)
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/50">
                      <span className="text-body-sm text-light-on-surface-variant">
                        أُنشئت:{' '}
                        {new Intl.DateTimeFormat('ar-SA', {
                          hour: '2-digit',
                          minute: '2-digit',
                        }).format(new Date(task.createdAt))}
                      </span>

                      <div className="flex flex-wrap items-center gap-2">
                        {task.status === 'pending' && (
                          <>
                            {!task.assignedToId && adminStaffList.length > 0 && (
                              <div className="min-w-[210px]">
                                <AppSelect
                                  value={claimTargets[task.id] || ''}
                                  onChange={(val) =>
                                    setClaimTargets((prev) => ({
                                      ...prev,
                                      [task.id]: val,
                                    }))
                                  }
                                  placeholder="استلام مباشر (أو اختر إداري)"
                                  options={[
                                    { value: '', label: 'استلام مباشر (أو اختر إداري)' },
                                    ...adminStaffList.map((a) => {
                                      const failed = getAdminPriorTaskFailure(task, a.id, taskFailures);
                                      return {
                                        value: a.id,
                                        label: failed ? `${a.name} (فشل سابقاً — محظور)` : a.name,
                                      };
                                    }),
                                  ]}
                                />
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => handleClaimTask(task)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                            >
                              <span className="material-symbols-outlined text-[16px]">pan_tool_alt</span>
                              <span>استلام المهمة</span>
                            </button>
                          </>
                        )}

                        {task.status === 'doing' && (
                          <button
                            type="button"
                            onClick={() => handleCompleteTask(task)}
                            className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-sm bg-success-container text-on-success-container font-label text-label-sm border border-success/30"
                          >
                            <span className="material-symbols-outlined text-[16px]">done_all</span>
                            <span>تم</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setTaskToDelete(task)}
                          className="p-1.5 rounded-sm text-light-error hover:bg-light-error-container/40"
                          title="حذف المهمة"
                        >
                          <span className="material-symbols-outlined text-[18px]">delete</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Completed Tasks */}
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <h2 className="font-title text-title-md text-light-on-surface">
            قائمة المهام التامة ({completedTasks.length})
          </h2>

          {completedTasks.length === 0 ? (
            <p className="text-body-sm text-light-on-surface-variant">
              لم تكتمل أي مهمة بعد.
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              {completedTasks.map((task) => {
                const assignee = task.assignedToId ? userById.get(task.assignedToId) : null;
                return (
                  <div
                    key={task.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-sm bg-success-container/30 border border-success/20"
                  >
                    <div className="min-w-0">
                      <span className="font-label text-label-md text-light-on-surface block">
                        {task.title}
                      </span>
                      <span className="text-body-sm text-on-success-container">
                        المنفذ: {assignee?.name || 'المشرف الإداري'}
                        {task.completedAt &&
                          ` • اكتملت ${new Intl.DateTimeFormat('ar-SA', {
                            hour: '2-digit',
                            minute: '2-digit',
                          }).format(new Date(task.completedAt))}`}
                      </span>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-sm font-label">
                      مكتملة
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Failed Transfer Attempts */}
        {taskFailures.length > 0 && (
          <section className="bg-light-surface-container-lowest/95 border border-light-error/45 rounded-md p-5 flex flex-col gap-3">
            <h2 className="font-title text-title-md text-light-error flex items-center gap-2">
              <span className="material-symbols-outlined text-[20px]">cancel</span>
              <span>سجل المهام الفاشلة ({taskFailures.length})</span>
            </h2>
            <div className="flex flex-col gap-2">
              {taskFailures.map((f) => (
                <div
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-sm bg-light-error-container/45 border border-light-error/35"
                >
                  <div className="min-w-0">
                    <span className="font-label text-label-md text-light-error block">
                      {f.taskTitle}
                    </span>
                    <span className="text-body-sm text-light-on-error-container block">
                      الإداري: <strong>{f.adminName}</strong> — السبب: {f.reason}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-light-on-error-container/80">
                      وقت الفشل:{' '}
                      {new Intl.DateTimeFormat('ar-SA', {
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(f.failedAt))}
                    </span>
                  </div>
                  <span className="px-3 py-0.5 rounded-full bg-light-error text-light-on-error text-label-sm font-label shrink-0">
                    فشل
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Side Column: Live Admin Staff Availability & Failure Log */}
      <aside className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-[20px] text-light-primary">
            engineering
          </span>
          <h2 className="font-title text-title-md text-light-on-surface">
            حالة الإداريين المباشرة
          </h2>
        </div>

        {adminStaffList.length === 0 ? (
          <p className="text-body-sm text-light-on-surface-variant">
            لا يوجد إداريون مسجلون في المجمع بعد.
          </p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {adminStaffList.map((admin) => {
              const activeTask = tasks.find(
                (t) => t.assignedToId === admin.id && t.status === 'doing'
              );
              const adminFailures = taskFailures.filter((f) => f.adminId === admin.id);
              const mosqueName = admin.mosqueId ? mosqueById.get(admin.mosqueId) : '';
              const waUrl = buildWhatsAppLink(admin.phone);
              const adminOnline = isUserOnlineAt(admin, nowMs);

              return (
                <div
                  key={admin.id}
                  className="p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-low/50 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          adminOnline ? 'bg-success animate-pulse' : 'bg-light-outline-variant'
                        }`}
                        title={adminOnline ? 'متصل الآن' : 'غير متصل'}
                      />
                      <span className="font-label text-label-md text-light-on-surface truncate">
                        {admin.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {adminFailures.length > 0 && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-label bg-light-error text-light-on-error">
                          فشل: {adminFailures.length}
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-label-sm font-label shrink-0 ${
                          activeTask
                            ? 'bg-info-container text-on-info-container'
                            : 'bg-success-container text-on-success-container'
                        }`}
                      >
                        {activeTask ? 'مشغول بمهمة' : 'ما عليه شيء (متفرغ)'}
                      </span>
                    </div>
                  </div>

                  {mosqueName && (
                    <span className="text-body-sm text-light-on-surface-variant">{mosqueName}</span>
                  )}

                  {activeTask && (
                    <span className="text-body-sm text-light-primary font-label">
                      • {activeTask.title}
                    </span>
                  )}

                  {adminFailures.length > 0 && (
                    <div className="flex flex-col gap-1 pt-1">
                      {adminFailures.slice(0, 2).map((f) => (
                        <div
                          key={f.id}
                          className="px-2.5 py-1.5 rounded-sm bg-light-error-container/50 border border-light-error/30 text-[12px]"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="font-label text-light-error truncate">{f.taskTitle}</span>
                            <span className="px-1.5 py-0.2 rounded-full bg-light-error text-light-on-error text-[10px] font-label shrink-0">
                              فشل
                            </span>
                          </div>
                          <span className="block text-light-on-error-container">
                            السبب: {f.reason}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {admin.phone && (
                    <div className="flex items-center justify-between gap-2 pt-1 text-body-sm">
                      <span className="font-mono tabular-nums text-light-on-surface-variant" dir="ltr">
                        {admin.phone}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => copyPhone(admin.phone!)}
                          className="px-1.5 py-0.5 rounded-sm border border-light-outline-variant text-label-sm"
                        >
                          نسخ
                        </button>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-1.5 py-0.5 rounded-sm bg-success-container text-on-success-container text-label-sm"
                          >
                            واتساب
                          </a>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </aside>

      <ConfirmModal
        open={Boolean(taskToDelete)}
        title="حذف المهمة"
        description={`هل تريد حذف المهمة «${taskToDelete?.title || ''}» نهائيًا؟`}
        confirmLabel="حذف المهمة"
        onCancel={() => setTaskToDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
