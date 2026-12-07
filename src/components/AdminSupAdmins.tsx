import React, { useMemo, useState } from 'react';
import { buildWhatsAppLink } from '../services/platformService';
import { MosqueRecord, SupervisorTaskRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { QuranDayPhaseInfo } from './ComplexQuranDay';

interface AdminSupAdminsProps {
  mosques: MosqueRecord[];
  users: UserProfile[];
  tasks: SupervisorTaskRecord[];
  phaseInfo: QuranDayPhaseInfo;
  onShowToast: (toast: ToastMessage) => void;
}

export const AdminSupAdmins: React.FC<AdminSupAdminsProps> = ({
  mosques,
  users,
  tasks,
  phaseInfo,
  onShowToast,
}) => {
  const [search, setSearch] = useState('');
  const [mosqueFilter, setMosqueFilter] = useState('');

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const admins = useMemo(() => users.filter((u) => u.role === 'admin_staff'), [users]);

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

          <select
            value={mosqueFilter}
            onChange={(e) => setMosqueFilter(e.target.value)}
            className="h-10 px-3 rounded-sm border border-light-outline bg-light-surface-container-lowest text-body-md"
          >
            <option value="">كل مساجد المجمع</option>
            {mosques.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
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
            يمكن إضافة حسابات الإداريين من تبويب المساجد أو إدارة الحسابات وربطهم بمساجد المجمع.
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
            const waUrl = buildWhatsAppLink(admin.phone);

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
                            admin.isOnline ? 'bg-light-primary' : 'bg-light-outline-variant'
                          }`}
                          title={admin.isOnline ? 'متصل الآن' : 'غير متصل'}
                        />
                        <h3 className="font-title text-title-md text-light-on-surface truncate">
                          {admin.name}
                        </h3>
                      </div>
                      <span className="text-body-sm text-light-primary font-label flex items-center gap-1 mt-1">
                        <span className="material-symbols-outlined text-[15px]">mosque</span>
                        <span className="truncate">{mosqueName}</span>
                      </span>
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
                          className="px-2 py-1 rounded-sm border border-light-outline-variant text-label-sm font-label hover:bg-light-surface-container-lowest"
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

                  {/* Current Quran Day Task Status */}
                  <div className="p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-low/60 flex flex-col gap-1">
                    <span className="text-label-sm font-label text-light-on-surface-variant">
                      المهمة الحالية في اليوم القرآني
                    </span>

                    {phaseInfo.phase !== 'live' ? (
                      <span className="text-body-sm font-label text-light-on-surface-variant flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[16px]">event_busy</span>
                        <span>لا يوجد يوم قرآني</span>
                      </span>
                    ) : doingTask ? (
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
                        لا ينفذ مهمة حالياً (متفرغ)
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
