import React, { useMemo, useState } from 'react';
import {
  STUDENT_TRANSFER_TIMEOUT_MS,
  buildTelLink,
  buildWhatsAppLink,
  isStudentTransferTask,
  isUserOnlineAt,
} from '../services/platformService';
import { MosqueRecord, SupervisorTaskRecord, TaskFailureRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { AppSelect } from './AppSelect';
import { formatUserMosquesLabel, userBelongsToMosque } from '../utils/mosqueHelpers';

interface AdminSupAdminsProps {
  mosques: MosqueRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  taskFailures?: TaskFailureRecord[];
  phaseInfo: QuranDayPhaseInfo;
  nowMs?: number;
  onShowToast: (toast: ToastMessage) => void;
}

function formatMmSs(ms: number): string {
  const totalSecs = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSecs / 60);
  const secs = totalSecs % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationSeconds(secs: number): string {
  const safe = Math.max(1, Math.round(secs));
  if (safe < 60) return `${safe} ث`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${mins} د ${rem} ث`;
}

function formatClockHHmm(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export const AdminSupAdmins: React.FC<AdminSupAdminsProps> = ({
  mosques,
  users,
  tasks,
  taskFailures = [],
  phaseInfo,
  nowMs = Date.now(),
  onShowToast,
}) => {
  const [search, setSearch] = useState('');
  const [mosqueFilter, setMosqueFilter] = useState('');
  const [expandedAdminIds, setExpandedAdminIds] = useState<Set<string>>(new Set());
  const [expandedFailIds, setExpandedFailIds] = useState<Set<string>>(new Set());

  const mosqueObjMap = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const admins = useMemo(() => users.filter((u) => u.role === 'admin_staff'), [users]);

  const totalComplexDone = useMemo(
    () => tasks.filter((t) => t.status === 'done').length,
    [tasks]
  );

  const summary = useMemo(() => {
    const onlineCount = admins.filter((a) => isUserOnlineAt(a, nowMs)).length;
    const busyCount = admins.filter((a) =>
      tasks.some((t) => t.assignedToId === a.id && t.status === 'doing')
    ).length;
    return {
      total: admins.length,
      online: onlineCount,
      busy: busyCount,
      idle: Math.max(0, admins.length - busyCount),
    };
  }, [admins, tasks, nowMs]);

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    return admins.filter((u) => {
      if (mosqueFilter && !userBelongsToMosque(u, mosqueFilter)) return false;
      if (!q) return true;
      const mosqueName = formatUserMosquesLabel(u, mosqueObjMap, undefined, '');
      return (
        u.name.toLowerCase().includes(q) ||
        u.nationalId.includes(q) ||
        (u.phone || '').includes(q) ||
        mosqueName.toLowerCase().includes(q)
      );
    });
  }, [admins, search, mosqueFilter, mosqueObjMap]);

  const toggleExpandDone = (adminId: string) => {
    setExpandedAdminIds((prev) => {
      const next = new Set(prev);
      if (next.has(adminId)) next.delete(adminId);
      else next.add(adminId);
      return next;
    });
  };

  const toggleExpandFailed = (adminId: string) => {
    setExpandedFailIds((prev) => {
      const next = new Set(prev);
      if (next.has(adminId)) next.delete(adminId);
      else next.add(adminId);
      return next;
    });
  };

  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard?.writeText(phone);
      onShowToast({ type: 'success', text: `تم نسخ رقم الجوال: ${phone}` });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر نسخ رقم الجوال.' });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Live Summary Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5 flex flex-col gap-0.5">
          <span className="text-label-sm font-label text-light-on-surface-variant">
            متصلون الآن
          </span>
          <strong className="font-headline text-headline-sm text-success tabular-nums">
            {summary.online} / {summary.total}
          </strong>
        </div>
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5 flex flex-col gap-0.5">
          <span className="text-label-sm font-label text-light-on-surface-variant">
            ينفذون مهمة حالياً
          </span>
          <strong className="font-headline text-headline-sm text-light-primary tabular-nums">
            {summary.busy}
          </strong>
        </div>
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5 flex flex-col gap-0.5">
          <span className="text-label-sm font-label text-light-on-surface-variant">
            متفرغون (جاهزون)
          </span>
          <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
            {summary.idle}
          </strong>
        </div>
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5 flex flex-col gap-0.5">
          <span className="text-label-sm font-label text-light-on-surface-variant">
            المهام المنجزة بالمجمع
          </span>
          <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
            {totalComplexDone}
          </strong>
        </div>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم الإداري أو الجوال أو المسجد..."
              className="w-full h-10 pr-9 pl-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
            />
          </div>

          <div className="min-w-[190px]">
            <AppSelect
              value={mosqueFilter}
              onChange={setMosqueFilter}
              placeholder="كل مساجد المجمع"
              options={[
                { value: '', label: 'كل مساجد المجمع' },
                ...mosques.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </div>
        </div>

        <span className={`px-3 py-1 rounded-full font-label text-label-md ${phaseInfo.badgeClass}`}>
          {phaseInfo.badgeText}
        </span>
      </section>

      {filteredAdmins.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
          <span className="material-symbols-outlined text-[36px] text-light-on-surface-variant">
            badge
          </span>
          <h3 className="font-title text-title-md text-light-on-surface">
            لا يوجد إداريون مطابقون للبحث
          </h3>
          <p className="text-body-md text-light-on-surface-variant">
            يمكن إضافة حسابات الإداريين من تبويب الحسابات وربطهم بمساجد المجمع.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAdmins.map((admin) => {
            const mosqueName = formatUserMosquesLabel(admin, mosqueObjMap, undefined, 'غير محدد لمسجد');
            const doingTask = tasks.find(
              (t) => t.assignedToId === admin.id && t.status === 'doing'
            );
            const pendingTasks = tasks.filter(
              (t) => t.assignedToId === admin.id && t.status === 'pending'
            );
            const doneTasks = tasks.filter(
              (t) => t.assignedToId === admin.id && t.status === 'done'
            );
            const adminFailures = taskFailures
              .filter((f) => f.adminId === admin.id)
              .sort((a, b) => new Date(b.failedAt).getTime() - new Date(a.failedAt).getTime());
            const sharePct =
              totalComplexDone > 0
                ? Math.round((doneTasks.length / totalComplexDone) * 100)
                : 0;
            const isExpanded = expandedAdminIds.has(admin.id);
            const isFailExpanded = expandedFailIds.has(admin.id);
            const visibleDone = isExpanded ? doneTasks : doneTasks.slice(0, 2);
            const visibleFailures = isFailExpanded ? adminFailures : adminFailures.slice(0, 3);
            const waUrl = buildWhatsAppLink(admin.phone);
            const adminOnline = isUserOnlineAt(admin, nowMs);
            const doingElapsedMs =
              doingTask && doingTask.claimedAt
                ? Math.max(0, nowMs - new Date(doingTask.claimedAt).getTime())
                : null;
            const doingIsTransfer = doingTask ? isStudentTransferTask(doingTask) : false;

            return (
              <article
                key={admin.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col justify-between gap-3 shadow-sm"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            adminOnline
                              ? 'bg-success animate-pulse'
                              : 'bg-light-outline-variant'
                          }`}
                          title={adminOnline ? 'متصل الآن' : 'غير متصل'}
                        />
                        <h3 className="font-title text-title-md text-light-on-surface truncate">
                          {admin.name}
                        </h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1">
                        <span className="text-body-sm text-light-primary font-label flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]">mosque</span>
                          <span className="truncate">{mosqueName}</span>
                        </span>
                        <span
                          className={`text-[11px] font-label ${
                            adminOnline ? 'text-success' : 'text-light-on-surface-variant'
                          }`}
                        >
                          {adminOnline ? 'متصل الآن' : 'غير متصل'}
                        </span>
                      </div>
                    </div>

                    <span
                      className={`px-2.5 py-0.5 rounded-full text-label-sm font-label shrink-0 ${
                        admin.attendanceStatus === 'حاضر'
                          ? 'bg-success-container text-on-success-container'
                          : admin.attendanceStatus === 'متأخر'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-light-surface-container-high text-light-on-surface-variant'
                      }`}
                    >
                      {admin.attendanceStatus}
                    </span>
                  </div>

                  {/* Phone & Quick Contact */}
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
                    <span className="font-mono text-body-sm tabular-nums text-light-on-surface" dir="ltr">
                      {admin.phone || 'لا يوجد رقم جوال'}
                    </span>
                    {admin.phone && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyPhone(admin.phone!)}
                          className="px-2 py-1 rounded-sm border border-light-outline-variant text-label-sm font-label hover:bg-light-surface-container-lowest cursor-pointer"
                          title="نسخ الرقم"
                        >
                          نسخ
                        </button>
                        {buildTelLink(admin.phone) && (
                          <a
                            href={buildTelLink(admin.phone)}
                            className="px-2 py-1 rounded-sm border border-light-primary/40 text-light-primary text-label-sm font-label"
                          >
                            اتصال
                          </a>
                        )}
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2 py-1 rounded-sm bg-success-container text-on-success-container text-label-sm font-label"
                          >
                            واتساب
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Current Live Task Status */}
                  <div
                    className={`p-3 rounded-sm border flex flex-col gap-1 ${
                      doingTask
                        ? 'border-light-primary/40 bg-light-primary/5'
                        : pendingTasks.length > 0
                          ? 'border-warning/40 bg-warning-container/40'
                          : 'border-light-outline-variant bg-light-surface-container-low/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-label-sm font-label text-light-on-surface-variant">
                        المهمة الحالية
                      </span>
                      {doingTask ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-label bg-light-primary text-light-on-primary flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          <span>جاري التنفيذ</span>
                        </span>
                      ) : pendingTasks.length === 0 ? (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-label bg-success-container text-on-success-container">
                          متفرغ / فاضي
                        </span>
                      ) : null}
                    </div>

                    {doingTask ? (
                      <div className="flex flex-col gap-1">
                        <span className="font-label text-label-md text-light-primary flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[16px]">task_alt</span>
                          <span>{doingTask.title}</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                          {doingTask.claimedAt && (
                            <span className="text-light-on-surface-variant">
                              استلمها <span dir="ltr" className="font-mono">{formatClockHHmm(doingTask.claimedAt)}</span>
                            </span>
                          )}
                          {doingElapsedMs !== null && (
                            <span
                              dir="ltr"
                              className={`px-2 py-0.5 rounded-full font-mono tabular-nums ${
                                (doingIsTransfer && doingElapsedMs > 3 * 60 * 1000) ||
                                (doingTask.durationMinutes && doingElapsedMs > doingTask.durationMinutes * 60_000) ||
                                (doingIsTransfer && doingElapsedMs >= STUDENT_TRANSFER_TIMEOUT_MS - 60_000)
                                  ? 'bg-light-error text-light-on-error'
                                  : 'bg-light-surface-container-lowest text-light-on-surface'
                              }`}
                            >
                              {doingIsTransfer
                                ? `${formatMmSs(doingElapsedMs)} / 04:00`
                                : doingTask.durationMinutes
                                  ? `${formatMmSs(doingElapsedMs)} / ${String(doingTask.durationMinutes).padStart(2, '0')}:00`
                                  : `مضى ${formatMmSs(doingElapsedMs)}`}
                            </span>
                          )}
                        </div>
                        {doingTask.description && (
                          <p className="text-body-sm text-light-on-surface-variant line-clamp-2">
                            {doingTask.description}
                          </p>
                        )}
                      </div>
                    ) : pendingTasks.length > 0 ? (
                      <span className="text-body-sm font-label text-on-warning-container">
                        لديه {pendingTasks.length} مهمة مسندة بانتظار الاستلام ({pendingTasks[0].title})
                      </span>
                    ) : (
                      <span className="text-body-sm text-light-on-surface-variant">
                        {phaseInfo.phase === 'live'
                          ? 'لا ينفذ مهمة حالياً (متفرغ وجاهز)'
                          : 'متفرغ حالياً — خارج وقت اليوم القرآني'}
                      </span>
                    )}
                  </div>

                  {/* Completed Tasks & Participation Percentage */}
                  <div className="p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-label-sm font-label text-light-on-surface-variant flex items-center gap-1">
                        <span className="material-symbols-outlined text-[15px] text-success">
                          verified
                        </span>
                        <span>المهام المنجزة ({doneTasks.length})</span>
                      </span>
                      <span className="font-label text-label-md text-light-on-surface tabular-nums">
                        {sharePct}%
                      </span>
                    </div>

                    <div className="w-full h-2 rounded-full bg-light-surface-container-high overflow-hidden">
                      <div
                        className="h-full rounded-full bg-success transition-all duration-300"
                        style={{ width: `${Math.min(100, sharePct)}%` }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-light-on-surface-variant">
                      <span>نسبة المشاركة في إنجاز مهام المجمع</span>
                      <span className="tabular-nums">
                        {doneTasks.length} من {totalComplexDone}
                      </span>
                    </div>

                    {doneTasks.length > 0 ? (
                      <div className="flex flex-col gap-1 pt-1 border-t border-light-outline-variant/60">
                        {visibleDone.map((t) => {
                          const secs =
                            t.claimedAt && t.completedAt
                              ? Math.max(
                                  1,
                                  Math.round(
                                    (new Date(t.completedAt).getTime() - new Date(t.claimedAt).getTime()) /
                                      1000
                                  )
                                )
                              : null;
                          return (
                            <div
                              key={t.id}
                              className="flex flex-col gap-0.5 text-body-sm text-light-on-surface"
                            >
                              <div className="flex items-center gap-1.5">
                                <span className="material-symbols-outlined text-[14px] text-success shrink-0">
                                  check
                                </span>
                                <span className="truncate">{t.title}</span>
                              </div>
                              {(t.claimedAt || t.completedAt || secs !== null) && (
                                <span className="text-[11px] text-light-on-surface-variant pr-5 tabular-nums">
                                  {t.claimedAt ? (
                                    <>
                                      استلم <span dir="ltr" className="font-mono">{formatClockHHmm(t.claimedAt)}</span>
                                    </>
                                  ) : null}
                                  {t.claimedAt && t.completedAt ? ' • ' : ''}
                                  {t.completedAt ? (
                                    <>
                                      سلم <span dir="ltr" className="font-mono">{formatClockHHmm(t.completedAt)}</span>
                                    </>
                                  ) : null}
                                  {secs !== null ? ` • (${formatDurationSeconds(secs)})` : ''}
                                </span>
                              )}
                            </div>
                          );
                        })}
                        {doneTasks.length > 2 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandDone(admin.id)}
                            className="self-start text-[12px] font-label text-light-primary hover:underline pt-0.5 cursor-pointer"
                          >
                            {isExpanded
                              ? 'إخفاء القائمة'
                              : `عرض الكل (+${doneTasks.length - 2})`}
                          </button>
                        )}
                      </div>
                    ) : (
                      <span className="text-[12px] text-light-on-surface-variant">
                        لم يُنجز مهاماً بعد.
                      </span>
                    )}
                  </div>

                  {/* Failed Transfer Tasks List for this Admin */}
                  {adminFailures.length > 0 && (
                    <div className="p-3 rounded-sm border border-light-error/45 bg-light-error-container/35 flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-label-sm font-label text-light-error flex items-center gap-1">
                          <span className="material-symbols-outlined text-[15px]">cancel</span>
                          <span>المهام الفاشلة ({adminFailures.length})</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-[11px]">
                          فشل
                        </span>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {visibleFailures.map((f) => (
                          <div
                            key={f.id}
                            className="p-2 rounded-sm bg-light-error-container/70 border border-light-error/30 flex flex-col gap-0.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <strong className="text-body-sm font-label text-light-error truncate">
                                {f.taskTitle}
                              </strong>
                              <span className="px-2 py-0.5 rounded-full bg-light-error text-light-on-error text-[10px] font-label shrink-0">
                                فشل
                              </span>
                            </div>
                            <span className="text-[12px] font-label text-light-on-error-container">
                              السبب: {f.reason}
                            </span>
                            <span className="text-[11px] font-mono tabular-nums text-light-on-error-container/80">
                              المدة المستغرقة: {formatDurationSeconds(f.durationSeconds)} •{' '}
                              {new Date(f.failedAt).toLocaleTimeString('ar-SA', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </div>
                        ))}
                        {adminFailures.length > 3 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandFailed(admin.id)}
                            className="self-start text-[12px] font-label text-light-error hover:underline pt-0.5 cursor-pointer"
                          >
                            {isFailExpanded
                              ? 'إخفاء القائمة'
                              : `عرض الكل (+${adminFailures.length - 3})`}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
