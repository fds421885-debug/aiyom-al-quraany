import React, { useEffect, useMemo, useState } from 'react';
import { DRIVER_LANGUAGES } from '../data/driverLanguages';
import {
  assignStudentsTransport,
  recordEarlyStudentReturn,
  updateBusWorkflow,
  upsertMosqueBus,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranDayScheduleRecord,
  TransportBusRecord,
  TripDirection,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { QuranDayPhaseInfo } from './ComplexQuranDay';
import { LiveTripNavigationCard } from './GoogleMapsWidgets';
import { ModalShell } from './ModalShell';

interface AdminStaffTransportProps {
  complexId: string;
  currentUser: UserProfile;
  mosque: MosqueRecord;
  allMosques: MosqueRecord[];
  mosqueStudents: UserProfile[];
  complexTeachers: UserProfile[];
  mosqueBus: TransportBusRecord | null;
  schedule: QuranDayScheduleRecord | null;
  phaseInfo: QuranDayPhaseInfo;
  preselectedStudentIds: string[];
  onClearPreselected: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const AdminStaffTransport: React.FC<AdminStaffTransportProps> = ({
  complexId,
  currentUser,
  mosque,
  allMosques,
  mosqueStudents,
  complexTeachers,
  mosqueBus,
  schedule,
  phaseInfo,
  preselectedStudentIds,
  onClearPreselected,
  onRefresh,
  onShowToast,
}) => {
  const busDirStorageKey = mosqueBus?.id
    ? `qd_bus_dir_confirmed_${mosqueBus.id}`
    : `qd_bus_dir_confirmed_mosque_${mosque.id}`;

  const [confirmedTripDir, setConfirmedTripDir] = useState<TripDirection | null>(() => {
    try {
      const saved = localStorage.getItem(busDirStorageKey);
      if (saved === 'go' || saved === 'return') return saved;
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [selectedIds, setSelectedIds] = useState<string[]>(preselectedStudentIds);
  const [busy, setBusy] = useState(false);

  // Assign Teacher Modal
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [pickedTeacherId, setPickedTeacherId] = useState('');

  // Assign / Edit Bus Modal
  const [busModalOpen, setBusModalOpen] = useState(false);
  const [driverName, setDriverName] = useState(mosqueBus?.driverName || '');
  const [driverNid, setDriverNid] = useState(mosqueBus?.driverNationalId || '');
  const [driverPhone, setDriverPhone] = useState(mosqueBus?.driverPhone || '');

  // Unaccompanied driver link preview language
  const [driverPreviewLang, setDriverPreviewLang] = useState('ar');

  // Early departure log
  const [earlySearch, setEarlySearch] = useState('');
  const [earlyStudentId, setEarlyStudentId] = useState('');
  const [earlyMode, setEarlyMode] = useState<'parent' | 'teacher' | 'bus'>('parent');
  const [earlyCompanionText, setEarlyCompanionText] = useState('');
  const [replacementStudentId, setReplacementStudentId] = useState('');

  useEffect(() => {
    if (preselectedStudentIds.length > 0) {
      setSelectedIds(preselectedStudentIds);
      onClearPreselected();
    }
  }, [preselectedStudentIds, onClearPreselected]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(busDirStorageKey);
      if (saved === 'go' || saved === 'return') {
        setConfirmedTripDir(saved);
        return;
      }
    } catch {
      // ignore storage errors
    }
    if (
      mosqueBus &&
      (mosqueBus.boardingStage === 'boarding' ||
        mosqueBus.boardingStage === 'ready' ||
        mosqueBus.status === 'في الطريق' ||
        mosqueBus.status === 'وصل للمقر')
    ) {
      setConfirmedTripDir(mosqueBus.tripDirection || 'go');
    } else {
      setConfirmedTripDir(null);
    }
  }, [
    busDirStorageKey,
    mosqueBus,
    mosqueBus?.boardingStage,
    mosqueBus?.status,
    mosqueBus?.tripDirection,
  ]);

  const busAlreadyActiveInTrip = Boolean(
    mosqueBus &&
      (mosqueBus.boardingStage === 'boarding' ||
        mosqueBus.boardingStage === 'ready' ||
        mosqueBus.status === 'في الطريق' ||
        mosqueBus.status === 'وصل للمقر')
  );
  const activeSelectedTripDir: TripDirection | null =
    confirmedTripDir || (busAlreadyActiveInTrip ? mosqueBus?.tripDirection || 'go' : null);
  const tripDirectionConfirmed = activeSelectedTripDir !== null;
  const tripDir: TripDirection =
    activeSelectedTripDir || (phaseInfo.phase === 'ended' ? 'return' : 'go');

  useEffect(() => {
    if (mosqueBus && !busModalOpen) {
      setDriverName(mosqueBus.driverName || '');
      setDriverNid(mosqueBus.driverNationalId || '');
      setDriverPhone(mosqueBus.driverPhone || '');
    }
  }, [mosqueBus, busModalOpen]);

  const approvedStudents = useMemo(
    () => mosqueStudents.filter((s) => s.tripApproved !== false),
    [mosqueStudents]
  );

  useEffect(() => {
    const validIds = new Set(approvedStudents.map((s) => s.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [approvedStudents]);

  const hostMosque = useMemo(() => {
    if (schedule?.hostMosqueId) {
      const m = allMosques.find((x) => x.id === schedule.hostMosqueId);
      if (m) return m;
    }
    return (
      allMosques.find((m) => m.mosqueType === 'مسجد رئيسي') ||
      allMosques[0] ||
      mosque
    );
  }, [schedule, allMosques, mosque]);

  const mapOrigin = tripDir === 'go' ? mosque : hostMosque;
  const mapDest = tripDir === 'go' ? hostMosque : mosque;

  const teacherOptions = useMemo(
    () =>
      complexTeachers
        .slice()
        .sort((a, b) => {
          const aOwn = a.mosqueId === mosque.id ? 0 : 1;
          const bOwn = b.mosqueId === mosque.id ? 0 : 1;
          return aOwn - bOwn;
        })
        .map((t) => ({
          value: t.id,
          label: t.name,
          subLabel: `${t.mosqueId === mosque.id ? 'معلم في مسجدك' : 'معلم بالمجمع'} • ${t.phone || t.nationalId}`,
        })),
    [complexTeachers, mosque.id]
  );

  const langOptions = useMemo(
    () =>
      DRIVER_LANGUAGES.map((l) => ({
        value: l.code,
        label: `${l.nativeName} — ${l.name}`,
      })),
    []
  );

  const earlyStudentOptions = useMemo(() => {
    const q = earlySearch.trim().toLowerCase();
    return approvedStudents
      .filter(
        (s) =>
          !s.returnedAt &&
          (!q || s.name.toLowerCase().includes(q) || s.nationalId.includes(q))
      )
      .map((s) => ({
        value: s.id,
        label: s.name,
        subLabel: `${s.nationalId} • ${s.temporaryHalqaName ? `حلقة ${s.temporaryHalqaName}` : s.halqaName || ''}`,
      }));
  }, [approvedStudents, earlySearch]);

  const waitingReplacementOptions = useMemo(
    () =>
      mosqueStudents
        .filter((s) => s.id !== earlyStudentId && !s.returnedAt && s.attendanceStatus === 'حاضر' && !s.hasTested)
        .map((s) => ({
          value: s.id,
          label: s.name,
          subLabel: s.track || 'طالب بالمسجد',
        })),
    [mosqueStudents, earlyStudentId]
  );

  const deliveryStats = useMemo(() => {
    const arrivedNotAttended = approvedStudents.filter(
      (s) => s.tripStatus === 'وصل للمقر' && s.attendanceStatus !== 'حاضر'
    ).length;
    const arrivedAndAttended = approvedStudents.filter(
      (s) => s.attendanceStatus === 'حاضر' && !s.returnedAt
    ).length;
    const onTheWay = approvedStudents.filter((s) => s.tripStatus === 'في الطريق').length;
    const waitingDeparture = approvedStudents.filter(
      (s) => !s.tripStatus || s.tripStatus === 'بانتظار الانطلاق'
    ).length;
    const returning = approvedStudents.filter((s) => s.tripStatus === 'عائد').length;
    const returnedWithParent = approvedStudents.filter(
      (s) => Boolean(s.returnedAt) && (s.returnedWith?.includes('ولي') || s.transportAssignment === 'parent')
    ).length;

    return {
      arrivedNotAttended,
      arrivedAndAttended,
      onTheWay,
      waitingDeparture,
      returning,
      returnedWithParent,
    };
  }, [approvedStudents]);

  const returnedStudentsLog = useMemo(
    () =>
      approvedStudents
        .filter((s) => Boolean(s.returnedAt))
        .sort(
          (a, b) =>
            new Date(b.returnedAt!).getTime() - new Date(a.returnedAt!).getTime()
        ),
    [approvedStudents]
  );

  const toggleSelectStudent = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSwitchTripDirection = async (dir: TripDirection) => {
    setConfirmedTripDir(dir);
    try {
      localStorage.setItem(busDirStorageKey, dir);
    } catch {
      // ignore storage errors
    }
    if (mosqueBus) {
      setBusy(true);
      await updateBusWorkflow(mosqueBus.id, { tripDirection: dir });
      setBusy(false);
      await onRefresh();
    }
    onShowToast({
      type: 'success',
      text:
        dir === 'go'
          ? 'تم تحديد رحلة الذهاب — يمكنك الآن تحديد مرحلة التعبئة للباص.'
          : 'تم تحديد رحلة العودة — يمكنك الآن تحديد مرحلة التعبئة للباص.',
    });
  };

  const handleAssignWithParent = async () => {
    if (selectedIds.length === 0) {
      onShowToast({ type: 'error', text: 'يرجى تحديد طالب واحد على الأقل أولاً.' });
      return;
    }
    setBusy(true);
    const res = await assignStudentsTransport({
      studentIds: selectedIds,
      mode: 'parent',
      companionName: 'ولي الأمر',
      tripDirection: tripDir,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({ type: 'success', text: 'تم تعيين النقل مع ولي الأمر بنجاح.' });
    setSelectedIds([]);
    await onRefresh();
  };

  const handleAssignWithTeacher = async () => {
    if (selectedIds.length === 0 || !pickedTeacherId) {
      onShowToast({ type: 'error', text: 'يرجى تحديد المعلم المرافق.' });
      return;
    }
    const teacher = complexTeachers.find((t) => t.id === pickedTeacherId);
    if (!teacher) return;

    setBusy(true);
    const res = await assignStudentsTransport({
      studentIds: selectedIds,
      mode: 'teacher',
      companionUserId: teacher.id,
      companionName: teacher.name,
      companionPhone: teacher.phone || '',
      tripDirection: tripDir,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم إسناد الطلاب مع المعلم ${teacher.name} وتحديث شاشة ولي الأمر برقم جواله.`,
    });
    setTeacherModalOpen(false);
    setSelectedIds([]);
    await onRefresh();
  };

  const handleSaveBusAssignment = async () => {
    setBusy(true);
    const busRes = await upsertMosqueBus({
      busId: mosqueBus?.id || null,
      complexId,
      mosqueId: mosque.id,
      mosqueName: mosque.name,
      driverName,
      driverNationalId: driverNid,
      driverPhone,
      passengerIds: selectedIds,
      tripDirection: tripDir,
      isAccompanied: mosqueBus?.isAccompanied ?? true,
    });

    if (busRes.error || !busRes.data) {
      setBusy(false);
      onShowToast({ type: 'error', text: busRes.error || 'تعذر حفظ الباص.' });
      return;
    }

    if (selectedIds.length > 0) {
      await assignStudentsTransport({
        studentIds: selectedIds,
        mode: 'bus',
        busId: busRes.data.id,
        busName: busRes.data.name,
        companionName: busRes.data.driverName,
        companionPhone: busRes.data.driverPhone,
        tripDirection: tripDir,
      });
    }

    setBusy(false);
    setBusModalOpen(false);
    setSelectedIds([]);
    onShowToast({ type: 'success', text: `تم حفظ ${busRes.data.name} وإلحاق الركاب.` });
    await onRefresh();
  };

  const handleBusWorkflow = async (
    patch: Parameters<typeof updateBusWorkflow>[1],
    successText: string
  ) => {
    if (!mosqueBus) return;
    setBusy(true);
    const res = await updateBusWorkflow(mosqueBus.id, patch);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({ type: 'success', text: successText });
    await onRefresh();
  };

  const driverShareUrl = useMemo(() => {
    if (!mosqueBus?.driverToken) return '';
    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://quranday.app';
    return `${origin}/?driverToken=${encodeURIComponent(mosqueBus.driverToken)}`;
  }, [mosqueBus?.driverToken]);

  const handleCopyDriverLink = async () => {
    if (!driverShareUrl) return;
    try {
      await navigator.clipboard?.writeText(driverShareUrl);
      onShowToast({
        type: 'success',
        text: 'تم نسخ رابط السائق المباشر (يدعم 100 لغة).',
      });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ التلقائي للرابط.' });
    }
  };

  const handleRecordEarlyReturn = async () => {
    const stu = approvedStudents.find((s) => s.id === earlyStudentId);
    if (!stu) {
      onShowToast({ type: 'error', text: 'يرجى اختيار الطالب المنصرف مبكراً.' });
      return;
    }
    const waitingRep = replacementStudentId
      ? mosqueStudents.find((s) => s.id === replacementStudentId) || null
      : null;
    const withLabel =
      earlyCompanionText.trim() ||
      (earlyMode === 'parent'
        ? 'ولي الأمر'
        : earlyMode === 'teacher'
        ? 'مع معلم'
        : mosqueBus?.name || 'الباص');

    setBusy(true);
    const res = await recordEarlyStudentReturn({
      complexId,
      student: stu,
      mode: earlyMode,
      returnedWith: withLabel,
      recordedByName: currentUser.name,
      waitingReplacementStudent: waitingRep,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text:
        earlyMode === 'parent'
          ? 'تم تسجيل الانصراف المبكر مع ولي الأمر وإخراج الطالب من إحصاء التسميع.'
          : 'تم توثيق رحلة العودة المبكرة للطالب.',
    });
    setEarlyStudentId('');
    setEarlyCompanionText('');
    setReplacementStudentId('');
    await onRefresh();
  };

  const busPassengers = useMemo(
    () =>
      mosqueBus
        ? approvedStudents.filter(
            (s) =>
              mosqueBus.passengerIds.includes(s.id) ||
              s.transportAssignment === 'bus'
          )
        : [],
    [mosqueBus, approvedStudents]
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Trip Direction Toggle + Delivery Status Cards */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                وجهة ومسار النقل — {mosque.name}
              </h2>
              {!tripDirectionConfirmed ? (
                <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-label">
                  الخطوة 1: حدد نوع الرحلة أولاً (ذهاب أم عودة)
                </span>
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-[11px] font-label">
                  محدد: {activeSelectedTripDir === 'go' ? 'رحلة الذهاب' : 'رحلة العودة'}
                </span>
              )}
            </div>
            <span className="text-body-sm text-light-on-surface-variant">
              {!tripDirectionConfirmed
                ? 'اختر هل هذه رحلة الذهاب أم رحلة العودة أولاً لفتح خيارات تعبئة الباص.'
                : activeSelectedTripDir === 'go'
                ? `رحلة الذهاب: من ${mosque.name} إلى ${hostMosque.name}`
                : `رحلة العودة: من ${hostMosque.name} إلى ${mosque.name}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSwitchTripDirection('go')}
              className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md transition-colors disabled:opacity-60 ${
                activeSelectedTripDir === 'go'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary'
              }`}
            >
              رحلة الذهاب
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSwitchTripDirection('return')}
              className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md transition-colors disabled:opacity-60 ${
                activeSelectedTripDir === 'return'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'border border-light-outline-variant bg-light-surface-container-low text-light-on-surface hover:border-light-primary'
              }`}
            >
              رحلة العودة
            </button>
          </div>
        </div>

        {/* 6 Live Status Boxes */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3 rounded bg-warning-container text-on-warning-container">
            <span className="text-body-sm block">وصل ولم يُحضّر</span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.arrivedNotAttended}
            </strong>
          </div>
          <div className="p-3 rounded bg-success-container text-on-success-container">
            <span className="text-body-sm block">وصل وحُضّر</span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.arrivedAndAttended}
            </strong>
          </div>
          <div className="p-3 rounded bg-info-container text-on-info-container">
            <span className="text-body-sm block">في الطريق</span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.onTheWay}
            </strong>
          </div>
          <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
            <span className="text-body-sm text-light-on-surface-variant block">
              بانتظار الانطلاق
            </span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.waitingDeparture}
            </strong>
          </div>
          <div className="p-3 rounded bg-info-container/70 text-on-info-container">
            <span className="text-body-sm block">عائد للمسجد</span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.returning}
            </strong>
          </div>
          <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
            <span className="text-body-sm text-light-on-surface-variant block">
              عاد مع ولي أمره
            </span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.returnedWithParent}
            </strong>
          </div>
        </div>
      </section>

      {/* Multi-Select Student Transport Assignment */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              توزيع الطلاب على وسائل النقل ({approvedStudents.length})
            </h3>
            <span className="text-body-sm text-light-on-surface-variant">
              حدد الطلاب من القائمة ثم اختر وسيلة النقل المناسبة
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={handleAssignWithParent}
              className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:bg-light-surface-container disabled:opacity-50"
            >
              مع ولي الأمر
            </button>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={() => {
                setPickedTeacherId(teacherOptions[0]?.value || '');
                setTeacherModalOpen(true);
              }}
              className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:bg-light-surface-container disabled:opacity-50"
            >
              مع معلم
            </button>
            <button
              type="button"
              disabled={busy || (selectedIds.length === 0 && !mosqueBus)}
              onClick={() => setBusModalOpen(true)}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
            >
              {mosqueBus ? `إضافة إلى ${mosqueBus.name}` : 'تعيين باص المسجد'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto p-1">
          {approvedStudents.map((stu) => {
            const isChecked = selectedIds.includes(stu.id);
            return (
              <label
                key={stu.id}
                className={`p-3 rounded border cursor-pointer flex items-start gap-2.5 transition-colors ${
                  isChecked
                    ? 'border-light-primary bg-light-primary/8'
                    : 'border-light-outline-variant bg-light-surface-container-low/50 hover:bg-light-surface-container-low'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => toggleSelectStudent(stu.id)}
                  className="mt-1 w-4 h-4 accent-light-primary"
                />
                <div className="min-w-0 flex-1 text-body-sm">
                  <strong className="block text-light-on-surface truncate">
                    {stu.name}
                  </strong>
                  <span className="block text-light-on-surface-variant truncate">
                    {stu.arrivalMethod || 'غير محدد'}
                    {stu.companionPhone ? ` • ${stu.companionPhone}` : ''}
                  </span>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-light-surface-container text-[11px]">
                    {stu.tripStatus || 'بانتظار الانطلاق'}
                  </span>
                </div>
              </label>
            );
          })}
        </div>
      </section>

      {/* Mosque Bus Live Workflow & Map */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              {mosqueBus ? mosqueBus.name : `باص ${mosque.name}`}
            </h3>
            <span className="text-body-sm text-light-on-surface-variant">
              {mosqueBus
                ? `السائق: ${mosqueBus.driverName}${
                    mosqueBus.driverNationalId ? ` • الهوية: ${mosqueBus.driverNationalId}` : ''
                  } • الجوال: ${mosqueBus.driverPhone || '—'} • الركاب: ${busPassengers.length} • الحالة: ${mosqueBus.status}`
                : 'لم يتم إدخال بيانات باص المسجد بعد'}
            </span>
            {mosqueBus && (
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-[11px] font-label">
                  {mosqueBus.tripDirection === 'return' ? 'اتجاه العودة' : 'اتجاه الذهاب'}
                </span>
                <span className="px-2 py-0.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-[11px] font-label">
                  {mosqueBus.isAccompanied === false ? 'غير مرافق (رابط سائق)' : 'مرافق (إشراف إداري)'}
                </span>
                {(mosqueBus.currentLat != null || mapOrigin.latitude != null) && (
                  <span className="px-2 py-0.5 rounded-sm bg-success-container/70 text-on-success-container text-[11px] font-label inline-flex items-center gap-1">
                    <span className="material-symbols-outlined text-[13px]">location_on</span>
                    <span>الموقع والخريطة مفعّلان</span>
                  </span>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setBusModalOpen(true)}
            className="px-3.5 py-2 min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md"
          >
            {mosqueBus ? 'تعديل بيانات السائق' : 'إعداد باص المسجد'}
          </button>
        </div>

        {mosqueBus && (() => {
          const boardingStageSelected =
            tripDirectionConfirmed &&
            (mosqueBus.boardingStage === 'boarding' || mosqueBus.boardingStage === 'ready');
          const isBoardingReady =
            tripDirectionConfirmed && mosqueBus.boardingStage === 'ready';

          return (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Required Stage Selector: التعبئة vs عبوا وخلصوا (تم التعبئة) — Locked until trip direction is selected */}
                <div
                  className={`p-4 rounded border border-light-outline-variant bg-light-surface-container-low/60 flex flex-col gap-3 transition-opacity ${
                    !tripDirectionConfirmed ? 'opacity-55 pointer-events-none select-none' : ''
                  }`}
                  aria-disabled={!tripDirectionConfirmed}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-label text-label-md text-light-on-surface">
                      الخطوة 2: المرحلة الحالية للباص (مطلوب تحديدها أولاً)
                    </span>
                    {!tripDirectionConfirmed ? (
                      <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-label">
                        مقفل حتى تحديد الذهاب/العودة
                      </span>
                    ) : !boardingStageSelected ? (
                      <span className="px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container text-[11px] font-label">
                        لم تُحدد المرحلة بعد
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={
                        !tripDirectionConfirmed ||
                        busy ||
                        mosqueBus.status === 'في الطريق' ||
                        mosqueBus.status === 'وصل للمقر'
                      }
                      onClick={() =>
                        handleBusWorkflow(
                          { boardingStage: 'boarding', tripDirection: tripDir },
                          'الباص الآن في مرحلة التعبئة — يُقفل الانطلاق حتى يتم التعبئة.'
                        )
                      }
                      className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md disabled:opacity-50 ${
                        tripDirectionConfirmed && mosqueBus.boardingStage === 'boarding'
                          ? 'bg-warning text-white'
                          : 'border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container'
                      }`}
                    >
                      التعبئة (لا زال يعبّي)
                    </button>
                    <button
                      type="button"
                      disabled={!tripDirectionConfirmed || busy}
                      onClick={() =>
                        handleBusWorkflow(
                          { boardingStage: 'ready', tripDirection: tripDir },
                          'تم تأكيد التعبئة بالكامل — يمكنك الآن الانطلاق وفتح الملاحة.'
                        )
                      }
                      className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md disabled:opacity-50 ${
                        tripDirectionConfirmed && mosqueBus.boardingStage === 'ready'
                          ? 'bg-success text-white'
                          : 'border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container'
                      }`}
                    >
                      تم التعبئة (عبوا وخلصوا)
                    </button>
                  </div>
                </div>

                {/* Accompanied vs Unaccompanied Switch — Locked until تم التعبئة */}
                <div
                  className={`p-4 rounded border border-light-outline-variant bg-light-surface-container-low/60 flex flex-col gap-3 transition-opacity ${
                    !isBoardingReady ? 'opacity-55 pointer-events-none select-none' : ''
                  }`}
                  aria-disabled={!isBoardingReady}
                >
                  <span className="font-label text-label-md text-light-on-surface">
                    الخطوة 3: المرافقة والملاحة
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy || !isBoardingReady}
                      onClick={() =>
                        handleBusWorkflow(
                          { isAccompanied: true },
                          'تم التبديل لوضع باص مرافق.'
                        )
                      }
                      className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md ${
                        mosqueBus.isAccompanied !== false
                          ? 'bg-light-primary text-light-on-primary'
                          : 'border border-light-outline-variant bg-light-surface-container-lowest'
                      }`}
                    >
                      مرافق (إشراف إداري مباشر)
                    </button>
                    <button
                      type="button"
                      disabled={busy || !isBoardingReady}
                      onClick={() =>
                        handleBusWorkflow(
                          { isAccompanied: false },
                          'تم التبديل لوضع غير مرافق وتجهيز رابط السائق.'
                        )
                      }
                      className={`px-4 py-2 min-h-[44px] rounded-sm font-label text-label-md ${
                        mosqueBus.isAccompanied === false
                          ? 'bg-light-primary text-light-on-primary'
                          : 'border border-light-outline-variant bg-light-surface-container-lowest'
                      }`}
                    >
                      غير مرافق (رابط السائق)
                    </button>
                  </div>
                </div>
              </div>

              {!isBoardingReady ? (
                <div className="p-5 rounded border border-warning/40 bg-warning-container/60 text-on-warning-container flex items-start gap-3">
                  <span className="material-symbols-outlined text-[24px] shrink-0 mt-0.5">
                    lock
                  </span>
                  <div className="flex flex-col gap-1">
                    <strong className="font-headline text-title-sm">
                      {!tripDirectionConfirmed
                        ? 'حدد أولاً نوع الرحلة (رحلة الذهاب أم رحلة العودة)'
                        : !boardingStageSelected
                        ? 'لوحة الباص مقفلة — حدد المرحلة الحالية للباص أولاً'
                        : 'الباص في مرحلة التعبئة الآن — جميع إجراءات الرحلة مقفلة'}
                    </strong>
                    <p className="text-body-sm">
                      {!tripDirectionConfirmed
                        ? 'لا يمكنك اختيار حالة التعبئة أو تنفيذ أي إجراء للباص قبل تحديد نوع الرحلة من الأعلى: هل هي «رحلة الذهاب» أم «رحلة العودة».'
                        : !boardingStageSelected
                        ? 'اختر أولاً هل الباص في «التعبئة (لا زال يعبّي)» أم «تم التعبئة (عبوا وخلصوا)». لا يمكن تنفيذ أي إجراء للرحلة قبل تحديد المرحلة وإتمام التعبئة.'
                        : 'بينما الباص لا يزال في مرحلة التعبئة، لا يمكن المرافقة أو فتح الملاحة أو الانطلاق. بمجرد اكتمال ركوب الطلاب اضغط «تم التعبئة (عبوا وخلصوا)» ليظهر لك زر «انطلق».'}
                    </p>
                  </div>
                </div>
              ) : mosqueBus.isAccompanied !== false ? (
                <LiveTripNavigationCard
                  mapElementId={`admin-staff-bus-map-${mosqueBus.id}-${tripDir}`}
                  originLat={mosqueBus.currentLat ?? mapOrigin.latitude ?? mosque.latitude ?? null}
                  originLng={mosqueBus.currentLng ?? mapOrigin.longitude ?? mosque.longitude ?? null}
                  originTitle={mapOrigin.name}
                  destLat={mapDest.latitude ?? mosqueBus.currentLat ?? mapOrigin.latitude ?? null}
                  destLng={mapDest.longitude ?? mosqueBus.currentLng ?? mapOrigin.longitude ?? null}
                  destTitle={mapDest.name}
                  liveGpsCoords={
                    mosqueBus.currentLat != null && mosqueBus.currentLng != null
                      ? { lat: mosqueBus.currentLat, lng: mosqueBus.currentLng }
                      : null
                  }
                  busy={busy}
                  tripStarted={mosqueBus.status === 'في الطريق'}
                  tripArrived={mosqueBus.status === 'وصل للمقر'}
                  sequentialTripControls
                  actionLabels={{ start: 'انطلق', arrive: 'وصول (تأكيد الوصول للمقر)' }}
                  onStartTrip={() =>
                    handleBusWorkflow(
                      { action: 'depart', tripDirection: tripDir },
                      'تم تأكيد انطلاق الباص في الطريق وتفعيل الملاحة.'
                    )
                  }
                  onArriveTrip={() =>
                    handleBusWorkflow(
                      { action: 'arrive', tripDirection: tripDir },
                      'تم تأكيد وصول الباص للمقر — يمكنك الآن تحضير طلاب الباص.'
                    )
                  }
                />
              ) : (
                <div className="p-4 rounded border border-light-primary/30 bg-info-container/40 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="font-label text-label-md text-light-primary block">
                        رابط بوابة السائق الخارجية (يدعم 100 لغة + تتبع GPS)
                      </strong>
                      <span className="text-body-sm text-light-on-surface-variant">
                        يفتح بدون تسجيل دخول وينتهي تلقائياً بعد 60 ثانية من ضغط السائق على «تم».
                      </span>
                    </div>
                    <div className="w-full sm:w-56">
                      <AppSelect
                        value={driverPreviewLang}
                        onChange={setDriverPreviewLang}
                        options={langOptions}
                        searchable
                        placeholder="لغة البوابة..."
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={driverShareUrl}
                      dir="ltr"
                      className="w-full sm:w-auto sm:min-w-[220px] min-w-0 flex-1 h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-sm"
                    />
                    <button
                      type="button"
                      onClick={handleCopyDriverLink}
                      className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
                    >
                      نسخ رابط السائق
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleBusWorkflow(
                          { regenerateToken: true },
                          'تم تجديد رابط السائق وإلغاء الرابط السابق.'
                        )
                      }
                      className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md"
                    >
                      تجديد الرابط
                    </button>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </section>

      {/* Early Departure & Live Return Log */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
        <div>
          <h3 className="font-headline text-headline-sm text-light-on-surface">
            تسجيل الانصراف والعودة المبكرة خلال اليوم القرآني
          </h3>
          <span className="text-body-sm text-light-on-surface-variant">
            في حال انصراف الطالب مع ولي أمره مبكراً يُسحب تلقائياً من حلقة التسميع ويُرسل إشعار تعويض بطالب منتظر.
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block font-label text-label-md mb-1">بحث واختيار الطالب</label>
            <AppSelect
              value={earlyStudentId}
              onChange={setEarlyStudentId}
              options={earlyStudentOptions}
              placeholder="ابحث عن الطالب..."
              searchable
            />
          </div>
          <div>
            <label className="block font-label text-label-md mb-1">جهة الانصراف</label>
            <AppSelect
              value={earlyMode}
              onChange={(v) => setEarlyMode(v as 'parent' | 'teacher' | 'bus')}
              options={[
                { value: 'parent', label: 'مع ولي الأمر (انصراف نهائي)' },
                { value: 'teacher', label: 'مع معلم' },
                { value: 'bus', label: 'عبر الباص' },
              ]}
              searchable={false}
            />
          </div>
          <div>
            <label className="block font-label text-label-md mb-1">اسم المرافق / ملاحظة</label>
            <input
              type="text"
              value={earlyCompanionText}
              onChange={(e) => setEarlyCompanionText(e.target.value)}
              placeholder="مثال: والده / المعلم..."
              className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
            />
          </div>
          <div>
            <label className="block font-label text-label-md mb-1">طالب بديل منتظر (اختياري)</label>
            <AppSelect
              value={replacementStudentId}
              onChange={setReplacementStudentId}
              options={waitingReplacementOptions}
              placeholder="اختيار طالب بديل..."
              searchable
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <input
            type="text"
            value={earlySearch}
            onChange={(e) => setEarlySearch(e.target.value)}
            placeholder="تصفية سريعة لقائمة المنصرفين..."
            className="h-10 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm w-full sm:w-64"
          />
          <button
            type="button"
            disabled={busy || !earlyStudentId}
            onClick={handleRecordEarlyReturn}
            className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
          >
            توثيق الانصراف والعودة
          </button>
        </div>

        {returnedStudentsLog.length > 0 && (
          <div className="overflow-x-auto border border-light-outline-variant rounded">
            <table className="w-full text-right text-body-sm">
              <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-light-on-surface-variant">
                <tr>
                  <th className="px-3 py-2.5">الطالب</th>
                  <th className="px-3 py-2.5">عاد مع</th>
                  <th className="px-3 py-2.5">سجل بواسطة</th>
                  <th className="px-3 py-2.5">وقت التوثيق</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant">
                {returnedStudentsLog.map((stu) => (
                  <tr key={stu.id}>
                    <td className="px-3 py-2.5 font-medium">{stu.name}</td>
                    <td className="px-3 py-2.5">{stu.returnedWith || 'ولي الأمر'}</td>
                    <td className="px-3 py-2.5">{stu.returnRecordedBy || currentUser.name}</td>
                    <td className="px-3 py-2.5 font-mono tabular-nums">
                      {stu.returnedAt
                        ? new Date(stu.returnedAt).toLocaleTimeString('ar-SA', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Pick Accompanying Teacher Modal */}
      <ModalShell
        open={teacherModalOpen}
        onClose={() => setTeacherModalOpen(false)}
        title="إسناد الطلاب لمرافقة معلم"
        subtitle="سيظهر اسم المعلم ورقم جواله مباشرة في صفحة ولي الأمر"
        footer={
          <>
            <button
              type="button"
              onClick={() => setTeacherModalOpen(false)}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy || !pickedTeacherId}
              onClick={handleAssignWithTeacher}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
            >
              تأكيد الإسناد للمعلم
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="font-label text-label-md">اختر المعلم المرافق</label>
          <AppSelect
            value={pickedTeacherId}
            onChange={setPickedTeacherId}
            options={teacherOptions}
            searchable
            placeholder="اختر المعلم..."
          />
        </div>
      </ModalShell>

      {/* Bus Driver Setup Modal */}
      <ModalShell
        open={busModalOpen}
        onClose={() => setBusModalOpen(false)}
        title={`بيانات سائق باص ${mosque.name}`}
        subtitle="يتم تسمية الباص تلقائياً باسم المسجد"
        footer={
          <>
            <button
              type="button"
              onClick={() => setBusModalOpen(false)}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveBusAssignment}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
            >
              {busy ? 'جارٍ الحفظ...' : 'حفظ بيانات الباص'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div>
            <label className="block font-label text-label-md mb-1">اسم السائق *</label>
            <input
              type="text"
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="الاسم الكامل للسائق"
              className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
            />
          </div>
          <div>
            <label className="block font-label text-label-md mb-1">رقم الهوية / الإقامة (10 أرقام)</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={driverNid}
              onChange={(e) => setDriverNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
              placeholder="10xxxxxxxx / 20xxxxxxxx"
              className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
              dir="ltr"
            />
          </div>
          <div>
            <label className="block font-label text-label-md mb-1">رقم تواصل السائق *</label>
            <input
              type="tel"
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value)}
              placeholder="05xxxxxxxx"
              className="w-full h-11 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-mono text-body-md"
              dir="ltr"
            />
          </div>
        </div>
      </ModalShell>
    </div>
  );
};
