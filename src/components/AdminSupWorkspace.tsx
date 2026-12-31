import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUrlTabState } from '../hooks/useUrlTabState';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  STUDENT_TRANSFER_TIMEOUT_MS,
  failTimedOutTransferTask,
  fetchComplexWorkspaceSnapshot,
  finalizeEndedQuranDayTasks,
  isStudentTransferTask,
  resolveManagerComplex,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  AdminSupTab,
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayScheduleRecord,
  StudentTransferRecord,
  SupervisorTaskRecord,
  TaskFailureRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AdminSupAdmins } from './AdminSupAdmins';
import { AdminSupIncidents, computeUnifiedIncidents } from './AdminSupIncidents';
import { AdminSupLayout } from './AdminSupLayout';
import { AdminSupTasks } from './AdminSupTasks';
import { ComplexAttendance } from './ComplexAttendance';
import { ComplexDashboard } from './ComplexDashboard';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { ComplexReports, ReportKind } from './ComplexReports';
import { ComplexTransport } from './ComplexTransport';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { ScopedAccountsManager } from './ScopedAccountsManager';

interface AdminSupWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const AdminSupWorkspace: React.FC<AdminSupWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useUrlTabState<AdminSupTab>('tab', 'home', ['home', 'admins', 'fleets', 'attendance', 'incidents', 'tasks', 'honor_roll', 'accounts', 'reports']);
  const [tabSwitching, setTabSwitching] = useState(false);

  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [tasks, setTasks] = useState<SupervisorTaskRecord[]>([]);
  const [taskFailures, setTaskFailures] = useState<TaskFailureRecord[]>([]);
  const [incidents, setIncidents] = useState<AdminIncidentRecord[]>([]);
  const [transfers, setTransfers] = useState<StudentTransferRecord[]>([]);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [attendanceSaveTrigger, setAttendanceSaveTrigger] = useState(0);
  const [attendancePendingCount, setAttendancePendingCount] = useState(0);
  const [createIncidentModalOpen, setCreateIncidentModalOpen] = useState(false);
  const [reportKind, setReportKind] = useState<ReportKind>('student');
  const [reportPdfTrigger, setReportPdfTrigger] = useState(0);
  const [reportExcelTrigger, setReportExcelTrigger] = useState(0);

  const endedCleanupKeyRef = useRef<string | null>(null);
  const endedCleanupInFlightRef = useRef(false);
  const transferTimeoutTriggeredRef = useRef<Set<string>>(new Set());
  const autoEndContextRef = useRef<{
    complexId?: string;
    activeArchiveId?: string | null;
    refresh?: () => Promise<void>;
  }>({});

  const hasActiveDoingTask = useMemo(
    () =>
      !activeArchive &&
      tasks.some(
        (t) =>
          t.status === 'doing' &&
          Boolean(t.claimedAt) &&
          (isStudentTransferTask(t) || Boolean(t.durationMinutes))
      ),
    [activeArchive, tasks]
  );

  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const { nowMs, setNowMs, phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
    forceFastTick: hasActiveDoingTask,
    triggerSync,
    completeSync,
    onAutoTransition: (nextPhase) => {
      if (nextPhase === 'ended') {
        const ctx = autoEndContextRef.current;
        if (ctx.complexId && !ctx.activeArchiveId) {
          void finalizeEndedQuranDayTasks(ctx.complexId).then(() => {
            void ctx.refresh?.();
          });
        }
      }
    },
  });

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
      setBuses(snap.data.buses);
      setTasks(snap.data.tasks);
      setTaskFailures(snap.data.taskFailures || []);
      setIncidents(snap.data.incidents);
      setTransfers(snap.data.transfers || []);
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
      setNowMs(Date.now());
    }
  }, [currentUser, setNowMs]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  const activeTransferWatchKey = useMemo(
    () =>
      tasks
        .filter((t) => t.status === 'doing' && Boolean(t.claimedAt) && isStudentTransferTask(t))
        .map((t) => `${t.id}:${t.claimedAt}`)
        .join('|'),
    [tasks]
  );

  useEffect(() => {
    if (activeTransferWatchKey) {
      setNowMs(Date.now());
    }
  }, [activeTransferWatchKey, setNowMs]);

  // Supervisor-side safety sweep: enforce 4-minute student transfer limit even if admin closed their browser
  useEffect(() => {
    if (activeArchive || !complex?.id) return;

    let minRemainingMs: number | null = null;
    for (const t of tasks) {
      if (t.status !== 'doing' || !t.claimedAt || !t.assignedToId || !isStudentTransferTask(t)) {
        continue;
      }
      const claimedMs = new Date(t.claimedAt).getTime();
      if (!Number.isFinite(claimedMs)) continue;

      const elapsedMs = nowMs - claimedMs;
      if (elapsedMs < STUDENT_TRANSFER_TIMEOUT_MS) {
        const rem = STUDENT_TRANSFER_TIMEOUT_MS - elapsedMs;
        if (minRemainingMs === null || rem < minRemainingMs) {
          minRemainingMs = rem;
        }
        continue;
      }

      const key = `${t.id}::${t.assignedToId}::${t.claimedAt}`;
      if (transferTimeoutTriggeredRef.current.has(key)) continue;
      transferTimeoutTriggeredRef.current.add(key);

      void failTimedOutTransferTask({
        taskId: t.id,
        complexId: t.complexId,
        adminId: t.assignedToId,
        claimedAt: t.claimedAt,
      }).then((res) => {
        if (!res.alreadyHandled) {
          void loadWorkspace();
        }
      });
    }

    if (minRemainingMs !== null) {
      const timerId = window.setTimeout(
        () => setNowMs(Date.now()),
        Math.max(200, minRemainingMs + 60)
      );
      return () => window.clearTimeout(timerId);
    }
  }, [activeArchive, complex?.id, tasks, nowMs, loadWorkspace, setNowMs]);

  autoEndContextRef.current = {
    complexId: complex?.id,
    activeArchiveId: activeArchive?.id || null,
    refresh: loadWorkspace,
  };

  useEffect(() => {
    if (phaseInfo.phase === 'live') {
      endedCleanupKeyRef.current = null;
      return;
    }
    if (activeArchive || !complex?.id) return;
    const hasActiveTasks = tasks.some((t) => t.status === 'pending' || t.status === 'doing');
    const scheduleKey = `${phaseInfo.phase}:${schedule?.endsAt || 'outside'}`;
    if (!hasActiveTasks && endedCleanupKeyRef.current === scheduleKey) return;
    if (endedCleanupInFlightRef.current) return;

    endedCleanupInFlightRef.current = true;
    void finalizeEndedQuranDayTasks(complex.id)
      .then((res) => {
        endedCleanupKeyRef.current = scheduleKey;
        if (res.data && res.data.deletedPendingCount > 0) {
          setTasks((prev) => prev.filter((t) => t.status === 'done'));
          void loadWorkspace();
        }
      })
      .finally(() => {
        endedCleanupInFlightRef.current = false;
      });
  }, [phaseInfo.phase, activeArchive, complex?.id, schedule?.endsAt, tasks, loadWorkspace]);

  // Full A-to-Z Realtime subscription across all 10 complex tables + fast Broadcast (~30ms)
  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'admin_supervisor',
    setComplex,
    setMosques,
    setHalaqat,
    setCommittees,
    setUsers,
    setSchedule,
    setBuses,
    setTasks,
    setTaskFailures,
    setIncidents,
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

  const handleNavigateTab = (tab: AdminSupTab) => {
    if (tab === activeTab) return;
    setCreateIncidentModalOpen(false);
    setTabSwitching(true);
    setActiveTab(tab);
    window.setTimeout(() => setTabSwitching(false), 180);
  };

  const activeTransfersCount = useMemo(
    () => transfers.filter((tr) => tr.status === 'transferring').length,
    [transfers]
  );
  const complexName = complex?.name || liveCurrentUser.assignedComplex || 'مجمعك القرآني';

  const openIncidentsCount = useMemo(() => {
    if (activeArchive) return 0;
    const list = computeUnifiedIncidents({
      buses,
      mosques,
      users,
      tasks,
      taskFailures,
      schedule,
      incidents,
      nowMs,
    });
    return list.filter((i) => !i.solved).length;
  }, [activeArchive, buses, mosques, users, tasks, taskFailures, schedule, incidents, nowMs]);

  const statusBadge = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 whitespace-nowrap ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  let pageTitle = `${complexName} — لوحة المشرف الإداري`;
  let pageSubtitle: string | undefined = 'متابعة الحضور المباشر والإداريين والنقل والتعثرات';
  let headerAction: React.ReactNode = undefined;

  if (activeTab === 'admins') {
    pageTitle = 'الإداريون — المتابعة اللحظية والمهام';
    pageSubtitle = 'المهمة الحالية والمهام المنجزة ونسبة المشاركة لكل إداري بتحديث لحظي مباشر';
  } else if (activeTab === 'accounts') {
    pageTitle = 'الحسابات — إدارة كادر وطلاب المجمع';
    pageSubtitle = 'إضافة وتعديل وحذف الطلاب والمعلمين والإداريين والمنسقين التعليميين';
    headerAction = undefined;
  } else if (activeTab === 'fleets') {
    pageTitle = 'الباصات والنقل — المسار والمعلومات الحية';
    pageSubtitle = 'إدارة الباصات والركاب وعرض مسار الرحلات وزمن الوصول المتوقع';
  } else if (activeTab === 'attendance') {
    pageTitle = 'التحضير — الطلاب والمعلمون والإداريون';
    pageSubtitle = 'تحضير الطلاب والمعلمين والإداريين في المجمع';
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
  } else if (activeTab === 'incidents') {
    pageTitle = 'التعثرات — التنبيهات التلقائية والتعثرات الميدانية';
    pageSubtitle = 'رصد تأخر نقل الطلاب لأكثر من 3 دقائق، وتأخر الباصات، والمهام المتجاوزة للمهلة';
    headerAction = activeArchive ? undefined : (
      <button
        type="button"
        onClick={() => setCreateIncidentModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add_alert</span>
        <span>تسجيل تعثر</span>
      </button>
    );
  } else if (activeTab === 'tasks') {
    pageTitle = 'تعيين المهام — التوزيع والمتابعة الحية';
    pageSubtitle = 'إسناد المهام للإداريين واستلامها وإتمامها ومتابعة المتفرغين';
  } else if (activeTab === 'honor_roll') {
    pageTitle = 'لوحة الشرف والسحب العشوائي';
    pageSubtitle = 'ترتيب الطلاب الأوائل وإجراء السحب العشوائي من غير العشرة الأوائل';
  } else if (activeTab === 'reports') {
    pageTitle = 'التقارير — الاستخراج والطباعة الشاملة';
    pageSubtitle = 'تقارير الطالب والحلقة والمسجد واليوم القرآني الشامل بصيغة PDF أو Excel';
    headerAction = (
      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {reportKind !== 'student' && (
          <button
            type="button"
            onClick={() => setReportExcelTrigger((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            <span className="material-symbols-outlined text-[18px]">table_view</span>
            <span>استخراج Excel</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setReportPdfTrigger((n) => n + 1)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
        >
          <span className="material-symbols-outlined text-[18px]">picture_as_pdf</span>
          <span>استخراج PDF</span>
        </button>
      </div>
    );
  }

  return (
    <>
    <AdminSupLayout
      currentUser={liveCurrentUser}
      complexName={complex?.name}
      activeTab={activeTab}
      openIncidentsCount={openIncidentsCount}
      title={pageTitle}
      subtitle={
        activeTab === 'home' && activeTransfersCount > 0
          ? `متابعة الحضور المباشر والإداريين والنقل والتعثرات (${activeTransfersCount} نقل طالب جارٍ)`
          : pageSubtitle
      }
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
            يرجى التواصل مع مدير النظام أو مدير المجمع لربط حسابك ({liveCurrentUser.nationalId}) بالمجمع المطلوب.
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

            {activeTab === 'admins' && (
              <AdminSupAdmins
                mosques={displayMosques}
                users={displayUsers}
                tasks={activeArchive ? [] : tasks}
                taskFailures={activeArchive ? [] : taskFailures}
                phaseInfo={phaseInfo}
                nowMs={nowMs}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'fleets' && (
              <ComplexTransport
                complexId={complex.id}
                complexName={complex.name}
                mosques={displayMosques}
                buses={activeArchive ? [] : buses}
                users={displayUsers}
                schedule={activeArchive ? null : schedule}
                allowCreate={false}
                addModalOpen={false}
                onOpenAddModal={() => {}}
                onCloseAddModal={() => {}}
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
                restrictSupervisorsToAdminsOnly={true}
                allowUnnominateStudents={!activeArchive}
                complexId={complex.id}
                markerRole="admin_supervisor"
                markerUserId={liveCurrentUser.id}
                recordedByName={liveCurrentUser.name}
                onPendingCountChange={setAttendancePendingCount}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'incidents' && (
              <AdminSupIncidents
                complexId={complex.id}
                mosques={displayMosques}
                buses={activeArchive ? [] : buses}
                users={displayUsers}
                tasks={activeArchive ? [] : tasks}
                taskFailures={activeArchive ? [] : taskFailures}
                schedule={activeArchive ? null : schedule}
                incidents={activeArchive ? [] : incidents}
                isQuranDayLive={!activeArchive && phaseInfo.phase === 'live'}
                nowMs={nowMs}
                createModalOpen={createIncidentModalOpen}
                onOpenCreateModal={() => setCreateIncidentModalOpen(true)}
                onCloseCreateModal={() => setCreateIncidentModalOpen(false)}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'tasks' && (
              <AdminSupTasks
                complexId={complex.id}
                currentUserId={liveCurrentUser.id}
                mosques={displayMosques}
                users={displayUsers}
                tasks={activeArchive ? [] : tasks}
                taskFailures={activeArchive ? [] : taskFailures}
                dayEnded={!activeArchive && phaseInfo.phase !== 'live'}
                nowMs={nowMs}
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

            {activeTab === 'accounts' && (
              <ScopedAccountsManager
                complexId={complex.id}
                complexName={complex.name}
                mosques={displayMosques}
                halaqat={displayHalaqat}
                users={displayUsers}
                currentUserId={liveCurrentUser.id}
                allowedRoles={['student', 'teacher', 'admin_staff', 'edu_coordinator', 'display']}
                nowMs={nowMs}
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
                pdfTrigger={reportPdfTrigger}
                excelTrigger={reportExcelTrigger}
                onReportKindChange={setReportKind}
                onShowToast={setToast}
              />
            )}
          </motion.div>
        </AnimatePresence>
      )}
    </AdminSupLayout>
    <LiveSyncToast state={syncState} />
    </>
  );
};
