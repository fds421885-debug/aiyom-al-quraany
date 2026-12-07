import React, { useEffect, useMemo, useState } from 'react';
import { batchUpdateAttendance } from '../services/platformService';
import { AttendanceStatus, HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';

interface ComplexAttendanceProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  saveTrigger: number;
  restrictSupervisorsToAdminsOnly?: boolean;
  onPendingCountChange?: (count: number) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

type AttendanceTab = 'students' | 'teachers' | 'supervisors';

export const ComplexAttendance: React.FC<ComplexAttendanceProps> = ({
  mosques,
  halaqat,
  users,
  saveTrigger,
  restrictSupervisorsToAdminsOnly = false,
  onPendingCountChange,
  onRefresh,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<AttendanceTab>('students');
  const [mosqueFilter, setMosqueFilter] = useState('');
  const [halqaFilter, setHalqaFilter] = useState('');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [saving, setSaving] = useState(false);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const pendingChanges = useMemo(() => {
    const out: Array<{ userId: string; attendanceStatus: AttendanceStatus }> = [];
    for (const u of users) {
      const next = draftStatuses[u.id];
      if (next && next !== u.attendanceStatus) {
        out.push({ userId: u.id, attendanceStatus: next });
      }
    }
    return out;
  }, [users, draftStatuses]);

  useEffect(() => {
    onPendingCountChange?.(pendingChanges.length);
  }, [pendingChanges.length, onPendingCountChange]);

  const handleSave = async () => {
    if (pendingChanges.length === 0) {
      onShowToast({ type: 'success', text: 'سجل الحضور والغياب محدث ومطابق بالفعل.' });
      return;
    }
    setSaving(true);
    const res = await batchUpdateAttendance(pendingChanges);
    setSaving(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDraftStatuses({});
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حفظ سجل الحضور والغياب والتأخر بنجاح.' });
  };

  useEffect(() => {
    if (saveTrigger > 0) {
      handleSave();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveTrigger]);

  const getEffectiveStatus = (u: UserProfile): AttendanceStatus =>
    draftStatuses[u.id] || u.attendanceStatus;

  const setStatus = (userId: string, status: AttendanceStatus) => {
    setDraftStatuses((prev) => ({ ...prev, [userId]: status }));
  };

  const resolveUserMosqueAndHalqa = (u: UserProfile) => {
    const halqaObj = u.halqaId ? halqaById.get(u.halqaId) : halaqat.find((h) => h.teacherId === u.id);
    const mId = u.mosqueId || halqaObj?.mosqueId;
    const hId = halqaObj?.id || u.halqaId;
    const mosqueName = (mId && mosqueById.get(mId)) || '';
    const halqaName = halqaObj?.name || u.halqaName || '';
    return { mId, hId, mosqueName, halqaName };
  };

  const filteredGroups = useMemo(() => {
    const matchesFilters = (u: UserProfile) => {
      const { mId, hId } = resolveUserMosqueAndHalqa(u);
      if (mosqueFilter && mId !== mosqueFilter) return false;
      if (halqaFilter && hId !== halqaFilter) return false;
      return true;
    };

    if (subTab === 'students') {
      return [
        {
          title: 'الطلاب',
          items: users.filter((u) => u.role === 'student' && matchesFilters(u)),
        },
      ];
    }

    if (subTab === 'teachers') {
      return [
        {
          title: 'المعلمون',
          items: users.filter((u) => u.role === 'teacher' && matchesFilters(u)),
        },
      ];
    }

    if (restrictSupervisorsToAdminsOnly) {
      return [
        {
          title: 'الإداريون',
          items: users.filter(
            (u) => u.role === 'admin_staff' && (!mosqueFilter || u.mosqueId === mosqueFilter)
          ),
        },
      ];
    }

    // Supervisors & Staff divided into the 4 groups
    return [
      {
        title: 'المشرفون التعليميون',
        items: users.filter(
          (u) => (u.role === 'edu_supervisor' || u.role === 'supervisor') && (!mosqueFilter || !u.mosqueId || u.mosqueId === mosqueFilter)
        ),
      },
      {
        title: 'المشرفون الإداريون',
        items: users.filter(
          (u) => u.role === 'admin_supervisor' && (!mosqueFilter || !u.mosqueId || u.mosqueId === mosqueFilter)
        ),
      },
      {
        title: 'المنسقون التعليميون',
        items: users.filter(
          (u) =>
            (u.role === 'edu_coordinator' || u.role === 'coordinator') &&
            (!mosqueFilter || u.mosqueId === mosqueFilter)
        ),
      },
      {
        title: 'الإداريون',
        items: users.filter(
          (u) => u.role === 'admin_staff' && (!mosqueFilter || u.mosqueId === mosqueFilter)
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subTab, users, mosqueFilter, halqaFilter, halaqat, mosqueById, restrictSupervisorsToAdminsOnly]);

  const availableHalaqat = useMemo(
    () => (mosqueFilter ? halaqat.filter((h) => h.mosqueId === mosqueFilter) : halaqat),
    [halaqat, mosqueFilter]
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Tabs & Filters Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('students')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              subTab === 'students'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            الطلاب
          </button>
          <button
            type="button"
            onClick={() => setSubTab('teachers')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              subTab === 'teachers'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            المعلمين
          </button>
          <button
            type="button"
            onClick={() => setSubTab('supervisors')}
            className={`px-4 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
              subTab === 'supervisors'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            {restrictSupervisorsToAdminsOnly ? 'الإداريين' : 'المشرفين'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mosqueFilter}
            onChange={(e) => {
              setMosqueFilter(e.target.value);
              setHalqaFilter('');
            }}
            className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-md"
          >
            <option value="">كل المساجد</option>
            {mosques.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>

          {subTab !== 'supervisors' && (
            <select
              value={halqaFilter}
              onChange={(e) => setHalqaFilter(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1.5 pr-3 pl-8 text-body-md"
            >
              <option value="">كل الحلقات</option>
              {availableHalaqat.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          )}

          {pendingChanges.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded-sm bg-success text-on-success font-label text-label-md disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : `حفظ التعديلات (${pendingChanges.length})`}
            </button>
          )}
        </div>
      </div>

      {/* Attendance List */}
      <section className="flex flex-col gap-5">
        {filteredGroups.map((grp) => (
          <div key={grp.title} className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-title-md text-light-on-surface">{grp.title}</h2>
              <span className="text-body-sm text-light-on-surface-variant tabular-nums">
                {grp.items.length} مسجلين
              </span>
            </div>

            {grp.items.length === 0 ? (
              <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 text-body-md text-light-on-surface-variant">
                لا توجد سجلات مطابقة للتصفية الحالية.
              </div>
            ) : (
              grp.items.map((u) => {
                const eff = getEffectiveStatus(u);
                const { mosqueName, halqaName } = resolveUserMosqueAndHalqa(u);
                const subText =
                  u.role === 'edu_supervisor' || u.role === 'admin_supervisor' || u.role === 'supervisor'
                    ? 'جميع مساجد المجمع'
                    : [mosqueName || 'مسجد غير محدد', halqaName].filter(Boolean).join(' — ');

                const btnClass = (val: AttendanceStatus, activeClass: string) =>
                  `px-3 py-1.5 rounded-sm font-label text-label-md transition-colors ${
                    eff === val
                      ? activeClass
                      : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container'
                  }`;

                return (
                  <div
                    key={u.id}
                    className="p-3.5 rounded bg-light-surface-container-lowest/95 border border-light-outline-variant flex flex-wrap items-center justify-between gap-3"
                  >
                    <div>
                      <strong className="block font-medium text-light-on-surface">{u.name}</strong>
                      <span className="text-body-sm text-light-on-surface-variant">{subText}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setStatus(u.id, 'حاضر')}
                        className={btnClass('حاضر', 'bg-success-container text-on-success-container')}
                      >
                        حاضر
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatus(u.id, 'متأخر')}
                        className={btnClass('متأخر', 'bg-warning-container text-on-warning-container')}
                      >
                        متأخر
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatus(u.id, 'غائب')}
                        className={btnClass('غائب', 'bg-light-error text-light-on-error')}
                      >
                        غائب
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ))}
      </section>
    </div>
  );
};
