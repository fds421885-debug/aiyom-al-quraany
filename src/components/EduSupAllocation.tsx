import React, { useMemo, useState } from 'react';
import { formatMushafAmount } from '../data/madinahMushafData';
import { parseJuzCount } from '../data/sahabaNames';
import {
  autoDistributeCoordinatorCommittees,
  runJuzBalancedAllocation,
  setQuranDayDistributionConfirmed,
  setQuranDayDistributionStatus,
  transferStudentBetweenSahabaHalaqat,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  StudentTransferRecord,
  UserProfile,
} from '../types';
import {
  formatUserMosquesLabel,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { ModalShell } from './ModalShell';

interface EduSupAllocationProps {
  complexId: string;
  currentUserId: string;
  mosques: MosqueRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  schedule: QuranDayScheduleRecord | null;
  transfers: StudentTransferRecord[];
  phaseInfo: QuranDayPhaseInfo;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

function getStudentCalculatedJuz(stu: UserProfile): number {
  if (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0) {
    return Number((stu.planPagesCount / 20).toFixed(1));
  }
  return parseJuzCount(stu.track);
}

function formatRecitationAmount(stu: UserProfile): string {
  if (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0) {
    return formatMushafAmount(stu.planPagesCount).label;
  }
  return stu.track || '5 أجزاء';
}

export const EduSupAllocation: React.FC<EduSupAllocationProps> = ({
  complexId,
  currentUserId,
  mosques,
  committees,
  users,
  schedule,
  transfers,
  phaseInfo,
  onRefresh,
  onShowToast,
}) => {
  const [busy, setBusy] = useState(false);
  const [transferStudent, setTransferStudent] = useState<UserProfile | null>(null);
  const [targetTeacherId, setTargetTeacherId] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);
  const [pullTargetHalqa, setPullTargetHalqa] = useState<{
    sahabaName: string;
    teacherId: string;
    teacherName: string;
    remainingCount: number;
    remainingJuz: number;
  } | null>(null);
  const [pullStudentId, setPullStudentId] = useState('');
  const [pullBusy, setPullBusy] = useState(false);
  const [expandedMosques, setExpandedMosques] = useState<Record<string, boolean>>({});

  const distributionConfirmed = Boolean(schedule?.distributionConfirmed);

  const allApprovedStudents = useMemo(
    () =>
      users.filter(
        (u) =>
          u.role === 'student' &&
          u.tripApproved !== false &&
          !u.returnedAt
      ),
    [users]
  );

  const presentStudents = useMemo(
    () =>
      allApprovedStudents.filter(
        (s) => s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر'
      ),
    [allApprovedStudents]
  );

  const allTeachers = useMemo(
    () => users.filter((u) => u.role === 'teacher'),
    [users]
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
    () => new Map(mosques.map((m) => [m.id, m])),
    [mosques]
  );

  // Latest transfer record per student (sorted newest first)
  const latestTransferByStudent = useMemo(() => {
    const map = new Map<string, StudentTransferRecord>();
    const sorted = [...transfers].sort(
      (a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime()
    );
    for (const tr of sorted) {
      if (!map.has(tr.studentId)) {
        map.set(tr.studentId, tr);
      }
    }
    return map;
  }, [transfers]);

  const totalJuz = useMemo(
    () => Number(presentStudents.reduce((acc, s) => acc + getStudentCalculatedJuz(s), 0).toFixed(1)),
    [presentStudents]
  );

  const fairTarget =
    presentTeachers.length > 0
      ? Number((totalJuz / presentTeachers.length).toFixed(1))
      : 0;

  const isStudentFinishedInHalqa = (stu: UserProfile): boolean =>
    Boolean(
      stu.hasTested ||
        stu.recitationStatus === 'سمّع كاملاً' ||
        stu.committeeTransferStatus === 'arrived'
    );

  const sahabaGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        sahabaName: string;
        teacherId: string | null;
        teacherName: string;
        teacherStatus: string;
        teacherMosque: string;
        students: UserProfile[];
        remainingStudents: UserProfile[];
        finishedStudents: UserProfile[];
        totalJuz: number;
        remainingJuz: number;
      }
    >();

    // 1. Seed from teachers who have temporaryHalqaName so empty/finished halaqat NEVER vanish
    for (const t of allTeachers) {
      if (!t.temporaryHalqaName) continue;
      map.set(t.temporaryHalqaName, {
        sahabaName: t.temporaryHalqaName,
        teacherId: t.id,
        teacherName: t.name,
        teacherStatus: t.attendanceStatus || 'حاضر',
        teacherMosque: formatUserMosquesLabel(t, mosqueById, undefined, ''),
        students: [],
        remainingStudents: [],
        finishedStudents: [],
        totalJuz: 0,
        remainingJuz: 0,
      });
    }

    // 2. Also ensure any halqa that had returned students stays visible even if 0 active students remain
    for (const u of users) {
      if (u.role !== 'student' || !u.temporaryHalqaName) continue;
      if (!map.has(u.temporaryHalqaName)) {
        const t = u.temporaryTeacherId ? teacherById.get(u.temporaryTeacherId) : undefined;
        map.set(u.temporaryHalqaName, {
          sahabaName: u.temporaryHalqaName,
          teacherId: t?.id || u.temporaryTeacherId || null,
          teacherName: t?.name || 'غير محدد',
          teacherStatus: t?.attendanceStatus || 'حاضر',
          teacherMosque: t ? formatUserMosquesLabel(t, mosqueById, undefined, '') : '',
          students: [],
          remainingStudents: [],
          finishedStudents: [],
          totalJuz: 0,
          remainingJuz: 0,
        });
      }
    }

    // 3. Populate approved non-returned students into their halqa buckets
    for (const stu of allApprovedStudents) {
      if (!stu.temporaryHalqaName) continue;
      let grp = map.get(stu.temporaryHalqaName);
      if (!grp) {
        const t = stu.temporaryTeacherId
          ? teacherById.get(stu.temporaryTeacherId)
          : undefined;
        grp = {
          sahabaName: stu.temporaryHalqaName,
          teacherId: t?.id || stu.temporaryTeacherId || null,
          teacherName: t?.name || 'غير محدد',
          teacherStatus: t?.attendanceStatus || 'حاضر',
          teacherMosque: t ? formatUserMosquesLabel(t, mosqueById, undefined, '') : '',
          students: [],
          remainingStudents: [],
          finishedStudents: [],
          totalJuz: 0,
          remainingJuz: 0,
        };
        map.set(stu.temporaryHalqaName, grp);
      }
      const stuJuz = getStudentCalculatedJuz(stu);
      grp.students.push(stu);
      grp.totalJuz = Number((grp.totalJuz + stuJuz).toFixed(1));
      if (isStudentFinishedInHalqa(stu)) {
        grp.finishedStudents.push(stu);
      } else {
        grp.remainingStudents.push(stu);
        grp.remainingJuz = Number((grp.remainingJuz + stuJuz).toFixed(1));
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      // Show active/remaining load first, then finished/empty halaqat
      if (b.remainingJuz !== a.remainingJuz) return b.remainingJuz - a.remainingJuz;
      if (b.remainingStudents.length !== a.remainingStudents.length) {
        return b.remainingStudents.length - a.remainingStudents.length;
      }
      return b.totalJuz - a.totalJuz;
    });
  }, [allTeachers, users, allApprovedStudents, teacherById, mosqueById]);

  const finishedOrEmptyCount = useMemo(
    () => sahabaGroups.filter((g) => g.remainingStudents.length === 0).length,
    [sahabaGroups]
  );

  const transferTargetOptions = useMemo(() => {
    if (!transferStudent) return [];
    return sahabaGroups
      .filter((g) => g.teacherId && g.teacherId !== transferStudent.temporaryTeacherId)
      .map((g) => ({
        value: g.teacherId!,
        label: `حلقة ${g.sahabaName} — ${g.teacherName}`,
        subLabel:
          g.remainingStudents.length === 0
            ? `0 طلاب متبقين (متاحة للاستقبال) • أنهى ${g.finishedStudents.length}`
            : `${g.remainingJuz} جزء متبقٍ • ${g.remainingStudents.length} طلاب متبقين`,
      }));
  }, [sahabaGroups, transferStudent]);

  const pullCandidateOptions = useMemo(() => {
    if (!pullTargetHalqa) return [];
    const targetTeacher = teacherById.get(pullTargetHalqa.teacherId);
    const groupByTeacherId = new Map(
      sahabaGroups
        .filter((g) => g.teacherId)
        .map((g) => [g.teacherId!, g])
    );

    return allApprovedStudents
      .filter(
        (stu) =>
          stu.temporaryHalqaName &&
          stu.temporaryTeacherId &&
          stu.temporaryTeacherId !== pullTargetHalqa.teacherId &&
          !isStudentFinishedInHalqa(stu) &&
          stu.committeeTransferStatus !== 'transferring' &&
          stu.committeeTransferStatus !== 'returning'
      )
      .sort((a, b) => {
        const gA = a.temporaryTeacherId ? groupByTeacherId.get(a.temporaryTeacherId) : undefined;
        const gB = b.temporaryTeacherId ? groupByTeacherId.get(b.temporaryTeacherId) : undefined;
        const remA = gA?.remainingStudents.length || 0;
        const remB = gB?.remainingStudents.length || 0;
        if (remB !== remA) return remB - remA;
        return (gB?.remainingJuz || 0) - (gA?.remainingJuz || 0);
      })
      .map((stu) => {
        const srcGroup = stu.temporaryTeacherId
          ? groupByTeacherId.get(stu.temporaryTeacherId)
          : undefined;
        const sameOrigHalqa = Boolean(
          targetTeacher?.halqaId && stu.halqaId && targetTeacher.halqaId === stu.halqaId
        );
        return {
          value: stu.id,
          label: `${stu.name} — حلقة ${stu.temporaryHalqaName || '—'}`,
          subLabel: `${formatRecitationAmount(stu)} • متبقٍ في حلقته ${
            srcGroup?.remainingStudents.length || 1
          } (${srcGroup?.remainingJuz || 0} جزء)${
            sameOrigHalqa ? ' • تنبيه: نفس حلقته الأساسية' : ''
          }`,
        };
      });
  }, [pullTargetHalqa, allApprovedStudents, sahabaGroups, teacherById]);

  if (phaseInfo.phase !== 'live') {
    return (
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 sm:p-10 text-center flex flex-col items-center gap-4">
        <span className="w-16 h-16 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
          <span className="material-symbols-outlined text-[34px]">lock_clock</span>
        </span>
        <div className="flex flex-col gap-1.5 max-w-lg">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            قسم التوزيع لا يبدأ إلا عند بداية اليوم القرآني
          </h2>
          <p className="text-body-md text-light-on-surface-variant">
            يُفتح هذا القسم تلقائياً فور انطلاق اليوم القرآني لعرض جاهزية المساجد والمنسقين والإداريين والطلاب وإجراء التوزيع العادل للجميع لحظياً.
          </p>
        </div>
        <span className={`px-4 py-1.5 rounded-full font-label text-label-md ${phaseInfo.badgeClass}`}>
          {phaseInfo.badgeText}
        </span>
      </section>
    );
  }

  const handleRunAllocation = async () => {
    setBusy(true);
    await setQuranDayDistributionStatus(complexId, 'distributing');
    const res = await runJuzBalancedAllocation({
      complexId,
      students: presentStudents,
      teachers: presentTeachers,
    });

    if (res.error) {
      await setQuranDayDistributionStatus(complexId, 'idle');
      setBusy(false);
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    const commRes = await autoDistributeCoordinatorCommittees({
      complexId,
      coordinators: users.filter(
        (u) => u.role === 'edu_coordinator' || u.role === 'coordinator'
      ),
      existingCommittees: committees,
      mosques,
      createdById: currentUserId,
    });
    await setQuranDayDistributionStatus(complexId, 'ready');
    setBusy(false);

    if (commRes.data && commRes.data.created > 0) {
      onShowToast({
        type: commRes.data.suspended > 0 ? 'warning' : 'success',
        text:
          commRes.data.suspended > 0
            ? `تم توزيع ${res.data} طالباً على الحلقات وتشكيل ${commRes.data.created} لجنة اختبارات (${commRes.data.suspended} لجنة معلّقة لنقص منسق ثانٍ).`
            : `تم توزيع ${res.data} طالباً على الحلقات وتشكيل ${commRes.data.created} لجنة اختبارات تلقائياً وتحديث الواجهات لحظياً.`,
      });
    } else {
      onShowToast({
        type: 'success',
        text: `تم التوزيع العادل بالأجزاء على ${res.data} طالباً وتحديث جميع واجهات المجمع لحظياً.`,
      });
    }
    await onRefresh();
  };

  const handleToggleConfirm = async () => {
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
        ? 'تم تأكيد «تم التوزيع» وفتح تبويب قراءة لجميع المعلمين لحظياً.'
        : 'تم إيقاف تأكيد التوزيع مؤقتاً.',
    });
    await onRefresh();
  };

  const handleConfirmTransfer = async () => {
    if (!transferStudent || !targetTeacherId) return;
    const targetGroup = sahabaGroups.find((g) => g.teacherId === targetTeacherId);
    const toTeacher = teacherById.get(targetTeacherId);
    if (!targetGroup || !toTeacher) return;

    setTransferBusy(true);
    const res = await transferStudentBetweenSahabaHalaqat({
      complexId,
      student: transferStudent,
      toTeacher,
      toSahabaName: targetGroup.sahabaName,
      createdById: currentUserId,
    });
    setTransferBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    onShowToast({
      type: 'success',
      text: `بدأ نقل «${transferStudent.name}» إلى حلقة ${targetGroup.sahabaName} مع ${toTeacher.name} (جاري النقل).`,
    });
    setTransferStudent(null);
    setTargetTeacherId('');
    await onRefresh();
  };

  const handleConfirmPullToHalqa = async () => {
    if (!pullTargetHalqa || !pullStudentId) return;
    const pickedStudent = allApprovedStudents.find((s) => s.id === pullStudentId);
    const toTeacher = teacherById.get(pullTargetHalqa.teacherId);
    if (!pickedStudent || !toTeacher) return;

    const fromHalqaName = pickedStudent.temporaryHalqaName || 'حلقته السابقة';
    setPullBusy(true);
    const res = await transferStudentBetweenSahabaHalaqat({
      complexId,
      student: pickedStudent,
      toTeacher,
      toSahabaName: pullTargetHalqa.sahabaName,
      createdById: currentUserId,
    });
    setPullBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    onShowToast({
      type: 'success',
      text: `بدأ نقل «${pickedStudent.name}» من حلقة ${fromHalqaName} إلى حلقة ${pullTargetHalqa.sahabaName} مع ${toTeacher.name} (جاري النقل).`,
    });
    setPullTargetHalqa(null);
    setPullStudentId('');
    await onRefresh();
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Control Header & Exclusive Allocation Buttons */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            إدارة التوزيع العادل لليوم القرآني (حصري للمشرف التعليمي)
          </h2>
          <p className="text-body-sm text-light-on-surface-variant">
            إجمالي الأجزاء الحاضرة:{' '}
            <strong className="font-mono text-light-primary">{totalJuz}</strong> جزءاً • المعلمون الحاضرون:{' '}
            <strong className="font-mono text-light-primary">{presentTeachers.length}</strong> • النصاب المستهدف:{' '}
            <strong className="font-mono text-success">{fairTarget}</strong> جزءاً لكل معلم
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
            <span>{busy ? 'جارٍ التوزيع...' : sahabaGroups.length > 0 ? 'إعادة التوزيع العادل' : 'بدء التوزيع الآن'}</span>
          </button>

          {sahabaGroups.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={handleToggleConfirm}
              className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-sm font-label text-label-md disabled:opacity-60 ${
                distributionConfirmed
                  ? 'bg-success-container text-on-success-container border border-success/30'
                  : 'bg-success text-white hover:opacity-95'
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">
                {distributionConfirmed ? 'verified' : 'check_circle'}
              </span>
              <span>
                {distributionConfirmed
                  ? 'تم التوزيع (قراءة مفتوحة للمعلمين)'
                  : 'اعتماد «تم التوزيع» للمعلمين'}
              </span>
            </button>
          )}
        </div>
      </section>

      {/* Mosque Hierarchical Attendance Readiness View */}
      <section className="flex flex-col gap-3">
        <div>
          <h3 className="font-headline text-title-md text-light-on-surface">
            جاهزية المساجد وحضور الطاقم والطلاب ({mosques.length} مسجد)
          </h3>
          <p className="text-body-sm text-light-on-surface-variant">
            متابعة مباشرة لمن وصل ومن لم يصل في كل مسجد (التنسيق التعليمي، الإداري، والطلاب)
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {mosques.map((m) => {
            const coords = users.filter(
              (u) =>
                (u.role === 'edu_coordinator' || u.role === 'coordinator') &&
                userBelongsToMosque(u, m.id)
            );
            const admins = users.filter(
              (u) => u.role === 'admin_staff' && userBelongsToMosque(u, m.id)
            );
            const mStudents = allApprovedStudents.filter((u) => u.mosqueId === m.id);
            const presentMStudents = mStudents.filter(
              (u) => u.attendanceStatus === 'حاضر' || u.attendanceStatus === 'متأخر'
            );
            const expanded = Boolean(expandedMosques[m.id]);

            return (
              <article
                key={m.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2 border-b border-light-outline-variant pb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0">
                      mosque
                    </span>
                    <h4 className="font-headline text-title-md text-light-on-surface truncate">
                      {m.name}
                    </h4>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant font-label text-label-sm shrink-0">
                    {m.branchName || m.mosqueType}
                  </span>
                </div>

                {/* Hierarchical tree inside Mosque */}
                <div className="flex flex-col gap-2.5 pr-1">
                  {/* 1. التنسيق التعليمي */}
                  <div className="p-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60 flex flex-col gap-1.5">
                    <span className="font-label text-label-sm text-light-primary">
                      التنسيق التعليمي
                    </span>
                    {coords.length === 0 ? (
                      <span className="text-body-sm text-light-on-surface-variant">
                        غير معين في هذا المسجد
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {coords.map((c) => {
                          const arrived =
                            c.attendanceStatus === 'حاضر' || c.attendanceStatus === 'متأخر';
                          return (
                            <div
                              key={c.id}
                              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-body-sm"
                            >
                              <span className="font-medium text-light-on-surface">{c.name}</span>
                              <span
                                className={`px-2 py-0.5 rounded-full font-label text-[11px] ${
                                  arrived
                                    ? 'bg-success-container text-on-success-container'
                                    : 'bg-light-error-container text-light-on-error-container'
                                }`}
                              >
                                {arrived ? 'حضر' : 'ما حضر'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 2. الإداري */}
                  <div className="p-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60 flex flex-col gap-1.5">
                    <span className="font-label text-label-sm text-light-primary">الإداري</span>
                    {admins.length === 0 ? (
                      <span className="text-body-sm text-light-on-surface-variant">
                        غير معين في هذا المسجد
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {admins.map((a) => {
                          const arrived =
                            a.attendanceStatus === 'حاضر' || a.attendanceStatus === 'متأخر';
                          return (
                            <div
                              key={a.id}
                              className="inline-flex items-center gap-2 px-2.5 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-body-sm"
                            >
                              <span className="font-medium text-light-on-surface">{a.name}</span>
                              <span
                                className={`px-2 py-0.5 rounded-full font-label text-[11px] ${
                                  arrived
                                    ? 'bg-success-container text-on-success-container'
                                    : 'bg-light-error-container text-light-on-error-container'
                                }`}
                              >
                                {arrived ? 'حضر' : 'ما حضر'}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 3. الطلاب */}
                  <div className="p-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-label text-label-sm text-light-primary">
                        الطلاب ({presentMStudents.length} حضر / من أصل {mStudents.length})
                      </span>
                      {mStudents.length > 6 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedMosques((prev) => ({
                              ...prev,
                              [m.id]: !prev[m.id],
                            }))
                          }
                          className="text-label-sm font-label text-light-primary hover:underline"
                        >
                          {expanded ? 'إخفاء القائمة' : `عرض الكل (${mStudents.length})`}
                        </button>
                      )}
                    </div>
                    {mStudents.length === 0 ? (
                      <span className="text-body-sm text-light-on-surface-variant">
                        لا يوجد طلاب معتمدون في هذا المسجد
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {(expanded ? mStudents : mStudents.slice(0, 8)).map((s) => {
                          const arrived =
                            s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر';
                          const isAllocated = Boolean(s.temporaryTeacherId || s.temporaryHalqaName);
                          return (
                            <div
                              key={s.id}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-[12px]"
                            >
                              <span className="text-light-on-surface">{s.name}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded-full font-label text-[10px] ${
                                  arrived
                                    ? 'bg-success-container text-on-success-container'
                                    : 'bg-light-error-container text-light-on-error-container'
                                }`}
                              >
                                {arrived ? 'حضر' : 'ما حضر'}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-full font-label text-[10px] ${
                                  isAllocated
                                    ? 'bg-info-container text-on-info-container'
                                    : 'bg-light-surface-container-high text-light-on-surface-variant'
                                }`}
                              >
                                {isAllocated ? 'تم توزيعه' : 'لم يتم توزيعه'}
                              </span>
                            </div>
                          );
                        })}
                        {!expanded && mStudents.length > 8 && (
                          <span className="text-[11px] text-light-on-surface-variant self-center px-1">
                            +{mStudents.length - 8} طلاب آخرين
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Post-Distribution Sahaba Halqat with Calculated Juz & Student Transfer Controls */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              الحلقات بعد التوزيع ({sahabaGroups.length} حلقة)
            </h3>
            <p className="text-body-sm text-light-on-surface-variant">
              تبقى الحلقة ظاهرة حتى بعد إنهاء طلابها لتتمكن من نقل طلاب جدد إليها من باقي الحلقات لحظياً
            </p>
          </div>
          {finishedOrEmptyCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md">
              <span className="material-symbols-outlined text-[16px]">task_alt</span>
              <span>{finishedOrEmptyCount} حلقة فرغت وجاهزة للاستقبال</span>
            </span>
          )}
        </div>

        {sahabaGroups.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
            لم يتم تشغيل التوزيع بعد. راجع حضور المساجد أعلاه ثم اضغط «بدء التوزيع الآن».
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {sahabaGroups.map((g) => {
              const isEmptyOrFinished = g.remainingStudents.length === 0;
              const hasPullableCandidates = Boolean(
                g.teacherId &&
                  allApprovedStudents.some(
                    (stu) =>
                      stu.temporaryHalqaName &&
                      stu.temporaryTeacherId &&
                      stu.temporaryTeacherId !== g.teacherId &&
                      !isStudentFinishedInHalqa(stu) &&
                      stu.committeeTransferStatus !== 'transferring' &&
                      stu.committeeTransferStatus !== 'returning'
                  )
              );

              const renderStudentRow = (stu: UserProfile, isFinished: boolean) => {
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
                    className={`p-3 rounded-sm border flex flex-wrap items-center justify-between gap-2.5 ${
                      isFinished
                        ? 'bg-light-surface-container/60 border-light-outline-variant/50 opacity-85'
                        : 'bg-light-surface-container-low border-light-outline-variant/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="text-body-md text-light-on-surface truncate">
                          {stu.name}
                        </strong>
                        <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-primary font-label text-[12px]">
                          سيسمّع: {formatRecitationAmount(stu)}
                        </span>
                        {isFinished && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[11px] font-semibold">
                            <span className="material-symbols-outlined text-[13px]">done_all</span>
                            <span>
                              {stu.hasTested
                                ? 'تم اختباره'
                                : stu.committeeTransferStatus === 'arrived'
                                ? 'وصل للجنة'
                                : 'أنهى التسميع'}
                            </span>
                          </span>
                        )}
                        {isTransferring && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-[11px] font-semibold animate-pulse">
                            <span className="w-1.5 h-1.5 rounded-full bg-warning" />
                            <span>
                              {isReturning
                                ? `جاري النقل إلى ${
                                    stu.assignedCommittee ||
                                    (stu.temporaryHalqaName ? `حلقة ${stu.temporaryHalqaName}` : 'حلقته')
                                  }`
                                : stu.assignedCommittee
                                ? `جاري النقل إلى ${
                                    stu.assignedCommittee.startsWith('حلقة') ||
                                    stu.assignedCommittee.startsWith('لجنة')
                                      ? stu.assignedCommittee
                                      : `لجنة ${stu.assignedCommittee}`
                                  }`
                                : 'جاري النقل'}
                            </span>
                          </span>
                        )}
                        {isCompletedTransfer && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[11px] font-semibold">
                            <span className="material-symbols-outlined text-[13px]">check_circle</span>
                            <span>تم النقل</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[12px] text-light-on-surface-variant block mt-0.5">
                        {stu.mosqueId ? mosqueById.get(stu.mosqueId)?.name || 'مسجد' : 'مسجد'} •{' '}
                        {isReturning
                          ? `عائد لمراجعة المتعثر فيه (${stu.failedParts?.join('، ') || 'مراجعة'})`
                          : stu.committeeTransferStatus === 'arrived' && stu.assignedCommittee
                          ? `واصل إلى ${
                              stu.assignedCommittee.startsWith('لجنة')
                                ? stu.assignedCommittee
                                : `لجنة ${stu.assignedCommittee}`
                            }`
                          : stu.hasTested
                            ? `درجته: ${stu.examScore ?? '—'}%`
                            : stu.recitationStatus === 'سمّع كاملاً'
                              ? 'أنهى التسميع في الحلقة'
                              : stu.lateDelivered
                                ? 'واصل بالحلقة'
                                : 'قيد التوجيه للحلقة'}
                      </span>
                    </div>

                    {!isFinished && (
                      <button
                        type="button"
                        disabled={sahabaGroups.length < 2}
                        onClick={() => {
                          setTransferStudent(stu);
                          setTargetTeacherId('');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary hover:text-light-primary font-label text-label-sm shrink-0 disabled:opacity-40"
                      >
                        <span className="material-symbols-outlined text-[16px]">swap_horiz</span>
                        <span>نقل</span>
                      </button>
                    )}
                  </div>
                );
              };

              return (
                <article
                  key={g.sahabaName}
                  className={`bg-light-surface-container-lowest/95 rounded-md p-4 sm:p-5 flex flex-col gap-3 border ${
                    isEmptyOrFinished
                      ? 'border-success/50 ring-1 ring-success/15'
                      : 'border-light-outline-variant'
                  }`}
                >
                  {/* Halqa Header -> Sheikh underneath + calculated Juz count beside Sheikh name */}
                  <div className="border-b border-light-outline-variant pb-3 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-headline text-title-md text-light-primary">
                        حلقة {g.sahabaName}
                      </h4>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-label text-label-sm tabular-nums ${
                            isEmptyOrFinished
                              ? 'bg-success-container text-on-success-container font-semibold'
                              : 'bg-info-container text-on-info-container'
                          }`}
                        >
                          {isEmptyOrFinished
                            ? 'أنهت طلابها — 0 متبقٍ'
                            : `${g.remainingStudents.length} متبقٍ`}
                        </span>
                        {g.finishedStudents.length > 0 && (
                          <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-high text-light-on-surface-variant font-label text-label-sm tabular-nums">
                            أنهى {g.finishedStudents.length}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="font-title text-body-md font-semibold text-light-on-surface">
                          الشيخ: {g.teacherName}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm font-semibold tabular-nums">
                          {g.remainingJuz} جزء متبقٍ
                        </span>
                        {g.totalJuz !== g.remainingJuz && (
                          <span className="text-[12px] text-light-on-surface-variant tabular-nums">
                            (من أصل {g.totalJuz} جزء)
                          </span>
                        )}
                      </div>
                      {g.teacherMosque && (
                        <span className="text-[12px] text-light-on-surface-variant">
                          {g.teacherMosque}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Empty / Finished State Banner + Pull from other halaqat */}
                  {isEmptyOrFinished && (
                    <div className="p-3 rounded-sm bg-success-container/45 border border-success/30 flex flex-wrap items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="material-symbols-outlined text-[20px] text-success shrink-0">
                          check_circle
                        </span>
                        <span className="text-body-sm text-light-on-surface">
                          فرغت هذه الحلقة من الطلاب المتبقين — يمكن نقل طلاب إليها من باقي الحلقات.
                        </span>
                      </div>
                      {g.teacherId && (
                        <button
                          type="button"
                          disabled={!hasPullableCandidates}
                          onClick={() => {
                            setPullTargetHalqa({
                              sahabaName: g.sahabaName,
                              teacherId: g.teacherId!,
                              teacherName: g.teacherName,
                              remainingCount: g.remainingStudents.length,
                              remainingJuz: g.remainingJuz,
                            });
                            setPullStudentId('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-45 shrink-0"
                        >
                          <span className="material-symbols-outlined text-[16px]">person_add</span>
                          <span>نقل طالب لهذه الحلقة من باقي الحلقات</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Remaining Students underneath */}
                  {g.remainingStudents.length > 0 && (
                    <div className="flex flex-col gap-2">
                      {g.remainingStudents
                        .slice()
                        .sort((a, b) => getStudentCalculatedJuz(a) - getStudentCalculatedJuz(b))
                        .map((stu) => renderStudentRow(stu, false))}
                    </div>
                  )}

                  {/* Finished Students underneath (muted, kept for visibility) */}
                  {g.finishedStudents.length > 0 && (
                    <div className="flex flex-col gap-1.5 pt-2 border-t border-light-outline-variant/60">
                      <span className="font-label text-[11px] text-light-on-surface-variant">
                        طلاب أنهوا التسميع في هذه الحلقة ({g.finishedStudents.length})
                      </span>
                      <div className="flex flex-col gap-1.5">
                        {g.finishedStudents
                          .slice()
                          .sort((a, b) => getStudentCalculatedJuz(a) - getStudentCalculatedJuz(b))
                          .map((stu) => renderStudentRow(stu, true))}
                      </div>
                    </div>
                  )}

                  {/* Quick Pull action even when halqa still has few remaining students */}
                  {!isEmptyOrFinished && g.teacherId && hasPullableCandidates && (
                    <div className="pt-2 border-t border-light-outline-variant/60 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setPullTargetHalqa({
                            sahabaName: g.sahabaName,
                            teacherId: g.teacherId!,
                            teacherName: g.teacherName,
                            remainingCount: g.remainingStudents.length,
                            remainingJuz: g.remainingJuz,
                          });
                          setPullStudentId('');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm border border-light-outline-variant text-light-primary hover:border-light-primary font-label text-label-sm"
                      >
                        <span className="material-symbols-outlined text-[15px]">person_add</span>
                        <span>نقل طالب لهذه الحلقة</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Transfer Student Modal */}
      <ModalShell
        open={transferStudent !== null}
        onClose={() => {
          setTransferStudent(null);
          setTargetTeacherId('');
        }}
        title={transferStudent ? `نقل الطالب: ${transferStudent.name}` : 'نقل الطالب'}
        subtitle={
          transferStudent
            ? `الحلقة الحالية: حلقة ${transferStudent.temporaryHalqaName || '—'} • المقرر: ${formatRecitationAmount(transferStudent)}`
            : undefined
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="font-label text-label-md text-light-on-surface">
              اختر الحلقة المستهدفة للانتقال إليها
            </label>
            <AppSelect
              value={targetTeacherId}
              onChange={setTargetTeacherId}
              options={transferTargetOptions}
              searchable
              placeholder="ابحث باسم الحلقة أو الشيخ..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
            <button
              type="button"
              onClick={() => {
                setTransferStudent(null);
                setTargetTeacherId('');
              }}
              className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={transferBusy || !targetTeacherId}
              onClick={handleConfirmTransfer}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
              <span>{transferBusy ? 'جارٍ النقل...' : 'تأكيد النقل لحظياً'}</span>
            </button>
          </div>
        </div>
      </ModalShell>

      {/* Pull Student Into Target Halqa Modal */}
      <ModalShell
        open={pullTargetHalqa !== null}
        onClose={() => {
          setPullTargetHalqa(null);
          setPullStudentId('');
        }}
        title={
          pullTargetHalqa
            ? `نقل طالب إلى حلقة ${pullTargetHalqa.sahabaName}`
            : 'نقل طالب للحلقة'
        }
        subtitle={
          pullTargetHalqa
            ? `الشيخ: ${pullTargetHalqa.teacherName} • المتبقون حالياً: ${pullTargetHalqa.remainingCount} (${pullTargetHalqa.remainingJuz} جزء)`
            : undefined
        }
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="font-label text-label-md text-light-on-surface">
              اختر طالباً من باقي الحلقات لنقله إلى هذه الحلقة
            </label>
            {pullCandidateOptions.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                لا يوجد طلاب متبقون في الحلقات الأخرى متاحون للنقل حالياً.
              </p>
            ) : (
              <AppSelect
                value={pullStudentId}
                onChange={setPullStudentId}
                options={pullCandidateOptions}
                searchable
                placeholder="ابحث باسم الطالب أو حلقته الحالية..."
              />
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
            <button
              type="button"
              onClick={() => {
                setPullTargetHalqa(null);
                setPullStudentId('');
              }}
              className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={pullBusy || !pullStudentId}
              onClick={handleConfirmPullToHalqa}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span>{pullBusy ? 'جارٍ النقل...' : 'تأكيد نقل الطالب لهذه الحلقة'}</span>
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
};
