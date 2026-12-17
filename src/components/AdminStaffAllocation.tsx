import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseJuzCount } from '../data/sahabaNames';
import {
  assignNewlyArrivedCoordinatorToCommittee,
  assignSingleLateStudent,
  assignStudentsToNewlyArrivedTeacher,
  createAdminIncident,
  markStudentDeliveredToHalqa,
  rebalanceLateTeacherStudents,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  StudentTransferRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { formatUserMosquesLabel } from '../utils/mosqueHelpers';

interface AdminStaffAllocationProps {
  complexId: string;
  currentUser: UserProfile;
  mosque: MosqueRecord;
  allMosques: MosqueRecord[];
  allUsers: UserProfile[];
  committees: QuranCommitteeRecord[];
  incidents: AdminIncidentRecord[];
  transfers: StudentTransferRecord[];
  phaseInfo: QuranDayPhaseInfo;
  nowMs: number;
  distributionConfirmed?: boolean;
  focusedTeacherId?: string | null;
  onClearFocusedTeacher?: () => void;
  focusedCoordId?: string | null;
  onClearFocusedCoord?: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const FIVE_MIN_MS = 5 * 60 * 1000;

export const AdminStaffAllocation: React.FC<AdminStaffAllocationProps> = ({
  complexId,
  currentUser,
  mosque,
  allMosques,
  allUsers,
  committees,
  incidents,
  transfers,
  phaseInfo,
  nowMs,
  distributionConfirmed = false,
  focusedTeacherId = null,
  onClearFocusedTeacher,
  focusedCoordId = null,
  onClearFocusedCoord,
  onRefresh,
  onShowToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [lateStudentId, setLateStudentId] = useState('');
  const [absentTeacherId, setAbsentTeacherId] = useState('');
  const [lateTeacherAssigning, setLateTeacherAssigning] = useState(false);
  const [lateCoordAssigning, setLateCoordAssigning] = useState(false);
  const [highlightedTeacherId, setHighlightedTeacherId] = useState<string | null>(null);
  const escalatedIdsRef = useRef<Set<string>>(new Set());
  const processedFocusRef = useRef<string | null>(null);
  const processedCoordFocusRef = useRef<string | null>(null);

  const allApprovedStudents = useMemo(
    () =>
      allUsers.filter(
        (u) =>
          u.role === 'student' &&
          u.tripApproved !== false &&
          !u.returnedAt
      ),
    [allUsers]
  );

  const presentStudents = useMemo(
    () =>
      allApprovedStudents.filter(
        (s) => s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر'
      ),
    [allApprovedStudents]
  );

  const mosqueStudents = useMemo(
    () => allApprovedStudents.filter((s) => s.mosqueId === mosque.id),
    [allApprovedStudents, mosque.id]
  );

  const allTeachers = useMemo(
    () => allUsers.filter((u) => u.role === 'teacher'),
    [allUsers]
  );
  const presentTeachers = useMemo(
    () =>
      allTeachers.filter(
        (t) => t.attendanceStatus === 'حاضر' || t.attendanceStatus === 'متأخر'
      ),
    [allTeachers]
  );

  const teacherById = useMemo(
    () => new Map(allTeachers.map((t) => [t.id, t])),
    [allTeachers]
  );
  const mosqueById = useMemo(
    () => new Map(allMosques.map((m) => [m.id, m])),
    [allMosques]
  );

  const latestTransferByStudent = useMemo(() => {
    const map = new Map<string, StudentTransferRecord>();
    const sorted = [...transfers].sort(
      (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
    );
    for (const tr of sorted) {
      if (!map.has(tr.studentId)) map.set(tr.studentId, tr);
    }
    return map;
  }, [transfers]);

  // Mosque students assigned to a Sahaba Halqa and waiting for physical delivery ("تم")
  const undeliveredQueue = useMemo(
    () =>
      mosqueStudents.filter(
        (s) =>
          (s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر') &&
          Boolean(s.temporaryHalqaName) &&
          !s.lateDelivered &&
          !s.returnedAt
      ),
    [mosqueStudents]
  );

  // Escalate undelivered late students > 5 minutes to Admin Supervisor (admin_incidents)
  useEffect(() => {
    for (const stu of undeliveredQueue) {
      if (!stu.deliveryVerifiedAt) continue;
      const elapsed = nowMs - new Date(stu.deliveryVerifiedAt).getTime();
      if (elapsed >= FIVE_MIN_MS && !escalatedIdsRef.current.has(stu.id)) {
        const alreadyReported = incidents.some((inc) =>
          inc.title.includes(stu.name) && !inc.solved
        );
        if (!alreadyReported) {
          escalatedIdsRef.current.add(stu.id);
          createAdminIncident({
            complexId,
            type: 'route_delay',
            severityLabel: 'تأخر تسليم طالب للحلقة',
            title: `تأخر تسليم الطالب المتأخر: ${stu.name}`,
            subLabel: `${mosque.name} • حلقة ${stu.temporaryHalqaName || '—'}`,
            description: `مضى أكثر من 5 دقائق على توزيع الطالب «${stu.name}» دون تأكيد تسليمه للشيخ.`,
            contactName: currentUser.name,
            contactPhone: currentUser.phone || '',
          });
        }
      }
    }
  }, [undeliveredQueue, nowMs, incidents, complexId, mosque.name, currentUser]);

  const totalJuz = useMemo(
    () => presentStudents.reduce((acc, s) => acc + parseJuzCount(s.track), 0),
    [presentStudents]
  );
  const fairTarget =
    presentTeachers.length > 0 ? Math.round(totalJuz / presentTeachers.length) : 0;

  const sahabaGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        sahabaName: string;
        teacherId: string | null;
        teacherName: string;
        teacherStatus: string;
        teacherMosque: string;
        studentsCount: number;
        totalJuz: number;
        students: UserProfile[];
        ages: number[];
        mosques: Set<string>;
      }
    >();

    // Seed from teachers who have temporaryHalqaName so empty/finished halaqat stay visible
    for (const t of allTeachers) {
      if (!t.temporaryHalqaName) continue;
      map.set(t.temporaryHalqaName, {
        sahabaName: t.temporaryHalqaName,
        teacherId: t.id,
        teacherName: t.name,
        teacherStatus: t.attendanceStatus || 'حاضر',
        teacherMosque: formatUserMosquesLabel(t, mosqueById, undefined, ''),
        studentsCount: 0,
        totalJuz: 0,
        students: [],
        ages: [],
        mosques: new Set<string>(),
      });
    }

    for (const stu of presentStudents) {
      if (!stu.temporaryHalqaName) continue;
      let grp = map.get(stu.temporaryHalqaName);
      if (!grp) {
        const t = stu.temporaryTeacherId
          ? teacherById.get(stu.temporaryTeacherId)
          : undefined;
        grp = {
          sahabaName: stu.temporaryHalqaName,
          teacherId: t?.id || null,
          teacherName: t?.name || '—',
          teacherStatus: t?.attendanceStatus || 'حاضر',
          teacherMosque: t ? formatUserMosquesLabel(t, mosqueById, undefined, '') : '',
          studentsCount: 0,
          totalJuz: 0,
          students: [],
          ages: [],
          mosques: new Set<string>(),
        };
        map.set(stu.temporaryHalqaName, grp);
      }
      grp.studentsCount += 1;
      grp.totalJuz += parseJuzCount(stu.track);
      grp.students.push(stu);
      if (typeof stu.age === 'number' && Number.isFinite(stu.age)) {
        grp.ages.push(stu.age);
      }
      if (stu.mosqueId) {
        grp.mosques.add(mosqueById.get(stu.mosqueId)?.name || 'مسجد');
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalJuz - a.totalJuz);
  }, [allTeachers, presentStudents, teacherById, mosqueById]);

  const unassignedTeachers = useMemo(() => {
    const assignedIds = new Set(sahabaGroups.map((g) => g.teacherId).filter(Boolean));
    return allTeachers.filter((t) => !assignedIds.has(t.id));
  }, [allTeachers, sahabaGroups]);

  const allCoordinators = useMemo(
    () =>
      allUsers.filter(
        (u) => (u.role === 'edu_coordinator' || u.role === 'coordinator') && u.isActive
      ),
    [allUsers]
  );

  const unassignedCoordinators = useMemo(() => {
    const activeAssignedIds = new Set<string>();
    for (const c of committees) {
      if (c.supervisorDecision === 'closed') continue;
      for (const id of c.memberIds || []) activeAssignedIds.add(id);
    }
    return allCoordinators.filter((coord) => !activeAssignedIds.has(coord.id));
  }, [allCoordinators, committees]);

  const lateStudentOptions = useMemo(
    () =>
      mosqueStudents
        .filter((s) => !s.temporaryHalqaName)
        .map((s) => ({
          value: s.id,
          label: s.name,
          subLabel: `${s.track || '5 أجزاء'} • ${s.attendanceStatus}`,
        })),
    [mosqueStudents]
  );

  const absentTeacherOptions = useMemo(
    () =>
      allTeachers
        .filter((t) =>
          allApprovedStudents.some((s) => s.temporaryTeacherId === t.id)
        )
        .map((t) => ({
          value: t.id,
          label: t.name,
          subLabel: `${t.attendanceStatus} • ${t.halqaName || 'معلم'}`,
        })),
    [allTeachers, allApprovedStudents]
  );

  const handleAssignArrivingTeacher = async (teacher: UserProfile) => {
    setLateTeacherAssigning(true);
    const res = await assignStudentsToNewlyArrivedTeacher({
      complexId,
      arrivingTeacher: teacher,
      allStudents: allApprovedStudents,
      allTeachers,
      createdById: currentUser.id,
    });
    setLateTeacherAssigning(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setHighlightedTeacherId(teacher.id);
    if (res.data) {
      onShowToast({
        type: 'success',
        text: `تم إسناد ${res.data.movedCount} طلاب (${res.data.totalJuz} جزء) لحلقة ${res.data.sahabaName} مع ${teacher.name} وبث مهام النقل للإداريين لحظياً.`,
      });
    }
    await onRefresh();
  };

  // Auto-navigate & execute calculation when arriving from Late Teacher Alert Banner
  useEffect(() => {
    if (phaseInfo.phase !== 'live' || !focusedTeacherId) return;
    if (processedFocusRef.current === focusedTeacherId) return;

    const targetTeacher = allTeachers.find((t) => t.id === focusedTeacherId);
    if (!targetTeacher) return;

    processedFocusRef.current = focusedTeacherId;
    setHighlightedTeacherId(focusedTeacherId);

    const hasExistingGroup = sahabaGroups.some((g) => g.teacherId === focusedTeacherId);
    if (!hasExistingGroup && sahabaGroups.length > 0) {
      void (async () => {
        await handleAssignArrivingTeacher(targetTeacher);
        onClearFocusedTeacher?.();
      })();
    } else {
      window.setTimeout(() => {
        const el = document.getElementById(`teacher-slot-${focusedTeacherId}`);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 150);
      onClearFocusedTeacher?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedTeacherId, phaseInfo.phase, allTeachers, sahabaGroups.length]);

  const handleAssignArrivingCoordinator = async (coord: UserProfile) => {
    setLateCoordAssigning(true);
    const res = await assignNewlyArrivedCoordinatorToCommittee({
      complexId,
      arrivingCoordinator: coord,
      allUsers,
      existingCommittees: committees,
      mosques: allMosques,
      createdById: currentUser.id,
    });
    setLateCoordAssigning(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر توزيع المنسق المتأخر.' });
      return;
    }
    if (res.data.mode === 'paired') {
      onShowToast({
        type: 'success',
        text: `تم ضم المنسق «${coord.name}» إلى لجنة «${res.data.committeeName}» المكتملة بنجاح.`,
      });
    } else {
      onShowToast({
        type: 'success',
        text:
          res.data.movedStudents > 0
            ? `تم فتح لجنة «${res.data.committeeName}» للمنسق «${coord.name}» وتوجيه ${res.data.movedStudents} طلاب من مساجد أخرى (جاري نقلهم عبر الإداريين).`
            : `تم فتح لجنة «${res.data.committeeName}» للمنسق «${coord.name}» وجاهزة لاستقبال طلاب من المساجد الأخرى.`,
      });
    }
    await onRefresh();
  };

  // Auto-execute when navigating from Late Coordinator Banner
  useEffect(() => {
    if (phaseInfo.phase !== 'live' || !focusedCoordId) return;
    if (processedCoordFocusRef.current === focusedCoordId) return;

    const targetCoord = allCoordinators.find((c) => c.id === focusedCoordId);
    if (!targetCoord) return;

    processedCoordFocusRef.current = focusedCoordId;
    void (async () => {
      await handleAssignArrivingCoordinator(targetCoord);
      onClearFocusedCoord?.();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedCoordId, phaseInfo.phase, allCoordinators.length]);

  useEffect(() => {
    if (!highlightedTeacherId) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`teacher-slot-${highlightedTeacherId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => window.clearTimeout(t);
  }, [highlightedTeacherId, sahabaGroups.length]);

  const handleMarkDelivered = async (student: UserProfile) => {
    const res = await markStudentDeliveredToHalqa(student.id);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم تأكيد تسليم ${student.name} إلى حلقة ${student.temporaryHalqaName}.`,
    });
    await onRefresh();
  };

  const handleAssignLateStudent = async () => {
    const stu = mosqueStudents.find((s) => s.id === lateStudentId);
    if (!stu) return;
    setBusy(true);
    const res = await assignSingleLateStudent({
      complexId,
      student: stu,
      allStudents: allApprovedStudents,
      presentTeachers,
    });
    setBusy(false);

    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر توزيع الطالب المتأخر.' });
      return;
    }
    onShowToast({
      type: 'success',
      text: `وجّه الطالب المتأخر إلى حلقة ${res.data.sahabaName} مع ${res.data.teacherName}.`,
    });
    setLateStudentId('');
    await onRefresh();
  };

  const handleRebalanceTeacher = async () => {
    const teacher = allTeachers.find((t) => t.id === absentTeacherId);
    if (!teacher) return;
    setBusy(true);
    const res = await rebalanceLateTeacherStudents({
      complexId,
      absentTeacher: teacher,
      allStudents: allApprovedStudents,
      presentTeachers,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم إعادة توزيع ${res.data || 0} طلاب من حلقة ${teacher.name} وإصدار مهام توجيه لحظية.`,
    });
    setAbsentTeacherId('');
    await onRefresh();
  };

  // Rule 1: Admin Staff cannot open Allocation until Quran Day starts
  if (phaseInfo.phase !== 'live') {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 sm:p-10 flex flex-col items-center text-center gap-4">
        <span className="w-16 h-16 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
          <span className="material-symbols-outlined text-[34px]">lock_clock</span>
        </span>
        <div className="flex flex-col gap-1.5 max-w-lg">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            قسم التوزيع لا يفتح إلا عند بداية اليوم القرآني
          </h2>
          <p className="text-body-md text-light-on-surface-variant">
            يتم فتح هذا القسم تلقائياً فور انطلاق اليوم القرآني، وبعد قيام المشرف التعليمي بتشغيل التوزيع ستظهر حلقات اليوم القرآني والطلاب مباشرة لتنظيمهم وتسليمهم.
          </p>
        </div>
        <span className={`px-4 py-1.5 rounded-full font-label text-label-md ${phaseInfo.badgeClass}`}>
          {phaseInfo.badgeText}
        </span>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Live Read-Only Summary (Distribution triggered strictly by Educational Supervisor) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            التوزيع العادل بالأجزاء على حلقات الصحابة
          </h2>
          <p className="text-body-sm text-light-on-surface-variant">
            إجمالي أجزاء الحاضرين:{' '}
            <strong className="font-mono text-light-primary">{totalJuz}</strong> جزءاً • المعلمون الحاضرون:{' '}
            <strong className="font-mono text-light-primary">{presentTeachers.length}</strong> • النصاب التقريبي للمعلم:{' '}
            <strong className="font-mono text-success">{fairTarget}</strong> جزءاً
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {sahabaGroups.length === 0 ? (
            <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
              <span className="material-symbols-outlined text-[18px] animate-spin">
                progress_activity
              </span>
              <span>بانتظار بدء التوزيع من المشرف التعليمي</span>
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full font-label text-label-md ${
                distributionConfirmed
                  ? 'bg-success-container text-on-success-container border border-success/30'
                  : 'bg-info-container text-on-info-container'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">
                {distributionConfirmed ? 'verified' : 'hub'}
              </span>
              <span>
                {distributionConfirmed
                  ? 'تم اعتماد التوزيع (قراءة مفتوحة للمعلمين)'
                  : 'تم التوزيع المبدئي — بانتظار اعتماد المشرف التعليمي'}
              </span>
            </span>
          )}
        </div>
      </section>

      {(lateTeacherAssigning || lateCoordAssigning) && (
        <section className="px-4 py-3.5 rounded-md bg-info-container text-on-info-container border border-light-primary/25 flex items-center gap-3">
          <span className="material-symbols-outlined text-[22px] animate-spin shrink-0">
            progress_activity
          </span>
          <span className="font-label text-label-md">
            {lateCoordAssigning
              ? 'جارٍ توزيع المنسق التعليمي في اللجان ونقل الطلاب من مساجد أخرى وبث المهام لحظياً...'
              : 'جارٍ حساب أنصبة الأجزاء وإسناد الطلاب للمعلم المتأخر وتحديث المهام لحظياً...'}
          </span>
        </section>
      )}

      {sahabaGroups.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[36px] text-light-primary">
            hourglass_top
          </span>
          <h3 className="font-headline text-title-md text-light-on-surface">
            بانتظار تشغيل التوزيع من المشرف التعليمي
          </h3>
          <p className="text-body-md text-light-on-surface-variant max-w-lg">
            يتولى المشرف التعليمي تشغيل التوزيع العادل من لوحته بعد مراجعة حضور المساجد. فور الضغط على توزيع ستظهر الحلقات والطلاب هنا تلقائياً بدون تحديث الصفحة.
          </p>
        </section>
      ) : null}

      {/* Animated Mosque Undelivered Queue ("لم يوزعوا بعد") */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              لم يوزعوا بعد — طلاب {mosque.name} ({undeliveredQueue.length})
            </h3>
            <span className="text-body-sm text-light-on-surface-variant">
              اضغط «تم» فور إيصال الطالب للشيخ ليختفي من قائمة الانتظار تلقائياً
            </span>
          </div>
        </div>

        {undeliveredQueue.length === 0 ? (
          <div className="p-6 text-center text-body-md text-light-on-surface-variant bg-light-surface-container-low/50 rounded">
            تم تسليم جميع طلاب مسجدك الموزعين لحلقات الصحابة بنجاح.
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <AnimatePresence initial={false}>
              {undeliveredQueue.map((stu) => {
                const assignedTeacher = stu.temporaryTeacherId
                  ? teacherById.get(stu.temporaryTeacherId)
                  : undefined;
                const elapsedMins = stu.deliveryVerifiedAt
                  ? Math.max(0, Math.floor((nowMs - new Date(stu.deliveryVerifiedAt).getTime()) / 60000))
                  : 0;
                return (
                  <motion.div
                    key={stu.id}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: -30 }}
                    transition={{ duration: 0.2 }}
                    className="p-3.5 rounded border border-light-outline-variant bg-light-surface-container-low/70 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="flex flex-col gap-0.5">
                      <div className="flex items-center gap-2">
                        <strong className="text-body-md text-light-on-surface">
                          {stu.name}
                        </strong>
                        <span className="px-2 py-0.5 rounded bg-info-container text-on-info-container font-label text-[12px]">
                          حلقة {stu.temporaryHalqaName}
                        </span>
                        {elapsedMins >= 5 && (
                          <span className="px-2 py-0.5 rounded bg-light-error-container text-light-on-error-container font-label text-[12px]">
                            تأخر تسليم (+{elapsedMins} د)
                          </span>
                        )}
                      </div>
                      <span className="text-body-sm text-light-on-surface-variant">
                        الشيخ المستلم: {assignedTeacher?.name || 'غير محدد'} • المسار: {stu.track || '—'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleMarkDelivered(stu)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-95 shrink-0"
                    >
                      <span className="material-symbols-outlined text-[18px]">check</span>
                      <span>تم التسليم</span>
                    </button>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </section>

      {/* Late Student & Late Teacher Handling */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <h3 className="font-headline text-title-md text-light-on-surface">
            توزيع طالب متأخر عن الحضور
          </h3>
          <p className="text-body-sm text-light-on-surface-variant">
            يُلحق الطالب المتأخر تلقائياً بأقل حلقة في مجموع الأجزاء (مع تفعيل مؤقت 5 دقائق لتسليمه).
          </p>
          <AppSelect
            value={lateStudentId}
            onChange={setLateStudentId}
            options={lateStudentOptions}
            searchable
            placeholder="اختر الطالب المتأخر من مسجدك..."
          />
          <button
            type="button"
            disabled={busy || !lateStudentId}
            onClick={handleAssignLateStudent}
            className="self-start px-4 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50"
          >
            تحضير وتوزيع الطالب المتأخر
          </button>
        </div>

        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <h3 className="font-headline text-title-md text-light-on-surface">
            معالجة تأخر معلم وإعادة إسناد طلابه
          </h3>
          <p className="text-body-sm text-light-on-surface-variant">
            يعيد توزيع طلاب المعلم المتأخر بعدل الأجزاء مع إصدار مهام توجيه لحظية للإداريين.
          </p>
          <AppSelect
            value={absentTeacherId}
            onChange={setAbsentTeacherId}
            options={absentTeacherOptions}
            searchable
            placeholder="اختر المعلم المتأخر..."
          />
          <button
            type="button"
            disabled={busy || !absentTeacherId}
            onClick={handleRebalanceTeacher}
            className="self-start px-4 py-2.5 min-h-[44px] rounded-sm bg-warning text-white font-label text-label-md disabled:opacity-50"
          >
            إعادة توزيع الطلاب الآن
          </button>
        </div>
      </section>

      {/* Teacher Distribution Cards — shows each teacher, Sahaba halqa, arrival status, and age-clustered students underneath */}
      {sahabaGroups.length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-headline text-headline-sm text-light-on-surface">
                توزيع المعلمين وحلقاتهم والطلاب المختارين ({sahabaGroups.length} حلقة)
              </h3>
              <p className="text-body-sm text-light-on-surface-variant">
                يظهر تحت كل معلم طلابه الموزّعون بالطريقة العشوائية المنظمة مع مراعاة تقارب الأعمار
              </p>
            </div>
            {unassignedTeachers.length > 0 && (
              <span className="px-3 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
                معلمون غير موزعين (متأخر/غائب): {unassignedTeachers.length}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sahabaGroups.map((g) => {
              const minAge = g.ages.length > 0 ? Math.min(...g.ages) : null;
              const maxAge = g.ages.length > 0 ? Math.max(...g.ages) : null;
              const isLate = g.teacherStatus === 'متأخر';
              const isAbsent = g.teacherStatus === 'غائب';
              const isFocused = Boolean(g.teacherId && g.teacherId === highlightedTeacherId);
              return (
                <article
                  key={g.sahabaName}
                  id={g.teacherId ? `teacher-slot-${g.teacherId}` : undefined}
                  className={`bg-light-surface-container-lowest/95 rounded-md p-4 flex flex-col gap-3 transition-all ${
                    isFocused
                      ? 'border-2 border-light-primary ring-4 ring-light-primary/20 shadow-md'
                      : 'border border-light-outline-variant'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 border-b border-light-outline-variant pb-2.5">
                    <div className="min-w-0">
                      <h4 className="font-headline text-title-md text-light-primary truncate">
                        حلقة {g.sahabaName}
                      </h4>
                      <span className="text-body-sm font-medium text-light-on-surface block truncate">
                        {g.teacherName}
                      </span>
                      {g.teacherMosque && (
                        <span className="text-label-sm text-light-on-surface-variant block">
                          {g.teacherMosque}
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-label-sm font-label shrink-0 ${
                        isAbsent
                          ? 'bg-light-error-container text-light-on-error-container'
                          : isLate
                          ? 'bg-warning-container text-on-warning-container'
                          : 'bg-success-container text-on-success-container'
                      }`}
                    >
                      {g.teacherStatus}
                    </span>
                  </div>

                  {(() => {
                    const tObj = g.teacherId ? teacherById.get(g.teacherId) : undefined;
                    if (!tObj?.activeRecitingStudentId) return null;
                    const recStu = allUsers.find((u) => u.id === tObj.activeRecitingStudentId);
                    if (!recStu) return null;
                    return (
                      <div className="px-2.5 py-1.5 rounded-sm bg-success-container/70 text-on-success-container border border-success/25 text-label-sm flex items-center gap-1.5">
                        <span className="material-symbols-outlined text-[15px] animate-pulse shrink-0">
                          menu_book
                        </span>
                        <span className="truncate">
                          يسمّع الآن لـ <strong>{recStu.name}</strong>
                          {tObj.activeRecitingSurah ? ` — ${tObj.activeRecitingSurah}` : ''}
                          {tObj.activeRecitingPage ? ` (ص ${tObj.activeRecitingPage})` : ''}
                        </span>
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center gap-2 text-label-sm font-label">
                    <span className="px-2 py-0.5 rounded bg-info-container/60 text-on-info-container tabular-nums">
                      {g.studentsCount} طلاب
                    </span>
                    <span className="px-2 py-0.5 rounded bg-success-container/70 text-on-success-container tabular-nums">
                      {g.totalJuz} جزء
                    </span>
                    {minAge !== null && maxAge !== null && (
                      <span className="px-2 py-0.5 rounded bg-light-surface-container text-light-on-surface-variant tabular-nums">
                        الأعمار: {minAge === maxAge ? `${minAge} سنة` : `${minAge}–${maxAge} سنة`}
                      </span>
                    )}
                  </div>

                  {g.students.length === 0 ? (
                    <div className="p-2.5 rounded-sm bg-success-container/40 border border-success/25 text-label-sm text-light-on-surface-variant">
                      فرغت الحلقة من الطلاب أو بانتظار طلاب منقولين من باقي الحلقات.
                    </div>
                  ) : (
                    <div className="mr-2 border-r-2 border-light-primary/35 flex flex-col gap-1.5 py-0.5">
                      {g.students
                        .slice()
                        .sort((a, b) => (a.age || 99) - (b.age || 99))
                        .map((stu) => {
                          const tr = latestTransferByStudent.get(stu.id);
                          const isReturning = stu.committeeTransferStatus === 'returning';
                          const isTransferring =
                            isReturning ||
                            tr?.status === 'transferring' ||
                            stu.committeeTransferStatus === 'transferring';
                          const isCompletedTransfer =
                            !isTransferring &&
                            (tr?.status === 'completed' || (Boolean(tr) && stu.lateDelivered));
                          return (
                            <div
                              key={stu.id}
                              className="relative flex items-center justify-between gap-2 pr-4 text-body-sm"
                            >
                              <span
                                className={`absolute -right-[6px] w-2.5 h-2.5 rounded-full border-2 border-light-surface-container-lowest ${
                                  stu.lateDelivered ? 'bg-success' : 'bg-light-primary'
                                }`}
                              />
                              <div className="min-w-0">
                                <span className="font-medium text-light-on-surface block truncate">
                                  {stu.name}
                                  {stu.age ? (
                                    <span className="text-light-on-surface-variant font-normal">
                                      {' '}
                                      ({stu.age} سنة)
                                    </span>
                                  ) : null}
                                </span>
                                <span className="text-[11px] text-light-on-surface-variant block truncate">
                                  {stu.mosqueId ? mosqueById.get(stu.mosqueId)?.name : ''} •{' '}
                                  {stu.track || '5 أجزاء'}
                                </span>
                              </div>
                              {isTransferring ? (
                                <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-label shrink-0 animate-pulse">
                                  {isReturning
                                    ? `جاري النقل ← ${
                                        stu.assignedCommittee ||
                                        (stu.temporaryHalqaName ? `حلقة ${stu.temporaryHalqaName}` : 'حلقته')
                                      }`
                                    : stu.assignedCommittee
                                    ? `جاري النقل ← ${
                                        stu.assignedCommittee.startsWith('حلقة') ||
                                        stu.assignedCommittee.startsWith('لجنة')
                                          ? stu.assignedCommittee
                                          : `لجنة ${stu.assignedCommittee}`
                                      }`
                                    : 'جاري النقل'}
                                </span>
                              ) : isCompletedTransfer ? (
                                <span className="px-2 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-label shrink-0">
                                  تم النقل
                                </span>
                              ) : stu.lateDelivered ? (
                                <span className="material-symbols-outlined text-[16px] text-success shrink-0" title="تم التسليم">
                                  check_circle
                                </span>
                              ) : (
                                <span className="text-[11px] text-warning shrink-0">بانتظار</span>
                              )}
                            </div>
                          );
                        })}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {unassignedTeachers.length > 0 && (
            <div className="bg-light-surface-container-lowest/95 border border-warning/30 rounded-md p-4 flex flex-col gap-3">
              <span className="font-label text-label-md text-warning">
                معلمون لم يُوزّعوا بعد ({unassignedTeachers.length}) — عند حضور أي معلم متأخر اضغط لإسناد طلابه تلقائياً:
              </span>
              <div className="flex flex-wrap gap-2">
                {unassignedTeachers.map((t) => {
                  const isPresent =
                    t.attendanceStatus === 'حاضر' || t.attendanceStatus === 'متأخر';
                  const mName = formatUserMosquesLabel(t, mosqueById, undefined, '');
                  return (
                    <div
                      key={t.id}
                      id={`teacher-slot-${t.id}`}
                      className={`px-3 py-2 rounded-sm border flex flex-wrap items-center gap-2 text-body-sm ${
                        highlightedTeacherId === t.id
                          ? 'bg-info-container border-light-primary ring-2 ring-light-primary/25'
                          : 'bg-light-surface-container-low border-light-outline-variant'
                      }`}
                    >
                      <span className="font-medium text-light-on-surface">
                        {t.name} {mName ? `(${mName})` : ''}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-label ${
                          t.attendanceStatus === 'حاضر'
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {t.attendanceStatus}
                      </span>
                      {isPresent && (
                        <button
                          type="button"
                          disabled={lateTeacherAssigning}
                          onClick={() => handleAssignArrivingTeacher(t)}
                          className="px-2.5 py-1 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-50"
                        >
                          إسناد طلاب له الآن
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {unassignedCoordinators.length > 0 && (
            <div className="bg-light-surface-container-lowest/95 border border-light-primary/35 rounded-md p-4 flex flex-col gap-3">
              <span className="font-label text-label-md text-light-primary">
                منسقون تعليميون غير موزعين على اللجان ({unassignedCoordinators.length}) — عند حضور أي منسق متأخر اضغط لتوزيعه في اللجان فوراً:
              </span>
              <div className="flex flex-wrap gap-2">
                {unassignedCoordinators.map((coord) => {
                  const isPresent =
                    coord.attendanceStatus === 'حاضر' || coord.attendanceStatus === 'متأخر';
                  const mName = formatUserMosquesLabel(coord, mosqueById, undefined, '');
                  return (
                    <div
                      key={coord.id}
                      className="px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center gap-2 text-body-sm"
                    >
                      <span className="font-medium text-light-on-surface">
                        {coord.name} {mName ? `(${mName})` : ''}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-label ${
                          isPresent
                            ? 'bg-success-container text-on-success-container'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {coord.attendanceStatus}
                      </span>
                      {isPresent && (
                        <button
                          type="button"
                          disabled={lateCoordAssigning}
                          onClick={() => handleAssignArrivingCoordinator(coord)}
                          className="px-2.5 py-1 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-50"
                        >
                          توزيع المنسق في لجنة الآن
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
