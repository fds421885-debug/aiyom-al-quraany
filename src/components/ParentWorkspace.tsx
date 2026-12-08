import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { getSurahMeta } from '../data/madinahMushafData';
import { supabase } from '../lib/supabase';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
  setParentChildTransportChoice,
  updateStudentTripProgress,
} from '../services/platformService';
import {
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { LiveTripNavigationCard } from './GoogleMapsWidgets';
import { SectionSkeleton } from './LoadingViews';
import { ModalShell } from './ModalShell';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';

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

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [tripBusy, setTripBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [selectedChild, setSelectedChild] = useState<UserProfile | null>(null);
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number } | null>(null);

  const loadData = useCallback(async () => {
    const resolved = await resolveManagerComplex(currentUser);
    if (!resolved.data) {
      setLoading(false);
      return;
    }
    setComplexId(resolved.data.id);
    const snap = await fetchComplexWorkspaceSnapshot(resolved.data.id);
    setLoading(false);
    if (snap.data) {
      setMosques(snap.data.mosques);
      setUsers(snap.data.users);
      setBuses(snap.data.buses);
      setCommittees(snap.data.committees);
      setSchedule(snap.data.schedule);
    }
  }, [currentUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Real-time live tracking of children's recitation, exam status, score & trip updates
  useEffect(() => {
    if (!supabase || !complexId) return;
    const ch = supabase
      .channel(`parent-live-${currentUser.id}-${complexId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'platform_users',
          filter: `complex_id=eq.${complexId}`,
        },
        () => loadData()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'quran_committees',
          filter: `complex_id=eq.${complexId}`,
        },
        () => loadData()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'transport_buses',
          filter: `complex_id=eq.${complexId}`,
        },
        () => loadData()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'quran_day_schedules',
          filter: `complex_id=eq.${complexId}`,
        },
        () => loadData()
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(ch);
    };
  }, [complexId, currentUser.id, loadData]);

  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);

  const children = useMemo(() => {
    const normalizePhone = (p?: string) => (p || '').replace(/\D/g, '').slice(-9);
    const parentPhoneTail = normalizePhone(currentUser.phone);
    return users.filter((u) => {
      if (u.role !== 'student') return false;
      if (currentUser.nationalId && u.parentNationalId?.trim() === currentUser.nationalId.trim()) {
        return true;
      }
      if (parentPhoneTail && parentPhoneTail.length >= 8) {
        return normalizePhone(u.parentPhone) === parentPhoneTail;
      }
      return false;
    });
  }, [users, currentUser.nationalId, currentUser.phone]);

  const isChildNominated = (c: UserProfile) =>
    c.planApprovalStatus === 'approved' && c.tripApproved !== false && !c.returnedAt;

  const isChildPending = (c: UserProfile) =>
    c.planApprovalStatus === 'pending' && !c.returnedAt;

  const selfDeliveryChildren = useMemo(
    () => children.filter((c) => isChildNominated(c) && c.transportAssignment === 'parent'),
    [children]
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

  // Watch browser GPS while parent is driving their children to the host mosque
  useEffect(() => {
    if (!anySelfInTransit) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => setLiveCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [anySelfInTransit]);

  const hostMosque = useMemo(() => {
    if (schedule?.hostMosqueId) {
      const m = mosqueById.get(schedule.hostMosqueId);
      if (m) return m;
    }
    return mosques.find((m) => m.mosqueType === 'مسجد رئيسي') || mosques[0] || null;
  }, [schedule, mosques, mosqueById]);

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
    if (c.returnedAt || c.planApprovalStatus === 'excluded' || c.tripApproved === false) {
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

    // 1. Tested / Scored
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
    const activeCommittee = committees.find(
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
    const recitingTeacher = users.find(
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
      const bus = buses.find((b) => b.passengerIds.includes(c.id));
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
    if (c.companionUserId) {
      const comp = userById.get(c.companionUserId);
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
    if (!complexId) return;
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
    if (selfDeliveryChildren.length === 0) return;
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
          ? 'تم تسجيل انطلاق رحلتك — جارٍ التتبع حتى الوصول للجامع.'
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
    <div className="min-h-screen relative overflow-hidden flex flex-col bg-light-surface">
      <LivingBackground variant="platform" />

      {/* Simple Top Header matching attached Parent design */}
      <header className="h-16 bg-light-surface-container-lowest/95 backdrop-blur-sm border-b border-light-outline-variant px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20">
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
        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-light-error font-label text-label-md hover:bg-light-error-container/40 shrink-0 transition-colors"
        >
          <span className="material-symbols-outlined text-[18px]">logout</span>
          <span>خروج</span>
        </button>
      </header>

      <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-5xl w-full mx-auto flex flex-col gap-5 relative z-10">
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
        ) : children.length === 0 ? (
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
                    onClick={() => setSelectedChild(child)}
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

                      <div className="flex items-center gap-2 shrink-0">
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
                      </div>
                    </div>

                    {/* Live Status Line */}
                    <div className={`flex items-center gap-2 text-body-md ${toneClass}`}>
                      {live.pulse && (
                        <span className="w-2.5 h-2.5 rounded-full bg-success animate-pulse shrink-0" />
                      )}
                      <span>{live.text}</span>
                    </div>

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
                          {escort.phone && (
                            <a
                              href={`tel:${escort.phone}`}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-info-container text-on-info-container font-mono text-[12px] hover:opacity-90"
                            >
                              <span className="material-symbols-outlined text-[13px]">call</span>
                              <span>{escort.phone}</span>
                            </a>
                          )}
                        </div>

                        <div className="flex flex-wrap gap-2 w-full sm:w-auto">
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
              {selfDeliveryChildren.length > 0 && (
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
                        liveGpsCoords={liveCoords}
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
      </main>

      {/* Child Full Statistics & Exam Details Modal */}
      <ModalShell
        open={selectedChild !== null}
        onClose={() => setSelectedChild(null)}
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
    </div>
  );
};
