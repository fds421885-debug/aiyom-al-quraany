import React, { useEffect, useMemo, useState } from 'react';
import {
  batchUpdateAttendance,
  LateArrivalBatchSummary,
  setMosqueAttendanceFinalized,
} from '../services/platformService';
import {
  AttendanceStatus,
  MosqueRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { LateArrivalResultModal } from './LateArrivalResultModal';
import {
  formatUserMosquesLabel,
  getUserMosqueIds,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';

interface AdminStaffAttendanceProps {
  mosque: MosqueRecord;
  allMosques: MosqueRecord[];
  mosqueUsers: UserProfile[];
  allUsers: UserProfile[];
  mosqueBus: TransportBusRecord | null;
  allBuses: TransportBusRecord[];
  phaseInfo: QuranDayPhaseInfo;
  markerUserId?: string;
  onTeacherArrivedLate?: (teacher: UserProfile) => void;
  onCoordinatorArrivedLate?: (coordinator: UserProfile) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const AdminStaffAttendance: React.FC<AdminStaffAttendanceProps> = ({
  mosque,
  allMosques,
  mosqueUsers,
  allUsers,
  mosqueBus,
  allBuses,
  phaseInfo,
  markerUserId,
  onTeacherArrivedLate,
  onCoordinatorArrivedLate,
  onRefresh,
  onShowToast,
}) => {
  const [subTab, setSubTab] = useState<'students' | 'teachers' | 'coordinators'>('students');
  const [scope, setScope] = useState<'mosque' | 'complex'>('mosque');
  const [drafts, setDrafts] = useState<Record<string, AttendanceStatus>>({});
  const [saving, setSaving] = useState(false);
  const [lateSummary, setLateSummary] = useState<LateArrivalBatchSummary | null>(null);

  const isLive = phaseInfo.phase === 'live';
  const effectiveScope = isLive ? scope : 'mosque';
  const sourcePool = effectiveScope === 'complex' ? allUsers : mosqueUsers;
  const mosqueObjMap = useMemo(() => new Map(allMosques.map((m) => [m.id, m])), [allMosques]);

  const students = useMemo(
    () =>
      sourcePool.filter(
        (u) =>
          u.role === 'student' &&
          u.tripApproved !== false &&
          !u.returnedAt &&
          (effectiveScope === 'mosque' || u.mosqueId !== mosque.id)
      ),
    [sourcePool, effectiveScope, mosque.id]
  );
  const teachers = useMemo(
    () =>
      sourcePool.filter(
        (u) =>
          u.role === 'teacher' &&
          (effectiveScope === 'mosque' || !userBelongsToMosque(u, mosque.id))
      ),
    [sourcePool, effectiveScope, mosque.id]
  );
  const coordinators = useMemo(
    () =>
      sourcePool.filter(
        (u) =>
          (u.role === 'edu_coordinator' || u.role === 'coordinator') &&
          (effectiveScope === 'mosque' || !userBelongsToMosque(u, mosque.id))
      ),
    [sourcePool, effectiveScope, mosque.id]
  );

  useEffect(() => {
    const allMap = new Map<string, AttendanceStatus>();
    for (const u of allUsers) {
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
  }, [allUsers]);

  const activeRows =
    subTab === 'students'
      ? students
      : subTab === 'teachers'
      ? teachers
      : coordinators;

  const isStudentPresentLocked = (u: UserProfile): boolean => {
    if (u.role !== 'student') return false;
    if (u.transportAssignment !== 'bus') return false;
    const studentBus =
      allBuses.find((b) => b.mosqueId === u.mosqueId || b.passengerIds.includes(u.id)) ||
      mosqueBus;
    const busArrived = studentBus?.status === 'وصل للمقر';
    return !busArrived && u.tripStatus !== 'وصل للمقر';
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

  const notifyLateArrivedTeachers = (
    updates: Array<{ userId: string; attendanceStatus: AttendanceStatus }>,
    handledSummary?: LateArrivalBatchSummary | null
  ) => {
    if (!isLive) return;
    const distributionStarted = allUsers.some(
      (u) =>
        (u.role === 'student' && Boolean(u.temporaryTeacherId) && !u.returnedAt) ||
        ((u.role === 'edu_coordinator' || u.role === 'coordinator') && Boolean(u.quranCommitteeId))
    );
    if (!distributionStarted) return;

    const handledTeacherIds = new Set((handledSummary?.teachers || []).map((t) => t.teacherId));
    const handledCoordIds = new Set((handledSummary?.coordinators || []).map((c) => c.coordinatorId));

    if (onTeacherArrivedLate) {
      for (const upd of updates) {
        if (upd.attendanceStatus !== 'حاضر' && upd.attendanceStatus !== 'متأخر') continue;
        if (handledTeacherIds.has(upd.userId)) continue;
        const teacher = allUsers.find((u) => u.id === upd.userId && u.role === 'teacher');
        if (
          !teacher ||
          teacher.attendanceStatus === 'حاضر' ||
          teacher.attendanceStatus === 'متأخر'
        )
          continue;
        const alreadyHasStudents = allUsers.some(
          (s) => s.role === 'student' && s.temporaryTeacherId === teacher.id && !s.returnedAt
        );
        if (!alreadyHasStudents) {
          onTeacherArrivedLate({ ...teacher, attendanceStatus: upd.attendanceStatus });
          break;
        }
      }
    }

    if (onCoordinatorArrivedLate) {
      for (const upd of updates) {
        if (upd.attendanceStatus !== 'حاضر' && upd.attendanceStatus !== 'متأخر') continue;
        if (handledCoordIds.has(upd.userId)) continue;
        const coord = allUsers.find(
          (u) =>
            u.id === upd.userId &&
            (u.role === 'edu_coordinator' || u.role === 'coordinator')
        );
        if (
          !coord ||
          coord.attendanceStatus === 'حاضر' ||
          coord.attendanceStatus === 'متأخر'
        )
          continue;
        if (!coord.quranCommitteeId) {
          onCoordinatorArrivedLate({ ...coord, attendanceStatus: upd.attendanceStatus });
          break;
        }
      }
    }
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
    const res = await batchUpdateAttendance(updates, {
      complexId: mosque.complexId,
      markerRole: 'admin_staff',
      markerUserId,
    });
    setSaving(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    if (
      res.data &&
      (res.data.teachers.length > 0 ||
        res.data.coordinators.length > 0 ||
        res.data.students.length > 0)
    ) {
      setLateSummary(res.data);
    }
    notifyLateArrivedTeachers(updates, res.data);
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
    const allChanges = [...students, ...teachers, ...coordinators]
      .filter((u) => drafts[u.id] && drafts[u.id] !== u.attendanceStatus)
      .map((u) => ({ userId: u.id, attendanceStatus: drafts[u.id] }));
    if (allChanges.length > 0) {
      const batchRes = await batchUpdateAttendance(allChanges, {
        complexId: mosque.complexId,
        markerRole: 'admin_staff',
        markerUserId,
      });
      if (
        batchRes.data &&
        (batchRes.data.teachers.length > 0 ||
          batchRes.data.coordinators.length > 0 ||
          batchRes.data.students.length > 0)
      ) {
        setLateSummary(batchRes.data);
      }
      notifyLateArrivedTeachers(allChanges, batchRes.data);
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

      {/* Sub-tabs, Live Complex Scope Switcher & Save */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
        {isLive && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-light-outline-variant">
            <span className="text-body-sm text-light-on-surface-variant">
              نطاق التحضير داخل اليوم القرآني (متاح لك تحضير طلاب ومعلمي المجمع المتاحين):
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setScope('mosque')}
                className={`px-3 py-1.5 rounded-sm font-label text-label-sm ${
                  effectiveScope === 'mosque'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-low text-light-on-surface-variant'
                }`}
              >
                مسجدي ({mosque.name})
              </button>
              <button
                type="button"
                onClick={() => setScope('complex')}
                className={`px-3 py-1.5 rounded-sm font-label text-label-sm ${
                  effectiveScope === 'complex'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container-low text-light-on-surface-variant'
                }`}
              >
                المجمع (خارج مسجدي)
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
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
        </div>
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
                      <td className="px-4 py-3 font-medium">
                        <span>{u.name}</span>
                        {effectiveScope === 'complex' && getUserMosqueIds(u).length > 0 && (
                          <span className="block text-[11px] text-light-primary font-normal">
                            {formatUserMosquesLabel(u, mosqueObjMap, undefined, 'مسجد بالمجمع')}
                          </span>
                        )}
                      </td>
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
      <LateArrivalResultModal
        summary={lateSummary}
        complexId={mosque.complexId}
        markerRole="admin_staff"
        markerUserId={markerUserId}
        onClose={() => setLateSummary(null)}
        onRefresh={onRefresh}
        onShowToast={onShowToast}
      />
    </div>
  );
};
