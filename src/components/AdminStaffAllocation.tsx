import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseJuzCount } from '../data/sahabaNames';
import {
  assignSingleLateStudent,
  createAdminIncident,
  markStudentDeliveredToHalqa,
  rebalanceLateTeacherStudents,
  runJuzBalancedAllocation,
  setQuranDayDistributionConfirmed,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  MosqueRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';

interface AdminStaffAllocationProps {
  complexId: string;
  currentUser: UserProfile;
  mosque: MosqueRecord;
  allMosques: MosqueRecord[];
  allUsers: UserProfile[];
  incidents: AdminIncidentRecord[];
  nowMs: number;
  distributionConfirmed?: boolean;
  onGoToAttendance: () => void;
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
  incidents,
  nowMs,
  distributionConfirmed = false,
  onGoToAttendance,
  onRefresh,
  onShowToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [lateStudentId, setLateStudentId] = useState('');
  const [absentTeacherId, setAbsentTeacherId] = useState('');
  const escalatedIdsRef = useRef<Set<string>>(new Set());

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
    () => allApprovedStudents.filter((s) => s.attendanceStatus === 'حاضر'),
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
    () => allTeachers.filter((t) => t.attendanceStatus === 'حاضر'),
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

  const pendingMosques = useMemo(
    () => allMosques.filter((m) => !m.attendanceFinalized),
    [allMosques]
  );
  const allFinalized = allMosques.length > 0 && pendingMosques.length === 0;

  // Mosque students assigned to a Sahaba Halqa and waiting for physical delivery ("تم")
  const undeliveredQueue = useMemo(
    () =>
      mosqueStudents.filter(
        (s) =>
          s.attendanceStatus === 'حاضر' &&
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
          teacherMosque: t?.mosqueId ? mosqueById.get(t.mosqueId)?.name || '' : '',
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
  }, [presentStudents, teacherById, mosqueById]);

  const unassignedTeachers = useMemo(() => {
    const assignedIds = new Set(sahabaGroups.map((g) => g.teacherId).filter(Boolean));
    return allTeachers.filter((t) => !assignedIds.has(t.id));
  }, [allTeachers, sahabaGroups]);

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

  const handleRunAllocation = async () => {
    setBusy(true);
    const res = await runJuzBalancedAllocation({
      complexId,
      students: presentStudents,
      teachers: presentTeachers,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم إجراء التوزيع العادل بالأجزاء على ${res.data} طالباً وربطهم بأسماء الصحابة.`,
    });
    await onRefresh();
  };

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

  if (!allFinalized) {
    return (
      <div className="flex flex-col gap-5">
        <section className="bg-warning-container/70 text-on-warning-container border border-warning/30 rounded-md p-6 sm:p-8 flex flex-col items-center text-center gap-4">
          <span className="material-symbols-outlined text-[42px]">hourglass_top</span>
          <h2 className="font-headline text-headline-md">
            بانتظار اكتمال تحضير الإداريين الباقين
          </h2>
          <p className="text-body-md max-w-xl">
            يبدأ التوزيع العادل للطلاب على حلقات الصحابة بعد اعتماد تحضير كافة مساجد المجمع لضمان تكافؤ نصاب الأجزاء وعدم تكدس الطلاب.
          </p>

          <div className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-right mt-2">
            {allMosques.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded bg-light-surface-container-lowest/95 border border-light-outline-variant flex items-center justify-between gap-2 text-light-on-surface"
              >
                <span className="font-label text-label-md truncate">{m.name}</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[12px] font-label shrink-0 ${
                    m.attendanceFinalized
                      ? 'bg-success-container text-on-success-container'
                      : 'bg-warning-container text-on-warning-container'
                  }`}
                >
                  {m.attendanceFinalized ? 'تم الاعتماد' : 'قيد التحضير'}
                </span>
              </div>
            ))}
          </div>

          {!mosque.attendanceFinalized && (
            <button
              type="button"
              onClick={onGoToAttendance}
              className="px-5 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
            >
              الانتقال لاعتماد تحضير {mosque.name}
            </button>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Allocation Summary & Trigger */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            التوزيع العادل بالأجزاء على حلقات الصحابة
          </h2>
          <p className="text-body-sm text-light-on-surface-variant">
            إجمالي أجزاء الحاضرين:{' '}
            <strong className="font-mono text-light-primary">{totalJuz}</strong> جزءاً • المعلمون الحاضرون:{' '}
            <strong className="font-mono text-light-primary">{presentTeachers.length}</strong> • النصاب التقريبي للمعلم:{' '}
            <strong className="font-mono text-success">{fairTarget}</strong> جزءاً • توزيع عشوائي منظم يراعي{' '}
            <strong className="text-light-primary">تقارب أعمار الطلاب</strong> ومنع تكرار معلم الحلقة الأصلي ودمج المساجد.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleRunAllocation}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]">hub</span>
            <span>{busy ? 'جارٍ التوزيع...' : 'تشغيل / تحديث التوزيع العادل'}</span>
          </button>

          {sahabaGroups.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                const next = !distributionConfirmed;
                const res = await setQuranDayDistributionConfirmed(complexId, next);
                setBusy(false);
                if (res.error) {
                  onShowToast({ type: 'error', text: res.error });
                  return;
                }
                onShowToast({
                  type: 'success',
                  text: next
                    ? 'تم تأكيد «تم التوزيع» — فُتح تبويب «قراءة» الآن لجميع المعلمين.'
                    : 'تم إيقاف تبويب «قراءة» مؤقتاً حتى إعادة تأكيد التوزيع.',
                });
                await onRefresh();
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-sm font-label text-label-md disabled:opacity-60 ${
                distributionConfirmed
                  ? 'bg-success-container text-on-success-container border border-success/30'
                  : 'bg-success text-on-success hover:opacity-95'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">
                {distributionConfirmed ? 'verified' : 'check_circle'}
              </span>
              <span>
                {distributionConfirmed
                  ? 'تم التوزيع (تبويب قراءة مفتوح)'
                  : 'تم التوزيع (فتح قراءة للمعلمين)'}
              </span>
            </button>
          )}
        </div>
      </section>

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
              return (
                <article
                  key={g.sahabaName}
                  className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3"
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

                  <div className="mr-2 border-r-2 border-light-primary/35 flex flex-col gap-1.5 py-0.5">
                    {g.students
                      .slice()
                      .sort((a, b) => (a.age || 99) - (b.age || 99))
                      .map((stu) => (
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
                          {stu.lateDelivered ? (
                            <span className="material-symbols-outlined text-[16px] text-success shrink-0" title="تم التسليم">
                              check_circle
                            </span>
                          ) : (
                            <span className="text-[11px] text-warning shrink-0">بانتظار</span>
                          )}
                        </div>
                      ))}
                  </div>
                </article>
              );
            })}
          </div>

          {unassignedTeachers.length > 0 && (
            <div className="bg-light-surface-container-lowest/95 border border-warning/30 rounded-md p-4 flex flex-col gap-2">
              <span className="font-label text-label-md text-warning">
                معلمون لم يُوزّعوا بعد (متأخرون / غائبون — عند حضورهم أعد التوزيع أو ألحق بهم طلاباً):
              </span>
              <div className="flex flex-wrap gap-2">
                {unassignedTeachers.map((t) => (
                  <span
                    key={t.id}
                    className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-body-sm"
                  >
                    {t.name} ({t.attendanceStatus})
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
