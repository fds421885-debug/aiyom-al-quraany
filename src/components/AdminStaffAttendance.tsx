import React, { useEffect, useMemo, useState } from 'react';
import {
  batchUpdateAttendance,
  setMosqueAttendanceFinalized,
} from '../services/platformService';
import {
  AttendanceStatus,
  MosqueRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';

interface AdminStaffAttendanceProps {
  mosque: MosqueRecord;
  allMosques: MosqueRecord[];
  mosqueUsers: UserProfile[];
  mosqueBus: TransportBusRecord | null;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const AdminStaffAttendance: React.FC<AdminStaffAttendanceProps> = ({
  mosque,
  allMosques,
  mosqueUsers,
  mosqueBus,
  onRefresh,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'students' | 'teachers' | 'coordinators'>('students');
  const [drafts, setDrafts] = useState<Record<string, AttendanceStatus>>({});
  const [saving, setSaving] = useState(false);

  const students = useMemo(
    () =>
      mosqueUsers.filter(
        (u) => u.role === 'student' && u.tripApproved !== false
      ),
    [mosqueUsers]
  );
  const teachers = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'teacher'),
    [mosqueUsers]
  );
  const coordinators = useMemo(
    () =>
      mosqueUsers.filter(
        (u) => u.role === 'edu_coordinator' || u.role === 'coordinator'
      ),
    [mosqueUsers]
  );

  useEffect(() => {
    const allMap = new Map<string, AttendanceStatus>();
    for (const u of [...students, ...teachers, ...coordinators]) {
      allMap.set(u.id, u.attendanceStatus);
    }
    setDrafts((prev) => {
      let changed = false;
      const next: Record<string, AttendanceStatus> = {};
      for (const [id, st] of Object.entries(prev)) {
        const srv = allMap.get(id);
        if (srv && srv !== st) {
          next[id] = st;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [students, teachers, coordinators]);

  const activeRows =
    subTab === 'students'
      ? students
      : subTab === 'teachers'
      ? teachers
      : coordinators;

  const busHasArrived =
    mosqueBus?.status === 'وصل للمقر';

  const isStudentPresentLocked = (u: UserProfile): boolean => {
    if (u.role !== 'student') return false;
    if (u.transportAssignment !== 'bus') return false;
    return !busHasArrived && u.tripStatus !== 'وصل للمقر';
  };

  const activePendingCount = useMemo(
    () =>
      activeRows.filter((u) => drafts[u.id] && drafts[u.id] !== u.attendanceStatus).length,
    [activeRows, drafts]
  );

  const handleSetStatus = (u: UserProfile, status: AttendanceStatus) => {
    if (status === 'حاضر' && isStudentPresentLocked(u)) {
      onShowToast({
        type: 'error',
        text: 'لا يمكن تحضير طالب مسجّل بالباص قبل وصول الباص للمقر.',
      });
      return;
    }
    setDrafts((prev) => {
      if (status === u.attendanceStatus) {
        if (!prev[u.id]) return prev;
        const next = { ...prev };
        delete next[u.id];
        return next;
      }
      return { ...prev, [u.id]: status };
    });
  };

  const handleSaveAttendance = async () => {
    const updates = activeRows
      .filter((u) => drafts[u.id] && drafts[u.id] !== u.attendanceStatus)
      .map((u) => ({ userId: u.id, attendanceStatus: drafts[u.id] }));

    if (updates.length === 0) {
      onShowToast({ type: 'success', text: 'سجل التحضير محدث بالفعل.' });
      return;
    }

    setSaving(true);
    const res = await batchUpdateAttendance(updates);
    setSaving(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    const savedIds = new Set(updates.map((x) => x.userId));
    setDrafts((prev) => {
      const next = { ...prev };
      for (const id of savedIds) delete next[id];
      return next;
    });
    onShowToast({ type: 'success', text: 'تم حفظ حالة الحضور والغياب.' });
    await onRefresh();
  };

  const handleFinalizeMosque = async () => {
    setSaving(true);
    // Flush any unsaved drafts across all 3 lists first
    const allChanges = [...students, ...teachers, ...coordinators]
      .filter((u) => drafts[u.id] && drafts[u.id] !== u.attendanceStatus)
      .map((u) => ({ userId: u.id, attendanceStatus: drafts[u.id] }));
    if (allChanges.length > 0) {
      await batchUpdateAttendance(allChanges);
    }

    const res = await setMosqueAttendanceFinalized(mosque.id, !mosque.attendanceFinalized);
    setSaving(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: !mosque.attendanceFinalized
        ? 'تم اعتماد تحضير مسجدك وإرساله لقائمة التوزيع.'
        : 'تم إلغاء اعتماد التحضير لتعديله.',
    });
    await onRefresh();
  };

  const pendingMosques = useMemo(
    () => allMosques.filter((m) => !m.attendanceFinalized),
    [allMosques]
  );

  return (
    <div className="flex flex-col gap-5">
      {/* Finalize Banner */}
      <section
        className={`rounded-md border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3 ${
          mosque.attendanceFinalized
            ? 'bg-success-container text-on-success-container border-success/30'
            : 'bg-light-surface-container-lowest/95 border-light-outline-variant'
        }`}
      >
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-headline-sm">
            {mosque.attendanceFinalized
              ? pendingMosques.length === 0
                ? 'تم اعتماد تحضير جميع المساجد في المجمع — التوزيع جاهز الآن'
                : 'تم اعتماد تحضير مسجدك — جاري انتظار الإداريين الباقين'
              : `اعتماد تحضير ${mosque.name}`}
          </h2>
          <span className="text-body-sm opacity-90">
            {pendingMosques.length === 0
              ? 'جميع مساجد المجمع جاهزة للتوزيع العادل بالأجزاء.'
              : `المساجد المتبقية للاعتماد: ${pendingMosques.map((m) => m.name).join('، ')}`}
          </span>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleFinalizeMosque}
          className={`px-4 py-2.5 min-h-[44px] rounded-sm font-label text-label-md shrink-0 ${
            mosque.attendanceFinalized
              ? 'bg-light-surface-container-lowest text-light-on-surface border border-light-outline-variant'
              : 'bg-light-primary text-light-on-primary hover:bg-light-primary-container'
          }`}
        >
          {mosque.attendanceFinalized ? 'إلغاء الاعتماد للتعديل' : 'اعتماد التحضير النهائي'}
        </button>
      </section>

      {/* Sub-tabs & Save */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('students')}
            className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md ${
              subTab === 'students'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low text-light-on-surface-variant'
            }`}
          >
            الطلاب ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('teachers')}
            className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md ${
              subTab === 'teachers'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low text-light-on-surface-variant'
            }`}
          >
            المعلمون ({teachers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('coordinators')}
            className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md ${
              subTab === 'coordinators'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low text-light-on-surface-variant'
            }`}
          >
            المنسقون التعليميون ({coordinators.length})
          </button>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleSaveAttendance}
          className="px-4 py-2 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-95 disabled:opacity-50"
        >
          {saving
            ? 'جارٍ الحفظ...'
            : activePendingCount > 0
            ? `حفظ التغييرات (${activePendingCount})`
            : 'حفظ التغييرات'}
        </button>
      </section>

      {/* Attendance List */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">الاسم</th>
                <th className="px-4 py-3 font-medium">رقم الهوية</th>
                {subTab === 'students' && (
                  <th className="px-4 py-3 font-medium">وسيلة القدوم</th>
                )}
                <th className="px-4 py-3 font-medium">التحضير</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {activeRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={subTab === 'students' ? 4 : 3}
                    className="px-4 py-10 text-center text-light-on-surface-variant"
                  >
                    لا توجد أسماء مسجلة في هذا القسم لمسجدك.
                  </td>
                </tr>
              ) : (
                activeRows.map((u) => {
                  const status = drafts[u.id] || u.attendanceStatus;
                  const lockedBus = isStudentPresentLocked(u);
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium">{u.name}</td>
                      <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                        {u.nationalId}
                      </td>
                      {subTab === 'students' && (
                        <td className="px-4 py-3 text-body-sm">
                          <span className="block">{u.arrivalMethod || 'غير محدد'}</span>
                          {lockedBus && (
                            <span className="text-warning font-label text-[12px]">
                              بانتظار تأكيد وصول الباص للمقر
                            </span>
                          )}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {(['حاضر', 'متأخر', 'غائب'] as AttendanceStatus[]).map((st) => {
                            const active = status === st;
                            const disabled = st === 'حاضر' && lockedBus;
                            return (
                              <button
                                key={st}
                                type="button"
                                disabled={disabled}
                                onClick={() => handleSetStatus(u, st)}
                                className={`px-3 py-1.5 min-h-[38px] rounded-sm font-label text-label-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                  active
                                    ? st === 'حاضر'
                                      ? 'bg-success text-white'
                                      : st === 'متأخر'
                                      ? 'bg-warning text-white'
                                      : 'bg-light-error text-light-on-error'
                                    : 'border border-light-outline-variant bg-light-surface-container-low text-light-on-surface-variant'
                                }`}
                              >
                                {st}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
