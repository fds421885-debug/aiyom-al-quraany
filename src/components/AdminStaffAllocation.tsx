import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { parseJuzCount } from '../data/sahabaNames';
import {
  assignSingleLateStudent,
  createAdminIncident,
  markStudentDeliveredToHalqa,
  rebalanceLateTeacherStudents,
  runJuzBalancedAllocation,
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
        teacherName: string;
        studentsCount: number;
        totalJuz: number;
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
          teacherName: t?.name || '—',
          studentsCount: 0,
          totalJuz: 0,
          mosques: new Set<string>(),
        };
        map.set(stu.temporaryHalqaName, grp);
      }
      grp.studentsCount += 1;
      grp.totalJuz += parseJuzCount(stu.track);
      if (stu.mosqueId) {
        grp.mosques.add(mosqueById.get(stu.mosqueId)?.name || 'مسجد');
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalJuz - a.totalJuz);
  }, [presentStudents, teacherById, mosqueById]);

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
            <strong className="font-mono text-success">{fairTarget}</strong> جزءاً • منع تكرار معلم الحلقة الأصلي ودمج المساجد.
          </p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleRunAllocation}
          className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
        >
          <span className="material-symbols-outlined text-[18px]">hub</span>
          <span>{busy ? 'جارٍ التوزيع...' : 'تشغيل / تحديث التوزيع العادل'}</span>
        </button>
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

      {/* Sahaba Halaqat Distribution Overview */}
      {sahabaGroups.length > 0 && (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
          <div className="px-5 py-4 border-b border-light-outline-variant">
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              ملخص توزيع الأجزاء على حلقات الصحابة ({sahabaGroups.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
                <tr>
                  <th className="px-4 py-3 font-medium">اسم الحلقة (الصحابي)</th>
                  <th className="px-4 py-3 font-medium">المعلم المستضيف</th>
                  <th className="px-4 py-3 font-medium">عدد الطلاب</th>
                  <th className="px-4 py-3 font-medium">إجمالي الأجزاء</th>
                  <th className="px-4 py-3 font-medium">المساجد المدمجة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant text-body-md">
                {sahabaGroups.map((g) => (
                  <tr key={g.sahabaName}>
                    <td className="px-4 py-3 font-medium text-light-primary">
                      حلقة {g.sahabaName}
                    </td>
                    <td className="px-4 py-3">{g.teacherName}</td>
                    <td className="px-4 py-3 font-mono tabular-nums">{g.studentsCount}</td>
                    <td className="px-4 py-3 font-mono tabular-nums font-semibold text-success">
                      {g.totalJuz} جزء
                    </td>
                    <td className="px-4 py-3 text-body-sm text-light-on-surface-variant">
                      {Array.from(g.mosques).join('، ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
