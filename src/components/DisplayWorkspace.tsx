import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  UserProfile,
} from '../types';
import { getUserMosqueIds } from '../utils/mosqueHelpers';
import { BrandLogo, LivingBackground } from './BrandLogo';
import {
  ComplexWelcomeShowcase,
  formatWelcomeComplexPhrase,
} from './ComplexWelcomeShowcase';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';

interface DisplayWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

interface HalqaSlideGroup {
  halqaName: string;
  teacher: UserProfile | null;
  students: UserProfile[];
}

type DisplaySlide =
  | { kind: 'halaqat'; key: string; title: string; groups: HalqaSlideGroup[] }
  | { kind: 'committees'; key: string; title: string; committees: QuranCommitteeRecord[] }
  | { kind: 'honor'; key: string; title: string }
  | { kind: 'welcome'; key: string; title: string };

const ROTATE_INTERVAL_MS = 10000;
const WELCOME_STARTUP_HOLD_MS = 9500;
const PRE_DIST_WELCOME_REPLAY_MS = 10500;

export const DisplayWorkspace: React.FC<DisplayWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const reducedMotion = useReducedMotion();
  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [siteReady, setSiteReady] = useState(false);
  const [initialWelcomeOpen, setInitialWelcomeOpen] = useState(false);
  const [welcomePlayKey, setWelcomePlayKey] = useState(1);
  const startupHandledRef = useRef(false);
  const [slideIndex, setSlideIndex] = useState(0);

  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
    triggerSync,
    completeSync,
  });

  const loadWorkspace = useCallback(async () => {
    const resolved = await resolveManagerComplex(currentUser);
    if (!resolved.data) {
      setLoading(false);
      return;
    }
    const target = resolved.data;
    const snap = await fetchComplexWorkspaceSnapshot(target.id);
    setLoading(false);
    setSiteReady(true);
    if (snap.data) {
      setComplex(snap.data.complex || target);
      setMosques(snap.data.mosques);
      setHalaqat(snap.data.halaqat);
      setCommittees(snap.data.committees);
      setUsers(snap.data.users);
      setSchedule(snap.data.schedule);
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
    } else {
      setComplex(target);
    }
  }, [currentUser]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'display',
    setComplex,
    setMosques,
    setHalaqat,
    setCommittees,
    setUsers,
    setSchedule,
    refreshKey: activeArchive?.id || 'live',
    onArchiveChange: loadWorkspace,
    onRefreshAll: loadWorkspace,
    triggerSync,
    completeSync,
  });

  const displayMosques = activeArchive ? activeArchive.mosques : mosques;
  const displayCommittees = activeArchive ? activeArchive.committees : committees;
  const displayUsers = activeArchive ? activeArchive.users : users;

  const userById = useMemo(
    () => new Map(displayUsers.map((u) => [u.id, u])),
    [displayUsers]
  );
  const mosqueById = useMemo(
    () => new Map(displayMosques.map((m) => [m.id, m])),
    [displayMosques]
  );

  // Build distributed Sahaba halaqat groups (Teacher first + students below)
  const halqaGroups = useMemo<HalqaSlideGroup[]>(() => {
    const teachers = displayUsers.filter(
      (u) =>
        u.role === 'teacher' &&
        (Boolean(u.temporaryHalqaName) ||
          displayUsers.some((s) => s.role === 'student' && s.temporaryTeacherId === u.id))
    );
    const students = displayUsers.filter(
      (u) =>
        u.role === 'student' &&
        !u.returnedAt &&
        u.tripApproved !== false &&
        Boolean(u.temporaryHalqaName || u.temporaryTeacherId)
    );

    const groupMap = new Map<string, HalqaSlideGroup>();

    for (const t of teachers) {
      const hName = t.temporaryHalqaName || t.halqaName || `حلقة ${t.name}`;
      const key = `${t.id}:${hName}`;
      groupMap.set(key, {
        halqaName: hName,
        teacher: t,
        students: [],
      });
    }

    for (const st of students) {
      const t = st.temporaryTeacherId ? userById.get(st.temporaryTeacherId) || null : null;
      const hName = st.temporaryHalqaName || t?.temporaryHalqaName || 'حلقة عامة';
      const key = t
        ? `${t.id}:${t.temporaryHalqaName || hName}`
        : `unnamed:${hName}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          halqaName: hName,
          teacher: t,
          students: [],
        });
      }
      groupMap.get(key)!.students.push(st);
    }

    return Array.from(groupMap.values()).filter(
      (g) => Boolean(g.teacher) || g.students.length > 0
    );
  }, [displayUsers, userById]);

  const activeCommittees = useMemo(
    () =>
      displayCommittees.filter((c) => c.supervisorDecision !== 'closed'),
    [displayCommittees]
  );

  const resolvedComplexName = complex?.name || currentUser.assignedComplex || '';
  const welcomeTitleText = formatWelcomeComplexPhrase(resolvedComplexName);

  const slides = useMemo<DisplaySlide[]>(() => {
    const list: DisplaySlide[] = [];

    // 3 halaqat per slide with divider strips between each halqa
    for (let i = 0; i < halqaGroups.length; i += 3) {
      const chunk = halqaGroups.slice(i, i + 3);
      const pageNum = Math.floor(i / 3) + 1;
      const totalPages = Math.ceil(halqaGroups.length / 3);
      list.push({
        kind: 'halaqat',
        key: `halaqat-${i}`,
        title:
          totalPages > 1
            ? `الحلقات المشاركة (${pageNum} من ${totalPages})`
            : 'توزيع الحلقات المشاركة',
        groups: chunk,
      });
    }

    // Committees slide(s) — up to 4 committees per slide for crisp TV readability
    for (let i = 0; i < activeCommittees.length; i += 4) {
      const chunk = activeCommittees.slice(i, i + 4);
      const pageNum = Math.floor(i / 4) + 1;
      const totalPages = Math.ceil(activeCommittees.length / 4);
      list.push({
        kind: 'committees',
        key: `committees-${i}`,
        title:
          totalPages > 1
            ? `اللجان وتوزيعها (${pageNum} من ${totalPages})`
            : 'اللجان وتوزيعها والمنسقون التعليميون',
        committees: chunk,
      });
    }

    // Top 5 Honor Roll slide
    list.push({
      kind: 'honor',
      key: 'honor-top-5',
      title: 'لوحة الشرف — أفضل 5 طلاب',
    });

    // Periodic Welcome Replay Slide
    list.push({
      kind: 'welcome',
      key: 'welcome-showcase',
      title: welcomeTitleText,
    });

    return list;
  }, [halqaGroups, activeCommittees, welcomeTitleText]);

  const isDistributing = !activeArchive && schedule?.distributionStatus === 'distributing';
  const hasDistributionStarted =
    Boolean(activeArchive) ||
    schedule?.distributionStatus === 'ready' ||
    Boolean(schedule?.distributionConfirmed) ||
    halqaGroups.length > 0 ||
    activeCommittees.length > 0;

  // Confirm site opened cleanly, then launch initial Welcome showcase + settle window
  useEffect(() => {
    if (loading || !siteReady || startupHandledRef.current) return;
    startupHandledRef.current = true;
    setWelcomePlayKey((k) => k + 1);
    setInitialWelcomeOpen(true);
  }, [loading, siteReady]);

  // Dismiss initial startup welcome smoothly once distribution has started (after settle hold)
  useEffect(() => {
    if (!initialWelcomeOpen || !hasDistributionStarted) return;
    const timer = window.setTimeout(() => {
      setInitialWelcomeOpen(false);
    }, WELCOME_STARTUP_HOLD_MS);
    return () => window.clearTimeout(timer);
  }, [initialWelcomeOpen, hasDistributionStarted]);

  // Dismiss startup welcome immediately if live distribution starts right now
  useEffect(() => {
    if (isDistributing && initialWelcomeOpen) {
      setInitialWelcomeOpen(false);
    }
  }, [isDistributing, initialWelcomeOpen]);

  // Before the Quran Day starts / reaches distribution, continuously replay & settle the welcome screen on its own
  useEffect(() => {
    if (loading || !siteReady || isDistributing || hasDistributionStarted) {
      return;
    }
    const timer = window.setInterval(() => {
      setWelcomePlayKey((k) => k + 1);
    }, PRE_DIST_WELCOME_REPLAY_MS);
    return () => window.clearInterval(timer);
  }, [loading, siteReady, isDistributing, hasDistributionStarted]);

  useEffect(() => {
    if (slideIndex >= slides.length) {
      setSlideIndex(0);
    }
  }, [slideIndex, slides.length]);

  useEffect(() => {
    if (initialWelcomeOpen || isDistributing || !hasDistributionStarted || slides.length <= 1) {
      return;
    }
    const timer = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % slides.length);
    }, ROTATE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [initialWelcomeOpen, isDistributing, hasDistributionStarted, slides.length]);

  const currentSlide = slides[slideIndex] || slides[0];

  // Replay the welcome entrance animation fresh every time rotation reaches the welcome slide
  useEffect(() => {
    if (!initialWelcomeOpen && hasDistributionStarted && currentSlide?.kind === 'welcome') {
      setWelcomePlayKey((k) => k + 1);
    }
  }, [initialWelcomeOpen, hasDistributionStarted, currentSlide?.kind, slideIndex]);

  const getHalqaStudentStatusBadge = (
    stu: UserProfile,
    teacher: UserProfile | null
  ): { text: string; cls: string; animated?: boolean } => {
    if (stu.committeeTransferStatus === 'transferring') {
      if (stu.recitationStatus === 'سمّع كاملاً' || stu.assignedCommittee) {
        const dest = stu.assignedCommittee || 'اللجنة';
        return {
          text: `جاري نقل الطالب إلى ${dest.startsWith('لجنة') ? dest : `لجنة ${dest}`}`,
          cls: 'bg-warning-container text-on-warning-container border-warning/40',
          animated: true,
        };
      }
      return {
        text: 'جاري نقل الطالب إلى الحلقة',
        cls: 'bg-info-container text-on-info-container border-light-primary/30',
        animated: true,
      };
    }
    if (stu.committeeTransferStatus === 'returning') {
      return {
        text: 'جاري إرجاع الطالب للحلقة',
        cls: 'bg-light-error-container text-light-on-error-container border-light-error/30',
        animated: true,
      };
    }
    if (teacher?.activeRecitingStudentId === stu.id || stu.recitationStatus === 'قيد التسميع') {
      return {
        text: 'يسمّع الآن',
        cls: 'bg-success-container text-on-success-container border-success/35',
      };
    }
    if (stu.hasTested && (!stu.failedParts || stu.failedParts.length === 0)) {
      return {
        text: `أتم الاختبار (${stu.examScore ?? 0}%)`,
        cls: 'bg-success text-white border-success',
      };
    }
    if (stu.committeeTransferStatus === 'arrived' || stu.recitationStatus === 'سمّع كاملاً') {
      return {
        text: `في لجنة ${stu.assignedCommittee || 'الاختبار'}`,
        cls: 'bg-info-container/80 text-on-info-container border-light-primary/25',
      };
    }
    if (stu.attendanceStatus === 'متأخر' && !stu.lateDelivered) {
      return {
        text: 'في الطريق للحلقة',
        cls: 'bg-light-surface-container text-light-on-surface-variant border-light-outline-variant',
      };
    }
    return {
      text: 'في الحلقة',
      cls: 'bg-light-surface-container-low text-light-on-surface border-light-outline-variant',
    };
  };

  const isWelcomeFullScreen =
    !loading &&
    !isDistributing &&
    (!hasDistributionStarted || initialWelcomeOpen || currentSlide?.kind === 'welcome');

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      <AnimatePresence mode="wait">
        {isWelcomeFullScreen ? (
          <motion.div
            key="welcome-topbar"
            initial={reducedMotion ? false : { opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -16 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="fixed top-3 left-3 sm:top-5 sm:left-6 z-30 flex items-center gap-2"
          >
            <span
              className={`px-3 py-1 rounded-full font-label text-label-md whitespace-nowrap shadow-xs ${phaseInfo.badgeClass}`}
            >
              {phaseInfo.badgeText}
            </span>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-full bg-light-surface-container-lowest/90 backdrop-blur-sm border border-light-outline-variant text-light-error font-label text-label-md hover:bg-light-error-container/60 transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <span className="material-symbols-outlined text-[18px]">logout</span>
              <span>خروج</span>
            </button>
          </motion.div>
        ) : (
          /* Top Display Header Bar */
          <motion.header
            key="live-header"
            initial={reducedMotion ? false : { opacity: 0, y: -22 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? undefined : { opacity: 0, y: -22 }}
            transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
            className="min-h-16 py-2.5 bg-light-surface-container-lowest/95 backdrop-blur-sm border-b border-light-outline-variant px-3 sm:px-6 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-20"
          >
            <div className="flex items-center gap-3 min-w-0">
              <BrandLogo size={36} />
              <div className="min-w-0">
                <h1 className="font-headline text-title-md sm:text-title-lg text-light-on-surface leading-relaxed py-0.5 truncate">
                  شاشة العرض المباشر — {complex?.name || 'اليوم القرآني'}
                </h1>
                <AnimatePresence mode="wait">
                  <motion.span
                    key={isDistributing ? 'dist-title' : currentSlide?.key || 'welcome-title'}
                    initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reducedMotion ? undefined : { opacity: 0, y: -6 }}
                    transition={{ duration: 0.24 }}
                    className="text-body-sm text-light-primary leading-relaxed py-0.5 truncate block"
                  >
                    {isDistributing
                      ? 'جاري التوزيع الآلي...'
                      : currentSlide
                      ? currentSlide.title
                      : welcomeTitleText}
                  </motion.span>
                </AnimatePresence>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span
                className={`px-3 py-1 rounded-full font-label text-label-md whitespace-nowrap ${phaseInfo.badgeClass}`}
              >
                {phaseInfo.badgeText}
              </span>

              {!loading && !isDistributing && hasDistributionStarted && !initialWelcomeOpen && slides.length > 1 && (
                <div className="flex items-center gap-1 bg-light-surface-container-low border border-light-outline-variant rounded-sm p-1">
                  <button
                    type="button"
                    onClick={() =>
                      setSlideIndex((prev) => (prev - 1 + slides.length) % slides.length)
                    }
                    aria-label="الشاشة السابقة"
                    className="p-1.5 rounded-sm hover:bg-light-surface-container text-light-on-surface"
                  >
                    <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSlideIndex((prev) => (prev + 1) % slides.length)}
                    aria-label="الشاشة التالية"
                    className="p-1.5 rounded-sm hover:bg-light-surface-container text-light-on-surface"
                  >
                    <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-sm text-light-error font-label text-label-md hover:bg-light-error-container/40 transition-colors whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">logout</span>
                <span>خروج</span>
              </button>
            </div>
          </motion.header>
        )}
      </AnimatePresence>

      {/* Main Projector Canvas */}
      <main
        className={
          isWelcomeFullScreen
            ? 'flex-1 w-full min-h-dvh relative z-10 flex flex-col p-0'
            : 'flex-1 w-full max-w-none px-4 sm:px-6 lg:px-10 py-5 sm:py-7 relative z-10 flex flex-col justify-between gap-5'
        }
      >
        <AnimatePresence mode="wait">
          {loading ? (
            <motion.div
              key="phase-loading"
              initial={reducedMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 0.98 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 flex flex-col"
            >
              <SectionSkeleton cardsCount={3} rowsCount={5} />
            </motion.div>
          ) : isDistributing ? (
            <motion.section
              key="phase-distributing"
              initial={reducedMotion ? false : { opacity: 0, scale: 0.94, y: 18 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 1.03, y: -16 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 min-h-[55dvh] bg-light-surface-container-lowest/95 border border-light-primary/30 rounded-lg p-8 flex flex-col items-center justify-center text-center gap-5 shadow-sm"
            >
              <motion.div
                animate={reducedMotion ? undefined : { rotate: 360 }}
                transition={{ duration: 2.2, repeat: Infinity, ease: 'linear' }}
                className="w-20 h-20 rounded-full border-4 border-light-primary/20 border-t-light-primary flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[36px] text-light-primary">
                  auto_awesome
                </span>
              </motion.div>
              <div className="flex flex-col gap-2 max-w-lg">
                <h2 className="font-headline text-headline-md sm:text-headline-lg text-light-on-surface">
                  بدأ التوزيع العادل لليوم القرآني الآن...
                </h2>
                <p className="text-body-md sm:text-body-lg text-light-on-surface-variant">
                  يتم الآن توزيع الطلاب على حلقات الصحابة وتشكيل اللجان تلقائياً، وستظهر القوائم على الشاشة فور الاكتمال.
                </p>
              </div>
            </motion.section>
          ) : !hasDistributionStarted ? (
            <motion.div
              key="phase-predist-welcome"
              initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 1.03, filter: 'blur(6px)' }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 flex flex-col"
            >
              <AnimatePresence mode="wait">
                <ComplexWelcomeShowcase
                  key={`predist-loop-${welcomePlayKey}`}
                  complexName={resolvedComplexName}
                  playKey={`predist-loop-${welcomePlayKey}`}
                  settleDurationMs={PRE_DIST_WELCOME_REPLAY_MS}
                  subtitle="بانتظار بدء اليوم القرآني — نسعد بتشريفكم ونتمنى لجميع طلابنا التوفيق والسداد"
                />
              </AnimatePresence>
            </motion.div>
          ) : initialWelcomeOpen ? (
            <motion.div
              key="phase-startup-welcome"
              initial={reducedMotion ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reducedMotion ? undefined : { opacity: 0, scale: 1.03, filter: 'blur(6px)' }}
              transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 flex flex-col"
            >
              <AnimatePresence mode="wait">
                <ComplexWelcomeShowcase
                  key={`startup-${welcomePlayKey}`}
                  complexName={resolvedComplexName}
                  playKey={`startup-${welcomePlayKey}`}
                  settleDurationMs={WELCOME_STARTUP_HOLD_MS}
                  actionLabel="الدخول للعرض المباشر الآن"
                  onAction={() => setInitialWelcomeOpen(false)}
                />
              </AnimatePresence>
            </motion.div>
          ) : (
            <motion.div
              key="phase-carousel"
              initial={reducedMotion ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -14 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="flex-1 flex flex-col"
            >
              <AnimatePresence mode="wait">
                {currentSlide?.kind === 'halaqat' && (
                  <motion.section
                    key={currentSlide.key}
                    initial={reducedMotion ? false : { opacity: 0, x: 48, scale: 0.975 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={reducedMotion ? undefined : { opacity: 0, x: -48, scale: 0.975 }}
                    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                    className="flex-1 flex flex-col gap-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <span className="w-10 h-10 rounded-md bg-light-primary text-light-on-primary flex items-center justify-center">
                          <span className="material-symbols-outlined text-[22px]">groups</span>
                        </span>
                        <div>
                          <h2 className="font-headline text-headline-sm sm:text-headline-md text-light-on-surface">
                            {currentSlide.title}
                          </h2>
                          <span className="text-body-sm text-light-on-surface-variant">
                            تحديث مباشر لحركة الطلاب بين الحلقات واللجان
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 3 Halaqat side-by-side with explicit divider strips between each */}
                    <div className="flex flex-col lg:flex-row items-stretch gap-4 lg:gap-0">
                      {currentSlide.groups.map((grp, idx) => (
                        <React.Fragment key={`${grp.halqaName}-${grp.teacher?.id || idx}`}>
                          <motion.div
                            initial={reducedMotion ? false : { opacity: 0, y: 22, scale: 0.97 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={reducedMotion ? undefined : { opacity: 0, y: -16, scale: 0.97 }}
                            transition={{ duration: 0.42, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] }}
                            className="flex-1 min-w-0 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-lg overflow-hidden flex flex-col shadow-sm"
                          >
                            {/* Halqa Title */}
                            <div className="px-4 py-3.5 bg-gradient-to-l from-light-primary/12 via-info-container/45 to-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-2">
                              <h3 className="font-headline text-title-lg text-light-primary leading-relaxed py-0.5 truncate">
                                حلقة {grp.halqaName}
                              </h3>
                              <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container-lowest border border-light-outline-variant font-mono text-label-sm text-light-on-surface tabular-nums shrink-0">
                                {grp.students.length} طلاب
                              </span>
                            </div>

                            {/* FIRST ROW: Teacher Name + المعلم badge */}
                            <div className="px-4 py-3 bg-success-container/35 border-b border-success/25 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="w-8 h-8 rounded-full bg-success text-white flex items-center justify-center shrink-0">
                                  <span className="material-symbols-outlined text-[18px]">
                                    co_present
                                  </span>
                                </span>
                                <strong className="font-headline text-title-md text-on-success-container leading-relaxed py-0.5 truncate">
                                  {grp.teacher?.name || 'لم يُعيّن معلم بعد'}
                                </strong>
                              </div>
                              <span className="px-2.5 py-0.5 rounded-full bg-success text-white font-label text-label-sm shrink-0">
                                المعلم
                              </span>
                            </div>

                            {/* Students List */}
                            <div className="divide-y divide-light-outline-variant flex-1">
                              {grp.students.length === 0 ? (
                                <div className="p-6 text-center text-body-md text-light-on-surface-variant">
                                  لا يوجد طلاب في هذه الحلقة حالياً
                                </div>
                              ) : (
                                <AnimatePresence initial={false}>
                                  {grp.students.map((stu, stIdx) => {
                                    const status = getHalqaStudentStatusBadge(stu, grp.teacher);
                                    return (
                                      <motion.div
                                        layout={!reducedMotion}
                                        key={stu.id}
                                        initial={reducedMotion ? false : { opacity: 0, x: 16 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        exit={reducedMotion ? undefined : { opacity: 0, x: -16 }}
                                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                                        className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2"
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                          <span className="w-6 h-6 rounded-full bg-light-surface-container text-light-on-surface-variant font-mono text-label-sm flex items-center justify-center shrink-0 tabular-nums">
                                            {stIdx + 1}
                                          </span>
                                          <span className="font-title text-body-md font-medium text-light-on-surface leading-relaxed py-0.5 truncate">
                                            {stu.name}
                                          </span>
                                        </div>
                                        <span
                                          className={`px-2.5 py-0.5 rounded-full border font-label text-[12px] shrink-0 ${
                                            status.cls
                                          } ${status.animated ? 'animate-pulse' : ''}`}
                                        >
                                          {status.text}
                                        </span>
                                      </motion.div>
                                    );
                                  })}
                                </AnimatePresence>
                              )}
                            </div>
                          </motion.div>

                          {/* Divider Strip (شريط) between each halqa */}
                          {idx < currentSlide.groups.length - 1 && (
                            <>
                              <div
                                aria-hidden="true"
                                className="hidden lg:flex w-6 shrink-0 items-center justify-center"
                              >
                                <div className="w-1.5 h-[88%] rounded-full bg-gradient-to-b from-light-primary/20 via-light-primary/65 to-light-primary/20" />
                              </div>
                              <div
                                aria-hidden="true"
                                className="lg:hidden h-1.5 w-3/4 mx-auto rounded-full bg-gradient-to-r from-light-primary/15 via-light-primary/60 to-light-primary/15"
                              />
                            </>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </motion.section>
                )}

                {currentSlide?.kind === 'committees' && (
                  <motion.section
                    key={currentSlide.key}
                    initial={reducedMotion ? false : { opacity: 0, x: 48, scale: 0.975 }}
                    animate={{ opacity: 1, x: 0, scale: 1 }}
                    exit={reducedMotion ? undefined : { opacity: 0, x: -48, scale: 0.975 }}
                    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                    className="flex-1 flex flex-col gap-4"
                  >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-10 h-10 rounded-md bg-light-secondary text-light-on-secondary flex items-center justify-center">
                      <span className="material-symbols-outlined text-[22px]">fact_check</span>
                    </span>
                    <div>
                      <h2 className="font-headline text-headline-sm sm:text-headline-md text-light-on-surface">
                        {currentSlide.title}
                      </h2>
                      <span className="text-body-sm text-light-on-surface-variant">
                        متابعة لحظية للمنسقين والطلاب القادمين والمختبرين في كل لجنة
                      </span>
                    </div>
                  </div>
                </div>

                {currentSlide.committees.length === 0 ? (
                  <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
                    لا توجد لجان مفعلة بعد في اليوم القرآني.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {currentSlide.committees.map((c, idx) => {
                      const memberIds = Array.from(
                        new Set([
                          ...(c.memberIds || []),
                          ...(c.leadTeacherId ? [c.leadTeacherId] : []),
                        ])
                      );
                      const coordinators = memberIds
                        .map((id) => userById.get(id))
                        .filter((u): u is UserProfile => Boolean(u));

                      const activeStu = c.currentlyRecitingStudentId
                        ? userById.get(c.currentlyRecitingStudentId) || null
                        : null;

                      const commStudents = displayUsers.filter(
                        (u) =>
                          u.role === 'student' &&
                          !u.returnedAt &&
                          u.quranCommitteeId === c.id &&
                          u.committeeTransferStatus !== 'returning'
                      );

                      const transferringIn = commStudents.filter(
                        (s) =>
                          !s.hasTested &&
                          s.id !== c.currentlyRecitingStudentId &&
                          s.committeeTransferStatus === 'transferring'
                      );

                      const waitingQueue = commStudents.filter(
                        (s) =>
                          !s.hasTested &&
                          s.id !== c.currentlyRecitingStudentId &&
                          s.committeeTransferStatus !== 'transferring' &&
                          (s.committeeTransferStatus === 'arrived' ||
                            s.recitationStatus === 'سمّع كاملاً')
                      );

                      const testedHere = commStudents.filter((s) => s.hasTested);

                      return (
                        <motion.article
                          key={c.id}
                          initial={reducedMotion ? false : { opacity: 0, y: 20, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={reducedMotion ? undefined : { opacity: 0, y: -16, scale: 0.97 }}
                          transition={{ duration: 0.4, delay: idx * 0.08, ease: [0.22, 1, 0.36, 1] }}
                          className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-lg overflow-hidden flex flex-col shadow-sm"
                        >
                          <div className="px-4 py-3.5 bg-gradient-to-l from-light-secondary/12 via-info-container/35 to-light-surface-container-low border-b border-light-outline-variant flex items-center justify-between gap-2">
                            <h3 className="font-headline text-title-lg text-light-on-surface leading-relaxed py-0.5 truncate">
                              {c.name}
                            </h3>
                            <span
                              className={`px-2.5 py-0.5 rounded-full font-label text-label-sm shrink-0 ${
                                c.status === 'متوقفة'
                                  ? 'bg-light-error-container text-light-on-error-container'
                                  : activeStu
                                  ? 'bg-info-container text-on-info-container'
                                  : 'bg-success-container text-on-success-container'
                              }`}
                            >
                              {c.status}
                            </span>
                          </div>

                          {/* Coordinators directly below Committee Name */}
                          <div className="px-4 py-3 bg-light-surface-container-low/75 border-b border-light-outline-variant flex flex-col gap-1.5">
                            <span className="text-[11px] font-label text-light-on-surface-variant">
                              المنسقون التعليميون في اللجنة:
                            </span>
                            {coordinators.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {coordinators.map((coord) => {
                                  const mName = getUserMosqueIds(coord)
                                    .map(
                                      (mid) =>
                                        mosqueById.get(mid)?.branchName || mosqueById.get(mid)?.name
                                    )
                                    .filter(Boolean)
                                    .join('، ');
                                  return (
                                    <span
                                      key={coord.id}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-light-surface-container-lowest border border-light-outline-variant text-label-md text-light-on-surface"
                                    >
                                      <span className="material-symbols-outlined text-[15px] text-light-primary">
                                        co_present
                                      </span>
                                      <span>{coord.name}</span>
                                      {mName && (
                                        <span className="text-[11px] text-light-on-surface-variant">
                                          ({mName})
                                        </span>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                            ) : (
                              <span className="text-body-sm text-light-on-surface-variant">
                                {c.sheikhNames || 'لم يُسند منسقون بعد'}
                              </span>
                            )}
                          </div>

                          {/* Active Student + Incoming Transfers + Waiting + Tested */}
                          <div className="p-4 flex flex-col gap-3 flex-1">
                            <AnimatePresence initial={false}>
                              {activeStu && (
                                <motion.div
                                  key={`active-${activeStu.id}`}
                                  initial={reducedMotion ? false : { opacity: 0, y: 10, scale: 0.97 }}
                                  animate={{ opacity: 1, y: 0, scale: 1 }}
                                  exit={reducedMotion ? undefined : { opacity: 0, y: -10, scale: 0.97 }}
                                  transition={{ duration: 0.3 }}
                                  className="px-3 py-2.5 rounded-md bg-success-container/60 border border-success/35 flex items-center justify-between gap-2"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span className="material-symbols-outlined text-[20px] text-success shrink-0">
                                      record_voice_over
                                    </span>
                                    <strong className="font-headline text-title-sm text-on-success-container truncate">
                                      {activeStu.name}
                                    </strong>
                                  </div>
                                  <span className="px-2.5 py-0.5 rounded-full bg-success text-white font-label text-label-sm shrink-0">
                                    يختبر الآن
                                  </span>
                                </motion.div>
                              )}
                            </AnimatePresence>

                            {transferringIn.length > 0 && (
                              <div className="flex flex-col gap-1.5">
                                <AnimatePresence initial={false}>
                                  {transferringIn.map((st) => (
                                    <motion.div
                                      key={st.id}
                                      initial={reducedMotion ? false : { opacity: 0, x: 14 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      exit={reducedMotion ? undefined : { opacity: 0, x: -14 }}
                                      transition={{ duration: 0.25 }}
                                      className="px-3 py-2 rounded-sm bg-warning-container/60 border border-warning/35 flex items-center justify-between gap-2"
                                    >
                                      <span className="font-title text-body-md font-medium text-light-on-surface truncate">
                                        {st.name}
                                        {st.temporaryHalqaName ? (
                                          <span className="text-body-sm text-light-on-surface-variant mr-1.5">
                                            (من حلقة {st.temporaryHalqaName})
                                          </span>
                                        ) : null}
                                      </span>
                                      <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-[12px] shrink-0 animate-pulse">
                                        جاري نقل الطالب
                                      </span>
                                    </motion.div>
                                  ))}
                                </AnimatePresence>
                              </div>
                            )}

                            {waitingQueue.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                <AnimatePresence initial={false}>
                                  {waitingQueue.map((st) => (
                                    <motion.span
                                      key={st.id}
                                      initial={reducedMotion ? false : { opacity: 0, scale: 0.9 }}
                                      animate={{ opacity: 1, scale: 1 }}
                                      exit={reducedMotion ? undefined : { opacity: 0, scale: 0.9 }}
                                      transition={{ duration: 0.24 }}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-info-container/50 border border-light-primary/25 text-body-sm text-light-on-surface"
                                    >
                                      <span>{st.name}</span>
                                      <span className="text-[11px] font-label text-light-primary">
                                        وصل للجنة
                                      </span>
                                    </motion.span>
                                  ))}
                                </AnimatePresence>
                              </div>
                            )}

                            {!activeStu && transferringIn.length === 0 && waitingQueue.length === 0 && (
                              <p className="text-body-sm text-light-on-surface-variant py-1">
                                {testedHere.length > 0
                                  ? `أتم الاختبار في هذه اللجنة: ${testedHere.length} طلاب.`
                                  : 'اللجنة متفرغة بانتظار وصول الطلاب.'}
                              </p>
                            )}
                          </div>
                        </motion.article>
                      );
                    })}
                  </div>
                )}
              </motion.section>
            )}

            {currentSlide?.kind === 'honor' && (
              <motion.div
                key={currentSlide.key}
                initial={reducedMotion ? false : { opacity: 0, x: 48, scale: 0.975 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reducedMotion ? undefined : { opacity: 0, x: -48, scale: 0.975 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className="flex-1 flex flex-col justify-center"
              >
                <HonorRollBoard
                  users={displayUsers}
                  mosques={displayMosques}
                  title="لوحة الشرف — أفضل 5 طلاب"
                  subtitle="المراكز المعتمدة حسب سرعة التسميع مع الشيخ، وسرعة الاختبار مع اللجنة، ونتيجة الاختبار"
                  maxEntries={5}
                  variant="projector"
                />
              </motion.div>
            )}

            {currentSlide?.kind === 'welcome' && (
              <ComplexWelcomeShowcase
                key={`${currentSlide.key}-${welcomePlayKey}`}
                complexName={resolvedComplexName}
                playKey={`${currentSlide.key}-${welcomePlayKey}`}
                settleDurationMs={ROTATE_INTERVAL_MS}
              />
            )}
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom Slide Progress Dots / Tabs */}
        <AnimatePresence>
          {!initialWelcomeOpen && hasDistributionStarted && !isDistributing && slides.length > 1 && (
            <motion.nav
              key="display-bottom-nav"
              initial={reducedMotion ? false : { opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: 18 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              aria-label="شرائح العرض"
              className={
                isWelcomeFullScreen
                  ? 'fixed bottom-4 inset-x-0 z-30 flex flex-wrap items-center justify-center gap-2 px-4 pointer-events-none'
                  : 'flex flex-wrap items-center justify-center gap-2 pt-2'
              }
            >
              {slides.map((sl, idx) => {
                const active = idx === slideIndex;
                return (
                  <button
                    key={sl.key}
                    type="button"
                    onClick={() => setSlideIndex(idx)}
                    className={`pointer-events-auto px-3 py-1.5 rounded-full font-label text-label-sm border transition-all whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-light-primary text-light-on-primary border-light-primary shadow-sm'
                        : 'bg-light-surface-container-lowest/90 text-light-on-surface-variant border-light-outline-variant hover:border-light-primary'
                    }`}
                  >
                    {sl.kind === 'halaqat'
                      ? sl.title
                      : sl.kind === 'committees'
                      ? 'اللجان'
                      : sl.kind === 'honor'
                      ? 'لوحة الشرف'
                      : 'الترحيب'}
                  </button>
                );
              })}
            </motion.nav>
          )}
        </AnimatePresence>
      </main>
      <LiveSyncToast state={syncState} />
    </div>
  );
};
