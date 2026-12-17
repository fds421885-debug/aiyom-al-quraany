import React, { useEffect, useMemo, useState } from 'react';
import {
  adminSupervisorUnnominateStudent,
  batchUpdateAttendance,
  LateArrivalBatchSummary,
} from '../services/platformService';
import { AttendanceStatus, HalqaRecord, MosqueRecord, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { LateArrivalResultModal } from './LateArrivalResultModal';
import { formatUserMosquesLabel, userBelongsToMosque } from '../utils/mosqueHelpers';

interface ComplexAttendanceProps {
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  saveTrigger: number;
  restrictSupervisorsToAdminsOnly?: boolean;
  restrictSupervisorsToCoordinatorsOnly?: boolean;
  allowUnnominateStudents?: boolean;
  complexId?: string;
  markerRole?: UserRole;
  markerUserId?: string;
  recordedByName?: string;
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
  restrictSupervisorsToCoordinatorsOnly = false,
  allowUnnominateStudents = false,
  complexId,
  markerRole,
  markerUserId,
  recordedByName,
  onPendingCountChange,
  onRefresh,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<AttendanceTab>('students');
  const [mosqueFilter, setMosqueFilter] = useState('');
  const [halqaFilter, setHalqaFilter] = useState('');
  const [draftStatuses, setDraftStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [saving, setSaving] = useState(false);
  const [returnTarget, setReturnTarget] = useState<UserProfile | null>(null);
  const [returningBusy, setReturningBusy] = useState(false);
  const [lateSummary, setLateSummary] = useState<LateArrivalBatchSummary | null>(null);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m.name])), [mosques]);
  const mosqueObjMap = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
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
    const byId = new Map(users.map((u) => [u.id, u.attendanceStatus]));
    setDraftStatuses((prev) => {
      let changed = false;
      const next: Record<string, AttendanceStatus> = {};
      for (const [id, st] of Object.entries(prev)) {
        const srv = byId.get(id);
        if (srv && srv !== st) {
          next[id] = st;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [users]);

  useEffect(() => {
    onPendingCountChange?.(pendingChanges.length);
  }, [pendingChanges.length, onPendingCountChange]);

  const handleSave = async () => {
    if (pendingChanges.length === 0) {
      onShowToast({ type: 'success', text: 'سجل الحضور والغياب محدث ومطابق بالفعل.' });
      return;
    }
    setSaving(true);
    const res = await batchUpdateAttendance(pendingChanges, {
      complexId,
      markerRole,
      markerUserId,
    });
    setSaving(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDraftStatuses({});
    if (
      res.data &&
      (res.data.teachers.length > 0 ||
        res.data.coordinators.length > 0 ||
        res.data.students.length > 0)
    ) {
      setLateSummary(res.data);
    }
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
    const currentSrv = users.find((u) => u.id === userId)?.attendanceStatus;
    setDraftStatuses((prev) => {
      if (currentSrv === status) {
        if (!prev[userId]) return prev;
        const next = { ...prev };
        delete next[userId];
        return next;
      }
      return { ...prev, [userId]: status };
    });
  };

  const resolveUserMosqueAndHalqa = (u: UserProfile) => {
    if (u.role === 'teacher') {
      const teacherHalaqat = halaqat.filter(
        (h) => h.teacherId === u.id || (u.halqaId && h.id === u.halqaId)
      );
      const scopedHalaqat = mosqueFilter
        ? teacherHalaqat.filter((h) => h.mosqueId === mosqueFilter)
        : teacherHalaqat;
      const mosqueName = formatUserMosquesLabel(u, mosqueObjMap, halaqat, '');
      const halqaName =
        scopedHalaqat.map((h) => h.name).join('، ') || u.halqaName || '';
      return {
        mId: u.mosqueId || teacherHalaqat[0]?.mosqueId,
        hId: scopedHalaqat[0]?.id || u.halqaId,
        mosqueName,
        halqaName,
      };
    }

    if (u.role === 'admin_staff' || u.role === 'edu_coordinator' || u.role === 'coordinator') {
      const mosqueName = formatUserMosquesLabel(u, mosqueObjMap, halaqat, '');
      return {
        mId: u.mosqueId,
        hId: u.halqaId,
        mosqueName,
        halqaName: '',
      };
    }

    const halqaObj = u.halqaId ? halqaById.get(u.halqaId) : undefined;
    const mId = u.mosqueId || halqaObj?.mosqueId;
    const hId = halqaObj?.id || u.halqaId;
    const mosqueName = (mId && mosqueById.get(mId)) || '';
    const halqaName = halqaObj?.name || u.halqaName || '';
    return { mId, hId, mosqueName, halqaName };
  };

  const filteredGroups = useMemo(() => {
    const matchesFilters = (u: UserProfile) => {
      if (mosqueFilter && !userBelongsToMosque(u, mosqueFilter, halaqat)) return false;
      if (halqaFilter) {
        if (u.role === 'teacher') {
          const matchesTeacherHalqa = halaqat.some(
            (h) => h.id === halqaFilter && (h.teacherId === u.id || u.halqaId === h.id)
          );
          if (!matchesTeacherHalqa) return false;
        } else {
          const { hId } = resolveUserMosqueAndHalqa(u);
          if (hId !== halqaFilter) return false;
        }
      }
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
            (u) =>
              u.role === 'admin_staff' &&
              (!mosqueFilter || userBelongsToMosque(u, mosqueFilter, halaqat))
          ),
        },
      ];
    }

    if (restrictSupervisorsToCoordinatorsOnly) {
      return [
        {
          title: 'المنسقون التعليميون',
          items: users.filter(
            (u) =>
              (u.role === 'edu_coordinator' || u.role === 'coordinator') &&
              (!mosqueFilter || userBelongsToMosque(u, mosqueFilter, halaqat))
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
            (!mosqueFilter || userBelongsToMosque(u, mosqueFilter, halaqat))
        ),
      },
      {
        title: 'الإداريون',
        items: users.filter(
          (u) =>
            u.role === 'admin_staff' &&
            (!mosqueFilter || userBelongsToMosque(u, mosqueFilter, halaqat))
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    subTab,
    users,
    mosqueFilter,
    halqaFilter,
    halaqat,
    mosqueById,
    mosqueObjMap,
    restrictSupervisorsToAdminsOnly,
    restrictSupervisorsToCoordinatorsOnly,
  ]);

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
            {restrictSupervisorsToAdminsOnly
              ? 'الإداريين'
              : restrictSupervisorsToCoordinatorsOnly
                ? 'المنسقين التعليميين'
                : 'المشرفين'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="w-full sm:w-auto sm:min-w-[170px] flex-1 sm:flex-initial">
            <AppSelect
              value={mosqueFilter}
              onChange={(val) => {
                setMosqueFilter(val);
                setHalqaFilter('');
              }}
              placeholder="كل المساجد"
              options={[
                { value: '', label: 'كل المساجد' },
                ...mosques.map((m) => ({ value: m.id, label: m.name })),
              ]}
            />
          </div>

          {subTab !== 'supervisors' && (
            <div className="w-full sm:w-auto sm:min-w-[170px] flex-1 sm:flex-initial">
              <AppSelect
                value={halqaFilter}
                onChange={setHalqaFilter}
                placeholder="كل الحلقات"
                options={[
                  { value: '', label: 'كل الحلقات' },
                  ...availableHalaqat.map((h) => ({ value: h.id, label: h.name })),
                ]}
              />
            </div>
          )}

          {pendingChanges.length > 0 && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="w-full sm:w-auto px-3.5 py-2 min-h-[40px] rounded-sm bg-success text-on-success font-label text-label-md disabled:opacity-60"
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
                  `px-3 py-1.5 min-h-[38px] rounded-sm font-label text-label-md transition-colors ${
                    eff === val
                      ? activeClass
                      : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface-variant hover:bg-light-surface-container'
                  }`;

                const isStudentExcluded =
                  u.role === 'student' &&
                  (u.planApprovalStatus === 'excluded' || u.tripApproved === false);

                return (
                  <div
                    key={u.id}
                    className={`p-3.5 rounded border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      isStudentExcluded
                        ? 'bg-light-surface-container-high/60 border-light-outline-variant/70'
                        : 'bg-light-surface-container-lowest/95 border-light-outline-variant'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="font-medium text-light-on-surface">{u.name}</strong>
                        {u.role === 'student' && isStudentExcluded && (
                          <span className="px-2 py-0.5 rounded-full bg-light-surface-container-highest text-light-on-surface-variant text-[11px] font-label">
                            غير مرشح (تم إرجاعه)
                          </span>
                        )}
                        {u.role === 'student' &&
                          !isStudentExcluded &&
                          u.transportAssignment === 'parent' && (
                            <span className="px-2 py-0.5 rounded-full bg-info-container text-on-info-container text-[11px] font-label">
                              مع ولي الأمر
                            </span>
                          )}
                      </div>
                      <span className="text-body-sm text-light-on-surface-variant">{subText}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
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
                      {allowUnnominateStudents &&
                        u.role === 'student' &&
                        !isStudentExcluded &&
                        complexId && (
                          <button
                            type="button"
                            onClick={() => setReturnTarget(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-error/40 text-light-error hover:bg-light-error-container/40 font-label text-label-sm mr-1"
                            title="استبعاد الطالب من اليوم القرآني وإلغاء ترشيحه"
                          >
                            <span className="material-symbols-outlined text-[15px]">
                              person_remove
                            </span>
                            <span>استبعاد من اليوم القرآني</span>
                          </button>
                        )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ))}
      </section>

      <ConfirmModal
        open={returnTarget !== null}
        title="استبعاد الطالب من اليوم القرآني؟"
        description={`سيتم استبعاد الطالب «${returnTarget?.name || ''}» وإزالة اسمه من قائمة الباص والتوزيع وتبديل حالته إلى «غير مرشح» في هذا اليوم القرآني.`}
        confirmLabel="نعم، استبعاد من اليوم القرآني"
        isBusy={returningBusy}
        onCancel={() => setReturnTarget(null)}
        onConfirm={async () => {
          if (!returnTarget || !complexId) return;
          setReturningBusy(true);
          const res = await adminSupervisorUnnominateStudent({
            complexId,
            studentId: returnTarget.id,
            recordedByName: recordedByName || 'المسؤول',
          });
          setReturningBusy(false);
          if (res.error) {
            onShowToast({ type: 'error', text: res.error });
            return;
          }
          onShowToast({
            type: 'warning',
            text: `تم استبعاد الطالب «${returnTarget.name}» من اليوم القرآني وإزالته من الباص.`,
          });
          setReturnTarget(null);
          await onRefresh();
        }}
      />
      <LateArrivalResultModal
        summary={lateSummary}
        complexId={complexId || mosques[0]?.complexId}
        markerRole={markerRole}
        markerUserId={markerUserId}
        onClose={() => setLateSummary(null)}
        onRefresh={onRefresh}
        onShowToast={onShowToast}
      />
    </div>
  );
};
