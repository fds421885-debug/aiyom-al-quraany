import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formatMushafAmount } from '../data/madinahMushafData';
import { parseJuzCount } from '../data/sahabaNames';
import {
  buildTelLink,
  buildWhatsAppLink,
  completeStudentHalqaTransfer,
  initiateStudentHalqaTransfer,
} from '../services/platformService';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  StudentTransferRecord,
  UserProfile,
} from '../types';
import { formatUserMosquesLabel } from '../utils/mosqueHelpers';
import {
  analyzeQuranDayHalaqatPace,
  formatMinutesDuration,
  formatSecondsClock,
} from '../utils/quranDayPaceAnalyzer';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';
import { ModalShell } from './ModalShell';
import { NoTeacherBadge } from './NoTeacherBadge';
import { TeacherContactModal, TeacherContactTarget } from './TeacherContactModal';

interface EduSupLiveOpsProps {
  complexId: string;
  currentUserId: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  transfers: StudentTransferRecord[];
  schedule?: QuranDayScheduleRecord | null;
  isArchiveMode?: boolean;
  focusedSahabaName?: string | null;
  onClearFocusHalqa?: () => void;
  phaseInfo: QuranDayPhaseInfo;
  nowMs: number;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const DELAY_THRESHOLD_MS = 3 * 60 * 1000;

function getStudentJuz(stu: UserProfile): number {
  if (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0) {
    return Number((stu.planPagesCount / 20).toFixed(1));
  }
  return parseJuzCount(stu.track);
}

function getStudentSortPages(stu: UserProfile): number {
  if (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0) {
    return stu.planPagesCount;
  }
  const j = parseJuzCount(stu.track);
  return j > 0 ? j * 20 : 100;
}

function getStudentAmountLabel(stu: UserProfile): string {
  if (typeof stu.planPagesCount === 'number' && stu.planPagesCount > 0) {
    return formatMushafAmount(stu.planPagesCount).label;
  }
  return stu.track || '5 أجزاء';
}

function isStudentFinishedInsideDay(stu: UserProfile): boolean {
  return Boolean(
    stu.hasTested ||
      stu.recitationStatus === 'سمّع كاملاً' ||
      stu.committeeTransferStatus === 'arrived'
  );
}

export const EduSupLiveOps: React.FC<EduSupLiveOpsProps> = ({
  complexId,
  currentUserId,
  mosques,
  halaqat,
  committees,
  users,
  transfers,
  schedule = null,
  isArchiveMode = false,
  focusedSahabaName = null,
  onClearFocusHalqa,
  phaseInfo,
  nowMs,
  onRefresh,
  onShowToast,
}) => {
  const hasQuranDayTraces =
    committees.length > 0 ||
    users.some((u) => Boolean(u.temporaryHalqaName || u.temporaryTeacherId));
  const isInsideQuranDay =
    phaseInfo.phase === 'live' ||
    Boolean(isArchiveMode) ||
    ((phaseInfo.phase === 'ended' || phaseInfo.phase === 'none') && hasQuranDayTraces);

  const [subTab, setSubTab] = useState<'committees' | 'halaqat'>('halaqat');
  const [insideSortMode, setInsideSortMode] = useState<'progress' | 'remaining'>('progress');
  const [transferTargetModal, setTransferTargetModal] = useState<{
    mode: 'inside' | 'outside';
    student: UserProfile;
    fromLabel: string;
    fromHalqaId?: string | null;
    fromTeacherId?: string | null;
  } | null>(null);
  const [destKey, setDestKey] = useState('');
  const [assignedAdminId, setAssignedAdminId] = useState('');
  const [resolveDelayModal, setResolveDelayModal] = useState<StudentTransferRecord | null>(null);
  const [contactTarget, setContactTarget] = useState<TeacherContactTarget | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const halqaCardRefs = useRef<Map<string, HTMLElement>>(new Map());

  useEffect(() => {
    if (!focusedSahabaName) return;
    setSubTab('halaqat');
    const timer = window.setTimeout(() => {
      const el = halqaCardRefs.current.get(focusedSahabaName);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [focusedSahabaName]);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);
  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const teacherById = useMemo(() => new Map(teachers.map((t) => [t.id, t])), [teachers]);
  const isDistributionConfirmed = Boolean(isArchiveMode || schedule?.distributionConfirmed);
  const paceSummary = useMemo(
    () =>
      analyzeQuranDayHalaqatPace({
        schedule,
        teachers,
        students,
        mosques,
        nowMs,
        distributionConfirmed: isDistributionConfirmed,
      }),
    [schedule, teachers, students, mosques, nowMs, isDistributionConfirmed]
  );
  const adminStaffUsers = useMemo(
    () =>
      users.filter((u) => u.role === 'admin_staff' || u.role === 'admin_supervisor'),
    [users]
  );

  // Latest transfer status per student (sorted newest first)
  const activeTransferByStudent = useMemo(() => {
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

  const delayedTransfers = useMemo(() => {
    if (!isInsideQuranDay || isArchiveMode || !schedule?.distributionConfirmed) return [];
    return transfers.filter((tr) => {
      if (tr.status !== 'transferring') return false;
      const elapsed = nowMs - new Date(tr.requestedAt).getTime();
      return elapsed > DELAY_THRESHOLD_MS;
    });
  }, [transfers, nowMs, isInsideQuranDay, isArchiveMode, schedule?.distributionConfirmed]);

  // Inside Quran Day Sahaba Halaqat (sorted & ranked with full student turn order)
  const insideSahabaGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        sahabaName: string;
        teacherId: string | null;
        teacherName: string;
        teacherPhone: string | null;
        teacherMosque: string;
        activeRecitingStudent: UserProfile | null;
        students: UserProfile[];
        remainingStudents: UserProfile[];
        finishedStudents: UserProfile[];
        totalJuz: number;
        remainingJuz: number;
        avgScore: number | null;
        completionRate: number;
      }
    >();

    for (const t of teachers) {
      if (!t.temporaryHalqaName) continue;
      const activeStu = t.activeRecitingStudentId
        ? userById.get(t.activeRecitingStudentId) || null
        : null;
      map.set(t.temporaryHalqaName, {
        sahabaName: t.temporaryHalqaName,
        teacherId: t.id,
        teacherName: t.name,
        teacherPhone: t.phone || null,
        teacherMosque: formatUserMosquesLabel(t, mosqueById, halaqat, ''),
        activeRecitingStudent: activeStu,
        students: [],
        remainingStudents: [],
        finishedStudents: [],
        totalJuz: 0,
        remainingJuz: 0,
        avgScore: null,
        completionRate: 0,
      });
    }

    const insideStudents = students.filter(
      (s) =>
        s.tripApproved !== false &&
        !s.returnedAt &&
        Boolean(s.temporaryHalqaName)
    );

    for (const stu of insideStudents) {
      const hName = stu.temporaryHalqaName!;
      let grp = map.get(hName);
      if (!grp) {
        const t = stu.temporaryTeacherId ? teacherById.get(stu.temporaryTeacherId) : undefined;
        const activeStu = t?.activeRecitingStudentId
          ? userById.get(t.activeRecitingStudentId) || null
          : null;
        grp = {
          sahabaName: hName,
          teacherId: t?.id || stu.temporaryTeacherId || null,
          teacherName: t?.name || 'غير محدد',
          teacherPhone: t?.phone || null,
          teacherMosque: t ? formatUserMosquesLabel(t, mosqueById, halaqat, '') : '',
          activeRecitingStudent: activeStu,
          students: [],
          remainingStudents: [],
          finishedStudents: [],
          totalJuz: 0,
          remainingJuz: 0,
          avgScore: null,
          completionRate: 0,
        };
        map.set(hName, grp);
      }
      const stuJuz = getStudentJuz(stu);
      grp.students.push(stu);
      grp.totalJuz = Number((grp.totalJuz + stuJuz).toFixed(1));
      if (isStudentFinishedInsideDay(stu)) {
        grp.finishedStudents.push(stu);
      } else {
        grp.remainingStudents.push(stu);
        grp.remainingJuz = Number((grp.remainingJuz + stuJuz).toFixed(1));
      }
    }

    const groups = Array.from(map.values()).map((g) => {
      g.remainingStudents.sort((a, b) => getStudentSortPages(a) - getStudentSortPages(b));
      g.finishedStudents.sort((a, b) => (b.examScore ?? 0) - (a.examScore ?? 0));
      const scored = g.students.filter(
        (s) => s.examScore !== null && s.examScore !== undefined
      );
      const avgScore =
        scored.length > 0
          ? Number(
              (
                scored.reduce((sum, s) => sum + (s.examScore || 0), 0) / scored.length
              ).toFixed(1)
            )
          : null;
      const completionRate =
        g.students.length > 0
          ? Math.round((g.finishedStudents.length / g.students.length) * 100)
          : 100;
      return {
        ...g,
        avgScore,
        completionRate,
      };
    });

    groups.sort((a, b) => {
      if (insideSortMode === 'remaining') {
        if (b.remainingJuz !== a.remainingJuz) return b.remainingJuz - a.remainingJuz;
        return b.remainingStudents.length - a.remainingStudents.length;
      }
      if (b.completionRate !== a.completionRate) return b.completionRate - a.completionRate;
      if ((b.avgScore ?? -1) !== (a.avgScore ?? -1)) {
        return (b.avgScore ?? -1) - (a.avgScore ?? -1);
      }
      return b.finishedStudents.length - a.finishedStudents.length;
    });

    return groups;
  }, [teachers, students, userById, teacherById, mosqueById, insideSortMode]);

  // Outside Quran Day original halaqat (sorted cleanly by mosque & performance)
  const outsideHalqaGroups = useMemo(() => {
    return halaqat
      .map((h) => {
        const hStudents = students
          .filter((s) => s.halqaId === h.id)
          .sort((a, b) => getStudentSortPages(a) - getStudentSortPages(b));
        const scored = hStudents.filter(
          (s) =>
            (s.outsideExamScore !== null && s.outsideExamScore !== undefined) ||
            (s.examScore !== null && s.examScore !== undefined)
        );
        const avgScore =
          scored.length > 0
            ? Number(
                (
                  scored.reduce(
                    (sum, s) => sum + (s.outsideExamScore ?? s.examScore ?? 0),
                    0
                  ) / scored.length
                ).toFixed(1)
              )
            : null;
        const approvedCount = hStudents.filter(
          (s) => s.planApprovalStatus === 'approved' && s.tripApproved !== false
        ).length;
        const teacher = h.teacherId ? userById.get(h.teacherId) || null : null;
        const mosque = mosqueById.get(h.mosqueId) || null;
        return {
          halqa: h,
          mosque,
          teacher,
          students: hStudents,
          avgScore,
          approvedCount,
        };
      })
      .sort((a, b) => {
        if ((b.avgScore ?? -1) !== (a.avgScore ?? -1)) {
          return (b.avgScore ?? -1) - (a.avgScore ?? -1);
        }
        return b.students.length - a.students.length;
      });
  }, [halaqat, students, userById, mosqueById]);

  const openInsideTransferModal = (
    student: UserProfile,
    fromSahabaName: string,
    fromTeacherId: string | null
  ) => {
    setTransferTargetModal({
      mode: 'inside',
      student,
      fromLabel: `حلقة ${fromSahabaName}`,
      fromHalqaId: student.halqaId || null,
      fromTeacherId,
    });
    const otherGroup = insideSahabaGroups.find(
      (g) => g.teacherId && g.teacherId !== fromTeacherId && g.sahabaName !== fromSahabaName
    );
    setDestKey(otherGroup?.teacherId || '');
    setAssignedAdminId(adminStaffUsers[0]?.id || '');
  };

  const openOutsideTransferModal = (student: UserProfile, fromHalqa: HalqaRecord) => {
    setTransferTargetModal({
      mode: 'outside',
      student,
      fromLabel: fromHalqa.name,
      fromHalqaId: fromHalqa.id,
      fromTeacherId: fromHalqa.teacherId || null,
    });
    const otherHalqa = halaqat.find((h) => h.id !== fromHalqa.id);
    setDestKey(otherHalqa?.id || '');
    setAssignedAdminId(adminStaffUsers[0]?.id || '');
  };

  const handleStartTransfer = async () => {
    if (!transferTargetModal || !destKey) return;

    setSubmitting(true);
    let res;
    if (transferTargetModal.mode === 'inside') {
      const targetGroup = insideSahabaGroups.find((g) => g.teacherId === destKey);
      res = await initiateStudentHalqaTransfer({
        complexId,
        studentId: transferTargetModal.student.id,
        studentName: transferTargetModal.student.name,
        fromHalqaId: transferTargetModal.fromHalqaId || null,
        fromHalqaName: transferTargetModal.fromLabel,
        toHalqaId: null,
        toHalqaName: targetGroup ? `حلقة ${targetGroup.sahabaName}` : 'حلقة أخرى',
        toTeacherId: targetGroup?.teacherId || destKey,
        toTemporaryHalqaName: targetGroup?.sahabaName || null,
        insideQuranDay: true,
        teacherId: targetGroup?.teacherId || destKey,
        adminStaffId: assignedAdminId || null,
        createdById: currentUserId,
      });
    } else {
      const targetHalqa = halqaById.get(destKey);
      res = await initiateStudentHalqaTransfer({
        complexId,
        studentId: transferTargetModal.student.id,
        studentName: transferTargetModal.student.name,
        fromHalqaId: transferTargetModal.fromHalqaId || null,
        fromHalqaName: transferTargetModal.fromLabel,
        toHalqaId: targetHalqa?.id || null,
        toHalqaName: targetHalqa?.name || 'حلقة أخرى',
        toTeacherId: targetHalqa?.teacherId || null,
        insideQuranDay: false,
        teacherId: targetHalqa?.teacherId || null,
        adminStaffId: assignedAdminId || null,
        createdById: currentUserId,
      });
    }
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setTransferTargetModal(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تم إرسال طلب نقل «${transferTargetModal.student.name}» وإشعار الإداري والمعلم (جاري النقل).`,
    });
  };

  const handleCompleteTransfer = async (transferId: string, studentName?: string) => {
    setSubmitting(true);
    const res = await completeStudentHalqaTransfer(transferId);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setResolveDelayModal(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: studentName
        ? `تم تأكيد نقل «${studentName}» وإظهاره لدى المعلم المستلم.`
        : 'تم تأكيد إتمام النقل.',
    });
  };

  const activeModeLabel = isInsideQuranDay
    ? 'داخل اليوم القرآني — الحلقات المؤقتة وترتيبها المباشر'
    : 'خارج اليوم القرآني — الحلقات الأساسية بالمساجد';

  return (
    <div className="flex flex-col gap-5">
      {/* >3 Minute Delayed Transfer Alert Banner (inside Quran Day) */}
      {delayedTransfers.map((tr) => {
        const student = userById.get(tr.studentId);
        const mins = Math.max(4, Math.floor((nowMs - new Date(tr.requestedAt).getTime()) / 60000));
        const destTeacher = tr.teacherId ? teacherById.get(tr.teacherId) : undefined;
        const destLabel =
          (tr.toHalqaId && halqaById.get(tr.toHalqaId)?.name) ||
          (destTeacher?.temporaryHalqaName ? `حلقة ${destTeacher.temporaryHalqaName}` : '') ||
          student?.assignedCommittee ||
          'الحلقة الهدف';
        return (
          <div
            key={tr.id}
            role="alert"
            className="rounded-md bg-light-error-container border border-light-error/30 text-light-on-error-container px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[22px] text-light-error shrink-0">
                notification_important
              </span>
              <span className="font-label text-label-md">
                تنبيه إشعارات: استغرق نقل الطالب «{student?.name || 'طالب'}» إلى «{destLabel}» أكثر من 3 دقائق ({mins} دقيقة).
              </span>
            </div>
            <button
              type="button"
              onClick={() => setResolveDelayModal(tr)}
              className="px-3.5 py-2 min-h-[40px] rounded-sm bg-light-error text-light-on-error font-label text-label-md shrink-0"
            >
              حل المشكلة
            </button>
          </div>
        );
      })}

      {/* Mode Banner & Sub-tabs */}
      <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('halaqat')}
            className={`px-4 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
              subTab === 'halaqat'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            {isInsideQuranDay
              ? `الحلقات داخل اليوم القرآني (${insideSahabaGroups.length})`
              : `الحلقات خارج اليوم القرآني (${outsideHalqaGroups.length})`}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('committees')}
            className={`px-4 py-2 min-h-[42px] rounded-sm font-label text-label-md transition-colors ${
              subTab === 'committees'
                ? 'bg-light-primary text-light-on-primary'
                : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
            }`}
          >
            اللجان ({committees.length})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {isInsideQuranDay && subTab === 'halaqat' && insideSahabaGroups.length > 0 && (
            <div className="w-full sm:w-[270px]">
              <AppSelect
                size="sm"
                searchable={false}
                aria-label="طريقة ترتيب الحلقات"
                value={insideSortMode}
                onChange={(val) => setInsideSortMode(val as 'progress' | 'remaining')}
                options={[
                  { value: 'progress', label: 'ترتيب الحلقات: الأعلى إنجازاً وأداءً' },
                  { value: 'remaining', label: 'ترتيب الحلقات: الأعلى أجزاءً متبقية' },
                ]}
              />
            </div>
          )}
          <span className={`px-3 py-1 rounded-full font-label text-label-md ${phaseInfo.badgeClass}`}>
            {phaseInfo.badgeText}
          </span>
        </div>
      </div>

      {/* Mode Explanation Strip */}
      <div className="px-4 py-2.5 rounded-md bg-light-surface-container-lowest/95 border border-light-outline-variant flex flex-wrap items-center justify-between gap-2 text-body-sm">
        <div className="flex items-center gap-2 text-light-on-surface">
          <span className="material-symbols-outlined text-[18px] text-light-primary">
            {isInsideQuranDay ? 'bolt' : 'menu_book'}
          </span>
          <span className="font-label text-label-md">{activeModeLabel}</span>
        </div>
        <span className="text-light-on-surface-variant">
          {isInsideQuranDay
            ? 'تظهر حلقات الصحابة بالترتيب مع طلابها حسب الدور الفعلي في اليوم القرآني وحالة النقل.'
            : 'أنت حالياً خارج اليوم القرآني، لذا تظهر الحلقات الأساسية بالمساجد وطلابها.'}
        </span>
      </div>

      {subTab === 'committees' ? (
        !isInsideQuranDay ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2 text-light-on-surface-variant">
            <span className="material-symbols-outlined text-[34px] text-light-primary">groups</span>
            <p className="text-body-md">
              تعمل لجان الاختبار وتُعرض حركتها المباشرة فقط أثناء سريان اليوم القرآني.
            </p>
          </div>
        ) : committees.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
            لا توجد لجان نشطة حالياً.
          </div>
        ) : (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {committees.map((c) => {
              const cStudents = students.filter(
                (s) =>
                  s.quranCommitteeId === c.id &&
                  s.committeeTransferStatus !== 'returning' &&
                  !(s.hasTested && s.failedParts && s.failedParts.length > 0)
              );
              const waiting = cStudents.filter(
                (s) => !s.hasTested && s.id !== c.currentlyRecitingStudentId
              );
              const passedStudents = cStudents.filter((s) => s.hasTested);
              const reciting = c.currentlyRecitingStudentId
                ? userById.get(c.currentlyRecitingStudentId)
                : cStudents.find((s) => s.recitationStatus === 'قيد التسميع');
              return (
                <article
                  key={c.id}
                  className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="font-headline text-title-md text-light-on-surface">{c.name}</h3>
                      <span className="text-body-sm text-light-on-surface-variant">
                        {(c.mosqueId && mosqueById.get(c.mosqueId)?.name) || 'مقر المجمع الرئيسي'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-label-md tabular-nums inline-flex items-center gap-1">
                        <span>في الانتظار:</span>
                        <LiveAnimatedNumber value={waiting.length} />
                      </span>
                      {passedStudents.length > 0 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-sm tabular-nums inline-flex items-center gap-1">
                          <span>اختبر ونجح:</span>
                          <LiveAnimatedNumber value={passedStudents.length} />
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm flex flex-col gap-1">
                    <div>
                      <span className="text-light-on-surface-variant">يختبر الآن: </span>
                      <LiveUpdatePulse
                        as="span"
                        watch={reciting?.name || ''}
                        className="inline-block rounded-sm px-1"
                      >
                        <strong className="text-light-primary">
                          {reciting?.name || 'بانتظار طالب'}
                        </strong>
                      </LiveUpdatePulse>
                    </div>
                    <div>
                      <span className="text-light-on-surface-variant">المشايخ: </span>
                      <span>{c.sheikhNames || '—'}</span>
                    </div>
                  </div>
                  {passedStudents.length > 0 && (
                    <div className="pt-2 border-t border-light-outline-variant flex flex-wrap items-center gap-1.5 text-body-sm">
                      <span className="font-label text-success">اختبر ونجح:</span>
                      {passedStudents.map((ps) => (
                        <span
                          key={ps.id}
                          className="px-2 py-0.5 rounded bg-success-container/70 text-on-success-container font-label text-[12px]"
                        >
                          {ps.name} ({ps.examScore ?? 0}%)
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        )
      ) : isInsideQuranDay ? (
        /* INSIDE QURAN DAY: Ranked Sahaba Halaqat & Inside-Day Students */
        insideSahabaGroups.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[36px] text-warning">pending_actions</span>
            <h3 className="font-headline text-title-md text-light-on-surface">
              لم يبدأ توزيع الحلقات داخل اليوم القرآني بعد
            </h3>
            <p className="text-body-md text-light-on-surface-variant max-w-lg">
              فور تشغيل التوزيع العادل من قسم «التوزيع»، ستظهر هنا حلقات اليوم القرآني وترتيبها وطلابها وحالة النقل لحظياً.
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {focusedSahabaName && (
              <div className="lg:col-span-2 px-4 py-2.5 rounded-md bg-light-error-container/75 border border-light-error/35 text-light-on-error-container flex flex-wrap items-center justify-between gap-2">
                <span className="font-label text-label-md">
                  تم فتح حلقة «{focusedSahabaName}» مباشرة من قسم التعثرات لمتابعة طلابها ونقلهم.
                </span>
                {onClearFocusHalqa && (
                  <button
                    type="button"
                    onClick={onClearFocusHalqa}
                    className="px-3 py-1 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface font-label text-label-sm"
                  >
                    إزالة التمييز
                  </button>
                )}
              </div>
            )}
            {insideSahabaGroups.map((g, groupIdx) => {
              const orderedStudents = [...g.remainingStudents, ...g.finishedStudents];
              const isEmptyOrFinished = g.remainingStudents.length === 0;
              const pace = paceSummary.halqaBySahabaName.get(g.sahabaName);
              const isFocused = focusedSahabaName === g.sahabaName;
              const activeMetric = pace?.activeStudentMetric;

              return (
                <article
                  key={g.sahabaName}
                  ref={(node) => {
                    if (node) halqaCardRefs.current.set(g.sahabaName, node);
                    else halqaCardRefs.current.delete(g.sahabaName);
                  }}
                  className={`bg-light-surface-container-lowest/95 rounded-md overflow-hidden flex flex-col border ${
                    isFocused
                      ? pace?.isStumbled
                        ? 'border-light-error ring-2 ring-light-error/45'
                        : 'border-light-primary ring-2 ring-light-primary/40'
                      : pace?.isStumbled
                      ? 'border-light-error/60 ring-1 ring-light-error/15'
                      : isEmptyOrFinished
                      ? 'border-success/50 ring-1 ring-success/15'
                      : 'border-light-outline-variant'
                  }`}
                >
                  {/* Top Stumble Alert Banner (when halqa is stumbled or weakest) */}
                  {pace?.isStumbled && (
                    <div className="px-4 py-2.5 bg-light-error text-light-on-error flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="material-symbols-outlined text-[19px] shrink-0">
                          warning
                        </span>
                        <span className="font-label text-label-md">
                          {pace.isQuarterHourWeakest
                            ? 'حلقة متعثرة (أضعف حلقة عند فحص الربع ساعة)'
                            : 'حلقة متعثرة في الأداء (> دقيقتين للوجه)'}
                        </span>
                      </div>
                      <span className="text-[12px] font-mono tabular-nums bg-white/15 px-2 py-0.5 rounded">
                        {pace.totalPagesRecited} وجه •{' '}
                        {pace.halqaAvgMinutesPerPage !== null
                          ? `${Number(pace.halqaAvgMinutesPerPage.toFixed(1))} د/وجه`
                          : 'بطيئة'}
                      </span>
                    </div>
                  )}

                  {pace?.stumbleReason && (
                    <div className="px-4 py-2 bg-light-error-container/75 text-light-on-error-container text-body-sm border-b border-light-error/25 flex flex-wrap items-center justify-between gap-2">
                      <span>{pace.stumbleReason}</span>
                      <span className="text-[12px] font-label shrink-0">
                        ماشي كويس: <strong>{pace.fastStudentsCount}</strong> • متعثر:{' '}
                        <strong>{pace.stumbledStudentsCount}</strong>
                      </span>
                    </div>
                  )}

                  <div className="px-4 py-3.5 bg-light-surface-container-low border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-full bg-light-primary text-light-on-primary font-mono text-label-md font-bold flex items-center justify-center shrink-0 tabular-nums">
                        #{groupIdx + 1}
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-headline text-title-md text-light-primary truncate">
                          حلقة {g.sahabaName}
                        </h3>
                        <span className="text-body-sm text-light-on-surface-variant block truncate">
                          الشيخ: {g.teacherName}
                          {g.teacherMosque ? ` • ${g.teacherMosque}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setContactTarget({
                            halqaLabel: `حلقة ${g.sahabaName}`,
                            teacherName: g.teacherName,
                            phone: g.teacherPhone,
                            mosqueName: g.teacherMosque,
                          })
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-success/40 bg-success-container/70 text-on-success-container font-label text-label-sm hover:bg-success-container"
                      >
                        <span className="material-symbols-outlined text-[15px]">call</span>
                        <span>تواصل مع المعلم</span>
                      </button>
                      <LiveUpdatePulse
                        as="div"
                        watch={`${g.completionRate}-${g.remainingStudents.length}-${g.activeRecitingStudent?.id || ''}`}
                        className="flex flex-wrap items-center gap-1.5 rounded-sm"
                      >
                        {pace && (
                          <span
                            className={`px-2 py-0.5 rounded-sm font-mono text-label-sm tabular-nums inline-flex items-center gap-1 ${
                              pace.isExcelling
                                ? 'bg-success text-on-success'
                                : pace.isStumbled
                                ? 'bg-light-error-container text-light-on-error-container'
                                : 'bg-info-container text-on-info-container'
                            }`}
                          >
                            <LiveAnimatedNumber value={pace.totalPagesRecited} /> <span>وجه</span>
                            {pace.halqaAvgMinutesPerPage !== null
                              ? ` • ${Number(pace.halqaAvgMinutesPerPage.toFixed(1))} د/وجه`
                              : ''}
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-sm bg-success-container text-on-success-container font-mono text-label-sm tabular-nums inline-flex items-center gap-1">
                          <span>الإنجاز:</span>
                          <LiveAnimatedNumber value={g.completionRate} suffix="%" />
                        </span>
                        <span className="px-2 py-0.5 rounded-sm bg-info-container text-on-info-container font-mono text-label-sm tabular-nums inline-flex items-center gap-1">
                          <LiveAnimatedNumber value={g.remainingStudents.length} />
                          <span>متبقٍ /</span>
                          <LiveAnimatedNumber value={g.students.length} />
                        </span>
                        <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-highest text-light-on-surface font-mono text-label-sm tabular-nums inline-flex items-center gap-1">
                          <LiveAnimatedNumber
                            value={g.remainingJuz}
                            decimals={Number.isInteger(g.remainingJuz) ? 0 : 1}
                          />
                          <span>ج متبقٍ</span>
                        </span>
                        {g.avgScore !== null && (
                          <span className="px-2 py-0.5 rounded-sm bg-warning-container text-on-warning-container font-mono text-label-sm tabular-nums">
                            <LiveAnimatedNumber
                              value={g.avgScore}
                              decimals={Number.isInteger(g.avgScore) ? 0 : 1}
                              suffix="%"
                            />
                          </span>
                        )}
                      </LiveUpdatePulse>
                    </div>
                  </div>

                  {g.activeRecitingStudent && (
                    <div
                      className={`mx-4 mt-3 px-3 py-2.5 rounded-sm border text-label-sm flex flex-wrap items-center justify-between gap-2 ${
                        activeMetric?.paceStatus === 'stumbled'
                          ? 'bg-light-error-container/75 text-light-on-error-container border-light-error/30'
                          : 'bg-success-container/70 text-on-success-container border-success/25'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="material-symbols-outlined text-[16px] animate-pulse shrink-0">
                          menu_book
                        </span>
                        <span className="truncate">
                          يسمّع الآن: <strong>{g.activeRecitingStudent.name}</strong>
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[12px] tabular-nums shrink-0">
                        <span>
                          جلسته أخذت:{' '}
                          <strong>
                            {activeMetric
                              ? `${formatMinutesDuration(activeMetric.activeSessionMinutes)} (${formatSecondsClock(
                                  activeMetric.activeSessionElapsedSeconds
                                )})`
                              : 'بدأت للتو'}
                          </strong>
                        </span>
                        {activeMetric && (
                          <span className="px-2 py-0.5 rounded bg-light-surface-container-lowest/80 text-light-on-surface">
                            {activeMetric.totalPagesRecited} وجه •{' '}
                            {activeMetric.paceStatus === 'stumbled'
                              ? 'متعثر (> 2 د/وجه)'
                              : 'ماشي كويس (< 2 د/وجه)'}
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="p-4 flex flex-col gap-2">
                    {orderedStudents.length === 0 ? (
                      <div className="p-3 rounded-sm bg-success-container/40 border border-success/25 text-body-sm text-light-on-surface-variant">
                        فرغت هذه الحلقة من الطلاب المتبقين — جاهزة لاستقبال طلاب جدد من باقي الحلقات.
                      </div>
                    ) : (
                      orderedStudents.map((st, idx) => {
                        const tr = activeTransferByStudent.get(st.id);
                        const isReturning = st.committeeTransferStatus === 'returning';
                        const isTransferring =
                          isReturning ||
                          st.committeeTransferStatus === 'transferring' ||
                          tr?.status === 'transferring';
                        const isFinished = isStudentFinishedInsideDay(st);
                        const isCompletedTransfer =
                          !isTransferring &&
                          (tr?.status === 'completed' || (Boolean(tr) && st.lateDelivered));
                        const stuMetric = pace?.studentMetricsById.get(st.id);

                        return (
                          <div
                            key={st.id}
                            className={`p-3 rounded border flex flex-wrap items-center justify-between gap-2 ${
                              isFinished
                                ? 'bg-light-surface-container/55 border-light-outline-variant/60 opacity-90'
                                : stuMetric?.paceStatus === 'stumbled'
                                ? 'bg-light-error-container/25 border-light-error/35'
                                : 'bg-light-surface-container-low/75 border-light-outline-variant'
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-2 flex-1">
                              <span
                                className={`w-6 h-6 rounded-full font-mono text-label-sm flex items-center justify-center shrink-0 tabular-nums ${
                                  isFinished
                                    ? 'bg-success-container text-on-success-container'
                                    : 'bg-light-primary/10 text-light-primary'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <strong className="font-medium truncate text-light-on-surface">
                                    {st.name}
                                  </strong>
                                  <span className="px-1.5 py-0.5 rounded bg-light-surface-container-lowest border border-light-outline-variant text-[11px] font-label text-light-primary">
                                    {getStudentAmountLabel(st)}
                                  </span>
                                  {stuMetric?.paceStatus === 'good' && (
                                    <span className="px-2 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-label">
                                      ماشي كويس (&lt; دقيقتين/وجه)
                                    </span>
                                  )}
                                  {stuMetric?.paceStatus === 'stumbled' && (
                                    <span className="px-2 py-0.5 rounded-full bg-light-error-container text-light-on-error-container text-[11px] font-label">
                                      متعثر (&gt; دقيقتين/وجه)
                                    </span>
                                  )}
                                  {st.failedParts && st.failedParts.length > 0 && !st.hasTested && (
                                    <span className="px-1.5 py-0.5 rounded bg-light-error-container text-light-on-error-container text-[11px] font-label">
                                      مراجعة متعثر
                                    </span>
                                  )}
                                </div>
                                <div className="text-body-sm text-light-on-surface-variant flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                  <span>
                                    {st.hasTested
                                      ? `تم اختباره (${st.examScore ?? '—'}%)`
                                      : isReturning
                                        ? 'عائد من اللجنة لمراجعة المتعثر فيه'
                                        : st.committeeTransferStatus === 'arrived'
                                          ? `وصل إلى ${st.assignedCommittee || 'اللجنة'}`
                                          : stuMetric?.isCurrentlyReciting
                                            ? 'يسمّع الآن'
                                            : st.recitationStatus}
                                  </span>
                                  {stuMetric?.hasTelemetry && (
                                    <span className="font-mono text-[12px] text-light-primary tabular-nums">
                                      •{' '}
                                      {stuMetric.isCurrentlyReciting
                                        ? `جلسته الحالية: ${formatMinutesDuration(
                                            stuMetric.activeSessionMinutes
                                          )} (${stuMetric.totalPagesRecited} وجه${
                                            stuMetric.avgMinutesPerPage !== null
                                              ? ` • ${Number(
                                                  stuMetric.avgMinutesPerPage.toFixed(1)
                                                )} د/وجه`
                                              : ''
                                          })`
                                        : `آخر جلسة: ${formatMinutesDuration(
                                            stuMetric.lastSessionMinutes ??
                                              stuMetric.totalDurationSeconds / 60
                                          )} • متوسط ${
                                            stuMetric.avgMinutesPerPage !== null
                                              ? `${Number(
                                                  stuMetric.avgMinutesPerPage.toFixed(1)
                                                )} د/وجه`
                                              : '—'
                                          } (${stuMetric.totalPagesRecited} وجه)`}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {isTransferring ? (
                                <>
                                  <span className="px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm animate-pulse">
                                    {isReturning ? 'جاري الإرجاع' : 'جاري النقل'}
                                  </span>
                                  {!isArchiveMode && tr?.status === 'transferring' && (
                                    <button
                                      type="button"
                                      disabled={submitting}
                                      onClick={() => handleCompleteTransfer(tr.id, st.name)}
                                      className="px-3 py-1.5 min-h-[38px] rounded-sm bg-success text-white font-label text-label-sm"
                                    >
                                      تم النقل
                                    </button>
                                  )}
                                </>
                              ) : isCompletedTransfer ? (
                                <>
                                  <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                                    تم النقل
                                  </span>
                                  {!isArchiveMode && !isFinished && (
                                    <button
                                      type="button"
                                      disabled={insideSahabaGroups.length < 2}
                                      onClick={() =>
                                        openInsideTransferModal(st, g.sahabaName, g.teacherId)
                                      }
                                      className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant text-light-primary font-label text-label-sm hover:bg-light-surface-container-lowest disabled:opacity-40"
                                    >
                                      نقل لحلقة أخرى
                                    </button>
                                  )}
                                </>
                              ) : !isFinished ? (
                                !isArchiveMode ? (
                                  <button
                                    type="button"
                                    disabled={insideSahabaGroups.length < 2}
                                    onClick={() =>
                                      openInsideTransferModal(st, g.sahabaName, g.teacherId)
                                    }
                                    className="px-3 py-1.5 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-40"
                                  >
                                    نقل لحلقة أخرى
                                  </button>
                                ) : null
                              ) : (
                                <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-[11px]">
                                  أنهى بالحلقة
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </article>
              );
            })}
          </section>
        )
      ) : /* OUTSIDE QURAN DAY: Original Mosque Halaqat */
      outsideHalqaGroups.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
          لا توجد حلقات مسجلة في المجمع.
        </div>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {outsideHalqaGroups.map(({ halqa: h, mosque, teacher, students: hStudents, avgScore, approvedCount }, hIdx) => (
            <article
              key={h.id}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden flex flex-col"
            >
              <div className="px-4 py-3.5 bg-light-surface-container-low border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-full bg-info-container text-on-info-container font-mono text-label-md font-bold flex items-center justify-center shrink-0 tabular-nums">
                    #{hIdx + 1}
                  </span>
                  <div className="min-w-0">
                    <h3 className="font-headline text-title-md text-light-on-surface truncate">
                      {h.name}
                    </h3>
                    <div className="text-body-sm text-light-on-surface-variant flex flex-wrap items-center gap-1.5 mt-0.5">
                      <span className="truncate">
                        {mosque?.name || '—'}
                        {teacher ? ` • المعلم: ${teacher.name}` : ''}
                      </span>
                      {!teacher && <NoTeacherBadge compact />}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setContactTarget({
                        halqaLabel: h.name,
                        teacherName: teacher?.name || 'غير معين',
                        phone: teacher?.phone,
                        mosqueName: mosque?.name,
                      })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-success/40 bg-success-container/70 text-on-success-container font-label text-label-sm hover:bg-success-container"
                  >
                    <span className="material-symbols-outlined text-[15px]">call</span>
                    <span>تواصل مع المعلم</span>
                  </button>
                  <span className="px-2.5 py-0.5 rounded-sm bg-success-container text-on-success-container font-mono text-label-sm tabular-nums">
                    المتوسط: {avgScore !== null ? `${avgScore}%` : '—'}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-sm bg-info-container text-on-info-container font-mono text-label-sm tabular-nums">
                    {hStudents.length} طلاب ({approvedCount} معتمد)
                  </span>
                </div>
              </div>

              <div className="p-4 flex flex-col gap-2">
                {hStudents.length === 0 ? (
                  <span className="text-body-sm text-light-on-surface-variant">
                    لا يوجد طلاب مسجلون في هذه الحلقة الأساسية.
                  </span>
                ) : (
                  hStudents.map((st, idx) => {
                    const tr = activeTransferByStudent.get(st.id);
                    const isTransferring = tr?.status === 'transferring';
                    const isCompleted = tr?.status === 'completed';
                    const latestScore = st.outsideExamScore ?? st.examScore;

                    return (
                      <div
                        key={st.id}
                        className="p-3 rounded bg-light-surface-container-low/70 border border-light-outline-variant flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex items-center gap-2 flex-1">
                          <span className="w-6 h-6 rounded-full bg-light-primary/10 text-light-primary font-mono text-label-sm flex items-center justify-center shrink-0 tabular-nums">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <strong className="font-medium block truncate">{st.name}</strong>
                              <span className="px-1.5 py-0.5 rounded bg-light-surface-container-lowest border border-light-outline-variant text-[11px] font-label text-light-primary">
                                {getStudentAmountLabel(st)}
                              </span>
                            </div>
                            <span className="text-body-sm text-light-on-surface-variant">
                              {st.planApprovalStatus === 'approved'
                                ? 'مرشح معتمد'
                                : st.planApprovalStatus === 'pending'
                                  ? 'بانتظار اعتماد المنسق'
                                  : 'مرفوض الخطة'}
                              {latestScore !== null && latestScore !== undefined
                                ? ` • الدرجة: ${latestScore}%`
                                : ''}
                            </span>
                          </div>
                        </div>

                        {!isArchiveMode && (
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {isTransferring ? (
                              <>
                                <span className="px-2.5 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-sm">
                                  جاري النقل
                                </span>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleCompleteTransfer(tr.id, st.name)}
                                  className="px-3 py-1.5 min-h-[38px] rounded-sm bg-success text-white font-label text-label-sm"
                                >
                                  تم النقل
                                </button>
                              </>
                            ) : isCompleted ? (
                              <>
                                <span className="px-2.5 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-sm">
                                  تم النقل
                                </span>
                                <button
                                  type="button"
                                  disabled={halaqat.length < 2}
                                  onClick={() => openOutsideTransferModal(st, h)}
                                  className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant text-light-primary font-label text-label-sm hover:bg-light-surface-container-lowest disabled:opacity-40"
                                >
                                  نقل لحلقة أخرى
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                disabled={halaqat.length < 2}
                                onClick={() => openOutsideTransferModal(st, h)}
                                className="px-3 py-1.5 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm disabled:opacity-40"
                              >
                                نقل لحلقة أخرى
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Initiate Halqa Transfer Modal */}
      <ModalShell
        open={Boolean(transferTargetModal)}
        onClose={() => setTransferTargetModal(null)}
        title={
          transferTargetModal
            ? `نقل الطالب: ${transferTargetModal.student.name}`
            : 'نقل لحلقة أخرى'
        }
        subtitle={
          transferTargetModal
            ? `الحلقة الحالية: ${transferTargetModal.fromLabel}`
            : undefined
        }
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTransferTargetModal(null)}
              className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting || !destKey}
              onClick={handleStartTransfer}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {submitting ? 'جارٍ الإرسال...' : 'بدء النقل وإشعار الإداري'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              {transferTargetModal?.mode === 'inside'
                ? 'الحلقة المستهدفة داخل اليوم القرآني'
                : 'الحلقة الأساسية المنقول إليها'}
            </span>
            <AppSelect
              value={destKey}
              onChange={setDestKey}
              searchable
              placeholder="اختر الحلقة"
              options={
                transferTargetModal?.mode === 'inside'
                  ? insideSahabaGroups
                      .filter(
                        (g) =>
                          g.teacherId && g.teacherId !== transferTargetModal.fromTeacherId
                      )
                      .map((g) => ({
                        value: g.teacherId!,
                        label: `حلقة ${g.sahabaName} — ${g.teacherName}`,
                        subLabel: `${g.remainingStudents.length} متبقٍ • ${g.remainingJuz} جزء`,
                      }))
                  : halaqat
                      .filter((h) => h.id !== transferTargetModal?.fromHalqaId)
                      .map((h) => ({
                        value: h.id,
                        label: h.name,
                        subLabel: mosqueById.get(h.mosqueId)?.name || '',
                      }))
              }
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الإداري المكلف بالتنفيذ</span>
            <AppSelect
              value={assignedAdminId}
              onChange={setAssignedAdminId}
              searchable
              placeholder="تعيين تلقائي لأحد الإداريين"
              options={[
                { value: '', label: 'تعيين تلقائي لأحد الإداريين' },
                ...adminStaffUsers.map((a) => ({
                  value: a.id,
                  label: a.name,
                  subLabel: formatUserMosquesLabel(a, mosqueById, undefined, ''),
                })),
              ]}
            />
          </div>

          <p className="text-body-sm text-light-on-surface-variant bg-info-container/40 p-3 rounded border border-light-outline-variant">
            عند بدء النقل ستتحول الحالة إلى «جاري النقل»، وتصل مهمة فورية للإداري وإشعار للمعلم، وبمجرد تأكيد الإداري أو الضغط على «تم النقل» يظهر الطالب في قائمة التسميع عند المعلم فوراً.
          </p>
        </div>
      </ModalShell>

      {/* Delayed Transfer Resolution Modal (> 3 mins) */}
      <ModalShell
        open={Boolean(resolveDelayModal)}
        onClose={() => setResolveDelayModal(null)}
        title="معالجة تأخر نقل الطالب"
        subtitle="تجاوزت عملية النقل 3 دقائق وما زالت بانتظار التأكيد"
        maxWidthClass="max-w-md"
        footer={
          resolveDelayModal && (
            <>
              <button
                type="button"
                onClick={() => setResolveDelayModal(null)}
                className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إغلاق
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() =>
                  handleCompleteTransfer(
                    resolveDelayModal.id,
                    userById.get(resolveDelayModal.studentId)?.name
                  )
                }
                className="px-4 py-2 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md disabled:opacity-60"
              >
                تم النقل
              </button>
            </>
          )
        }
      >
        {resolveDelayModal &&
          (() => {
            const student = userById.get(resolveDelayModal.studentId);
            const adminUser = resolveDelayModal.adminStaffId
              ? userById.get(resolveDelayModal.adminStaffId)
              : adminStaffUsers[0];
            const teacherUser = resolveDelayModal.teacherId
              ? userById.get(resolveDelayModal.teacherId)
              : null;
            const destLabel =
              (resolveDelayModal.toHalqaId &&
                halqaById.get(resolveDelayModal.toHalqaId)?.name) ||
              (teacherUser?.temporaryHalqaName
                ? `حلقة ${teacherUser.temporaryHalqaName}`
                : '') ||
              student?.assignedCommittee ||
              'حلقة / لجنة أخرى';

            const renderContactCard = (title: string, person: UserProfile | null | undefined) => (
              <div className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-primary">{title}</span>
                  <strong className="font-medium text-light-on-surface">
                    {person?.name || 'غير معين'}
                  </strong>
                </div>
                {person?.phone ? (
                  <div className="flex flex-wrap gap-2">
                    {buildWhatsAppLink(person.phone) && (
                      <a
                        href={buildWhatsAppLink(person.phone)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-sm bg-success text-white font-label text-label-sm"
                      >
                        <span className="material-symbols-outlined text-[16px]">chat</span>
                        <span>واتساب</span>
                      </a>
                    )}
                    {buildTelLink(person.phone) && (
                      <a
                        href={buildTelLink(person.phone)}
                        className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                      >
                        <span className="material-symbols-outlined text-[16px]">call</span>
                        <span>اتصال (<span dir="ltr" className="tabular-nums">{person.phone}</span>)</span>
                      </a>
                    )}
                  </div>
                ) : (
                  <span className="text-body-sm text-light-on-surface-variant">
                    لا يوجد رقم هاتف مسجل للتواصل المباشر.
                  </span>
                )}
              </div>
            );

            return (
              <div className="flex flex-col gap-3">
                <div className="p-3 rounded bg-light-error-container/60 text-light-on-error-container text-body-md">
                  الطالب: <strong>{student?.name || '—'}</strong> • الوجهة:{' '}
                  <strong>{destLabel}</strong>
                </div>
                {renderContactCard('الإداري المكلف بالنقل', adminUser)}
                {renderContactCard('المعلم المختص بالحلقة', teacherUser)}
              </div>
            );
          })()}
      </ModalShell>

      <TeacherContactModal target={contactTarget} onClose={() => setContactTarget(null)} />
    </div>
  );
};
