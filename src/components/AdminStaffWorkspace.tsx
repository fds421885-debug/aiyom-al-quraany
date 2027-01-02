import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  STUDENT_TRANSFER_TIMEOUT_MS,
  STUDENT_TRANSFER_TIMEOUT_REASON,
  claimSupervisorTaskAtomically,
  createLiveOperationalTask,
  failTimedOutTransferTask,
  fetchComplexWorkspaceSnapshot,
  finalizeEndedQuranDayTasks,
  getAdminPriorTaskFailure,
  isStudentTransferTask,
  resolveManagerComplex,
  updateSupervisorTask,
} from '../services/platformService';
import {
  CommitteeIdleBaselineEntry,
  evaluateCommitteeIdleState,
  evaluateHalqaIdleState,
  getLatestHalqaActivityIso,
} from '../utils/committeeIdleTracker';
import {
  getStoredActiveMosqueId,
  peopleInRole,
  resolveUserMosques,
  setStoredActiveMosqueId,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';
import {
  AdminIncidentRecord,
  AdminStaffTab,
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
import { ActiveMosqueSwitcher } from './ActiveMosqueSwitcher';
import { ToastMessage } from './AdminLayout';
import { useMergedMotherStructure } from '../hooks/useMotherSync';
import { AdminStaffAllocation } from './AdminStaffAllocation';
import { AdminStaffAttendance } from './AdminStaffAttendance';
import { AdminStaffHistory } from './AdminStaffHistory';
import { AdminStaffIncidents } from './AdminStaffIncidents';
import { AdminStaffLayout } from './AdminStaffLayout';
import { AdminStaffStudents } from './AdminStaffStudents';
import { AdminStaffTasks } from './AdminStaffTasks';
import { AdminStaffTransport } from './AdminStaffTransport';
import { ComplexDashboard } from './ComplexDashboard';
import { RestoredArchiveBanner } from './ComplexQuranDay';
import { EduCoordHalaqat } from './EduCoordHalaqat';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { ScopedAccountsManager } from './ScopedAccountsManager';
import { MotherLinkButtons } from './MotherLinkButtons';
import { useUrlTabState } from '../hooks/useUrlTabState';

interface AdminStaffWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const AdminStaffWorkspace: React.FC<AdminStaffWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useUrlTabState<AdminStaffTab>('tab', 'home', [
    'home', 'students', 'halaqat', 'transport', 'attendance', 'allocation',
    'live_tasks', 'history', 'honor_roll', 'accounts', 'incidents',
  ]);
  const [tabSwitching, setTabSwitching] = useState(false);
  const [selectedMosqueId, setSelectedMosqueId] = useState<string>(
    () => getStoredActiveMosqueId(currentUser.id) || ''
  );

  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [activeArchive, setActiveArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [tasks, setTasks] = useState<SupervisorTaskRecord[]>([]);
  const [taskFailures, setTaskFailures] = useState<TaskFailureRecord[]>([]);
  const [incidents, setIncidents] = useState<AdminIncidentRecord[]>([]);
  const [transfers, setTransfers] = useState<StudentTransferRecord[]>([]);
  const [timedOutFailureNotice, setTimedOutFailureNotice] = useState<TaskFailureRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [addStudentModalOpen, setAddStudentModalOpen] = useState(false);
  const [addHalqaModalOpen, setAddHalqaModalOpen] = useState(false);
  const [transportPreselectedIds, setTransportPreselectedIds] = useState<string[]>([]);
  const [completingLockedTask, setCompletingLockedTask] = useState(false);
  const [dismissedTaskIds, setDismissedTaskIds] = useState<Set<string>>(() => new Set());
  const [bannerClaimingId, setBannerClaimingId] = useState<string | null>(null);
  const [arrivedLateTeacherAlert, setArrivedLateTeacherAlert] = useState<UserProfile | null>(null);
  const [focusedAllocationTeacherId, setFocusedAllocationTeacherId] = useState<string | null>(null);
  const [arrivedLateCoordAlert, setArrivedLateCoordAlert] = useState<UserProfile | null>(null);
  const [focusedAllocationCoordId, setFocusedAllocationCoordId] = useState<string | null>(null);

  const idleAutoDispatchedRef = useRef<Set<string>>(new Set());
  const idleAutoResolvingRef = useRef<Set<string>>(new Set());
  const transferTimeoutTriggeredRef = useRef<Set<string>>(new Set());
  const commIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());
  const halqaIdleTrackerRef = useRef<Map<string, CommitteeIdleBaselineEntry>>(new Map());
  const bannerClaimLockRef = useRef<Set<string>>(new Set());
  const endedCleanupKeyRef = useRef<string | null>(null);
  const endedCleanupInFlightRef = useRef(false);
  const autoEndContextRef = useRef<{
    complexId?: string;
    activeArchiveId?: string | null;
    refresh?: () => Promise<void>;
  }>({});
  const hasActiveTransferTask = useMemo(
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
    forceFastTick: hasActiveTransferTask,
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
      setActiveArchive(snap.data.activeArchive || null);
      setLatestArchive(snap.data.latestArchive || null);
      setBuses(snap.data.buses);
      setTasks(snap.data.tasks);
      setTaskFailures(snap.data.taskFailures || []);
      setIncidents(snap.data.incidents);
      setTransfers(snap.data.transfers || []);
      setNowMs(Date.now());
    }
  }, [currentUser, setNowMs]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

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

  const handleTaskClaimable = useCallback((task: SupervisorTaskRecord) => {
    setDismissedTaskIds((prev) => {
      if (!prev.has(task.id)) return prev;
      const next = new Set(prev);
      next.delete(task.id);
      return next;
    });
  }, []);

  // Full A-to-Z Realtime subscription across all 10 tables + fast Broadcast (~30ms)
  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'admin_staff',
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
    refreshKey: `${activeTab}-${activeArchive?.id || 'live'}-${selectedMosqueId || 'default'}`,
    onArchiveChange: loadWorkspace,
    onRefreshAll: loadWorkspace,
    onTaskClaimable: handleTaskClaimable,
    triggerSync,
    completeSync,
  });

  // Live structure from القاعدة الأساسية merged into the operational
  // lists (archive views keep their historical structure untouched).
  const mergedStructure = useMergedMotherStructure(mosques, halaqat, {
    complexId: complex?.id,
    complexName: complex?.name,
  });
  const displayMosques = activeArchive ? activeArchive.mosques : mergedStructure.mosques;
  const displayHalaqat = activeArchive ? activeArchive.halaqat : mergedStructure.halaqat;
  const displayCommittees = activeArchive ? activeArchive.committees : committees;
  const displayUsers = activeArchive ? activeArchive.users : users;
  const displayBuses = activeArchive ? [] : buses;
  const displayTasks = activeArchive ? [] : tasks;
  const displayTaskFailures = activeArchive ? [] : taskFailures;
  const displayIncidents = activeArchive ? [] : incidents;
  const displayTransfers = activeArchive ? [] : transfers;
  const displaySchedule = activeArchive ? null : schedule;

  const liveCurrentUser = useMemo(
    () =>
      displayUsers.find(
        (u) =>
          u.id === currentUser.id ||
          (currentUser.nationalId && u.nationalId === currentUser.nationalId)
      ) || currentUser,
    [displayUsers, currentUser]
  );

  // Enforce strict 4-minute transfer task timeout automatically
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
          if (t.assignedToId === liveCurrentUser.id) {
            const notice: TaskFailureRecord = res.failureRecord || {
              id: `local_${t.id}_${Date.now()}`,
              complexId: t.complexId,
              taskId: t.id,
              taskTitle: t.title,
              taskType: t.taskType || 'committee_transfer',
              targetStudentId: t.targetStudentId ?? null,
              targetHalqaName: t.targetHalqaName ?? null,
              adminId: liveCurrentUser.id,
              adminName: liveCurrentUser.name,
              claimedAt: t.claimedAt!,
              failedAt: new Date().toISOString(),
              durationSeconds: Math.round(elapsedMs / 1000),
              reason: STUDENT_TRANSFER_TIMEOUT_REASON,
            };
            setTimedOutFailureNotice(notice);
            setToast({
              type: 'error',
              text: `فشلت المهمة لأنه ${STUDENT_TRANSFER_TIMEOUT_REASON} — أُعيدت المهمة للإداريين ومُنع عليك استلامها مجدداً.`,
            });
          }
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
  }, [activeArchive, complex?.id, tasks, nowMs, liveCurrentUser.id, liveCurrentUser.name, loadWorkspace, setNowMs]);

  const isDistributionConfirmed = Boolean(displaySchedule?.distributionConfirmed);
  const scheduleEpochKey = `${displaySchedule?.id || 'none'}:${displaySchedule?.startsAt || 'none'}`;

  useEffect(() => {
    commIdleTrackerRef.current.clear();
    halqaIdleTrackerRef.current.clear();
    idleAutoDispatchedRef.current.clear();
    transferTimeoutTriggeredRef.current.clear();
  }, [scheduleEpochKey, isDistributionConfirmed]);

  // Detect > 2 min idle committees with waiting queue AND auto-resolve alerts when committees/halaqat resume work
  useEffect(() => {
    if (!complex?.id || phaseInfo.phase !== 'live' || activeArchive || !isDistributionConfirmed) {
      commIdleTrackerRef.current.clear();
      halqaIdleTrackerRef.current.clear();
      idleAutoDispatchedRef.current.clear();
      return;
    }

    const rawStartMs = displaySchedule?.startsAt ? new Date(displaySchedule.startsAt).getTime() : 0;
    const rawUpdatedMs = displaySchedule?.updatedAt ? new Date(displaySchedule.updatedAt).getTime() : 0;
    const validStartMs = Number.isFinite(rawStartMs) && rawStartMs > 0 ? rawStartMs : 0;
    const validUpdatedMs = Number.isFinite(rawUpdatedMs) && rawUpdatedMs > 0 ? rawUpdatedMs : 0;
    const confirmBaselineMs = Math.max(validStartMs, validUpdatedMs);

    const normTarget = (val?: string | null) =>
      (val || '').trim().replace(/^حلقة\s+/, '').replace(/^لجنة\s+/, '').trim();

    let minRemainingMs: number | null = null;

    for (const comm of committees) {
      const hasWaitingQueue = users.some(
        (u) =>
          u.role === 'student' &&
          u.isActive &&
          !u.returnedAt &&
          !u.hasTested &&
          u.committeeTransferStatus !== 'returning' &&
          u.quranCommitteeId === comm.id &&
          u.committeeTransferStatus !== 'transferring' &&
          (u.committeeTransferStatus === 'arrived' || u.recitationStatus === 'سمّع كاملاً')
      );

      const commMinBaselineMs =
        !comm.lastActivityAt && !comm.liveSession?.finishedAt ? confirmBaselineMs : validStartMs;

      const idleEval = evaluateCommitteeIdleState(
        comm,
        hasWaitingQueue,
        nowMs,
        commIdleTrackerRef.current,
        commMinBaselineMs
      );

      if (!idleEval.isIdleWaiting) {
        idleAutoDispatchedRef.current.delete(comm.id);
        const openIdle = tasks.filter(
          (t) =>
            t.status !== 'done' &&
            t.taskType === 'idle_sheikh' &&
            normTarget(t.targetHalqaName) === normTarget(comm.name)
        );
        for (const t of openIdle) {
          if (!idleAutoResolvingRef.current.has(t.id)) {
            idleAutoResolvingRef.current.add(t.id);
            void updateSupervisorTask(t.id, { status: 'done' }).finally(() => {
              idleAutoResolvingRef.current.delete(t.id);
            });
          }
        }
        continue;
      }

      if (!idleEval.isOverTwoMinutes) {
        // Still inside the 2-minute countdown since stopping; schedule wake-up tick at expiry
        if (minRemainingMs === null || idleEval.remainingToAlertMs < minRemainingMs) {
          minRemainingMs = idleEval.remainingToAlertMs;
        }
        continue;
      }

      const alreadyOpen = tasks.some(
        (t) =>
          t.status !== 'done' &&
          t.taskType === 'idle_sheikh' &&
          normTarget(t.targetHalqaName) === normTarget(comm.name)
      );
      if (alreadyOpen || idleAutoDispatchedRef.current.has(comm.id)) continue;

      idleAutoDispatchedRef.current.add(comm.id);
      createLiveOperationalTask({
        complexId: complex.id,
        title: `متابعة توقف ${comm.name} لأكثر من دقيقتين`,
        description: `لم يُسجل نشاط تسميع في «${comm.name}» (${comm.sheikhNames || 'المشايخ'}) لأكثر من دقيقتين؛ يرجى تفقد سير اللجنة أو إحضار الطالب التالي.`,
        taskType: 'idle_sheikh',
        targetHalqaName: comm.name,
        createdById: liveCurrentUser.id,
      });
    }

    // Monitor inside-Quran-Day Sahaba Halaqat with the same strict 2-minute countdown after stopping
    const halqaGroups = new Map<
      string,
      { teacher: UserProfile | undefined; students: UserProfile[] }
    >();
    for (const u of users) {
      if (u.role === 'teacher' && u.temporaryHalqaName?.trim()) {
        const hName = u.temporaryHalqaName.trim();
        if (!halqaGroups.has(hName)) {
          halqaGroups.set(hName, { teacher: u, students: [] });
        }
      }
    }
    for (const u of users) {
      if (
        u.role !== 'student' ||
        u.tripApproved === false ||
        u.returnedAt ||
        !u.temporaryHalqaName?.trim()
      ) {
        continue;
      }
      const hName = u.temporaryHalqaName.trim();
      let grp = halqaGroups.get(hName);
      if (!grp) {
        const tempTeacher = u.temporaryTeacherId
          ? users.find((x) => x.id === u.temporaryTeacherId)
          : undefined;
        grp = { teacher: tempTeacher, students: [] };
        halqaGroups.set(hName, grp);
      }
      grp.students.push(u);
    }

    for (const [hName, grp] of halqaGroups.entries()) {
      const teacher = grp.teacher;
      const isTeacherActive = Boolean(teacher?.activeRecitingStudentId);
      const waitingStudents = grp.students.filter(
        (s) =>
          !s.hasTested &&
          s.recitationStatus !== 'سمّع كاملاً' &&
          s.committeeTransferStatus !== 'arrived' &&
          s.committeeTransferStatus !== 'returning' &&
          s.committeeTransferStatus !== 'transferring' &&
          s.id !== teacher?.activeRecitingStudentId
      );
      const testedCount = grp.students.filter(
        (s) =>
          s.hasTested ||
          s.recitationStatus === 'سمّع كاملاً' ||
          s.committeeTransferStatus === 'arrived'
      ).length;

      const latestHalqaActivityIso = getLatestHalqaActivityIso(grp.students);
      const halqaIdleEval = evaluateHalqaIdleState(
        {
          halqaKey: `halqa:${hName}`,
          isActivelyWorking: isTeacherActive,
          hasWaitingQueue: waitingStudents.length > 0,
          lastActivityIso: latestHalqaActivityIso,
          activitySignature: `${testedCount}:${grp.students.length}`,
          minBaselineMs: latestHalqaActivityIso ? validStartMs : confirmBaselineMs,
        },
        nowMs,
        halqaIdleTrackerRef.current
      );

      const dispatchKey = `halqa:${hName}`;
      if (!halqaIdleEval.isIdleWaiting) {
        idleAutoDispatchedRef.current.delete(dispatchKey);
        const openIdle = tasks.filter(
          (t) =>
            t.status !== 'done' &&
            t.taskType === 'idle_sheikh' &&
            normTarget(t.targetHalqaName) === normTarget(hName)
        );
        for (const t of openIdle) {
          if (!idleAutoResolvingRef.current.has(t.id)) {
            idleAutoResolvingRef.current.add(t.id);
            void updateSupervisorTask(t.id, { status: 'done' }).finally(() => {
              idleAutoResolvingRef.current.delete(t.id);
            });
          }
        }
        continue;
      }

      if (!halqaIdleEval.isOverTwoMinutes) {
        if (minRemainingMs === null || halqaIdleEval.remainingToAlertMs < minRemainingMs) {
          minRemainingMs = halqaIdleEval.remainingToAlertMs;
        }
        continue;
      }

      const alreadyOpen = tasks.some(
        (t) =>
          t.status !== 'done' &&
          t.taskType === 'idle_sheikh' &&
          normTarget(t.targetHalqaName) === normTarget(hName)
      );
      if (alreadyOpen || idleAutoDispatchedRef.current.has(dispatchKey)) continue;

      idleAutoDispatchedRef.current.add(dispatchKey);
      createLiveOperationalTask({
        complexId: complex.id,
        title: `متابعة توقف حلقة ${hName} لأكثر من دقيقتين`,
        description: `توقفت «حلقة ${hName}» (${teacher?.name || 'المعلم'}) عن التسميع مع وجود ${waitingStudents.length} طلاب في الانتظار لأكثر من دقيقتين.`,
        taskType: 'idle_sheikh',
        targetHalqaName: hName,
        targetStudentId: waitingStudents[0]?.id || null,
        createdById: liveCurrentUser.id,
      });
    }

    if (minRemainingMs !== null) {
      const timerId = window.setTimeout(
        () => setNowMs(Date.now()),
        Math.max(250, minRemainingMs + 150)
      );
      return () => window.clearTimeout(timerId);
    }
  }, [complex?.id, phaseInfo.phase, activeArchive, isDistributionConfirmed, displaySchedule?.startsAt, displaySchedule?.updatedAt, committees, users, tasks, nowMs, liveCurrentUser.id, setNowMs]);

  // Multi-mosque assignment with strict per-mosque workspace isolation
  const assignedMosques = useMemo(
    () => resolveUserMosques(liveCurrentUser, displayMosques),
    [liveCurrentUser, displayMosques]
  );

  const adminMosque = useMemo(
    () =>
      assignedMosques.find((m) => m.id === selectedMosqueId) ||
      assignedMosques[0] ||
      null,
    [assignedMosques, selectedMosqueId]
  );

  useEffect(() => {
    if (adminMosque && adminMosque.id !== selectedMosqueId) {
      setSelectedMosqueId(adminMosque.id);
      setStoredActiveMosqueId(liveCurrentUser.id, adminMosque.id);
    }
  }, [adminMosque, selectedMosqueId, liveCurrentUser.id]);

  const effectiveAdminUser = useMemo(
    () => (adminMosque ? { ...liveCurrentUser, mosqueId: adminMosque.id } : liveCurrentUser),
    [liveCurrentUser, adminMosque]
  );

  const handleSelectMosque = useCallback(
    (nextMosqueId: string) => {
      setSelectedMosqueId(nextMosqueId);
      setStoredActiveMosqueId(liveCurrentUser.id, nextMosqueId);
      setAddStudentModalOpen(false);
      setAddHalqaModalOpen(false);
      setTransportPreselectedIds([]);
      setFocusedAllocationTeacherId(null);
      setFocusedAllocationCoordId(null);
    },
    [liveCurrentUser.id]
  );

  const mosqueUsers = useMemo(
    () =>
      adminMosque
        ? displayUsers.filter(
            (u) =>
              u.mosqueId === adminMosque.id ||
              userBelongsToMosque(u, adminMosque.id, displayHalaqat),
          )
        : [],
    [displayUsers, adminMosque, displayHalaqat]
  );

  const mosqueStudents = useMemo(
    () => peopleInRole(mosqueUsers, 'student', displayHalaqat),
    [mosqueUsers, displayHalaqat]
  );

  const mosqueHalaqat = useMemo(
    () =>
      adminMosque ? displayHalaqat.filter((h) => h.mosqueId === adminMosque.id) : [],
    [displayHalaqat, adminMosque]
  );

  const mosqueCommittees = useMemo(
    () =>
      adminMosque
        ? displayCommittees.filter(
            (c) =>
              c.mosqueId === adminMosque.id ||
              (c.branchMosqueIds || []).includes(adminMosque.id)
          )
        : [],
    [displayCommittees, adminMosque]
  );

  const mosqueBus = useMemo(() => {
    if (!adminMosque) return null;
    const matching = displayBuses
      .filter((b) => b.mosqueId === adminMosque.id)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    return matching[0] || null;
  }, [displayBuses, adminMosque]);

  const complexTeachers = useMemo(
    () => peopleInRole(displayUsers, 'teacher', displayHalaqat),
    [displayUsers, displayHalaqat]
  );

  const complexCoordinators = useMemo(
    () => peopleInRole(displayUsers, ['edu_coordinator', 'coordinator'], displayHalaqat),
    [displayUsers, displayHalaqat]
  );

  const complexAdminStaff = useMemo(
    () => peopleInRole(displayUsers, ['admin_staff', 'admin_supervisor'], displayHalaqat),
    [displayUsers, displayHalaqat]
  );

  const activeTransfersCount = useMemo(
    () => displayTransfers.filter((tr) => tr.status === 'transferring').length,
    [displayTransfers]
  );

  const myDoingTask = useMemo(
    () =>
      !activeArchive && phaseInfo.phase === 'live'
        ? displayTasks.find((t) => t.assignedToId === liveCurrentUser.id && t.status === 'doing') ||
          null
        : null,
    [activeArchive, phaseInfo.phase, displayTasks, liveCurrentUser.id]
  );

  useEffect(() => {
    if (myDoingTask?.id && myDoingTask.claimedAt) {
      setNowMs(Date.now());
    }
  }, [myDoingTask?.id, myDoingTask?.claimedAt, setNowMs]);

  const claimablePendingTasks = useMemo(
    () =>
      displayTasks
        .filter(
          (t) =>
            t.status === 'pending' &&
            (!t.assignedToId || t.assignedToId === liveCurrentUser.id)
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        ),
    [displayTasks, liveCurrentUser.id]
  );

  const pendingTasksCount =
    !activeArchive && phaseInfo.phase !== 'live' ? 0 : claimablePendingTasks.length;

  const activeAlertTask = useMemo(() => {
    if (myDoingTask || activeArchive || phaseInfo.phase !== 'live') return null;
    return (
      claimablePendingTasks.find(
        (t) =>
          !dismissedTaskIds.has(t.id) &&
          !getAdminPriorTaskFailure(t, liveCurrentUser.id, displayTaskFailures)
      ) || null
    );
  }, [
    claimablePendingTasks,
    dismissedTaskIds,
    myDoingTask,
    activeArchive,
    phaseInfo.phase,
    liveCurrentUser.id,
    displayTaskFailures,
  ]);

  const upsertTaskInState = useCallback((task: SupervisorTaskRecord) => {
    setTasks((prev) => {
      const idx = prev.findIndex((t) => t.id === task.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = task;
        return next;
      }
      return [task, ...prev];
    });
  }, []);

  const handleBannerClaimTask = async (task: SupervisorTaskRecord) => {
    const priorFailure = getAdminPriorTaskFailure(task, liveCurrentUser.id, displayTaskFailures);
    if (priorFailure) {
      setToast({
        type: 'error',
        text: `ممنوع استلام هذه المهمة لأنك فشلت فيها سابقاً — السبب: ${priorFailure.reason}`,
      });
      return;
    }

    if (bannerClaimLockRef.current.has(task.id) || bannerClaimingId) return;
    const currentTask = tasks.find((t) => t.id === task.id);
    if (
      currentTask &&
      (currentTask.status !== 'pending' ||
        (currentTask.assignedToId && currentTask.assignedToId !== liveCurrentUser.id))
    ) {
      setToast({
        type: 'error',
        text: 'سبقك إداري آخر وأخذ هذه المهمة قبلك.',
      });
      return;
    }

    bannerClaimLockRef.current.add(task.id);
    setBannerClaimingId(task.id);
    try {
      const res = await claimSupervisorTaskAtomically(task.id, liveCurrentUser.id);

      if (res.failedPreviously) {
        setToast({
          type: 'error',
          text:
            res.error ||
            `ممنوع استلام هذه المهمة لأنك فشلت فيها سابقاً — السبب: ${res.failureReason || STUDENT_TRANSFER_TIMEOUT_REASON}`,
        });
        return;
      }

      if (res.conflict) {
        if (res.latestTask) {
          upsertTaskInState(res.latestTask);
        } else {
          await loadWorkspace();
        }
        setToast({
          type: 'error',
          text:
            res.error ||
            (res.takenByName
              ? `سبقك الإداري «${res.takenByName}» وأخذ هذه المهمة قبلك.`
              : 'سبقك إداري آخر وأخذ هذه المهمة قبلك.'),
        });
        return;
      }
      if (res.error) {
        setToast({ type: 'error', text: res.error });
        return;
      }
      if (res.data) {
        upsertTaskInState(res.data);
      }
      setTimedOutFailureNotice(null);
      setNowMs(Date.now());
      setActiveTab('live_tasks');
      setToast({
        type: 'success',
        text: `تم استلام المهمة بنجاح: ${task.title}`,
      });
    } finally {
      bannerClaimLockRef.current.delete(task.id);
      setBannerClaimingId(null);
    }
  };

  const handleNavigateTab = (tab: AdminStaffTab) => {
    if (tab === activeTab) return;
    setTabSwitching(true);
    setActiveTab(tab);
    window.setTimeout(() => setTabSwitching(false), 160);
  };

  const handleCompleteLockedTask = async () => {
    if (!myDoingTask) return;
    setCompletingLockedTask(true);
    const res = await updateSupervisorTask(myDoingTask.id, { status: 'done' });
    setCompletingLockedTask(false);
    if (res.failedTimeout) {
      const notice: TaskFailureRecord = res.failureRecord || {
        id: `timeout_${myDoingTask.id}_${Date.now()}`,
        complexId: myDoingTask.complexId,
        taskId: myDoingTask.id,
        taskTitle: myDoingTask.title,
        taskType: myDoingTask.taskType || 'committee_transfer',
        targetStudentId: myDoingTask.targetStudentId ?? null,
        targetHalqaName: myDoingTask.targetHalqaName ?? null,
        adminId: liveCurrentUser.id,
        adminName: liveCurrentUser.name,
        claimedAt: myDoingTask.claimedAt || new Date().toISOString(),
        failedAt: new Date().toISOString(),
        durationSeconds: 241,
        reason: res.failureReason || STUDENT_TRANSFER_TIMEOUT_REASON,
      };
      setTimedOutFailureNotice(notice);
      setToast({
        type: 'error',
        text:
          res.error ||
          `فشلت المهمة لأنه ${STUDENT_TRANSFER_TIMEOUT_REASON} — أُعيدت المهمة للإداريين ومُنع عليك استلامها مجدداً.`,
      });
      await loadWorkspace();
      return;
    }
    if (res.error) {
      setToast({ type: 'error', text: res.error });
      return;
    }
    if (res.data) {
      const doneTask = res.data;
      setTasks((prev) => prev.map((t) => (t.id === doneTask.id ? doneTask : t)));
      if (doneTask.targetStudentId) {
        const nowDoneIso = new Date().toISOString();
        setTransfers((prev) =>
          prev.map((tr) =>
            tr.status === 'transferring' &&
            (tr.taskId === doneTask.id || tr.studentId === doneTask.targetStudentId)
              ? { ...tr, status: 'completed', completedAt: nowDoneIso }
              : tr
          )
        );
      }
    }
    if (res.updatedStudent) {
      const updatedStu = res.updatedStudent;
      setUsers((prev) => prev.map((u) => (u.id === updatedStu.id ? updatedStu : u)));
    }
    setToast({ type: 'success', text: 'تم إنهاء المهمة بنجاح وفتح مساحة العمل.' });
    await loadWorkspace();
  };

  const mosqueName = adminMosque?.name || 'مسجدك المعيّن';

  const statusBadge = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 whitespace-nowrap ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  let pageTitle = `${mosqueName} — لوحة الإداري الميداني`;
  let pageSubtitle: string | undefined = `إحصائيات وبيانات مسجدي (${mosqueName}) فقط${
    activeTransfersCount > 0 ? ` (${activeTransfersCount} نقل طالب جارٍ)` : ''
  }`;
  let headerAction: React.ReactNode = undefined;

  if (activeTab === 'students') {
    pageTitle = `الطلاب — ${mosqueName}`;
    pageSubtitle = 'الطلاب المعتمدون لليوم القرآني وجميع طلاب المسجد وتحديد وسائل النقل';
    headerAction = activeArchive ? undefined : <MotherLinkButtons createLabel="تسجيل طالب" fixedRole="student" complexId={adminMosque?.complexId} complexName={complex?.name} mosqueId={adminMosque?.id} mosqueName={adminMosque?.name} circles={displayHalaqat} />;
  } else if (activeTab === 'halaqat') {
    pageTitle = `الحلقات — ${mosqueName}`;
    pageSubtitle = 'عرض حلقات المسجد والمعلمين والطلاب وإدارة تفاصيل كل حلقة';
    headerAction = activeArchive ? undefined : (
      <button
        type="button"
        onClick={() => setAddHalqaModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add_circle</span>
        <span>إضافة حلقة</span>
      </button>
    );
  } else if (activeTab === 'transport') {
    pageTitle = `النقل والمواصلات — ${mosqueName}`;
    pageSubtitle = 'إدارة رحلة الذهاب والعودة، الباص، المعلمين المرافقين، ورابط السائق العالمي';
    headerAction = undefined;
  } else if (activeTab === 'attendance') {
    pageTitle = `التحضير الميداني — ${mosqueName}`;
    pageSubtitle = 'تحضير طلاب ومعلمي ومنسقي المسجد واعتماد جاهزية المسجد للتوزيع';
    headerAction = undefined;
  } else if (activeTab === 'allocation') {
    pageTitle = 'التوزيع العادل بالأجزاء على حلقات الصحابة';
    pageSubtitle = 'إسناد الطلاب بعدل الأجزاء وتسليم طلاب مسجدك ومعالجة المتأخرين';
    headerAction = undefined;
  } else if (activeTab === 'live_tasks') {
    pageTitle = 'المهام اللحظية الميدانية';
    pageSubtitle = 'استلام مهام اللجان والشيخ المتوقف وطلبات المعلمين بنظام الأسبقية الذري';
    headerAction = undefined;
  } else if (activeTab === 'history') {
    pageTitle = 'سجل مهامي المنجزة';
    pageSubtitle = 'توثيق زمني لكل المهام التي استلمتها وأتممتها في اليوم القرآني';
    headerAction = undefined;
  } else if (activeTab === 'honor_roll') {
    pageTitle = 'لوحة الشرف والسحب العشوائي';
    pageSubtitle = 'ترتيب الطلاب الأوائل وإجراء السحب العشوائي من غير العشرة الأوائل';
    headerAction = undefined;
  } else if (activeTab === 'accounts') {
    pageTitle = `الحسابات — ${mosqueName}`;
    pageSubtitle = 'حسابات الطلاب والمعلمين في مسجدك فقط';
    headerAction = undefined;
  } else if (activeTab === 'incidents') {
    pageTitle = `البلاغات الميدانية — ${mosqueName}`;
    pageSubtitle = 'رفع البلاغات الطارئة للمشرف الإداري ومتابعة حالة معالجتها';
    headerAction = undefined;
  }

  return (
    <>
      {/* Late Teacher Arrival Direct Navigation Notification Banner */}
      <AnimatePresence>
        {!activeArchive && arrivedLateTeacherAlert && (
          <motion.div
            key={`late-teacher-${arrivedLateTeacherAlert.id}`}
            dir="rtl"
            role="alert"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="sticky top-0 z-50 w-full bg-warning text-light-on-surface border-b border-black/15 shadow-md px-4 py-3"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-full bg-black/10 flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[22px] animate-bounce">
                    person_pin_circle
                  </span>
                </span>
                <div className="min-w-0">
                  <span className="px-2 py-0.5 rounded-full bg-light-surface-container-lowest/90 text-light-primary font-label text-[11px] font-bold">
                    إشعار قسم التوزيع — حضور معلم متأخر
                  </span>
                  <strong className="font-headline text-title-sm block truncate mt-0.5">
                    حضر الشيخ «{arrivedLateTeacherAlert.name}» الآن — جاهز لحساب وإسناد طلابه
                  </strong>
                  <span className="text-body-sm opacity-90 block truncate">
                    اضغط للانتقال مباشرة إلى مكان الشيخ في التوزيع وحساب نصابه وإسناد الطلاب وبث مهام النقل لحظياً.
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const tid = arrivedLateTeacherAlert.id;
                    setArrivedLateTeacherAlert(null);
                    setFocusedAllocationTeacherId(tid);
                    setActiveTab('allocation');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md font-semibold hover:bg-light-primary-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">hub</span>
                  <span>الانتقال لمكان الشيخ في التوزيع</span>
                </button>
                <button
                  type="button"
                  onClick={() => setArrivedLateTeacherAlert(null)}
                  aria-label="إخفاء الإشعار"
                  className="p-1.5 rounded-sm hover:bg-black/10"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Late Educational Coordinator Arrival Banner */}
      <AnimatePresence>
        {!activeArchive && arrivedLateCoordAlert && (
          <motion.div
            key={`late-coord-${arrivedLateCoordAlert.id}`}
            dir="rtl"
            role="alert"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="sticky top-0 z-50 w-full bg-info-container text-on-info-container border-b border-light-primary/25 shadow-md px-4 py-3"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-full bg-light-primary/15 text-light-primary flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[22px] animate-bounce">
                    groups
                  </span>
                </span>
                <div className="min-w-0">
                  <span className="px-2 py-0.5 rounded-full bg-light-primary text-light-on-primary font-label text-[11px] font-bold">
                    إشعار قسم التوزيع — حضور منسق تعليمي متأخر
                  </span>
                  <strong className="font-headline text-title-sm block truncate mt-0.5">
                    حضر المنسق التعليمي «{arrivedLateCoordAlert.name}» الآن — جاهز لتوزيعه على اللجان
                  </strong>
                  <span className="text-body-sm opacity-90 block truncate">
                    اضغط لضمه للجنة مفتوحة أو إنشاء لجنة باسم الأئمة الأربعة فردية وتوجيه طلاب من مساجد أخرى له تلقائياً.
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => {
                    const cid = arrivedLateCoordAlert.id;
                    setArrivedLateCoordAlert(null);
                    setFocusedAllocationCoordId(cid);
                    setActiveTab('allocation');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md font-semibold hover:bg-light-primary-container transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">hub</span>
                  <span>توزيع المنسق في اللجان</span>
                </button>
                <button
                  type="button"
                  onClick={() => setArrivedLateCoordAlert(null)}
                  aria-label="إخفاء الإشعار"
                  className="p-1.5 rounded-sm hover:bg-black/10"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live Real-Time Incoming Task Notification Banner */}
      <AnimatePresence>
        {activeAlertTask && (
          <motion.div
            key={activeAlertTask.id}
            dir="rtl"
            role="alert"
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="sticky top-0 z-40 w-full bg-light-primary text-light-on-primary border-b border-white/20 shadow-md px-4 py-3"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[21px] animate-pulse">
                    notifications_active
                  </span>
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-warning text-light-on-surface font-label text-[11px] font-bold">
                      {activeAlertTask.assignedToId === currentUser.id
                        ? 'مهمة موجّهة لك الآن'
                        : 'مهمة لحظية جديدة'}
                    </span>
                    {claimablePendingTasks.length > 1 && (
                      <span className="text-[12px] opacity-90 font-label">
                        (+{claimablePendingTasks.length - 1} مهام أخرى متاحة)
                      </span>
                    )}
                  </div>
                  <strong className="font-headline text-title-sm block truncate mt-0.5">
                    {activeAlertTask.title}
                  </strong>
                  {activeAlertTask.description && (
                    <span className="text-body-sm opacity-90 block truncate">
                      {activeAlertTask.description}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 w-full sm:w-auto justify-end">
                <button
                  type="button"
                  onClick={() => handleNavigateTab('live_tasks')}
                  className="px-3 py-2 rounded-sm bg-white/15 hover:bg-white/25 text-white font-label text-label-sm transition-colors"
                >
                  عرض المهام
                </button>
                <button
                  type="button"
                  disabled={bannerClaimingId === activeAlertTask.id}
                  onClick={() => handleBannerClaimTask(activeAlertTask)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-white text-light-primary font-label text-label-md font-semibold hover:bg-light-surface-container-low disabled:opacity-60 transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">bolt</span>
                  <span>
                    {bannerClaimingId === activeAlertTask.id
                      ? 'جارٍ الاستلام...'
                      : 'استلام المهمة'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDismissedTaskIds((prev) => {
                      const next = new Set(prev);
                      next.add(activeAlertTask.id);
                      return next;
                    })
                  }
                  aria-label="إخفاء الإشعار"
                  className="p-1.5 rounded-sm hover:bg-white/15 text-white/90"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AdminStaffLayout
        currentUser={effectiveAdminUser}
        mosqueName={adminMosque?.name}
        complexName={complex?.name}
        activeTab={activeTab}
        pendingTasksCount={pendingTasksCount}
        myDoingTask={myDoingTask}
        title={pageTitle}
        subtitle={pageSubtitle}
        mosqueSwitcher={
          <ActiveMosqueSwitcher
            mosques={assignedMosques}
            activeMosque={adminMosque}
            onSelectMosque={handleSelectMosque}
          />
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
        ) : !complex || !adminMosque ? (
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
            <span className="material-symbols-outlined text-[38px] text-light-primary">
              mosque
            </span>
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              حسابك غير مرتبط بمسجد داخل المجمع بعد
            </h2>
            <p className="text-body-md text-light-on-surface-variant max-w-md">
              صلاحية الإداري الميداني مقيّدة ببيانات مسجده فقط. يرجى من مدير المجمع ربط حسابك ({liveCurrentUser.nationalId}) بالمسجد التابع له.
            </p>
          </section>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={`${activeTab}-${activeArchive?.id || 'live'}-${adminMosque.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="flex flex-col gap-5"
            >
              <RestoredArchiveBanner archive={activeArchive} />

              {activeTab === 'home' && (
                <ComplexDashboard
                  complexId={complex.id}
                  mosques={[adminMosque]}
                  committees={mosqueCommittees.length > 0 ? mosqueCommittees : displayCommittees}
                  users={mosqueUsers}
                  honorRollUsers={displayUsers}
                  honorRollMosques={displayMosques}
                  scopeLabel="mosque"
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'students' && (
                <AdminStaffStudents
                  complexId={complex.id}
                  complexName={complex.name}
                  mosque={adminMosque}
                  mosqueHalaqat={mosqueHalaqat}
                  mosqueStudents={mosqueStudents}
                  currentUserId={liveCurrentUser.id}
                  addModalOpen={addStudentModalOpen}
                  onCloseAddModal={() => setAddStudentModalOpen(false)}
                  onOpenAddModal={() => setAddStudentModalOpen(true)}
                  onJumpToTransportWithStudents={(ids) => {
                    setTransportPreselectedIds(ids);
                    setActiveTab('transport');
                  }}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'halaqat' && (
                <EduCoordHalaqat
                  complexId={complex.id}
                  complexName={complex.name}
                  mosque={adminMosque}
                  mosqueHalaqat={mosqueHalaqat}
                  mosqueUsers={mosqueUsers}
                  allUsers={displayUsers}
                  addHalqaModalOpen={addHalqaModalOpen}
                  onCloseAddHalqaModal={() => setAddHalqaModalOpen(false)}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'transport' && (
                <AdminStaffTransport
                  complexId={complex.id}
                  currentUser={effectiveAdminUser}
                  mosque={adminMosque}
                  allMosques={displayMosques}
                  mosqueStudents={mosqueStudents}
                  complexTeachers={complexTeachers}
                  complexCoordinators={complexCoordinators}
                  complexAdminStaff={complexAdminStaff}
                  mosqueBus={mosqueBus}
                  schedule={displaySchedule}
                  phaseInfo={phaseInfo}
                  preselectedStudentIds={transportPreselectedIds}
                  onClearPreselected={() => setTransportPreselectedIds([])}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'attendance' && (
                <AdminStaffAttendance
                  mosque={adminMosque}
                  allMosques={displayMosques}
                  mosqueUsers={mosqueUsers}
                  allUsers={displayUsers}
                  mosqueBus={mosqueBus}
                  allBuses={displayBuses}
                  phaseInfo={phaseInfo}
                  markerUserId={liveCurrentUser.id}
                  onTeacherArrivedLate={(teacher) => setArrivedLateTeacherAlert(teacher)}
                  onCoordinatorArrivedLate={(coord) => setArrivedLateCoordAlert(coord)}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'allocation' && (
                <AdminStaffAllocation
                  complexId={complex.id}
                  currentUser={effectiveAdminUser}
                  mosque={adminMosque}
                  allMosques={displayMosques}
                  allUsers={displayUsers}
                  committees={displayCommittees}
                  incidents={displayIncidents}
                  transfers={displayTransfers}
                  phaseInfo={phaseInfo}
                  nowMs={nowMs}
                  distributionConfirmed={Boolean(displaySchedule?.distributionConfirmed)}
                  focusedTeacherId={focusedAllocationTeacherId}
                  onClearFocusedTeacher={() => setFocusedAllocationTeacherId(null)}
                  focusedCoordId={focusedAllocationCoordId}
                  onClearFocusedCoord={() => setFocusedAllocationCoordId(null)}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'live_tasks' && (
                <AdminStaffTasks
                  currentUser={liveCurrentUser}
                  tasks={displayTasks}
                  taskFailures={displayTaskFailures}
                  users={displayUsers}
                  dayEnded={!activeArchive && phaseInfo.phase !== 'live'}
                  nowMs={nowMs}
                  onTaskUpsert={upsertTaskInState}
                  onStudentUpsert={(stu) => {
                    setUsers((prev) => prev.map((u) => (u.id === stu.id ? stu : u)));
                    setTransfers((prev) =>
                      prev.map((tr) =>
                        tr.status === 'transferring' && tr.studentId === stu.id
                          ? { ...tr, status: 'completed', completedAt: new Date().toISOString() }
                          : tr
                      )
                    );
                  }}
                  onSyncClock={() => setNowMs(Date.now())}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'history' && (
                <AdminStaffHistory
                  currentUserId={liveCurrentUser.id}
                  tasks={displayTasks}
                  taskFailures={displayTaskFailures}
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
                  allowedRoles={['student', 'teacher']}
                  lockedMosqueId={adminMosque.id}
                  nowMs={nowMs}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'incidents' && (
                <AdminStaffIncidents
                  complexId={complex.id}
                  currentUser={effectiveAdminUser}
                  mosque={adminMosque}
                  allMosques={displayMosques}
                  incidents={displayIncidents}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </AdminStaffLayout>

      {/* Full-Screen Task Lock Overlay while holding an active 'doing' task */}
      {!activeArchive && myDoingTask && (
        <div
          role="dialog"
          aria-modal="true"
          dir="rtl"
          className="fixed inset-0 z-50 bg-light-surface/95 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border-2 border-light-primary/35 rounded-md max-w-lg w-full p-5 sm:p-8 shadow-2xl flex flex-col gap-5 text-center max-h-[90dvh] overflow-y-auto my-auto">
            <div className="w-16 h-16 mx-auto rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
              <span className="material-symbols-outlined text-[32px]">lock</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-warning">
                مهمة ميدانية قيد التنفيذ الآن — الشاشة مقفلة حتى الإتمام
              </span>
              {!activeArchive && phaseInfo.phase === 'ended' && (
                <span className="text-body-sm font-label text-light-primary bg-light-primary/10 px-3 py-1.5 rounded-sm">
                  انتهى اليوم القرآني — أتمم مهمتك الجارية الآن لإغلاقها بعد تصفية باقي المهام
                </span>
              )}
              <h2 className="font-headline text-headline-md text-light-on-surface">
                {myDoingTask.title}
              </h2>
              {myDoingTask.description && (
                <p className="text-body-md text-light-on-surface-variant">
                  {myDoingTask.description}
                </p>
              )}
            </div>

            <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-4 text-right flex flex-col gap-1.5 text-body-sm">
              {myDoingTask.targetHalqaName && (
                <div>
                  <span className="text-light-on-surface-variant">الوجهة: </span>
                  <strong className="text-light-primary">
                    {myDoingTask.targetHalqaName.startsWith('لجنة ') ||
                    myDoingTask.targetHalqaName.startsWith('حلقة ')
                      ? myDoingTask.targetHalqaName
                      : `حلقة ${myDoingTask.targetHalqaName}`}
                  </strong>
                </div>
              )}
              {myDoingTask.claimedAt && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-light-on-surface-variant">وقت الاستلام: </span>
                    <span dir="ltr" className="font-mono tabular-nums">
                      {new Intl.DateTimeFormat('en-GB', {
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(myDoingTask.claimedAt))}
                    </span>
                  </div>
                  {isStudentTransferTask(myDoingTask) ? (() => {
                    const elapsedMs = Math.max(
                      0,
                      nowMs - new Date(myDoingTask.claimedAt!).getTime()
                    );
                    const remMs = Math.min(
                      STUDENT_TRANSFER_TIMEOUT_MS,
                      Math.max(0, STUDENT_TRANSFER_TIMEOUT_MS - elapsedMs)
                    );
                    const totalSecs = Math.floor(remMs / 1000);
                    const mm = String(Math.floor(totalSecs / 60)).padStart(2, '0');
                    const ss = String(totalSecs % 60).padStart(2, '0');
                    return (
                      <span
                        className={`px-2.5 py-1 rounded-full font-mono text-label-sm tabular-nums ${
                          remMs <= 60_000
                            ? 'bg-light-error text-light-on-error animate-pulse'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        المتبقي قبل الفشل: {mm}:{ss} / 04:00
                      </span>
                    );
                  })() : myDoingTask.durationMinutes ? (() => {
                    const limitMs = myDoingTask.durationMinutes * 60_000;
                    const elapsedMs = Math.max(
                      0,
                      nowMs - new Date(myDoingTask.claimedAt!).getTime()
                    );
                    const remMs = Math.max(0, limitMs - elapsedMs);
                    const totalSecs = Math.floor(remMs / 1000);
                    const mm = String(Math.floor(totalSecs / 60)).padStart(2, '0');
                    const ss = String(totalSecs % 60).padStart(2, '0');
                    const overdue = elapsedMs > limitMs;
                    return (
                      <span
                        className={`px-2.5 py-1 rounded-full font-mono text-label-sm tabular-nums ${
                          overdue
                            ? 'bg-light-error text-light-on-error animate-pulse'
                            : 'bg-warning-container text-on-warning-container'
                        }`}
                      >
                        {overdue
                          ? `تجاوز المهلة (${myDoingTask.durationMinutes} د)`
                          : `المتبقي من المهلة: ${mm}:${ss} / ${String(myDoingTask.durationMinutes).padStart(2, '0')}:00`}
                      </span>
                    );
                  })() : null}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={completingLockedTask}
              onClick={handleCompleteLockedTask}
              className="w-full py-3.5 min-h-[52px] rounded-sm bg-success text-white font-headline text-title-md hover:opacity-95 disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <span className="material-symbols-outlined text-[22px]">task_alt</span>
              <span>
                {completingLockedTask ? 'جارٍ الإغلاق...' : 'تم — إنهاء المهمة وإلغاء القفل'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Explicit Timeout Failure Dialog when a transfer task exceeded 4 minutes */}
      {!activeArchive && !myDoingTask && timedOutFailureNotice && (
        <div
          role="alertdialog"
          aria-modal="true"
          dir="rtl"
          className="fixed inset-0 z-50 bg-light-on-surface/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border-2 border-light-error rounded-md max-w-md w-full p-5 sm:p-6 shadow-2xl flex flex-col gap-4 text-center max-h-[90dvh] overflow-y-auto my-auto">
            <div className="w-14 h-14 mx-auto rounded-full bg-light-error-container text-light-error flex items-center justify-center">
              <span className="material-symbols-outlined text-[30px]">timer_off</span>
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="self-center px-3 py-0.5 rounded-full bg-light-error text-light-on-error font-label text-label-md">
                فشلت المهمة
              </span>
              <h2 className="font-headline text-headline-sm text-light-error">
                فشلت المهمة لأنه استغرق أكثر من 4 دقائق في نقل الطالب
              </h2>
              <p className="text-body-md text-light-on-surface-variant">
                المهمة «{timedOutFailureNotice.taskTitle}» سُحبت منك وأُعيدت لإداريين آخرين لإتمام نقل الطالب، وسُجّلت في سجلك بحالة «فشل» وممنوع استلامها مجدداً.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setTimedOutFailureNotice(null);
                  setActiveTab('history');
                }}
                className="px-4 py-2.5 rounded-sm border border-light-error/45 text-light-error font-label text-label-md hover:bg-light-error-container/40 cursor-pointer"
              >
                عرض في سجل مهامي
              </button>
              <button
                type="button"
                onClick={() => setTimedOutFailureNotice(null)}
                className="px-5 py-2.5 rounded-sm bg-light-error text-light-on-error font-label text-label-md hover:opacity-95 cursor-pointer"
              >
                حسناً
              </button>
            </div>
          </div>
        </div>
      )}
      <LiveSyncToast state={syncState} />
    </>
  );
};
