import React, { useMemo, useState } from 'react';
import { buildWhatsAppLink, isUserOnlineAt } from '../services/platformService';
import { MosqueRecord, SupervisorTaskRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { AppSelect } from './AppSelect';

interface AdminSupAdminsProps {
  mosques: MosqueRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  phaseInfo: QuranDayPhaseInfo;
  nowMs?: number;
  onShowToast: (toast: ToastMessage) => void;
}

export const AdminSupAdmins: React.FC<AdminSupAdminsProps> = ({
  mosques,
  users,
  tasks,
  phaseInfo,
  nowMs,
  onShowToast,
}) => {
  const [search, setSearch] = useState('');
  const [mosqueFilter, setMosqueFilter] = useState('');
  const [expandedAdminIds, setExpandedAdminIds] = useState<Set<string>>(new Set());

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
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
      if (mosqueFilter && u.mosqueId !== mosqueFilter) return false;
      if (!q) return true;
      const mosqueName = (u.mosqueId ? mosqueById.get(u.mosqueId) : '') || '';
      return (
        u.name.toLowerCase().includes(q) ||
        u.nationalId.includes(q) ||
        (u.phone || '').includes(q) ||
        mosqueName.toLowerCase().includes(q)
      );
    });
  }, [admins, search, mosqueFilter, mosqueById]);

  const toggleExpandDone = (adminId: string) => {
    setExpandedAdminIds((prev) => {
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
            const mosqueName = (admin.mosqueId ? mosqueById.get(admin.mosqueId) : '') || 'غير محدد لمسجد';
            const doingTask = tasks.find(
              (t) => t.assignedToId === admin.id && t.status === 'doing'
            );
            const pendingTasks = tasks.filter(
              (t) => t.assignedToId === admin.id && t.status === 'pending'
            );
            const doneTasks = tasks.filter(
              (t) => t.assignedToId === admin.id && t.status === 'done'
            );
            const sharePct =
              totalComplexDone > 0
                ? Math.round((doneTasks.length / totalComplexDone) * 100)
                : 0;
            const isExpanded = expandedAdminIds.has(admin.id);
            const visibleDone = isExpanded ? doneTasks : doneTasks.slice(0, 2);
            const waUrl = buildWhatsAppLink(admin.phone);
            const adminOnline = isUserOnlineAt(admin, nowMs);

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
                      <div className="flex flex-col gap-0.5">
                        <span className="font-label text-label-md text-light-primary flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[16px]">task_alt</span>
                          <span>{doingTask.title}</span>
                        </span>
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
                        {visibleDone.map((t) => (
                          <div
                            key={t.id}
                            className="flex items-center gap-1.5 text-body-sm text-light-on-surface"
                          >
                            <span className="material-symbols-outlined text-[14px] text-success shrink-0">
                              check
                            </span>
                            <span className="truncate">{t.title}</span>
                          </div>
                        ))}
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
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
