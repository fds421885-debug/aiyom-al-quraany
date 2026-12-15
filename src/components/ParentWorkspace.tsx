import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  countAyahsInRange,
  estimateAyahsForPagesList,
  getSurahMeta,
  getSurahsOnPage,
} from '../data/madinahMushafData';
import { parseJuzCount } from '../data/sahabaNames';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  buildTelLink,
  buildWhatsAppLink,
  fetchComplexWorkspaceSnapshot,
  isStudentEarlyReturnedOrExcluded,
  normalizePhoneLookupKey,
  resolveManagerComplex,
  setParentChildTransportChoice,
  updateStudentTripProgress,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { LiveTripNavigationCard } from './GoogleMapsWidgets';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { ModalShell } from './ModalShell';
import { HonorRollBoard } from './HonorRollBoard';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';

function formatTimeSafe(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  try {
    return d.toLocaleTimeString('ar-SA', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

interface ParentWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const ParentWorkspace: React.FC<ParentWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [complexId, setComplexId] = useState<string>('');
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tripBusy, setTripBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [selectedChildId, setSelectedChildId] = useState<string | null>(null);
  const [trackedTripChildId, setTrackedTripChildId] = useState<string | null>(null);
  const [adminContactOpen, setAdminContactOpen] = useState(false);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
    triggerSync,
    completeSync,
  });

  const loadData = useCallback(async () => {
    try {
      setLoadError(null);
      const resolved = await resolveManagerComplex(currentUser);
      if (!resolved.data) {
        setLoadError(
          resolved.error || 'تعذر ربط حساب ولي الأمر بالمجمع التعليمي. يرجى التواصل مع الإدارة.'
        );
        setLoading(false);
        return;
      }
      setComplexId(resolved.data.id);
      const snap = await fetchComplexWorkspaceSnapshot(resolved.data.id);
      if (snap.data) {
        setMosques(snap.data.mosques || []);
        setUsers(snap.data.users || []);
        setBuses(snap.data.buses || []);
        setCommittees(snap.data.committees || []);
        setSchedule(snap.data.schedule || null);
        setActiveArchive(snap.data.activeArchive || null);
        setLatestArchive(snap.data.latestArchive || null);
      } else if (snap.error) {
        setLoadError(snap.error);
      }
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'حدث خطأ أثناء تحميل بيانات ولي الأمر.'
      );
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  useComplexRealtimeSync({
    complexId: complexId || undefined,
    currentUserId: currentUser.id,
    mode: 'parent',
    setMosques,
    setUsers,
    setBuses,
    setCommittees,
    setSchedule,
    onArchiveChange: loadData,
    onRefreshAll: loadData,
    triggerSync,
    completeSync,
  });

  const displayMosques = activeArchive ? activeArchive.mosques : mosques;
  const displayUsers = activeArchive ? activeArchive.users : users;
  const displayCommittees = activeArchive ? activeArchive.committees : committees;
  const displayBuses = activeArchive ? [] : buses;

  const userById = useMemo(() => new Map(displayUsers.map((u) => [u.id, u])), [displayUsers]);
  const mosqueById = useMemo(() => new Map(displayMosques.map((m) => [m.id, m])), [displayMosques]);

  const children = useMemo(() => {
    const parentPhoneKey = normalizePhoneLookupKey(currentUser.phone);
    return displayUsers.filter((u) => {
      if (u.role !== 'student') return false;
      if (currentUser.nationalId && u.parentNationalId?.trim() === currentUser.nationalId.trim()) {
        return true;
      }
      if (parentPhoneKey && parentPhoneKey.length >= 7) {
        return normalizePhoneLookupKey(u.parentPhone) === parentPhoneKey;
      }
      return false;
    });
  }, [displayUsers, currentUser.nationalId, currentUser.phone]);

  const mosqueAdminsForChildren = useMemo(() => {
    const childMosqueIds = new Set(
      children.map((c) => c.mosqueId).filter((id): id is string => Boolean(id))
    );
    if (childMosqueIds.size === 0 && currentUser.mosqueId) {
      childMosqueIds.add(currentUser.mosqueId);
    }
    const allAdminStaff = displayUsers.filter((u) => u.role === 'admin_staff');
    const mosqueMatched =
      childMosqueIds.size > 0
        ? allAdminStaff.filter((u) => u.mosqueId && childMosqueIds.has(u.mosqueId))
        : allAdminStaff;
    return mosqueMatched.length > 0 ? mosqueMatched : allAdminStaff;
  }, [children, currentUser.mosqueId, displayUsers]);

  const isChildNominated = (c: UserProfile) =>
    c.planApprovalStatus === 'approved' && !isStudentEarlyReturnedOrExcluded(c);

  const isChildPending = (c: UserProfile) =>
    c.planApprovalStatus === 'pending' && !isStudentEarlyReturnedOrExcluded(c);

  // Calm current Quran day statistics across the complex (strictly: attendees, pages, ayahs)
  const currentQuranDayStats = useMemo(() => {
    const allStudents = displayUsers.filter((u) => u.role === 'student');
    const attendeesCount = allStudents.filter(
      (u) => u.attendanceStatus === 'حاضر' || u.attendanceStatus === 'متأخر'
    ).length;

    let totalPagesRecited = 0;
    let totalAyahsRecited = 0;

    for (const s of allStudents) {
      const telPages = Math.max(0, Number(s.recitationTelemetry?.totalPagesRecited) || 0);
      const startPage =
        s.planStartPage && s.planStartPage >= 1 && s.planStartPage <= 604
          ? s.planStartPage
          : s.planStartSurah
          ? getSurahMeta(s.planStartSurah).startPage
          : undefined;
      const stopPage =
        s.recitationStopPage && s.recitationStopPage >= 1 && s.recitationStopPage <= 604
          ? s.recitationStopPage
          : undefined;

      let studentPages = telPages;
      if (stopPage && startPage && stopPage >= startPage) {
        const rangePages =
          stopPage - startPage + (s.recitationStatus === 'سمّع كاملاً' ? 1 : 0);
        if (rangePages > studentPages) {
          studentPages = rangePages;
        }
      }
      if (studentPages === 0 && s.recitationStatus === 'سمّع كاملاً') {
        studentPages =
          s.planPagesCount && s.planPagesCount > 0
            ? s.planPagesCount
            : (parseJuzCount(s.track) || 1) * 20;
      }
      totalPagesRecited += studentPages;

      const startSurah =
        s.planStartSurah && s.planStartSurah >= 1
          ? s.planStartSurah
          : startPage
          ? getSurahsOnPage(startPage)[0]?.number || 2
          : 2;
      const startAyah =
        s.planStartAyah && s.planStartAyah >= 1 ? s.planStartAyah : 1;

      let studentAyahs = 0;
      if (s.recitationStatus === 'سمّع كاملاً') {
        if (s.planEndSurah && s.planEndSurah >= startSurah) {
          const endMeta = getSurahMeta(s.planEndSurah);
          const endAyah =
            s.planEndAyah && s.planEndAyah >= 1 ? s.planEndAyah : endMeta.ayahCount;
          studentAyahs = countAyahsInRange(startSurah, startAyah, s.planEndSurah, endAyah);
        } else {
          studentAyahs = estimateAyahsForPagesList(
            s.recitationTelemetry?.visitedForwardPages || [],
            studentPages
          );
        }
      } else if (
        s.recitationStopSurah &&
        s.recitationStopAyah &&
        s.recitationStopSurah >= startSurah
      ) {
        const stopRangeAyahs = countAyahsInRange(
          startSurah,
          startAyah,
          s.recitationStopSurah,
          s.recitationStopAyah
        );
        const extraForwardPages = (s.recitationTelemetry?.visitedForwardPages || []).filter(
          (p) => (stopPage ? p > stopPage : false)
        );
        studentAyahs = stopRangeAyahs + estimateAyahsForPagesList(extraForwardPages, 0);
      } else if (
        (s.recitationTelemetry?.visitedForwardPages?.length || 0) > 0 ||
        studentPages > 0
      ) {
        studentAyahs = estimateAyahsForPagesList(
          s.recitationTelemetry?.visitedForwardPages || [],
          studentPages
        );
      }

      totalAyahsRecited += Math.max(0, Math.round(studentAyahs));
    }

    return {
      attendeesCount,
      totalPagesRecited,
      totalAyahsRecited,
    };
  }, [displayUsers]);

  const selfDeliveryChildren = useMemo(
    () => children.filter((c) => isChildNominated(c) && c.transportAssignment === 'parent'),
    [children]
  );

  const selectedChild = useMemo(
    () => (selectedChildId ? children.find((c) => c.id === selectedChildId) || null : null),
    [children, selectedChildId]
  );

  const trackedTripChild = useMemo(
    () =>
      trackedTripChildId ? children.find((c) => c.id === trackedTripChildId) || null : null,
    [children, trackedTripChildId]
  );

  const resolveChildTripDetails = useCallback(
    (c: UserProfile) => {
      const bus =
        displayBuses.find((b) => b.passengerIds.includes(c.id)) ||
        (c.transportAssignment === 'bus' && c.mosqueId
          ? displayBuses.find((b) => b.mosqueId === c.mosqueId) || null
          : null);
      const companionUser = c.companionUserId ? userById.get(c.companionUserId) || null : null;
      const isBus = c.transportAssignment === 'bus' || Boolean(bus && c.transportAssignment !== 'parent');
      const isStaff =
        !isBus &&
        c.transportAssignment !== 'parent' &&
        (Boolean(companionUser) ||
          Boolean(c.companionName) ||
          c.transportAssignment === 'teacher' ||
          c.transportAssignment === 'edu_coordinator' ||
          c.transportAssignment === 'admin_staff');

      const childOriginMosque =
        (bus?.mosqueId ? mosqueById.get(bus.mosqueId) : null) ||
        (c.mosqueId ? mosqueById.get(c.mosqueId) : null) ||
        null;

      const isBusReturning = isBus && bus?.tripDirection === 'return' && bus?.status === 'في الطريق';
      const isBusReturned = isBus && bus?.tripDirection === 'return' && bus?.status === 'وصل للمقر';

      const effectiveStatus =
        c.tripStatus === 'عاد' || isBusReturned
          ? 'عاد'
          : c.tripStatus === 'عائد' || isBusReturning
          ? 'عائد'
          : c.tripStatus === 'وصل للمقر' || c.attendanceStatus === 'حاضر'
          ? 'وصل للمقر'
          : c.tripStatus === 'في الطريق' || (isBus && bus?.status === 'في الطريق')
          ? 'في الطريق'
          : 'بانتظار الانطلاق';

      if (isBus && bus) {
        return {
          mode: 'bus' as const,
          title: bus.name,
          subtitle: bus.driverName ? `السائق: ${bus.driverName}` : 'باص نقل الجامع',
          phone: bus.driverPhone || c.companionPhone || '',
          status: effectiveStatus,
          originMosque: childOriginMosque,
          sameTripSiblings: children.filter(
            (s) => isChildNominated(s) && bus.passengerIds.includes(s.id)
          ),
        };
      }

      if (isStaff) {
        const escortName = c.companionName || companionUser?.name || 'أحد الكادر التعليمي أو الإداري';
        const fallbackRole =
          c.transportAssignment === 'edu_coordinator'
            ? 'منسق تعليمي'
            : c.transportAssignment === 'admin_staff'
            ? 'إداري المسجد'
            : 'الكادر التعليمي / مرافق';
        const escortRole = companionUser?.roleTitle || fallbackRole;
        return {
          mode: 'staff' as const,
          title: escortName,
          subtitle: escortRole,
          phone: c.companionPhone || companionUser?.phone || '',
          status: effectiveStatus,
          originMosque: childOriginMosque,
          sameTripSiblings: c.companionUserId
            ? children.filter(
                (s) => isChildNominated(s) && s.companionUserId === c.companionUserId
              )
            : [c],
        };
      }

      return {
        mode: 'unassigned' as const,
        title: c.arrivalMethod || 'نقل الجامع',
        subtitle: 'بانتظار تعيين الباص أو المرافق من المشرف الإداري',
        phone: c.companionPhone || '',
        status: effectiveStatus,
        originMosque: childOriginMosque,
        sameTripSiblings: [c],
      };
    },
    [displayBuses, userById, mosqueById, children]
  );

  const inTransitMosqueChildren = useMemo(
    () =>
      children.filter((c) => {
        if (!isChildNominated(c) || c.transportAssignment === 'parent') return false;
        const st = resolveChildTripDetails(c).status;
        return st === 'في الطريق' || st === 'عائد';
      }),
    [children, resolveChildTripDetails]
  );

  const anySelfInTransit = selfDeliveryChildren.some((c) => c.tripStatus === 'في الطريق');
  const allSelfArrived =
    selfDeliveryChildren.length > 0 &&
    selfDeliveryChildren.every(
      (c) =>
        c.tripStatus === 'وصل للمقر' ||
        c.tripStatus === 'عاد' ||
        c.attendanceStatus === 'حاضر'
    );

  const hostMosque = useMemo(() => {
    const targetHostId = activeArchive
      ? activeArchive.hostMosqueId
      : schedule?.hostMosqueId;
    if (targetHostId) {
      const m = mosqueById.get(targetHostId);
      if (m) return m;
    }
    return displayMosques.find((m) => m.mosqueType === 'مسجد رئيسي') || displayMosques[0] || null;
  }, [activeArchive, schedule, displayMosques, mosqueById]);

  const originMosque = useMemo(() => {
    const firstId = selfDeliveryChildren[0]?.mosqueId || currentUser.mosqueId;
    return firstId ? mosqueById.get(firstId) || null : null;
  }, [selfDeliveryChildren, currentUser.mosqueId, mosqueById]);

  const passingPct = schedule?.passingPercentage ?? 50;

  const describeLiveChildStatus = (c: UserProfile): {
    text: string;
    tone: 'neutral' | 'info' | 'active' | 'success' | 'warning';
    pulse?: boolean;
  } => {
    if (isStudentEarlyReturnedOrExcluded(c)) {
      return {
        text: c.returnedAt
          ? 'غير مرشح في هذا اليوم القرآني (تم إرجاعه وإلغاء الترشيح)'
          : 'غير مرشح في هذا اليوم القرآني',
        tone: 'neutral',
      };
    }
    if (c.planApprovalStatus === 'pending') {
      return {
        text: 'بانتظار اعتماد خطة التسميع من المنسق التعليمي',
        tone: 'warning',
      };
    }

    // Return-trip states
    if (c.tripStatus === 'عائد') {
      return {
        text:
          c.transportAssignment === 'parent'
            ? 'في رحلة العودة معك الآن'
            : 'في رحلة العودة إلى المسجد الآن',
        tone: 'info',
        pulse: true,
      };
    }

    if (c.tripStatus === 'عاد') {
      if (c.hasTested && typeof c.examScore === 'number') {
        const passed = c.examScore >= passingPct;
        return {
          text: `عاد بحمد الله إلى المسجد — الدرجة: ${c.examScore}% (${
            passed ? 'اجتاز بنجاح' : 'لم يجتز'
          })`,
          tone: passed ? 'success' : 'warning',
        };
      }
      return {
        text: 'عاد بحمد الله إلى المسجد / المنزل',
        tone: 'success',
      };
    }

    // 1. Returning from committee after failing parts
    if (c.committeeTransferStatus === 'returning') {
      return {
        text: `جارٍ نقله إلى ${c.assignedCommittee || (c.temporaryHalqaName ? `حلقة ${c.temporaryHalqaName}` : 'حلقته')} لمراجعة الأجزاء المتعثر فيها (${c.failedParts?.join('، ') || 'مراجعة'})`,
        tone: 'warning',
        pulse: true,
      };
    }

    // 2. Tested / Scored
    if (c.hasTested && typeof c.examScore === 'number') {
      const passed = c.examScore >= passingPct;
      return {
        text: `أتم الاختبار بحمد الله — الدرجة: ${c.examScore}% (${
          passed ? 'اجتاز بنجاح' : 'لم يجتز'
        })`,
        tone: passed ? 'success' : 'warning',
      };
    }

    // 2. Currently testing inside a committee
    const activeCommittee = displayCommittees.find(
      (cm) =>
        cm.currentlyRecitingStudentId === c.id ||
        (cm.liveSession && !cm.liveSession.finished && cm.liveSession.studentId === c.id)
    );
    if (activeCommittee) {
      return {
        text: `يختبر الآن في لجنة ${activeCommittee.name}`,
        tone: 'active',
        pulse: true,
      };
    }

    // 3. Arrived at committee queue / being transferred
    if (c.committeeTransferStatus === 'arrived') {
      return {
        text: 'وصل إلى لجنة الاختبار — في انتظار بدء اختباره',
        tone: 'info',
        pulse: true,
      };
    }
    if (c.committeeTransferStatus === 'transferring') {
      return {
        text: 'أنهى التسميع — جارٍ نقله إلى لجنة الاختبار',
        tone: 'info',
        pulse: true,
      };
    }

    // 4. Actively reciting with a teacher right now
    const recitingTeacher = displayUsers.find(
      (u) => u.role === 'teacher' && u.activeRecitingStudentId === c.id
    );
    const halqaLabel = c.temporaryHalqaName ? `حلقة ${c.temporaryHalqaName}` : 'الحلقة';
    if (recitingTeacher) {
      const surahTxt = recitingTeacher.activeRecitingSurah || '';
      const pageTxt = recitingTeacher.activeRecitingPage
        ? ` (ص ${recitingTeacher.activeRecitingPage})`
        : '';
      const ayahTxt =
        c.recitationStopAyah && c.recitationStopSurah
          ? ` — عند آية ${c.recitationStopAyah}`
          : '';
      return {
        text: `في ${halqaLabel} — يسمّع الآن ${surahTxt}${ayahTxt}${pageTxt}`.trim(),
        tone: 'active',
        pulse: true,
      };
    }

    // 5. In halqa with saved review stop bookmark
    if (c.recitationStopSurah && c.recitationStopAyah && c.attendanceStatus === 'حاضر') {
      const sName = getSurahMeta(c.recitationStopSurah).name;
      return {
        text: `في ${halqaLabel} — يراجع (آخر وقوف: سورة ${sName} آية ${c.recitationStopAyah}${
          c.recitationStopPage ? ` • ص ${c.recitationStopPage}` : ''
        })`,
        tone: 'info',
      };
    }

    // 6. Arrived at venue / attendance marked
    if (c.attendanceStatus === 'حاضر' || c.tripStatus === 'وصل للمقر') {
      return {
        text: c.temporaryHalqaName
          ? `وصل للمقر — في حلقة ${c.temporaryHalqaName} (ينتظر دوره للتسميع)`
          : 'وصل للمقر بحمد الله — بانتظار التوزيع على الحلقات',
        tone: 'success',
      };
    }

    // 7. In transit
    if (c.tripStatus === 'في الطريق') {
      return {
        text:
          c.transportAssignment === 'parent'
            ? 'في الطريق معك إلى الجامع المستضيف'
            : 'في الطريق إلى الجامع المستضيف الآن',
        tone: 'info',
        pulse: true,
      };
    }

    return {
      text: 'مرشح ومعتمد — بانتظار انطلاق رحلة اليوم القرآني',
      tone: 'info',
    };
  };

  const resolveEscortInfo = (c: UserProfile): { label: string; phone: string } => {
    if (c.transportAssignment === 'parent') {
      return { label: `التوصيل معك (${currentUser.name})`, phone: '' };
    }
    if (c.transportAssignment === 'bus') {
      const bus = displayBuses.find((b) => b.passengerIds.includes(c.id));
      if (bus) {
        return {
          label: `${bus.name}${bus.driverName ? ` (${bus.driverName})` : ''}`,
          phone: bus.driverPhone || c.companionPhone || '',
        };
      }
      return {
        label: c.arrivalMethod || 'باص الجامع',
        phone: c.companionPhone || '',
      };
    }
    if (c.companionUserId || c.companionName) {
      const comp = c.companionUserId ? userById.get(c.companionUserId) : undefined;
      return {
        label: `${c.companionName || comp?.name || 'مرافق المسجد'}${
          comp?.roleTitle ? ` (${comp.roleTitle})` : ''
        }`,
        phone: c.companionPhone || comp?.phone || '',
      };
    }
    return { label: 'بانتظار تعيين المرافق أو الباص من الإداري', phone: '' };
  };

  const handleChooseTransport = async (child: UserProfile, mode: 'parent' | 'mosque') => {
    if (!complexId || activeArchive) return;
    setBusyId(child.id);
    const res = await setParentChildTransportChoice({
      complexId,
      studentId: child.id,
      parent: currentUser,
      mode,
    });
    setBusyId(null);
    if (res.error) {
      setToast({ type: 'error', text: res.error });
      return;
    }
    setToast({
      type: 'success',
      text:
        mode === 'parent'
          ? `تم اختيار التوصيل بنفسك لـ «${child.name}» وإزالة اسمه من قائمة الباص تلقائياً لدى المشرف الإداري.`
          : `تم اختيار إيصال «${child.name}» عبر الجامع.`,
    });
    await loadData();
  };

  const handleSelfTripProgress = async (nextStatus: 'في الطريق' | 'وصل للمقر') => {
    if (selfDeliveryChildren.length === 0 || activeArchive) return;
    setTripBusy(true);
    const res = await updateStudentTripProgress({
      studentIds: selfDeliveryChildren.map((c) => c.id),
      tripStatus: nextStatus,
    });
    setTripBusy(false);
    if (res.error) {
      setToast({ type: 'error', text: res.error });
      return;
    }
    setToast({
      type: 'success',
      text:
        nextStatus === 'في الطريق'
          ? 'تم تسجيل انطلاق رحلتك إلى الجامع المستضيف.'
          : 'وصلت بحمد الله — تم تسجيل وصول أبنائك وإشعار الإداري.',
    });
    await loadData();
  };

  const tripBadgeText = allSelfArrived
    ? 'وصلت بحمد الله — تم تسجيل الوصول'
    : anySelfInTransit
    ? 'انطلقت الرحلة — جارٍ التوجه للجامع'
    : 'جاهز للانطلاق';

  const tripBadgeClass = allSelfArrived
    ? 'bg-success-container text-on-success-container'
    : anySelfInTransit
    ? 'bg-info-container text-on-info-container'
    : 'bg-warning-container text-on-warning-container';

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      {/* Simple Top Header matching attached Parent design */}
      <header className="min-h-16 py-2 bg-light-surface-container-lowest/95 backdrop-blur-sm border-b border-light-outline-variant px-3 sm:px-6 flex flex-wrap items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={34} />
          <div className="min-w-0">
            <h1 className="font-headline text-title-md text-light-on-surface leading-tight truncate">
              متابعة الأبناء — ولي الأمر
            </h1>
            <span className="font-body text-body-sm text-light-primary block leading-tight truncate">
              {currentUser.name}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          <span className={`px-3 py-1 rounded-full font-label text-label-md whitespace-nowrap ${phaseInfo.badgeClass}`}>
            {phaseInfo.badgeText}
          </span>
          <button
            type="button"
            onClick={() => setAdminContactOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">support_agent</span>
            <span>تواصل مع الإداري</span>
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-sm text-light-error font-label text-label-md hover:bg-light-error-container/40 shrink-0 transition-colors"
          >
            <span className="material-symbols-outlined text-[18px]">logout</span>
            <span>خروج</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-5xl w-full min-w-0 mx-auto flex flex-col gap-5 relative z-10">
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className={`flex items-center justify-between gap-3 px-4 py-3 rounded-md border ${
                toast.type === 'error'
                  ? 'bg-light-error-container text-light-on-error-container border-light-error/30'
                  : 'bg-success-container text-on-success-container border-success/25'
              }`}
            >
              <span className="font-label text-label-md">{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label="إغلاق التنبيه"
                className="p-0.5 opacity-80 hover:opacity-100"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {loading ? (
          <SectionSkeleton cardsCount={2} rowsCount={3} />
        ) : (
          <div className="flex flex-col gap-5">
            <RestoredArchiveBanner archive={activeArchive} />

            {loadError && (
              <section className="rounded-md border border-light-error/30 bg-light-error-container/70 text-light-on-error-container p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="material-symbols-outlined text-[20px] shrink-0">
                    error_outline
                  </span>
                  <span className="font-body text-body-md">{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    void loadData();
                  }}
                  className="px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-95 shrink-0"
                >
                  إعادة المحاولة
                </button>
              </section>
            )}

            {/* Calm, eye-friendly Current Quran Day Statistics (Strictly 3 counters only) */}
            <section
              aria-label="إحصائيات اليوم القرآني الحالي"
              className="rounded-md border border-light-outline-variant/80 bg-light-surface-container-lowest/90 p-4 sm:p-5 flex flex-col gap-3.5"
            >
              <div className="flex items-center gap-2 text-light-on-surface-variant">
                <span className="material-symbols-outlined text-[19px] text-light-primary">
                  menu_book
                </span>
                <h2 className="font-headline text-title-sm text-light-on-surface">
                  إحصائيات اليوم القرآني الحالي
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-sm bg-light-surface-container-low/75 border border-light-outline-variant/60 px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-success-container/70 text-on-success-container flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px]">groups</span>
                    </span>
                    <span className="font-body text-body-md text-light-on-surface-variant">
                      عدد الحضور
                    </span>
                  </div>
                  <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                    <LiveAnimatedNumber value={currentQuranDayStats.attendeesCount} localeFormat />
                  </strong>
                </div>

                <div className="rounded-sm bg-light-surface-container-low/75 border border-light-outline-variant/60 px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-info-container/75 text-on-info-container flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px]">auto_stories</span>
                    </span>
                    <span className="font-body text-body-md text-light-on-surface-variant">
                      عدد الأوجه المسمعة
                    </span>
                  </div>
                  <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                    <LiveAnimatedNumber value={currentQuranDayStats.totalPagesRecited} localeFormat />
                  </strong>
                </div>

                <div className="rounded-sm bg-light-surface-container-low/75 border border-light-outline-variant/60 px-4 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-9 h-9 rounded-full bg-light-primary/12 text-light-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[19px]">format_list_numbered_rtl</span>
                    </span>
                    <span className="font-body text-body-md text-light-on-surface-variant">
                      عدد الآيات المسمعة
                    </span>
                  </div>
                  <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                    <LiveAnimatedNumber value={currentQuranDayStats.totalAyahsRecited} localeFormat />
                  </strong>
                </div>
              </div>
            </section>

            {children.length === 0 ? (
              <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[42px] text-light-outline">
                  family_restroom
                </span>
                <h2 className="font-headline text-title-md text-light-on-surface">
                  لا يوجد أبناء مرتبطون بحسابك حالياً
                </h2>
                <p className="text-body-sm text-light-on-surface-variant max-w-md">
                  يرجى التواصل مع إداري المسجد أو مدير المجمع لربط أبنائك برقم هويتك الوطنية أو رقم جوالك.
                </p>
              </section>
            ) : (
              <>
                {/* Live Active Trip Banner when any child is currently on the way with bus or staff escort */}
            <AnimatePresence>
              {inTransitMosqueChildren.length > 0 && (() => {
                const firstTransit = inTransitMosqueChildren[0];
                const firstInfo = resolveChildTripDetails(firstTransit);
                const isReturningNow = firstInfo.status === 'عائد';
                return (
                <motion.section
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className="rounded-md border-2 border-success/40 bg-success-container/60 p-4 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span className="w-10 h-10 rounded-full bg-success text-white flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[22px] animate-pulse">
                        {firstInfo.mode === 'bus'
                          ? 'directions_bus'
                          : 'directions_car'}
                      </span>
                    </span>
                    <div className="min-w-0">
                      <h2 className="font-headline text-title-md text-on-success-container flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-success animate-ping shrink-0" />
                        <span>
                          {inTransitMosqueChildren.length === 1
                            ? isReturningNow
                              ? `ابنك «${firstTransit.name}» في رحلة العودة الآن`
                              : `ابنك «${firstTransit.name}» في الطريق الآن`
                            : isReturningNow
                            ? `${inTransitMosqueChildren.length} من أبنائك في رحلة العودة الآن`
                            : `${inTransitMosqueChildren.length} من أبنائك في الطريق إلى الجامع الآن`}
                        </span>
                      </h2>
                      <p className="text-body-sm text-on-success-container/90 mt-0.5">
                        {firstInfo.mode === 'bus'
                          ? `عبر ${firstInfo.title} (${firstInfo.subtitle}) — يمكنك معاينة المسار والوقت المتوقع للوصول.`
                          : `برفقة ${firstInfo.title} (${firstInfo.subtitle}) — يمكنك معاينة مسار الرحلة على الخريطة.`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTrackedTripChildId(firstTransit.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-success text-white font-label text-label-md hover:opacity-95 shrink-0 w-full sm:w-auto justify-center"
                  >
                    <span className="material-symbols-outlined text-[18px]">map</span>
                    <span>مسار الرحلة على الخريطة</span>
                  </button>
                </motion.section>
                );
              })()}
            </AnimatePresence>

            {/* Children Cards */}
            <section className="flex flex-col gap-4">
              {children.map((child, idx) => {
                const nominated = isChildNominated(child);
                const pending = isChildPending(child);
                const live = describeLiveChildStatus(child);
                const escort = resolveEscortInfo(child);
                const isSelf = child.transportAssignment === 'parent';
                const childMosque = child.mosqueId
                  ? mosqueById.get(child.mosqueId)?.name
                  : '';
                const isBusy = busyId === child.id;

                const toneClass =
                  live.tone === 'success'
                    ? 'text-success'
                    : live.tone === 'active'
                    ? 'text-light-primary font-medium'
                    : live.tone === 'warning'
                    ? 'text-warning'
                    : live.tone === 'info'
                    ? 'text-light-primary'
                    : 'text-light-on-surface-variant';

                return (
                  <motion.article
                    key={child.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: idx * 0.04 }}
                    onClick={() => setSelectedChildId(child.id)}
                    className={`rounded-md border p-4 sm:p-5 flex flex-col gap-3 cursor-pointer transition-colors ${
                      nominated
                        ? 'bg-light-surface-container-lowest/95 border-light-outline-variant hover:border-light-primary'
                        : 'bg-light-surface-container-high/50 border-light-outline-variant/80 hover:border-light-outline'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <strong className="font-headline text-title-md text-light-on-surface block">
                          {child.name}
                          {child.age ? (
                            <span className="text-body-sm font-normal text-light-on-surface-variant mr-1.5">
                              ({child.age} سنة)
                            </span>
                          ) : null}
                        </strong>
                        {childMosque && (
                          <span className="text-body-sm text-light-on-surface-variant">
                            {childMosque}
                            {child.halqaName ? ` — ${child.halqaName}` : ''}
                          </span>
                        )}
                      </div>

                      <LiveUpdatePulse
                        watch={`${nominated}-${pending}-${child.track || ''}`}
                        className="flex items-center gap-2 shrink-0 rounded-full"
                      >
                        {nominated ? (
                          <span className="px-3 py-1 rounded-full bg-success-container text-on-success-container font-label text-label-md">
                            مرشح{child.track ? ` (${child.track})` : ''}
                          </span>
                        ) : pending ? (
                          <span className="px-3 py-1 rounded-full bg-warning-container text-on-warning-container font-label text-label-md">
                            بانتظار الموافقة
                          </span>
                        ) : (
                          <span className="px-3 py-1 rounded-full bg-light-surface-container-highest text-light-on-surface-variant font-label text-label-md">
                            غير مرشح
                          </span>
                        )}
                      </LiveUpdatePulse>
                    </div>

                    {/* Live Status Line */}
                    <LiveUpdatePulse
                      watch={live.text}
                      className={`flex items-center gap-2 text-body-md rounded-sm px-1.5 py-0.5 -mx-1.5 ${toneClass}`}
                    >
                      {live.pulse && (
                        <span className="w-2.5 h-2.5 rounded-full bg-success animate-pulse shrink-0" />
                      )}
                      <span>{live.text}</span>
                    </LiveUpdatePulse>

                    {/* Transport Choice Block (Only for Nominated Children) */}
                    {nominated && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-light-outline-variant"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-body-sm text-light-on-surface-variant">
                          <span>
                            المرافق / التواصل:{' '}
                            <strong className="text-light-on-surface">{escort.label}</strong>
                          </span>
                          {buildTelLink(escort.phone) && (
                            <a
                              href={buildTelLink(escort.phone)}
                              dir="ltr"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-info-container text-on-info-container font-mono text-[12px] tabular-nums hover:opacity-90"
                            >
                              <span className="material-symbols-outlined text-[13px]">call</span>
                              <span>{escort.phone}</span>
                            </a>
                          )}
                        </div>

                        {!activeArchive && (
                          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                            {!isSelf && (() => {
                              const tripInfo = resolveChildTripDetails(child);
                              const isMoving =
                                tripInfo.status === 'في الطريق' || tripInfo.status === 'عائد';
                              return (
                                <button
                                  type="button"
                                  onClick={() => setTrackedTripChildId(child.id)}
                                  className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-sm font-label text-label-md transition-colors ${
                                    isMoving
                                      ? 'bg-success text-white hover:opacity-95'
                                      : 'bg-info-container text-on-info-container border border-light-primary/25 hover:opacity-90'
                                  }`}
                                >
                                  {isMoving ? (
                                    <span className="w-2 h-2 rounded-full bg-white animate-pulse shrink-0" />
                                  ) : (
                                    <span className="material-symbols-outlined text-[16px]">
                                      {tripInfo.mode === 'bus' ? 'directions_bus' : 'route'}
                                    </span>
                                  )}
                                  <span>
                                    {tripInfo.status === 'عائد'
                                      ? 'مسار رحلة العودة'
                                      : isMoving
                                      ? 'مسار الرحلة الحالية'
                                      : 'عرض مسار الرحلة'}
                                  </span>
                                </button>
                              );
                            })()}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChooseTransport(child, 'mosque')}
                              className={`flex-1 sm:flex-initial px-3.5 py-2 rounded-sm font-label text-label-md transition-colors disabled:opacity-50 ${
                                !isSelf
                                  ? 'bg-light-primary text-light-on-primary'
                                  : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:border-light-primary'
                              }`}
                            >
                              إيصاله عبر الجامع
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleChooseTransport(child, 'parent')}
                              className={`flex-1 sm:flex-initial px-3.5 py-2 rounded-sm font-label text-label-md transition-colors disabled:opacity-50 ${
                                isSelf
                                  ? 'bg-light-primary text-light-on-primary'
                                  : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface hover:border-light-primary'
                              }`}
                            >
                              توصيلهم بنفسي
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-end text-label-sm text-light-primary font-label">
                      <span className="inline-flex items-center gap-1">
                        <span>اضغط لعرض الإحصائيات والاختبارات</span>
                        <span className="material-symbols-outlined text-[15px]">
                          chevron_left
                        </span>
                      </span>
                    </div>
                  </motion.article>
                );
              })}
            </section>

            {/* Self-Delivery Trip Card (Shown automatically when parent picks self-delivery for any child) */}
            <AnimatePresence>
              {!activeArchive && selfDeliveryChildren.length > 0 && (
                <motion.section
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12 }}
                  transition={{ duration: 0.22 }}
                  className="bg-light-surface-container-lowest/95 border-2 border-light-primary/35 rounded-md p-5 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-headline text-title-md text-light-on-surface flex items-center gap-2">
                        <span className="material-symbols-outlined text-[22px] text-light-primary">
                          directions_car
                        </span>
                        <span>رحلة التوصيل معك — المرافقون</span>
                      </h2>
                      <p className="text-body-sm text-light-on-surface-variant mt-0.5">
                        تم تحديث الحالة تلقائياً عند المشرف الإداري وإزالة الأبناء من قائمة الباص
                      </p>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 ${tripBadgeClass}`}
                    >
                      {tripBadgeText}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-body-md">
                    <span className="text-light-on-surface-variant">المرافقون معك:</span>
                    {selfDeliveryChildren.map((c) => (
                      <span
                        key={c.id}
                        className="px-3 py-1 rounded-full bg-light-surface-container-low border border-light-outline-variant font-label text-label-md text-light-on-surface"
                      >
                        {c.name}
                      </span>
                    ))}
                  </div>

                  {hostMosque &&
                    hostMosque.latitude != null &&
                    hostMosque.longitude != null && (
                      <LiveTripNavigationCard
                        mapElementId={`parent-self-trip-${currentUser.id}`}
                        originLat={originMosque?.latitude ?? null}
                        originLng={originMosque?.longitude ?? null}
                        originTitle={originMosque?.name || 'نقطة الانطلاق'}
                        destLat={hostMosque.latitude}
                        destLng={hostMosque.longitude}
                        destTitle={hostMosque.name}
                        height="240px"
                        onStartTrip={() => handleSelfTripProgress('في الطريق')}
                        onArriveTrip={() => handleSelfTripProgress('وصل للمقر')}
                      />
                    )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-light-outline-variant">
                    <span className="text-body-sm text-light-on-surface-variant">
                      عند الوصول للجامع اضغط «وصلت»، وإن نسيت سيؤكد الإداري وصولكما.
                    </span>
                    <div className="flex flex-wrap gap-2 w-full sm:w-auto">
                      {!allSelfArrived && (
                        <>
                          <button
                            type="button"
                            disabled={tripBusy || anySelfInTransit}
                            onClick={() => handleSelfTripProgress('في الطريق')}
                            className="flex-1 sm:flex-initial px-4 py-2.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant font-label text-label-md hover:border-light-primary disabled:opacity-50"
                          >
                            {anySelfInTransit ? 'في الطريق الآن' : 'انطلاق'}
                          </button>
                          <button
                            type="button"
                            disabled={tripBusy}
                            onClick={() => handleSelfTripProgress('وصل للمقر')}
                            className="flex-1 sm:flex-initial px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-50"
                          >
                            {tripBusy ? 'جارٍ التأكيد...' : 'وصلت'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </motion.section>
              )}
            </AnimatePresence>
              </>
            )}

            {/* Calm Eye-Friendly Honor Roll */}
            <HonorRollBoard
              users={displayUsers}
              mosques={displayMosques}
              highlightStudentIds={children.map((c) => c.id)}
              title="لوحة الشرف"
              subtitle="أوائل الطلاب حسب سرعة التسميع والاختبار والدرجة المعتمدة"
              maxEntries={10}
              variant="compact"
              showEmptyState
            />
          </div>
        )}
      </main>

      {/* Live Bus / Educational Staff Escort Trip Tracking Modal */}
      <ModalShell
        open={trackedTripChild !== null}
        onClose={() => setTrackedTripChildId(null)}
        title={
          trackedTripChild ? `مسار رحلة: ${trackedTripChild.name}` : 'مسار الرحلة'
        }
        subtitle={
          trackedTripChild
            ? (() => {
                const info = resolveChildTripDetails(trackedTripChild);
                return info.mode === 'bus'
                  ? `متابعة رحلة الباص (${info.title}) لحظياً حتى الوصول للمقر`
                  : info.mode === 'staff'
                  ? `متابعة الرحلة برفقة ${info.title} (${info.subtitle})`
                  : 'متابعة حالة تجهيز ونقل الابن إلى الجامع المستضيف';
              })()
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {trackedTripChild &&
          (() => {
            const info = resolveChildTripDetails(trackedTripChild);
            const arrived = info.status === 'وصل للمقر' || info.status === 'عاد';
            const inTransit = info.status === 'في الطريق' || info.status === 'عائد';
            const assigned = info.mode === 'bus' || info.mode === 'staff';
            const stepIndex = arrived ? 3 : inTransit ? 2 : assigned ? 1 : 0;
            const steps = [
              { label: 'تم الترشيح', icon: 'verified' },
              {
                label: info.mode === 'bus' ? 'تعيين الباص' : 'تعيين المرافق',
                icon: info.mode === 'bus' ? 'directions_bus' : 'person_pin_circle',
              },
              { label: info.status === 'عائد' ? 'عائد الآن' : 'في الطريق', icon: 'near_me' },
              { label: info.status === 'عاد' ? 'عاد بحمد الله' : 'وصل للمقر', icon: 'check_circle' },
            ];
            const verifiedTime = formatTimeSafe(trackedTripChild.deliveryVerifiedAt);

            return (
              <div className="flex flex-col gap-4">
                {/* 4-Step Trip Progress Bar */}
                <div className="grid grid-cols-4 gap-1.5 sm:gap-2 p-3 rounded-md bg-light-surface-container-low border border-light-outline-variant">
                  {steps.map((st, idx) => {
                    const done = idx <= stepIndex;
                    const current = idx === stepIndex;
                    return (
                      <div
                        key={st.label}
                        className="flex flex-col items-center text-center gap-1"
                      >
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                            arrived && idx === 3
                              ? 'bg-success text-white'
                              : current && inTransit
                              ? 'bg-success text-white ring-4 ring-success/20 animate-pulse'
                              : done
                              ? 'bg-light-primary text-light-on-primary'
                              : 'bg-light-surface-container-highest text-light-on-surface-variant'
                          }`}
                        >
                          <span className="material-symbols-outlined text-[17px]">{st.icon}</span>
                        </div>
                        <span
                          className={`text-[11px] sm:text-label-sm font-label leading-tight ${
                            done ? 'text-light-on-surface font-semibold' : 'text-light-on-surface-variant'
                          }`}
                        >
                          {st.label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Bus / Staff Escort Info Card */}
                <div className="p-3.5 rounded-md border border-light-outline-variant bg-light-surface-container-lowest flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-11 h-11 rounded-md flex items-center justify-center shrink-0 ${
                        inTransit
                          ? 'bg-success-container text-on-success-container'
                          : 'bg-info-container text-on-info-container'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[24px]">
                        {info.mode === 'bus' ? 'directions_bus' : 'directions_car'}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <strong className="font-headline text-title-sm text-light-on-surface block truncate">
                        {info.title}
                      </strong>
                      <span className="text-body-sm text-light-on-surface-variant block">
                        {info.subtitle}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={`px-3 py-1 rounded-full font-label text-label-sm ${
                        arrived
                          ? 'bg-success-container text-on-success-container'
                          : inTransit
                          ? 'bg-info-container text-on-info-container'
                          : 'bg-warning-container text-on-warning-container'
                      }`}
                    >
                      {info.status}
                    </span>
                    {buildTelLink(info.phone) && (
                      <a
                        href={buildTelLink(info.phone)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container"
                      >
                        <span className="material-symbols-outlined text-[15px]">call</span>
                        <span>اتصال</span>
                      </a>
                    )}
                  </div>
                </div>

                {/* Siblings sharing the same trip */}
                {info.sameTripSiblings.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 text-body-sm px-3 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                    <span className="text-light-on-surface-variant">أبناؤك في نفس الرحلة:</span>
                    {info.sameTripSiblings.map((sib) => (
                      <span
                        key={sib.id}
                        className="px-2.5 py-0.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-label text-label-sm text-light-on-surface"
                      >
                        {sib.name}
                      </span>
                    ))}
                  </div>
                )}

                {/* Trip Status Note */}
                {arrived ? (
                  <div className="p-3 rounded-sm bg-success-container/70 border border-success/30 text-on-success-container text-body-sm flex items-center gap-2">
                    <span className="material-symbols-outlined text-[19px]">check_circle</span>
                    <span>
                      {info.status === 'عاد'
                        ? `عاد «${trackedTripChild.name}» بحمد الله${verifiedTime ? ` الساعة ${verifiedTime}` : ''}.`
                        : `وصل «${trackedTripChild.name}» إلى الجامع المستضيف بحمد الله${verifiedTime ? ` الساعة ${verifiedTime}` : ''}.`}
                    </span>
                  </div>
                ) : (
                  <div className="p-3 rounded-sm bg-info-container/45 border border-light-primary/20 text-light-on-surface text-body-sm flex items-center gap-2">
                    <span className="material-symbols-outlined text-[19px] text-light-primary">
                      info
                    </span>
                    <span>
                      {info.status === 'عائد'
                        ? 'الرحلة في طريق العودة الآن — يمكنك معاينة المسار وزمن الوصول أدناه.'
                        : inTransit
                        ? 'الرحلة في الطريق الآن إلى الجامع المستضيف — يمكنك معاينة المسار وزمن الوصول أدناه.'
                        : 'لم تنطلق الرحلة بعد — يمكنك معاينة المسار المتوقع وزمن الوصول التقديري للجامع المستضيف أدناه.'}
                    </span>
                  </div>
                )}

                {/* Route Preview on Google Maps */}
                <LiveTripNavigationCard
                  mapElementId={`parent-track-child-${trackedTripChild.id}`}
                  originLat={info.originMosque?.latitude ?? null}
                  originLng={info.originMosque?.longitude ?? null}
                  originTitle={info.originMosque?.name || 'مسجد الانطلاق'}
                  destLat={hostMosque?.latitude ?? null}
                  destLng={hostMosque?.longitude ?? null}
                  destTitle={hostMosque?.name || 'الجامع المستضيف'}
                  height="280px"
                  labels={{
                    openExternal: 'فتح المسار في خرائط Google',
                    missingCoords:
                      'لم يتم تثبيت إحداثيات الجامع المستضيف على الخريطة من إعدادات المسجد بعد.',
                  }}
                />
              </div>
            );
          })()}
      </ModalShell>

      {/* Child Full Statistics & Exam Details Modal */}
      <ModalShell
        open={selectedChild !== null}
        onClose={() => setSelectedChildId(null)}
        title={selectedChild?.name || 'إحصائيات الابن'}
        subtitle={
          selectedChild
            ? `${
                selectedChild.age ? `العمر: ${selectedChild.age} سنة • ` : ''
              }${
                isChildNominated(selectedChild)
                  ? `مرشح (${selectedChild.track || 'المقرر المعتمد'})`
                  : 'غير مرشح في هذا اليوم القرآني'
              }`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {selectedChild && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-body-sm">
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">الدرجة</span>
                <strong className="font-mono text-title-md text-success">
                  {typeof selectedChild.examScore === 'number'
                    ? `${selectedChild.examScore}%`
                    : typeof selectedChild.outsideExamScore === 'number'
                    ? `${selectedChild.outsideExamScore}%`
                    : '—'}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">النتيجة</span>
                <strong className="text-title-md text-light-primary">
                  {typeof selectedChild.examScore === 'number'
                    ? selectedChild.examScore >= passingPct
                      ? 'اجتاز بنجاح'
                      : 'لم يجتز'
                    : 'لم يختبر بعد'}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant col-span-2 sm:col-span-1">
                <span className="text-light-on-surface-variant block">الحضور</span>
                <strong className="text-title-md text-light-on-surface">
                  {selectedChild.attendanceStatus}
                </strong>
              </div>
            </div>

            <div className="p-3 rounded-sm bg-info-container/40 border border-light-primary/20 text-body-sm text-light-on-surface">
              <strong>الحالة الآن: </strong>
              {describeLiveChildStatus(selectedChild).text}
            </div>

            {selectedChild.failedParts && selectedChild.failedParts.length > 0 && (
              <div className="p-3 rounded-sm bg-warning-container/60 border border-warning/30 text-body-sm text-on-warning-container">
                <strong>الأجزاء المطلوب إعادتها: </strong>
                {selectedChild.failedParts.join('، ')}
              </div>
            )}

            <StudentEvaluationDetails student={selectedChild} />
          </div>
        )}
      </ModalShell>
      {/* Parent Header Modal: Contact Mosque Admin Staff */}
      <ModalShell
        open={adminContactOpen}
        onClose={() => setAdminContactOpen(false)}
        title="تواصل مع الإداري الميداني لمسجدك"
        subtitle="بيانات الإداريين المسؤولين عن مسجد أبنائك للتواصل السريع عبر الاتصال أو الواتساب"
        maxWidthClass="max-w-lg"
      >
        <div className="flex flex-col gap-3">
          {mosqueAdminsForChildren.length === 0 ? (
            <div className="p-5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-center text-body-md text-light-on-surface-variant">
              لم يُسجَّل إداري ميداني مرتبط بمسجد أبنائك حالياً.
            </div>
          ) : (
            mosqueAdminsForChildren.map((admin) => {
              const mosqueName = admin.mosqueId
                ? mosqueById.get(admin.mosqueId)?.name || 'مسجدك'
                : 'المسجد';
              const waHref = buildWhatsAppLink(admin.phone);
              const telHref = buildTelLink(admin.phone);
              return (
                <div
                  key={admin.id}
                  className="p-3.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <strong className="font-headline text-title-sm text-light-on-surface block truncate">
                      {admin.name}
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant block">
                      {mosqueName} • إداري المسجد
                    </span>
                    {admin.phone && (
                      <span
                        dir="ltr"
                        className="font-mono text-body-sm text-light-primary tabular-nums block mt-0.5"
                      >
                        {admin.phone}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {waHref && (
                      <a
                        href={waHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-sm bg-success text-white font-label text-label-md hover:opacity-90"
                      >
                        <span className="material-symbols-outlined text-[16px]">chat</span>
                        <span>واتساب</span>
                      </a>
                    )}
                    {telHref && (
                      <a
                        href={telHref}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
                      >
                        <span className="material-symbols-outlined text-[16px]">call</span>
                        <span>اتصال</span>
                      </a>
                    )}
                    {!waHref && !telHref && (
                      <span className="text-body-sm text-light-on-surface-variant">
                        رقم الجوال غير مسجل
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </ModalShell>
      <LiveSyncToast state={syncState} />
    </div>
  );
};
