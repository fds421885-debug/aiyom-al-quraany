import React, { useEffect, useMemo, useState } from 'react';
import { DRIVER_LANGUAGES } from '../data/driverLanguages';
import {
  assignStudentsTransport,
  buildTelLink,
  isStudentEarlyReturnedOrExcluded,
  prepareMosqueTransportForReturnTrip,
  recordEarlyStudentReturn,
  resetMosqueTransportForReturnTrip,
  updateBusWorkflow,
  updateStudentTripProgress,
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
import { ModalShell } from './ModalShell';
import { PhoneInput } from './PhoneInput';
import { userBelongsToMosque } from '../utils/mosqueHelpers';

interface AdminStaffTransportProps {
  complexId: string;
  currentUser: UserProfile;
  mosque: MosqueRecord;
  allMosques: MosqueRecord[];
  mosqueStudents: UserProfile[];
  complexTeachers: UserProfile[];
  complexCoordinators: UserProfile[];
  complexAdminStaff: UserProfile[];
  mosqueBus: TransportBusRecord | null;
  schedule: QuranDayScheduleRecord | null;
  phaseInfo: QuranDayPhaseInfo;
  preselectedStudentIds: string[];
  onClearPreselected: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

interface CompanionGroup {
  key: string;
  userId?: string;
  name: string;
  phone: string;
  roleTitle?: string;
  students: UserProfile[];
  excusedStudents: UserProfile[];
}

function getTripStatusBadgeClass(status?: string | null): string {
  if (status === 'وصل للمقر' || status === 'عاد') {
    return 'bg-success-container text-on-success-container';
  }
  if (status === 'في الطريق' || status === 'عائد') {
    return 'bg-info-container text-on-info-container';
  }
  return 'bg-light-surface-container text-light-on-surface-variant';
}

export const AdminStaffTransport: React.FC<AdminStaffTransportProps> = ({
  complexId,
  currentUser,
  mosque,
  allMosques,
  mosqueStudents,
  complexTeachers,
  complexCoordinators,
  complexAdminStaff,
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
  const [unassignedSearch, setUnassignedSearch] = useState('');
  const [busy, setBusy] = useState(false);

  // Pick Accompanying Teacher Modal
  const [teacherModalOpen, setTeacherModalOpen] = useState(false);
  const [pickedTeacherId, setPickedTeacherId] = useState('');

  // Pick Accompanying Educational Coordinator Modal
  const [coordModalOpen, setCoordModalOpen] = useState(false);
  const [pickedCoordId, setPickedCoordId] = useState('');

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

  // All mosque students who are NOT excluded or early-returned
  const eligibleStudents = useMemo(
    () => mosqueStudents.filter((s) => !isStudentEarlyReturnedOrExcluded(s)),
    [mosqueStudents]
  );

  // Early-departed / excused students ("مستأذن")
  const excusedStudents = useMemo(
    () => mosqueStudents.filter((s) => isStudentEarlyReturnedOrExcluded(s)),
    [mosqueStudents]
  );

  // Partition eligible students strictly into mutually exclusive destination buckets:
  // 1) Bus, 2) Parents, 3) Teachers, 4) Educational Coordinators, 5) Admin Staff ("معي"), 6) Unassigned pool
  const {
    unassignedStudents,
    parentStudents,
    busPassengers,
    teacherStudents,
    coordinatorStudents,
    adminStaffStudents,
  } = useMemo(() => {
    const busIdSet = new Set(mosqueBus?.passengerIds || []);
    const unassigned: UserProfile[] = [];
    const parents: UserProfile[] = [];
    const bus: UserProfile[] = [];
    const teachers: UserProfile[] = [];
    const coordinators: UserProfile[] = [];
    const adminStaff: UserProfile[] = [];

    for (const stu of eligibleStudents) {
      const assign = stu.transportAssignment;
      if (assign === 'bus' || (busIdSet.has(stu.id) && (!assign || assign === 'unassigned'))) {
        bus.push(stu);
      } else if (assign === 'parent') {
        parents.push(stu);
      } else if (assign === 'teacher') {
        teachers.push(stu);
      } else if (assign === 'edu_coordinator') {
        coordinators.push(stu);
      } else if (assign === 'admin_staff') {
        adminStaff.push(stu);
      } else {
        unassigned.push(stu);
      }
    }

    return {
      unassignedStudents: unassigned,
      parentStudents: parents,
      busPassengers: bus,
      teacherStudents: teachers,
      coordinatorStudents: coordinators,
      adminStaffStudents: adminStaff,
    };
  }, [eligibleStudents, mosqueBus?.passengerIds]);

  // Partition excused ("مستأذن") students under whoever they actually left with
  const {
    excusedBusStudents,
    excusedParentStudents,
    excusedTeacherStudents,
    excusedCoordinatorStudents,
    excusedAdminStaffStudents,
  } = useMemo(() => {
    const bus: UserProfile[] = [];
    const parents: UserProfile[] = [];
    const teachers: UserProfile[] = [];
    const coordinators: UserProfile[] = [];
    const adminStaff: UserProfile[] = [];

    for (const stu of excusedStudents) {
      const rw = (stu.returnedWith || '').trim();
      const rwLower = rw.toLowerCase();
      const matchedTeacher = rw
        ? complexTeachers.find((t) => rw.includes(t.name) || t.name.includes(rw))
        : undefined;
      const matchedCoord = rw
        ? complexCoordinators.find((c) => rw.includes(c.name) || c.name.includes(rw))
        : undefined;
      const matchedAdmin = rw
        ? [...complexAdminStaff, currentUser].find(
            (a) => rw.includes(a.name) || a.name.includes(rw)
          )
        : undefined;

      let bucket: 'bus' | 'parent' | 'teacher' | 'edu_coordinator' | 'admin_staff' = 'parent';

      if (rw) {
        if (
          rwLower.includes('باص') ||
          rwLower.includes('حافل') ||
          (mosqueBus?.name && rw.includes(mosqueBus.name))
        ) {
          bucket = 'bus';
        } else if (rwLower.includes('منسق') || matchedCoord) {
          bucket = 'edu_coordinator';
        } else if (rwLower.includes('إداري') || (matchedAdmin && !matchedTeacher)) {
          bucket = 'admin_staff';
        } else if (rwLower.includes('معلم') || rwLower.includes('شيخ') || matchedTeacher) {
          bucket = 'teacher';
        } else if (
          rwLower.includes('ولي') ||
          rwLower.includes('والد') ||
          rwLower.includes('أهل') ||
          rwLower.includes('أب')
        ) {
          bucket = 'parent';
        } else if (
          stu.transportAssignment &&
          stu.transportAssignment !== 'unassigned'
        ) {
          bucket = stu.transportAssignment;
        }
      } else if (stu.transportAssignment && stu.transportAssignment !== 'unassigned') {
        bucket = stu.transportAssignment;
      }

      if (bucket === 'bus') bus.push(stu);
      else if (bucket === 'teacher') teachers.push(stu);
      else if (bucket === 'edu_coordinator') coordinators.push(stu);
      else if (bucket === 'admin_staff') adminStaff.push(stu);
      else parents.push(stu);
    }

    return {
      excusedBusStudents: bus,
      excusedParentStudents: parents,
      excusedTeacherStudents: teachers,
      excusedCoordinatorStudents: coordinators,
      excusedAdminStaffStudents: adminStaff,
    };
  }, [
    excusedStudents,
    complexTeachers,
    complexCoordinators,
    complexAdminStaff,
    currentUser,
    mosqueBus?.name,
  ]);

  const filteredUnassignedStudents = useMemo(() => {
    const q = unassignedSearch.trim().toLowerCase();
    if (!q) return unassignedStudents;
    return unassignedStudents.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.nationalId.includes(q) ||
        (s.halqaName || '').toLowerCase().includes(q)
    );
  }, [unassignedStudents, unassignedSearch]);

  useEffect(() => {
    const validIds = new Set(unassignedStudents.map((s) => s.id));
    setSelectedIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, [unassignedStudents]);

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

  const teacherOptions = useMemo(
    () =>
      complexTeachers
        .slice()
        .sort((a, b) => {
          const aOwn = userBelongsToMosque(a, mosque.id) ? 0 : 1;
          const bOwn = userBelongsToMosque(b, mosque.id) ? 0 : 1;
          return aOwn - bOwn;
        })
        .map((t) => ({
          value: t.id,
          label: t.name,
          subLabel: `${userBelongsToMosque(t, mosque.id) ? 'معلم في مسجدك' : 'معلم بالمجمع'} • ${t.phone || t.nationalId}`,
        })),
    [complexTeachers, mosque.id]
  );

  const coordinatorOptions = useMemo(
    () =>
      complexCoordinators
        .slice()
        .sort((a, b) => {
          const aOwn = userBelongsToMosque(a, mosque.id) ? 0 : 1;
          const bOwn = userBelongsToMosque(b, mosque.id) ? 0 : 1;
          return aOwn - bOwn;
        })
        .map((c) => ({
          value: c.id,
          label: c.name,
          subLabel: `${userBelongsToMosque(c, mosque.id) ? 'منسق في مسجدك' : 'منسق تعليمي بالمجمع'} • ${c.phone || c.nationalId}`,
        })),
    [complexCoordinators, mosque.id]
  );

  const staffById = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of [...complexTeachers, ...complexCoordinators, ...complexAdminStaff]) {
      map.set(u.id, u);
    }
    map.set(currentUser.id, currentUser);
    return map;
  }, [complexTeachers, complexCoordinators, complexAdminStaff, currentUser]);

  const groupByCompanion = (
    activeList: UserProfile[],
    excusedList: UserProfile[],
    fallbackTitle: string
  ): CompanionGroup[] => {
    const map = new Map<string, CompanionGroup>();

    const resolveCompanionForStudent = (stu: UserProfile, isExcused: boolean) => {
      const rw = (stu.returnedWith || '').trim();
      const matchedByStaff =
        stu.companionUserId
          ? staffById.get(stu.companionUserId)
          : isExcused && rw
            ? [...complexTeachers, ...complexCoordinators, ...complexAdminStaff, currentUser].find(
                (u) => rw.includes(u.name) || u.name.includes(rw)
              )
            : undefined;
      const key =
        matchedByStaff?.id ||
        stu.companionUserId ||
        stu.companionName ||
        (isExcused && rw ? rw : 'unassigned-companion');
      return {
        key,
        userId: matchedByStaff?.id || stu.companionUserId || undefined,
        name:
          matchedByStaff?.name ||
          stu.companionName ||
          (isExcused && rw ? rw : '') ||
          fallbackTitle,
        phone: stu.companionPhone || matchedByStaff?.phone || '',
        roleTitle: matchedByStaff?.roleTitle,
      };
    };

    for (const stu of activeList) {
      const info = resolveCompanionForStudent(stu, false);
      const existing = map.get(info.key);
      if (existing) {
        existing.students.push(stu);
      } else {
        map.set(info.key, {
          ...info,
          students: [stu],
          excusedStudents: [],
        });
      }
    }

    for (const stu of excusedList) {
      const info = resolveCompanionForStudent(stu, true);
      const existing = map.get(info.key);
      if (existing) {
        existing.excusedStudents.push(stu);
      } else {
        map.set(info.key, {
          ...info,
          students: [],
          excusedStudents: [stu],
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.userId === currentUser.id) return -1;
      if (b.userId === currentUser.id) return 1;
      if (a.students.length > 0 && b.students.length === 0) return -1;
      if (b.students.length > 0 && a.students.length === 0) return 1;
      return a.name.localeCompare(b.name, 'ar');
    });
  };

  const teacherGroups = useMemo(
    () => groupByCompanion(teacherStudents, excusedTeacherStudents, 'معلم مرافق'),
    [
      teacherStudents,
      excusedTeacherStudents,
      staffById,
      currentUser,
      complexTeachers,
      complexCoordinators,
      complexAdminStaff,
    ]
  );

  const coordinatorGroups = useMemo(
    () => groupByCompanion(coordinatorStudents, excusedCoordinatorStudents, 'منسق تعليمي'),
    [
      coordinatorStudents,
      excusedCoordinatorStudents,
      staffById,
      currentUser,
      complexTeachers,
      complexCoordinators,
      complexAdminStaff,
    ]
  );

  const adminStaffGroups = useMemo(
    () => groupByCompanion(adminStaffStudents, excusedAdminStaffStudents, currentUser.name),
    [
      adminStaffStudents,
      excusedAdminStaffStudents,
      staffById,
      currentUser,
      complexTeachers,
      complexCoordinators,
      complexAdminStaff,
    ]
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
    return eligibleStudents
      .filter(
        (s) => !q || s.name.toLowerCase().includes(q) || s.nationalId.includes(q)
      )
      .map((s) => ({
        value: s.id,
        label: s.name,
        subLabel: `${s.nationalId} • ${s.temporaryHalqaName ? `حلقة ${s.temporaryHalqaName}` : s.halqaName || ''}`,
      }));
  }, [eligibleStudents, earlySearch]);

  const waitingReplacementOptions = useMemo(
    () =>
      mosqueStudents
        .filter(
          (s) =>
            s.id !== earlyStudentId &&
            !isStudentEarlyReturnedOrExcluded(s) &&
            (s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر') &&
            !s.hasTested
        )
        .map((s) => ({
          value: s.id,
          label: s.name,
          subLabel: s.track || 'طالب بالمسجد',
        })),
    [mosqueStudents, earlyStudentId]
  );

  const deliveryStats = useMemo(() => {
    const arrivedNotAttended = eligibleStudents.filter(
      (s) =>
        s.tripStatus === 'وصل للمقر' &&
        s.attendanceStatus !== 'حاضر' &&
        s.attendanceStatus !== 'متأخر'
    ).length;
    const arrivedAndAttended = eligibleStudents.filter(
      (s) => s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر'
    ).length;
    const onTheWay = eligibleStudents.filter((s) => s.tripStatus === 'في الطريق').length;
    const waitingDeparture = eligibleStudents.filter(
      (s) => !s.tripStatus || s.tripStatus === 'بانتظار الانطلاق'
    ).length;
    const returning = eligibleStudents.filter((s) => s.tripStatus === 'عائد').length;
    const returnedHomeCount = eligibleStudents.filter(
      (s) => s.tripStatus === 'عاد'
    ).length;

    return {
      arrivedNotAttended,
      arrivedAndAttended,
      onTheWay,
      waitingDeparture,
      returning,
      returnedHomeCount,
    };
  }, [eligibleStudents]);

  const returnedStudentsLog = useMemo(
    () =>
      mosqueStudents
        .filter(
          (s) =>
            Boolean(s.returnedAt) &&
            (Boolean(s.returnedWith?.trim()) ||
              Boolean(s.returnRecordedBy?.trim()) ||
              s.planApprovalStatus === 'excluded' ||
              s.tripApproved === false)
        )
        .sort(
          (a, b) =>
            new Date(b.returnedAt!).getTime() - new Date(a.returnedAt!).getTime()
        ),
    [mosqueStudents]
  );

  const toggleSelectStudent = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    const visibleIds = filteredUnassignedStudents.map((s) => s.id);
    if (visibleIds.length === 0) return;
    const allSelected = visibleIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      const visibleSet = new Set(visibleIds);
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleResetForReturnTrip = async () => {
    setBusy(true);
    const res = await resetMosqueTransportForReturnTrip({
      complexId,
      mosqueId: mosque.id,
      busId: mosqueBus?.id || null,
      studentIds: eligibleStudents.map((s) => s.id),
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setSelectedIds([]);
    onShowToast({
      type: 'success',
      text: 'تم مسح تصنيف النقل وإعادة الطلاب غير المستأذنين إلى قائمة الانتظار للفرز من الصفر.',
    });
    await onRefresh();
  };

  const handlePrepareAutoReturnTrip = async () => {
    setBusy(true);
    const res = await prepareMosqueTransportForReturnTrip({
      complexId,
      mosqueId: mosque.id,
      busId: mosqueBus?.id || null,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setSelectedIds([]);
    const carriedCount = res.data?.carriedCount ?? eligibleStudents.length;
    const excludedCount = res.data?.excludedCount ?? excusedStudents.length;
    onShowToast({
      type: 'success',
      text:
        excludedCount > 0
          ? `تم تحديد رحلة العودة وتوزيع ${carriedCount} طالباً تلقائياً على مرافقي القدوم، وإبقاء ${excludedCount} مستأذنين باللون الرمادي مع من غادروا معهم.`
          : `تم تحديد رحلة العودة وتوزيع الطلاب تلقائياً حسب تصنيف القدوم (${carriedCount}).`,
    });
    await onRefresh();
  };

  const handleSwitchTripDirection = async (dir: TripDirection) => {
    const prevConfirmed = activeSelectedTripDir;
    setConfirmedTripDir(dir);
    try {
      localStorage.setItem(busDirStorageKey, dir);
    } catch {
      // ignore storage errors
    }

    if (dir === 'return') {
      if (prevConfirmed !== 'return' || mosqueBus?.tripDirection !== 'return') {
        await handlePrepareAutoReturnTrip();
        return;
      }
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
          ? 'تم تحديد رحلة الذهاب — يمكنك الآن تصنيف الطلاب وتحديد مرحلة التعبئة للباص.'
          : 'تم تحديد رحلة العودة — الطلاب موزعون تلقائياً على مرافقي القدوم.',
    });
  };

  const handleAssignWithParent = async () => {
    if (selectedIds.length === 0) {
      onShowToast({ type: 'error', text: 'يرجى تحديد طالب واحد على الأقل أولاً.' });
      return;
    }
    setBusy(true);
    const res = await assignStudentsTransport({
      complexId,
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
    onShowToast({
      type: 'success',
      text: 'تم نقل الطلاب المحددين إلى قسم أولياء الأمور.',
    });
    setSelectedIds([]);
    await onRefresh();
  };

  const handleAssignWithMe = async () => {
    if (selectedIds.length === 0) {
      onShowToast({ type: 'error', text: 'يرجى تحديد طالب واحد على الأقل أولاً.' });
      return;
    }
    setBusy(true);
    const res = await assignStudentsTransport({
      complexId,
      studentIds: selectedIds,
      mode: 'admin_staff',
      companionUserId: currentUser.id,
      companionName: currentUser.name,
      companionPhone: currentUser.phone || '',
      tripDirection: tripDir,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم نقل الطلاب المحددين إلى قسم المرافقة معك (${currentUser.name}).`,
    });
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
      complexId,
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
      text: `تم نقل الطلاب المحددين إلى قسم المعلمين (${teacher.name}) وتحديث شاشة ولي الأمر.`,
    });
    setTeacherModalOpen(false);
    setSelectedIds([]);
    await onRefresh();
  };

  const handleAssignWithCoordinator = async () => {
    if (selectedIds.length === 0 || !pickedCoordId) {
      onShowToast({ type: 'error', text: 'يرجى تحديد المنسق التعليمي المرافق.' });
      return;
    }
    const coord = complexCoordinators.find((c) => c.id === pickedCoordId);
    if (!coord) return;

    setBusy(true);
    const res = await assignStudentsTransport({
      complexId,
      studentIds: selectedIds,
      mode: 'edu_coordinator',
      companionUserId: coord.id,
      companionName: coord.name,
      companionPhone: coord.phone || '',
      tripDirection: tripDir,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم نقل الطلاب المحددين إلى قسم المنسقين التعليميين (${coord.name}).`,
    });
    setCoordModalOpen(false);
    setSelectedIds([]);
    await onRefresh();
  };

  const handleAssignToBusDirectOrModal = async () => {
    if (selectedIds.length === 0) {
      onShowToast({ type: 'error', text: 'يرجى تحديد طالب واحد على الأقل أولاً.' });
      return;
    }
    if (!mosqueBus) {
      setBusModalOpen(true);
      return;
    }
    setBusy(true);
    const res = await assignStudentsTransport({
      complexId,
      studentIds: selectedIds,
      mode: 'bus',
      busId: mosqueBus.id,
      busName: mosqueBus.name,
      companionName: mosqueBus.driverName,
      companionPhone: mosqueBus.driverPhone,
      tripDirection: tripDir,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: `تم نقل الطلاب المحددين إلى قسم ${mosqueBus.name}.`,
    });
    setSelectedIds([]);
    await onRefresh();
  };

  const handleUnassignStudents = async (studentIds: string[], nameLabel?: string) => {
    if (studentIds.length === 0) return;
    setBusy(true);
    const res = await assignStudentsTransport({
      complexId,
      studentIds,
      mode: 'unassigned',
      tripDirection: tripDir,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text: nameLabel
        ? `تمت إعادة «${nameLabel}» إلى قائمة الطلاب غير المصنفين.`
        : 'تمت إعادة الطلاب المحددين إلى قائمة الطلاب غير المصنفين.',
    });
    await onRefresh();
  };

  const handleGroupTripAction = async (
    studentIds: string[],
    phase: 'depart' | 'arrive',
    groupLabel: string
  ) => {
    if (studentIds.length === 0) return;
    const nextStatus =
      phase === 'depart'
        ? tripDir === 'return'
          ? 'عائد'
          : 'في الطريق'
        : tripDir === 'return'
        ? 'عاد'
        : 'وصل للمقر';

    setBusy(true);
    const res = await updateStudentTripProgress({
      studentIds,
      tripStatus: nextStatus,
    });
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    onShowToast({
      type: 'success',
      text:
        phase === 'depart'
          ? `تم تسجيل انطلاق «${groupLabel}» (${nextStatus}).`
          : `تم تأكيد وصول «${groupLabel}» (${nextStatus}).`,
    });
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
        complexId,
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
    const stu = eligibleStudents.find((s) => s.id === earlyStudentId);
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

  const renderCompanionGroupCards = (
    groups: CompanionGroup[],
    emptyText: string,
    roleBadge: string
  ) => {
    if (groups.length === 0) {
      return (
        <div className="p-4 rounded border border-dashed border-light-outline-variant text-body-sm text-light-on-surface-variant text-center">
          {emptyText}
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-3">
        {groups.map((grp) => {
          const ids = grp.students.map((s) => s.id);
          const hasActive = grp.students.length > 0;
          const allArrivedOrReturned =
            hasActive &&
            grp.students.every(
              (s) => s.tripStatus === 'وصل للمقر' || s.tripStatus === 'عاد'
            );
          const anyMoving = grp.students.some(
            (s) => s.tripStatus === 'في الطريق' || s.tripStatus === 'عائد'
          );
          const isMe = grp.userId === currentUser.id;
          const tel = buildTelLink(grp.phone);

          return (
            <div
              key={grp.key}
              className={`p-3.5 rounded-md border flex flex-col gap-3 ${
                hasActive
                  ? 'border-light-outline-variant bg-light-surface-container-low/55'
                  : 'border-light-outline-variant/60 bg-light-surface-container/60 opacity-85'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <strong className="font-headline text-title-sm text-light-on-surface">
                    {isMe ? `معي — ${grp.name}` : grp.name}
                  </strong>
                  {hasActive && (
                    <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container font-label text-[11px]">
                      {grp.roleTitle || roleBadge} • {grp.students.length} طلاب
                    </span>
                  )}
                  {grp.excusedStudents.length > 0 && (
                    <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant font-label text-[11px]">
                      مستأذن: {grp.excusedStudents.length}
                    </span>
                  )}
                  {tel && (
                    <a
                      href={tel}
                      dir="ltr"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant font-mono text-[11px] tabular-nums hover:border-light-primary"
                    >
                      <span className="material-symbols-outlined text-[13px]">call</span>
                      <span>{grp.phone}</span>
                    </a>
                  )}
                </div>

                {hasActive && (
                  <div className="flex flex-wrap items-center gap-2">
                    {!allArrivedOrReturned && !anyMoving && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleGroupTripAction(ids, 'depart', grp.name)}
                        className="px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-50"
                      >
                        {tripDir === 'return' ? 'انطلاق العودة' : 'انطلاق'}
                      </button>
                    )}
                    {!allArrivedOrReturned && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleGroupTripAction(ids, 'arrive', grp.name)}
                        className="px-3 py-1.5 rounded-sm bg-success text-white font-label text-label-sm hover:opacity-95 disabled:opacity-50"
                      >
                        {tripDir === 'return' ? 'تأكيد العودة' : 'تأكيد الوصول'}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {grp.students.map((stu) => (
                  <div
                    key={stu.id}
                    className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-lowest flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <strong className="block text-body-sm text-light-on-surface truncate">
                        {stu.name}
                      </strong>
                      <span
                        className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[11px] font-label ${getTripStatusBadgeClass(
                          stu.tripStatus
                        )}`}
                      >
                        {stu.tripStatus || 'بانتظار الانطلاق'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUnassignStudents([stu.id], stu.name)}
                      title="إعادة إلى قائمة الطلاب غير المصنفين"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-sm border border-light-outline-variant text-[11px] font-label text-light-on-surface-variant hover:border-light-primary hover:text-light-primary shrink-0 disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[14px]">undo</span>
                      <span>إعادة</span>
                    </button>
                  </div>
                ))}
                {grp.excusedStudents.map((stu) => (
                  <div
                    key={stu.id}
                    className="px-3 py-2 rounded border border-light-outline-variant/60 bg-light-surface-container/80 text-light-on-surface-variant opacity-65 flex items-center justify-between gap-2"
                    title="طالب مستأذن — انصرف مسبقاً"
                  >
                    <div className="min-w-0">
                      <strong className="block text-body-sm truncate">
                        {stu.name}
                      </strong>
                      <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-light-surface-container-high text-[11px] font-label">
                        مستأذن • {stu.returnedWith || 'انصرف مبكراً'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* 1. Trip Direction Toggle + Delivery Status Cards */}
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
                ? 'اختر هل هذه رحلة الذهاب أم رحلة العودة أولاً لتهيئة قائمة الطلاب وخيارات الباص.'
                : activeSelectedTripDir === 'go'
                ? `رحلة الذهاب: من ${mosque.name} إلى ${hostMosque.name}`
                : `رحلة العودة: من ${hostMosque.name} إلى ${mosque.name}`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            {activeSelectedTripDir === 'return' && (
              <button
                type="button"
                disabled={busy}
                onClick={handleResetForReturnTrip}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-sm border border-warning/40 bg-warning-container/60 text-on-warning-container font-label text-label-md hover:opacity-95 disabled:opacity-60"
              >
                <span className="material-symbols-outlined text-[18px]">restart_alt</span>
                <span>مسح التصنيف والبدء من الصفر</span>
              </button>
            )}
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
              أتم العودة
            </span>
            <strong className="font-headline text-title-md tabular-nums">
              {deliveryStats.returnedHomeCount}
            </strong>
          </div>
        </div>
      </section>

      {/* 2. Unassigned Students Pool — Students disappear from here immediately once classified */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface">
              قائمة الطلاب (بانتظار التصنيف) ({unassignedStudents.length})
            </h3>
            <span className="text-body-sm text-light-on-surface-variant">
              حدد الطلاب ثم اختر وسيلة النقل — سينتقل الطالب مباشرة إلى قسمه ويختفي من هذه القائمة.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={handleAssignWithParent}
              className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:border-light-primary disabled:opacity-50"
            >
              مع ولي الأمر
            </button>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={handleAssignToBusDirectOrModal}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
            >
              {mosqueBus ? `مع الباص (${mosqueBus.name})` : 'مع الباص'}
            </button>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={() => {
                setPickedTeacherId(teacherOptions[0]?.value || '');
                setTeacherModalOpen(true);
              }}
              className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:border-light-primary disabled:opacity-50"
            >
              مع معلم
            </button>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={() => {
                setPickedCoordId(coordinatorOptions[0]?.value || '');
                setCoordModalOpen(true);
              }}
              className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-md hover:border-light-primary disabled:opacity-50"
            >
              مع منسق تعليمي
            </button>
            <button
              type="button"
              disabled={busy || selectedIds.length === 0}
              onClick={handleAssignWithMe}
              className="px-3.5 py-2 min-h-[44px] rounded-sm border border-light-primary/40 bg-info-container/70 text-on-info-container font-label text-label-md hover:opacity-90 disabled:opacity-50"
            >
              معي (الإداري)
            </button>
          </div>
        </div>

        {unassignedStudents.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              type="text"
              value={unassignedSearch}
              onChange={(e) => setUnassignedSearch(e.target.value)}
              placeholder="بحث في قائمة الطلاب غير المصنفين..."
              className="h-10 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm w-full sm:w-72"
            />
            <div className="flex items-center gap-2">
              {selectedIds.length > 0 && (
                <span className="text-body-sm font-label text-light-primary">
                  محدد: <strong className="font-mono">{selectedIds.length}</strong>
                </span>
              )}
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                className="px-3 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-sm hover:border-light-primary"
              >
                {filteredUnassignedStudents.length > 0 &&
                filteredUnassignedStudents.every((s) => selectedIds.includes(s.id))
                  ? 'إلغاء تحديد الكل'
                  : 'تحديد الكل'}
              </button>
            </div>
          </div>
        )}

        {unassignedStudents.length === 0 ? (
          <div className="p-5 rounded-md border border-success/30 bg-success-container/45 text-on-success-container flex items-center gap-2.5 text-body-md">
            <span className="material-symbols-outlined text-[22px]">task_alt</span>
            <span>
              تم تصنيف جميع الطلاب على وسائل النقل بنجاح — يمكنك مراجعة الأقسام أدناه أو إعادة أي طالب للقائمة عند الحاجة.
            </span>
          </div>
        ) : filteredUnassignedStudents.length === 0 ? (
          <div className="p-4 rounded border border-dashed border-light-outline-variant text-center text-body-sm text-light-on-surface-variant">
            لا يوجد طلاب مطابقون للبحث في قائمة غير المصنفين.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-72 overflow-y-auto p-1">
            {filteredUnassignedStudents.map((stu) => {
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
                      {stu.temporaryHalqaName
                        ? `حلقة ${stu.temporaryHalqaName}`
                        : stu.halqaName || stu.nationalId}
                    </span>
                    <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-light-surface-container text-[11px]">
                      بانتظار التصنيف
                    </span>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* 3A. Classified Category Section: Bus + Full Live Workflow & Map */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-col gap-1">
            <h3 className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2">
              <span className="material-symbols-outlined text-[22px] text-light-primary">
                directions_bus
              </span>
              <span>
                قسم الباص — {mosqueBus ? mosqueBus.name : `باص ${mosque.name}`} ({busPassengers.length})
              </span>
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

        {/* Bus Assigned Passengers List */}
        {busPassengers.length === 0 && excusedBusStudents.length === 0 ? (
          <div className="p-3.5 rounded border border-dashed border-light-outline-variant text-body-sm text-light-on-surface-variant text-center">
            لا يوجد طلاب مصنفون في الباص حالياً — حدد الطلاب من القائمة بالأعلى واضغط «مع الباص».
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {busPassengers.map((stu) => (
              <div
                key={stu.id}
                className="px-3 py-2 rounded border border-light-outline-variant bg-light-surface-container-low/60 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <strong className="block text-body-sm text-light-on-surface truncate">
                    {stu.name}
                  </strong>
                  <span
                    className={`inline-block mt-0.5 px-2 py-0.5 rounded-full text-[11px] font-label ${getTripStatusBadgeClass(
                      stu.tripStatus
                    )}`}
                  >
                    {stu.tripStatus || 'بانتظار الانطلاق'}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleUnassignStudents([stu.id], stu.name)}
                  title="إزالة من الباص وإعادته لقائمة الطلاب"
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-sm border border-light-outline-variant text-[11px] font-label text-light-on-surface-variant hover:border-light-primary hover:text-light-primary shrink-0 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[14px]">undo</span>
                  <span>إزالة</span>
                </button>
              </div>
            ))}
            {excusedBusStudents.map((stu) => (
              <div
                key={stu.id}
                className="px-3 py-2 rounded border border-light-outline-variant/60 bg-light-surface-container/80 text-light-on-surface-variant opacity-65 flex items-center justify-between gap-2"
                title="طالب مستأذن — انصرف مسبقاً"
              >
                <div className="min-w-0">
                  <strong className="block text-body-sm truncate">
                    {stu.name}
                  </strong>
                  <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full bg-light-surface-container-high text-[11px] font-label">
                    مستأذن • {stu.returnedWith || 'انصرف مبكراً'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {mosqueBus && (() => {
          const boardingStageSelected =
            tripDirectionConfirmed &&
            (mosqueBus.boardingStage === 'boarding' || mosqueBus.boardingStage === 'ready');
          const isBoardingReady =
            tripDirectionConfirmed && mosqueBus.boardingStage === 'ready';

          return (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
                <div className="p-4 rounded border border-light-outline-variant bg-light-surface-container-low/60 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-col gap-0.5">
                    <strong className="font-headline text-title-sm text-light-on-surface">
                      متابعة الرحلة المباشرة ({tripDir === 'return' ? 'رحلة العودة' : 'رحلة الذهاب'})
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {(tripDir === 'go' ? mosque.name : hostMosque.name)} →{' '}
                      {(tripDir === 'go' ? hostMosque.name : mosque.name)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {mosqueBus.status !== 'في الطريق' && mosqueBus.status !== 'وصل للمقر' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleBusWorkflow(
                            { action: 'depart', tripDirection: tripDir },
                            tripDir === 'return'
                              ? 'تم تأكيد انطلاق رحلة العودة بالباص.'
                              : 'تم تأكيد انطلاق الباص في الطريق.'
                          )
                        }
                        className="px-5 py-2.5 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
                      >
                        انطلق
                      </button>
                    )}
                    {mosqueBus.status === 'في الطريق' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleBusWorkflow(
                            { action: 'arrive', tripDirection: tripDir },
                            tripDir === 'return'
                              ? 'تم تأكيد عودة الباص وجميع الركاب بسلام.'
                              : 'تم تأكيد وصول الباص للمقر — يمكنك الآن تحضير طلاب الباص.'
                          )
                        }
                        className="px-5 py-2.5 min-h-[44px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-95 disabled:opacity-50"
                      >
                        {tripDir === 'return'
                          ? 'وصول (تأكيد العودة للمسجد)'
                          : 'وصول (تأكيد الوصول للمقر)'}
                      </button>
                    )}
                    {mosqueBus.status === 'وصل للمقر' && (
                      <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-success-container text-on-success-container font-label text-label-md">
                        <span className="material-symbols-outlined text-[18px]">check_circle</span>
                        <span>
                          {tripDir === 'return'
                            ? 'تم تأكيد العودة للمسجد بسلام'
                            : 'تم تأكيد الوصول للمقر بسلام'}
                        </span>
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded border border-light-primary/30 bg-info-container/40 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="font-label text-label-md text-light-primary block">
                        رابط بوابة السائق الخارجية (يدعم 100 لغة)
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

      {/* 3B. Classified Category Section: Parents (أولياء الأمور) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2">
              <span className="material-symbols-outlined text-[22px] text-light-primary">
                family_restroom
              </span>
              <span>قسم أولياء الأمور ({parentStudents.length})</span>
            </h3>
            <span className="text-body-sm text-light-on-surface-variant">
              الطلاب المصنفون للذهاب أو العودة برفقة أولياء أمورهم
            </span>
          </div>
          {parentStudents.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  handleGroupTripAction(
                    parentStudents.map((s) => s.id),
                    'arrive',
                    'أولياء الأمور'
                  )
                }
                className="px-3.5 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-label text-label-sm hover:border-light-primary disabled:opacity-50"
              >
                {tripDir === 'return' ? 'تأكيد عودة الجميع' : 'تأكيد وصول الجميع'}
              </button>
            </div>
          )}
        </div>

        {parentStudents.length === 0 && excusedParentStudents.length === 0 ? (
          <div className="p-4 rounded border border-dashed border-light-outline-variant text-body-sm text-light-on-surface-variant text-center">
            لا يوجد طلاب في قسم أولياء الأمور حالياً.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {parentStudents.map((stu) => {
              const parentTel = buildTelLink(stu.parentPhone);
              const isFinished =
                stu.tripStatus === 'وصل للمقر' || stu.tripStatus === 'عاد';
              return (
                <div
                  key={stu.id}
                  className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low/55 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <strong className="block text-body-md text-light-on-surface truncate">
                        {stu.name}
                      </strong>
                      {stu.parentPhone ? (
                        parentTel ? (
                          <a
                            href={parentTel}
                            dir="ltr"
                            className="inline-flex items-center gap-1 text-body-sm font-mono text-light-primary hover:underline mt-0.5"
                          >
                            <span className="material-symbols-outlined text-[13px]">call</span>
                            <span>{stu.parentPhone}</span>
                          </a>
                        ) : (
                          <span className="text-body-sm text-light-on-surface-variant">
                            {stu.parentPhone}
                          </span>
                        )
                      ) : (
                        <span className="text-body-sm text-light-on-surface-variant">
                          ولي الأمر
                        </span>
                      )}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-label shrink-0 ${getTripStatusBadgeClass(
                        stu.tripStatus
                      )}`}
                    >
                      {stu.tripStatus || 'بانتظار الانطلاق'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 pt-2 border-t border-light-outline-variant/60">
                    {!isFinished && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleGroupTripAction([stu.id], 'arrive', stu.name)
                        }
                        className="px-2.5 py-1 rounded-sm bg-success text-white font-label text-[11px] hover:opacity-95 disabled:opacity-50"
                      >
                        {tripDir === 'return' ? 'تأكيد العودة' : 'تأكيد الوصول'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleUnassignStudents([stu.id], stu.name)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-light-outline-variant text-[11px] font-label text-light-on-surface-variant hover:border-light-primary hover:text-light-primary disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[13px]">undo</span>
                      <span>إعادة للقائمة</span>
                    </button>
                  </div>
                </div>
              );
            })}
            {excusedParentStudents.map((stu) => (
              <div
                key={stu.id}
                className="p-3 rounded border border-light-outline-variant/60 bg-light-surface-container/80 text-light-on-surface-variant opacity-65 flex flex-col gap-2"
                title="طالب مستأذن — انصرف مسبقاً مع ولي أمره"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <strong className="block text-body-md truncate">
                      {stu.name}
                    </strong>
                    {stu.parentPhone && (
                      <span className="text-body-sm font-mono block mt-0.5" dir="ltr">
                        {stu.parentPhone}
                      </span>
                    )}
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container-high text-[11px] font-label shrink-0">
                    مستأذن • {stu.returnedWith || 'ولي الأمر'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3C. Classified Category Section: Teachers (المعلمين) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
        <div>
          <h3 className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-[22px] text-light-primary">
              school
            </span>
            <span>قسم المعلمين ({teacherStudents.length})</span>
          </h3>
          <span className="text-body-sm text-light-on-surface-variant">
            الطلاب المرافقون مع المعلمين في الذهاب أو العودة
          </span>
        </div>
        {renderCompanionGroupCards(
          teacherGroups,
          'لا يوجد طلاب مرافقون للمعلمين حالياً.',
          'معلم'
        )}
      </section>

      {/* 3D. Classified Category Section: Educational Coordinators (المنسقين التعليميين) */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
        <div>
          <h3 className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-[22px] text-light-primary">
              supervisor_account
            </span>
            <span>قسم المنسقين التعليميين ({coordinatorStudents.length})</span>
          </h3>
          <span className="text-body-sm text-light-on-surface-variant">
            الطلاب المرافقون مع المنسقين التعليميين
          </span>
        </div>
        {renderCompanionGroupCards(
          coordinatorGroups,
          'لا يوجد طلاب مرافقون للمنسقين التعليميين حالياً.',
          'منسق تعليمي'
        )}
      </section>

      {/* 3E. Classified Category Section: With Admin Staff ("معي") */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
        <div>
          <h3 className="font-headline text-headline-sm text-light-on-surface flex items-center gap-2">
            <span className="material-symbols-outlined text-[22px] text-light-primary">
              badge
            </span>
            <span>قسم المرافقة مع الإداري ({adminStaffStudents.length})</span>
          </h3>
          <span className="text-body-sm text-light-on-surface-variant">
            الطلاب الذين يتولى الإداري مرافقتهم وتوصيلهم مباشرة
          </span>
        </div>
        {renderCompanionGroupCards(
          adminStaffGroups,
          'لا يوجد طلاب مصنفون مع الإداري حالياً — يمكنك تحديد الطلاب والضغط على «معي (الإداري)».',
          'إداري المسجد'
        )}
      </section>

      {/* 4. Early Departure & Live Return Log */}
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
        subtitle="سيظهر اسم المعلم ورقم جواله مباشرة في صفحة ولي الأمر وينتقل الطلاب إلى قسم المعلمين"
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

      {/* Pick Accompanying Educational Coordinator Modal */}
      <ModalShell
        open={coordModalOpen}
        onClose={() => setCoordModalOpen(false)}
        title="إسناد الطلاب لمرافقة منسق تعليمي"
        subtitle="سيظهر اسم المنسق التعليمي ورقم جواله في صفحة ولي الأمر وينتقل الطلاب إلى قسم المنسقين التعليميين"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCoordModalOpen(false)}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy || !pickedCoordId}
              onClick={handleAssignWithCoordinator}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
            >
              تأكيد الإسناد للمنسق التعليمي
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <label className="font-label text-label-md">اختر المنسق التعليمي المرافق</label>
          <AppSelect
            value={pickedCoordId}
            onChange={setPickedCoordId}
            options={coordinatorOptions}
            searchable
            placeholder="اختر المنسق التعليمي..."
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
            <PhoneInput
              value={driverPhone}
              onChange={setDriverPhone}
              placeholder="05xxxxxxxx"
            />
          </div>
        </div>
      </ModalShell>
    </div>
  );
};
