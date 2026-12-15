import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  HalqaRecord,
  MosqueRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  UserProfile,
} from '../types';
import { BrandLogo, LivingBackground } from './BrandLogo';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { LiveAnimatedNumber, LiveUpdatePulse } from './LiveAnimatedNumber';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { HonorRollBoard } from './HonorRollBoard';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';

interface StudentWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const StudentWorkspace: React.FC<StudentWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [complexId, setComplexId] = useState<string>('');
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
    triggerSync,
    completeSync,
  });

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
      setHalaqat(snap.data.halaqat);
      setUsers(snap.data.users);
      setSchedule(snap.data.schedule);
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
    }
  }, [currentUser]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useComplexRealtimeSync({
    complexId: complexId || undefined,
    currentUserId: currentUser.id,
    mode: 'student',
    setMosques,
    setHalaqat,
    setUsers,
    setSchedule,
    onArchiveChange: loadData,
    onRefreshAll: loadData,
    triggerSync,
    completeSync,
  });

  const displayMosques = activeArchive ? activeArchive.mosques : mosques;
  const displayHalaqat = activeArchive ? activeArchive.halaqat : halaqat;
  const displayUsers = activeArchive ? activeArchive.users : users;

  const liveStudent = useMemo(
    () =>
      displayUsers.find(
        (u) =>
          u.id === currentUser.id ||
          (currentUser.nationalId && u.nationalId === currentUser.nationalId)
      ) || currentUser,
    [displayUsers, currentUser]
  );

  const studentMosque = useMemo(
    () => displayMosques.find((m) => m.id === liveStudent.mosqueId) || null,
    [displayMosques, liveStudent.mosqueId]
  );

  const studentHalqa = useMemo(
    () => displayHalaqat.find((h) => h.id === liveStudent.halqaId) || null,
    [displayHalaqat, liveStudent.halqaId]
  );

  const isNominated =
    liveStudent.planApprovalStatus === 'approved' &&
    liveStudent.tripApproved !== false &&
    !liveStudent.returnedAt;
  const isPending =
    liveStudent.planApprovalStatus === 'pending' && !liveStudent.returnedAt;

  const passingPct = schedule?.passingPercentage ?? 50;
  const effectiveScore =
    typeof liveStudent.examScore === 'number'
      ? liveStudent.examScore
      : typeof liveStudent.outsideExamScore === 'number'
      ? liveStudent.outsideExamScore
      : null;

  const passed = effectiveScore !== null ? effectiveScore >= passingPct : null;

  const headerSubtitle = [
    studentMosque?.name,
    studentHalqa?.name || liveStudent.halqaName,
  ]
    .filter(Boolean)
    .join(' — ');

  return (
    <div className="min-h-dvh relative overflow-x-clip flex flex-col bg-light-surface">
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <LivingBackground variant="platform" />
      </div>

      {/* Simple Top Header matching attached Student design */}
      <header className="min-h-16 py-2 bg-light-surface-container-lowest/95 backdrop-blur-sm border-b border-light-outline-variant px-3 sm:px-6 flex flex-wrap items-center justify-between gap-2 sm:gap-3 sticky top-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandLogo size={34} />
          <div className="min-w-0">
            <h1 className="font-headline text-title-md text-light-on-surface leading-tight truncate">
              بوابة الطالب — {liveStudent.name}
            </h1>
            {headerSubtitle && (
              <span className="font-body text-body-sm text-light-primary block leading-tight truncate">
                {headerSubtitle}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          <span className={`px-3 py-1 rounded-full font-label text-label-md whitespace-nowrap ${phaseInfo.badgeClass}`}>
            {phaseInfo.badgeText}
          </span>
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

      <main className="flex-1 p-3 sm:p-5 lg:p-7 max-w-4xl w-full min-w-0 mx-auto flex flex-col gap-5 relative z-10">
        {loading ? (
          <SectionSkeleton cardsCount={3} rowsCount={3} />
        ) : (
          <>
            <RestoredArchiveBanner archive={activeArchive} />

            {/* Nomination Status Card */}
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4"
            >
              <div className="flex flex-col gap-1 min-w-0">
                <span className="text-body-sm text-light-on-surface-variant">
                  حالة الترشيح لليوم القرآني
                </span>
                <h2
                  className={`font-headline text-headline-sm ${
                    isNominated
                      ? 'text-success'
                      : isPending
                      ? 'text-warning'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  {isNominated
                    ? 'أنت مرشح للمشاركة في اليوم القرآني'
                    : isPending
                    ? 'ترشيحك بانتظار موافقة المنسق التعليمي'
                    : 'لست مرشحاً في هذا اليوم القرآني'}
                </h2>
                <p className="text-body-md text-light-on-surface-variant">
                  {isNominated
                    ? `المقرر المعتمد: ${liveStudent.track || 'سيُحدد مع المعلم'}`
                    : isPending
                    ? `المقرر المرفوع: ${liveStudent.track || '—'}`
                    : 'يمكنك متابعة إحصائياتك ونتائجك السابقة أدناه.'}
                </p>
                {isNominated && liveStudent.temporaryHalqaName && (
                  <span className="inline-flex items-center gap-1.5 text-body-sm text-light-primary font-label mt-1">
                    <span className="material-symbols-outlined text-[16px]">groups</span>
                    <span>حلقتك في اليوم القرآني: حلقة {liveStudent.temporaryHalqaName}</span>
                  </span>
                )}
              </div>

              <LiveUpdatePulse
                as="span"
                watch={`${isNominated}-${isPending}-${liveStudent.track || ''}-${liveStudent.temporaryHalqaName || ''}`}
                className="inline-block rounded-full shrink-0"
              >
                <span
                  className={`inline-block px-3.5 py-2 rounded-full font-label text-label-md ${
                    isNominated
                      ? 'bg-success-container text-on-success-container'
                      : isPending
                      ? 'bg-warning-container text-on-warning-container'
                      : 'bg-light-surface-container-high text-light-on-surface-variant'
                  }`}
                >
                  {isNominated ? 'مرشح' : isPending ? 'قيد المراجعة' : 'غير مرشح'}
                </span>
              </LiveUpdatePulse>
            </motion.section>

            {/* Exam Statistics KPI Cards */}
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, delay: 0.04 }}
              className="grid grid-cols-1 sm:grid-cols-3 gap-4"
            >
              <LiveUpdatePulse
                watch={effectiveScore}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5"
              >
                <span className="text-body-sm text-light-on-surface-variant">
                  الدرجة النهائية
                </span>
                <strong
                  className={`block font-display text-display-lg mt-1 tabular-nums ${
                    passed === true
                      ? 'text-success'
                      : passed === false
                      ? 'text-light-error'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  {effectiveScore !== null ? (
                    <LiveAnimatedNumber value={effectiveScore} suffix="%" />
                  ) : (
                    '—'
                  )}
                </strong>
                {effectiveScore !== null &&
                  liveStudent.examScore == null &&
                  liveStudent.outsideExamScore != null && (
                    <span className="text-[11px] text-light-on-surface-variant">
                      تقييم سابق
                    </span>
                  )}
              </LiveUpdatePulse>

              <LiveUpdatePulse
                watch={`${passed}-${passingPct}`}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5"
              >
                <span className="text-body-sm text-light-on-surface-variant">النتيجة</span>
                <strong
                  className={`block font-headline text-headline-sm mt-2 ${
                    passed === true
                      ? 'text-light-primary'
                      : passed === false
                      ? 'text-light-error'
                      : 'text-light-on-surface-variant'
                  }`}
                >
                  {passed === true
                    ? 'اجتاز بنجاح'
                    : passed === false
                    ? 'لم يجتز'
                    : 'لم يختبر بعد'}
                </strong>
                {effectiveScore !== null && (
                  <span className="text-[11px] text-light-on-surface-variant">
                    درجة النجاح المعتمدة: <LiveAnimatedNumber value={passingPct} suffix="%" />
                  </span>
                )}
              </LiveUpdatePulse>

              <LiveUpdatePulse
                watch={`${liveStudent.attendanceStatus}-${liveStudent.recitationStatus}`}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5"
              >
                <span className="text-body-sm text-light-on-surface-variant">
                  حالة الحضور
                </span>
                <strong className="block font-headline text-headline-sm text-light-on-surface mt-2">
                  {liveStudent.attendanceStatus}
                </strong>
                <span className="text-[11px] text-light-on-surface-variant">
                  التسميع: {liveStudent.recitationStatus}
                </span>
              </LiveUpdatePulse>
            </motion.section>

            {/* Failed Parts Reminder if any */}
            {liveStudent.failedParts && liveStudent.failedParts.length > 0 && (
              <section className="px-4 py-3.5 rounded-md bg-warning-container/60 border border-warning/30 text-on-warning-container text-body-md flex items-center gap-2">
                <span className="material-symbols-outlined text-[20px] shrink-0">info</span>
                <span>
                  <strong>الأجزاء المطلوب إعادتها:</strong> {liveStudent.failedParts.join('، ')}
                </span>
              </section>
            )}

            {/* Full Evaluation & Questions Details */}
            <motion.section
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, delay: 0.08 }}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3"
            >
              <h3 className="font-headline text-title-md text-light-on-surface">
                تفاصيل التقييم والأسئلة في الاختبار
              </h3>
              <StudentEvaluationDetails student={liveStudent} />
            </motion.section>

            {/* Full Honor Roll from First Place to Last */}
            <HonorRollBoard
              users={displayUsers}
              mosques={displayMosques}
              highlightStudentIds={[liveStudent.id]}
              title="لوحة الشرف — جميع المراكز"
              subtitle="الترتيب التلقائي من المركز الأول للأخير حسب سرعة التسميع والاختبار والنتيجة (المختبرون فقط)"
              variant="full"
              showEmptyState
            />
          </>
        )}
      </main>
      <LiveSyncToast state={syncState} />
    </div>
  );
};
