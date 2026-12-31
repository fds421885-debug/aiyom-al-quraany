import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUrlTabState } from '../hooks/useUrlTabState';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  CommitteeIdleBaselineEntry,
  evaluateComplexStumbles,
} from '../utils/committeeIdleTracker';
import {
  ComplexRecord,
  EduSupTab,
  EvaluationCriterionRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  StudentTransferRecord,
  SupervisorTaskRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { ComplexAttendance } from './ComplexAttendance';
import { ComplexDashboard } from './ComplexDashboard';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { ComplexReports, ReportKind } from './ComplexReports';
import { EduSupAllocation } from './EduSupAllocation';
import { EduSupApprovedResults } from './EduSupApprovedResults';
import { EduSupCommittees } from './EduSupCommittees';
import { EduSupCriteria } from './EduSupCriteria';
import { EduSupLayout } from './EduSupLayout';
import { EduSupLiveOps } from './EduSupLiveOps';
import { EduSupMembersPerf } from './EduSupMembersPerf';
import { EduSupMosques } from './EduSupMosques';
import { EduSupStumbles } from './EduSupStumbles';
import { EduSupTeachers } from './EduSupTeachers';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { ScopedAccountsManager } from './ScopedAccountsManager';

interface EduSupWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const EduSupWorkspace: React.FC<EduSupWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useUrlTabState<EduSupTab>('tab', 'home', ['home', 'committees', 'attendance', 'approved_results', 'honor_roll', 'criteria', 'stumbles', 'members_perf', 'teachers', 'mosques', 'allocation', 'live_ops', 'accounts', 'reports']);
  const [tabSwitching, setTabSwitching] = useState(false);

  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [criteria, setCriteria] = useState<EvaluationCriterionRecord[]>([]);
  const [transfers, setTransfers] = useState<StudentTransferRecord[]>([]);
  const [tasks, setTasks] = useState<SupervisorTaskRecord[]>([]);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { nowMs, setNowMs, phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
    triggerSync,
    completeSync,
  });

  const [createCriterionModalOpen, setCreateCriterionModalOpen] = useState(false);
  const [attendanceSaveTrigger, setAttendanceSaveTrigger] = useState(0);
  const [attendancePendingCount, setAttendancePendingCount] = useState(0);
  const [reportKind, setReportKind] = useState<ReportKind>('student');
  const [reportPdfTrigger, setReportPdfTrigger] = useState(0);
  const [reportExcelTrigger, setReportExcelTrigger] = useState(0);
  const [focusedLiveHalqa, setFocusedLiveHalqa] = useState<string | null>(null);
  const [dismissedStumbleSig, setDismissedStumbleSig] = useState<string | null>(null);
  const lastNotifiedScanRef = useRef<number>(0);
  const commIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());
  const halqaIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());

  const loadWorkspace = useCallback(async () => {
    const resolved = await resolveManagerComplex(currentUser);
    if (resolved.schemaMissing) setSchemaMissing(true);
    if (resolved.error) {
      setLoading(false);
      setToast({ type: 'error', text: resolved.error });
      return;
    }

    const targetComplex = resolved.data;
    if (!targetComplex) {
      setComplex(null);
      setLoading(false);
      return;
    }

    const snap = await fetchComplexWorkspaceSnapshot(targetComplex.id);
    setLoading(false);

    if (snap.schemaMissing) setSchemaMissing(true);
    if (snap.error) {
      setToast({ type: 'error', text: snap.error });
      return;
    }

    if (snap.data) {
      setComplex(snap.data.complex || targetComplex);
      setMosques(snap.data.mosques);
      setHalaqat(snap.data.halaqat);
      setCommittees(snap.data.committees);
      setUsers(snap.data.users);
      setSchedule(snap.data.schedule);
      setCriteria(snap.data.criteria);
      setTransfers(snap.data.transfers);
      setTasks(snap.data.tasks);
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
      setNowMs(Date.now());
    }
  }, [currentUser, setNowMs]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'edu_supervisor',
    setComplex,
    setMosques,
    setHalaqat,
    setCommittees,
    setUsers,
    setSchedule,
    setCriteria,
    setTasks,
    setTransfers,
    refreshKey: `${activeTab}:${activeArchive?.id || ''}`,
    onArchiveChange: loadWorkspace,
    onRefreshAll: loadWorkspace,
    triggerSync,
    completeSync,
  });

  const displayMosques = activeArchive ? activeArchive.mosques : mosques;
  const displayHalaqat = activeArchive ? activeArchive.halaqat : halaqat;
  const displayCommittees = activeArchive ? activeArchive.committees : committees;
  const displayUsers = activeArchive ? activeArchive.users : users;

  const liveCurrentUser = useMemo(
    () => displayUsers.find((u) => u.id === currentUser.id) || currentUser,
    [displayUsers, currentUser]
  );

  const handleNavigateTab = (tab: EduSupTab) => {
    if (tab !== 'live_ops') {
      setFocusedLiveHalqa(null);
    }
    if (tab === activeTab) return;
    setTabSwitching(true);
    setActiveTab(tab);
    window.setTimeout(() => setTabSwitching(false), 160);
  };

  const handleGoToLiveHalqa = (sahabaName: string) => {
    setFocusedLiveHalqa(sahabaName);
    if (activeTab !== 'live_ops') {
      setTabSwitching(true);
      setActiveTab('live_ops');
      window.setTimeout(() => setTabSwitching(false), 160);
    }
  };

  const complexName = complex?.name || liveCurrentUser.assignedComplex || 'مجمعك القرآني';

  const isDistributionConfirmed = Boolean(!activeArchive && schedule?.distributionConfirmed);
  const scheduleEpochKey = `${schedule?.id || 'none'}:${schedule?.startsAt || 'none'}`;

  useEffect(() => {
    commIdleTrackerRef.current.clear();
    halqaIdleTrackerRef.current.clear();
    lastNotifiedScanRef.current = 0;
    setDismissedStumbleSig(null);
  }, [scheduleEpochKey, isDistributionConfirmed]);

  const stumblesEval = useMemo(
    () =>
      evaluateComplexStumbles({
        mosques,
        committees,
        users,
        tasks,
        schedule,
        isLivePhase: !activeArchive && phaseInfo.phase === 'live',
        distributionConfirmed: isDistributionConfirmed,
        nowMs,
        commIdleTracker: commIdleTrackerRef.current,
        halqaIdleTracker: halqaIdleTrackerRef.current,
      }),
    [mosques, committees, users, tasks, schedule, activeArchive, phaseInfo.phase, isDistributionConfirmed, nowMs]
  );

  const paceScanSummary = stumblesEval.scanSummary;
  const stumbleAlerts = stumblesEval.stalledRows;
  const stumbleAlertSig = useMemo(
    () => stumbleAlerts.map((r) => `${r.key}:${r.isIdleOverTwoMinutes ? '1' : '0'}`).join('|'),
    [stumbleAlerts]
  );

  useEffect(() => {
    if (
      activeArchive ||
      phaseInfo.phase !== 'live' ||
      !isDistributionConfirmed ||
      stumblesEval.minRemainingMs === null
    ) {
      return;
    }
    const timerId = window.setTimeout(
      () => setNowMs(Date.now()),
      Math.max(250, stumblesEval.minRemainingMs + 150)
    );
    return () => window.clearTimeout(timerId);
  }, [activeArchive, phaseInfo.phase, isDistributionConfirmed, stumblesEval.minRemainingMs, setNowMs]);

  useEffect(() => {
    if (activeArchive || phaseInfo.phase !== 'live' || !isDistributionConfirmed) {
      lastNotifiedScanRef.current = 0;
      return;
    }
    if (
      paceScanSummary.latestScanIndex > 0 &&
      paceScanSummary.latestScanIndex > lastNotifiedScanRef.current
    ) {
      lastNotifiedScanRef.current = paceScanSummary.latestScanIndex;
      if (paceScanSummary.stumbledHalaqat.length > 0) {
        const names = paceScanSummary.stumbledHalaqat
          .slice(0, 2)
          .map((h) => `حلقة ${h.sahabaName}`)
          .join(' و');
        setToast({
          type: 'warning',
          text: `الفحص الدوري (د${paceScanSummary.lastScanAtMinute}): رُصد تعثر أداء في ${names} — راجع قسم التعثرات أو العمليات المباشرة.`,
        });
      }
    }
  }, [activeArchive, phaseInfo.phase, isDistributionConfirmed, paceScanSummary]);

  const delayedTransfersCount = useMemo(() => {
    if (activeArchive || phaseInfo.phase !== 'live' || !isDistributionConfirmed) return 0;
    return transfers.filter(
      (t) =>
        t.status === 'transferring' &&
        nowMs - new Date(t.requestedAt).getTime() > 3 * 60 * 1000
    ).length;
  }, [transfers, nowMs, activeArchive, phaseInfo.phase, isDistributionConfirmed]);

  const pendingCommitteesCount = useMemo(() => {
    if (activeArchive) return 0;
    const userById = new Map(users.map((u) => [u.id, u]));
    return committees.filter((c) => {
      if (c.supervisorDecision === 'closed' || c.supervisorDecision === 'continue_solo') {
        return false;
      }
      const idSet = new Set<string>(c.memberIds || []);
      if (c.leadTeacherId) idSet.add(c.leadTeacherId);
      for (const u of users) {
        if (u.quranCommitteeId === c.id && u.role !== 'student') {
          idSet.add(u.id);
        }
      }
      const memberCount = Array.from(idSet).filter((id) => userById.has(id)).length;
      return memberCount < 2 || c.supervisorDecision === 'pending';
    }).length;
  }, [activeArchive, committees, users]);

  const statusBadge = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 whitespace-nowrap ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  let pageTitle = `${complexName} — لوحة المشرف التعليمي`;
  let pageSubtitle: string | undefined = 'متابعة الحضور المباشر واللجان والنتائج والعملية التعليمية';
  let headerAction: React.ReactNode = undefined;

  if (activeTab === 'committees') {
    pageTitle = 'اللجان — المتابعة الحية ونقل الطلاب';
    pageSubtitle = 'عدد الطلاب في الانتظار، الأسئلة المطروحة الآن، ونقل الطلاب بين اللجان';
    headerAction = undefined;
  } else if (activeTab === 'attendance') {
    pageTitle = 'التحضير — الطلاب والمعلمون والمنسقون التعليميون';
    pageSubtitle = 'تحضير الطلاب والمعلمين والمنسقين التعليميين في المجمع واستبعاد غير المشاركين';
    headerAction = activeArchive ? undefined : (
      <button
        type="button"
        onClick={() => setAttendanceSaveTrigger((n) => n + 1)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">save</span>
        <span>
          حفظ التحضير{attendancePendingCount > 0 ? ` (${attendancePendingCount})` : ''}
        </span>
      </button>
    );
  } else if (activeTab === 'accounts') {
    pageTitle = 'الحسابات — إدارة كادر وطلاب المجمع';
    pageSubtitle = 'إضافة وتعديل وحذف الطلاب والمعلمين والإداريين والمنسقين التعليميين';
    headerAction = undefined;
  } else if (activeTab === 'approved_results') {
    pageTitle = 'النتائج المعتمدة — التدقيق والاعتماد';
    pageSubtitle = 'التصفية حسب المسجد أو الحلقة أو الشيخ، ومعاينة تقييمات المحكّمين وتعديل الدرجة';
    headerAction = undefined;
  } else if (activeTab === 'honor_roll') {
    pageTitle = 'لوحة الشرف والسحب العشوائي';
    pageSubtitle = 'ترتيب الطلاب الأوائل وإجراء السحب العشوائي من غير العشرة الأوائل';
    headerAction = undefined;
  } else if (activeTab === 'criteria') {
    pageTitle = 'معايير التقييم — إدارة بنود التحكيم';
    pageSubtitle = 'إضافة وتعديل معايير التقييم بالأرقام أو النجوم للجان اليوم القرآني';
    headerAction = activeArchive ? undefined : (
      <button
        type="button"
        onClick={() => setCreateCriterionModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        <span>إدراج معيار</span>
      </button>
    );
  } else if (activeTab === 'stumbles') {
    pageTitle = 'المشاكل والتعثرات — متابعة الأقل إنجازاً';
    pageSubtitle = 'ترتيب الحلقات واللجان من الأقل إنجازاً للأعلى وتوجيه الإداريين للدعم الفوري';
    headerAction = undefined;
  } else if (activeTab === 'members_perf') {
    pageTitle = 'أداء الأعضاء — تحليل المحكّمين حسب المساجد';
    pageSubtitle = 'متوسط تقييم كل عضو في اللجنة موزعاً على المساجد وتقييم طلاب مسجده';
    headerAction = undefined;
  } else if (activeTab === 'teachers') {
    pageTitle = 'المعلمون — متابعة الحلقات والطلاب';
    pageSubtitle = 'أداء كل معلم داخل اليوم القرآني وخارجه وترتيب الطلاب من الأقوى للأضعف';
    headerAction = undefined;
  } else if (activeTab === 'mosques') {
    pageTitle = 'المساجد — الدرجات والتفاصيل الشاملة';
    pageSubtitle = 'نظرة موحدة على كل مسجد وحلقاته ومعلميه ونتائج طلابه';
    headerAction = undefined;
  } else if (activeTab === 'allocation') {
    pageTitle = 'التوزيع — توزيع اليوم القرآني العادل';
    pageSubtitle = 'جاهزية المساجد وحضور الكادر وإجراء التوزيع ونقل الطلاب لحظياً بين الحلقات';
    headerAction = undefined;
  } else if (activeTab === 'live_ops') {
    pageTitle = 'العمليات المباشرة — المتابعة الميدانية والنقل';
    pageSubtitle = 'متابعة اللجان والحلقات ونقل الطلاب لحظياً وتنبيهات التأخر';
  } else if (activeTab === 'reports') {
    pageTitle = 'التقارير — الاستخراج والطباعة الشاملة';
    pageSubtitle = 'تقارير الطالب والحلقة والمسجد واليوم القرآني الشامل بصيغة PDF أو Excel';
    headerAction = (
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {reportKind !== 'student' && (
          <button
            type="button"
            onClick={() => setReportExcelTrigger((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]">table_view</span>
            <span>استخراج Excel</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setReportPdfTrigger((n) => n + 1)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
        >
          <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
          <span>استخراج PDF</span>
        </button>
      </div>
    );
  }

  const showTopStumbleBanner =
    stumbleAlerts.length > 0 &&
    activeTab !== 'stumbles' &&
    dismissedStumbleSig !== stumbleAlertSig;

  const topStumbleBanner = showTopStumbleBanner ? (
    <div
      role="alert"
      className="rounded-md bg-light-error-container border border-light-error/35 text-light-on-error-container px-4 py-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
        <div className="relative w-10 h-10 rounded-md bg-light-error text-light-on-error flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[22px] animate-pulse">
            notifications_active
          </span>
          <span className="absolute -top-1.5 -left-1.5 min-w-[20px] h-5 px-1 rounded-full bg-light-on-surface text-white font-mono text-[11px] font-bold flex items-center justify-center tabular-nums">
            {stumbleAlerts.length}
          </span>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="font-headline text-title-sm text-light-on-error-container">
              إشعارات قسم التعثرات ({stumbleAlerts.length})
            </strong>
          </div>
          <span className="text-body-sm opacity-95 block truncate mt-0.5">
            {stumbleAlerts
              .slice(0, 3)
              .map((r) => r.name)
              .join(' • ')}
            {stumbleAlerts.length > 3 ? ` (+${stumbleAlerts.length - 3} أخرى)` : ''}
          </span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => handleNavigateTab('stumbles')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-95"
        >
          <span className="material-symbols-outlined text-[18px]">trending_down</span>
          <span>فتح قسم التعثرات</span>
        </button>
        <button
          type="button"
          onClick={() => setDismissedStumbleSig(stumbleAlertSig)}
          aria-label="إخفاء الإشعار"
          className="p-2 rounded-sm hover:bg-black/10"
        >
          <span className="material-symbols-outlined text-[18px]">close</span>
        </button>
      </div>
    </div>
  ) : undefined;

  return (
    <EduSupLayout
      currentUser={liveCurrentUser}
      complexName={complex?.name}
      activeTab={activeTab}
      pendingCommitteesCount={pendingCommitteesCount}
      delayedTransfersCount={delayedTransfersCount}
      stumblesCount={stumbleAlerts.length}
      topBanner={topStumbleBanner}
      title={pageTitle}
      subtitle={pageSubtitle}
      statusBadge={statusBadge}
      headerAction={headerAction}
      toast={toast}
      schemaMissing={schemaMissing}
      onDismissToast={() => setToast(null)}
      onShowToast={setToast}
      onNavigateTab={handleNavigateTab}
      onLogout={onLogout}
    >
      {loading || tabSwitching ? (
        <SectionSkeleton cardsCount={3} rowsCount={4} />
      ) : !complex ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[36px] text-light-primary">domain</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            حسابك غير مرتبط بمجمع قرآني بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            يرجى التواصل مع مدير النظام أو مدير المجمع لربط حسابك ({currentUser.nationalId}) بالمجمع المطلوب.
          </p>
        </section>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeArchive?.id || 'live'}-${activeTab}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex flex-col gap-4"
          >
            <RestoredArchiveBanner archive={activeArchive} />

            {activeTab === 'home' && (
              <ComplexDashboard
                complexId={complex.id}
                mosques={displayMosques}
                committees={displayCommittees}
                users={displayUsers}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'committees' && (
              <EduSupCommittees
                complexId={complex.id}
                currentUserId={currentUser.id}
                mosques={displayMosques}
                committees={displayCommittees}
                users={displayUsers}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'attendance' && (
              <ComplexAttendance
                mosques={displayMosques}
                halaqat={displayHalaqat}
                users={displayUsers}
                saveTrigger={attendanceSaveTrigger}
                restrictSupervisorsToCoordinatorsOnly={true}
                allowUnnominateStudents={!activeArchive}
                complexId={complex.id}
                markerRole="edu_supervisor"
                markerUserId={liveCurrentUser.id}
                recordedByName={liveCurrentUser.name}
                onPendingCountChange={setAttendancePendingCount}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'approved_results' && (
              <EduSupApprovedResults
                mosques={displayMosques}
                halaqat={displayHalaqat}
                committees={displayCommittees}
                users={displayUsers}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'honor_roll' && (
              <HonorRollBoard
                users={displayUsers}
                mosques={displayMosques}
                title="لوحة الشرف"
                subtitle="الترتيب التلقائي حسب سرعة التسميع والاختبار والدرجة — مع إمكانية السحب العشوائي من خارج العشرة الأوائل"
                variant="full"
                showEmptyState
                enableDraw
              />
            )}

            {activeTab === 'criteria' && (
              <EduSupCriteria
                complexId={complex.id}
                criteria={criteria}
                passingPercentage={schedule?.passingPercentage}
                createModalOpen={createCriterionModalOpen}
                onCloseCreateModal={() => setCreateCriterionModalOpen(false)}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'stumbles' && (
              <EduSupStumbles
                complexId={complex.id}
                currentUserId={currentUser.id}
                mosques={displayMosques}
                committees={displayCommittees}
                users={displayUsers}
                tasks={activeArchive ? [] : tasks}
                schedule={activeArchive ? null : schedule}
                phaseInfo={phaseInfo}
                nowMs={nowMs}
                onGoToHalqa={handleGoToLiveHalqa}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'members_perf' && (
              <EduSupMembersPerf
                mosques={displayMosques}
                halaqat={displayHalaqat}
                committees={displayCommittees}
                users={displayUsers}
              />
            )}

            {activeTab === 'teachers' && (
              <EduSupTeachers
                mosques={displayMosques}
                halaqat={displayHalaqat}
                committees={displayCommittees}
                users={displayUsers}
              />
            )}

            {activeTab === 'mosques' && (
              <EduSupMosques mosques={displayMosques} halaqat={displayHalaqat} users={displayUsers} />
            )}

            {activeTab === 'allocation' && (
              <EduSupAllocation
                complexId={complex.id}
                currentUserId={liveCurrentUser.id}
                mosques={displayMosques}
                committees={displayCommittees}
                users={displayUsers}
                schedule={activeArchive ? null : schedule}
                transfers={activeArchive ? [] : transfers}
                phaseInfo={phaseInfo}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'live_ops' && (
              <EduSupLiveOps
                complexId={complex.id}
                currentUserId={currentUser.id}
                mosques={displayMosques}
                halaqat={displayHalaqat}
                committees={displayCommittees}
                users={displayUsers}
                transfers={activeArchive ? [] : transfers}
                schedule={activeArchive ? null : schedule}
                isArchiveMode={Boolean(activeArchive)}
                focusedSahabaName={focusedLiveHalqa}
                onClearFocusHalqa={() => setFocusedLiveHalqa(null)}
                phaseInfo={phaseInfo}
                nowMs={nowMs}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'accounts' && (
              <ScopedAccountsManager
                complexId={complex.id}
                complexName={complex.name}
                mosques={displayMosques}
                halaqat={displayHalaqat}
                users={displayUsers}
                currentUserId={currentUser.id}
                allowedRoles={['student', 'teacher', 'admin_staff', 'edu_coordinator', 'display']}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'reports' && (
              <ComplexReports
                complexName={
                  activeArchive ? `${complex.name} — ${activeArchive.title}` : complex.name
                }
                mosques={displayMosques}
                halaqat={displayHalaqat}
                committees={displayCommittees}
                users={displayUsers}
                showEvaluatorNames={true}
                pdfTrigger={reportPdfTrigger}
                excelTrigger={reportExcelTrigger}
                onReportKindChange={setReportKind}
                onShowToast={setToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
      <LiveSyncToast state={syncState} />
    </EduSupLayout>
  );
};
