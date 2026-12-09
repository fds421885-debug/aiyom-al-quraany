import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import {
  claimSupervisorTaskAtomically,
  createLiveOperationalTask,
  fetchComplexBusesOnly,
  fetchComplexCommitteesOnly,
  fetchComplexHalaqatOnly,
  fetchComplexIncidentsOnly,
  fetchComplexMosques,
  fetchComplexScheduleOnly,
  fetchComplexTasksOnly,
  fetchComplexUsers,
  fetchComplexWorkspaceSnapshot,
  mapRealtimeTaskRow,
  resolveManagerComplex,
  updateSupervisorTask,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  AdminStaffTab,
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  SupervisorTaskRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AdminStaffAllocation } from './AdminStaffAllocation';
import { AdminStaffAttendance } from './AdminStaffAttendance';
import { AdminStaffHistory } from './AdminStaffHistory';
import { AdminStaffIncidents } from './AdminStaffIncidents';
import { AdminStaffLayout } from './AdminStaffLayout';
import { AdminStaffStudents } from './AdminStaffStudents';
import { AdminStaffTasks } from './AdminStaffTasks';
import { AdminStaffTransport } from './AdminStaffTransport';
import { ComplexDashboard } from './ComplexDashboard';
import { computeQuranDayPhase } from './ComplexQuranDay';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { ScopedAccountsManager } from './ScopedAccountsManager';

interface AdminStaffWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

const TWO_MIN_MS = 2 * 60 * 1000;

export const AdminStaffWorkspace: React.FC<AdminStaffWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<AdminStaffTab>('home');
  const [tabSwitching, setTabSwitching] = useState(false);

  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [tasks, setTasks] = useState<SupervisorTaskRecord[]>([]);
  const [incidents, setIncidents] = useState<AdminIncidentRecord[]>([]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [addStudentModalOpen, setAddStudentModalOpen] = useState(false);
  const [transportPreselectedIds, setTransportPreselectedIds] = useState<string[]>([]);
  const [completingLockedTask, setCompletingLockedTask] = useState(false);
  const [dismissedTaskIds, setDismissedTaskIds] = useState<Set<string>>(() => new Set());
  const [bannerClaimingId, setBannerClaimingId] = useState<string | null>(null);

  const idleAutoDispatchedRef = useRef<Set<string>>(new Set());
  const recentTaskSigRef = useRef<Map<string, number>>(new Map());
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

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
      setIncidents(snap.data.incidents);
      setNowMs(Date.now());
    }
  }, [currentUser]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // 15s live tick for timers & idle committee detection
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, []);

  // Instant event-driven Supabase Realtime + fast Broadcast (0ms task patching, zero polling)
  useEffect(() => {
    const sb = supabase;
    const cid = complex?.id;
    if (!sb || !cid) return;

    const timers: Partial<Record<string, number>> = {};

    const applyTaskUpsert = (task: SupervisorTaskRecord, sourceLabel?: string) => {
      const sig = `${task.id}:${task.status}:${task.assignedToId || ''}:${task.title}`;
      const now = Date.now();
      const prevAt = recentTaskSigRef.current.get(sig);
      if (prevAt && now - prevAt < 1500) return;
      recentTaskSigRef.current.set(sig, now);

      const isForMeOrOpen =
        task.status === 'pending' &&
        (!task.assignedToId || task.assignedToId === currentUser.id);
      const syncTitle = isForMeOrOpen
        ? task.assignedToId === currentUser.id
          ? 'مهمة موجّهة لك الآن...'
          : 'مهمة عامة جديدة...'
        : sourceLabel || 'تحديث المهام في قاعدة البيانات...';

      triggerSync(syncTitle, task.title);

      setTasks((prev) => {
        const idx = prev.findIndex((t) => t.id === task.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = task;
          return next;
        }
        return [task, ...prev];
      });

      if (isForMeOrOpen) {
        setDismissedTaskIds((prev) => {
          if (!prev.has(task.id)) return prev;
          const next = new Set(prev);
          next.delete(task.id);
          return next;
        });
      }

      completeSync(
        isForMeOrOpen ? 'وصلت مهمة جديدة وتحدّثت القائمة' : 'تم تحديث المهام لحظياً',
        task.title
      );
    };

    const applyTaskDelete = (taskId: string) => {
      const sig = `del:${taskId}`;
      const now = Date.now();
      const prevAt = recentTaskSigRef.current.get(sig);
      if (prevAt && now - prevAt < 1500) return;
      recentTaskSigRef.current.set(sig, now);

      triggerSync('تحديث قائمة المهام...', 'إزالة مهمة من قاعدة البيانات');
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
      completeSync('تم تحديث المهام لحظياً', 'تمت المزامنة بدون تحديث الصفحة');
    };

    const scheduleTableFetch = (
      key: string,
      syncTitle: string,
      doneTitle: string,
      fn: () => Promise<void>
    ) => {
      triggerSync(syncTitle, 'جاري جلب أحدث البيانات لحظياً');
      if (timers[key] !== undefined) {
        window.clearTimeout(timers[key]);
      }
      timers[key] = window.setTimeout(() => {
        delete timers[key];
        void fn().finally(() => {
          completeSync(doneTitle, 'تمت المزامنة بدون إعادة تحميل الصفحة');
        });
      }, 40);
    };

    const filter = `complex_id=eq.${cid}`;
    const dbChannel = sb
      .channel(`admin-staff-live-${cid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'supervisor_tasks', filter },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const oldId = (payload.old as { id?: string } | null)?.id;
            if (oldId) {
              applyTaskDelete(oldId);
              return;
            }
          } else {
            const mapped = mapRealtimeTaskRow(payload.new);
            if (mapped) {
              applyTaskUpsert(
                mapped,
                payload.eventType === 'INSERT' ? 'مهمة جديدة من القاعدة...' : 'تحديث حالة مهمة...'
              );
              return;
            }
          }
          scheduleTableFetch('tasks', 'تحديث جدول المهام...', 'تم تحديث المهام لحظياً', async () => {
            const res = await fetchComplexTasksOnly(cid);
            if (res.data) setTasks(res.data);
          });
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter },
        () =>
          scheduleTableFetch('users', 'تحديث بيانات الحسابات والطلاب...', 'تم تحديث البيانات لحظياً', async () => {
            const res = await fetchComplexUsers(cid);
            if (res.data) setUsers(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transport_buses', filter },
        () =>
          scheduleTableFetch('buses', 'تحديث حالة الباصات والنقل...', 'تم تحديث النقل لحظياً', async () => {
            const res = await fetchComplexBusesOnly(cid);
            if (res.data) setBuses(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_incidents', filter },
        () =>
          scheduleTableFetch('incidents', 'تحديث البلاغات الميدانية...', 'تم تحديث البلاغات لحظياً', async () => {
            const res = await fetchComplexIncidentsOnly(cid);
            if (res.data) setIncidents(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mosques', filter },
        () =>
          scheduleTableFetch('mosques', 'تحديث بيانات المساجد...', 'تم تحديث المساجد لحظياً', async () => {
            const res = await fetchComplexMosques(cid);
            if (res.data) setMosques(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'halaqat', filter },
        () =>
          scheduleTableFetch('halaqat', 'تحديث الحلقات...', 'تم تحديث الحلقات لحظياً', async () => {
            const res = await fetchComplexHalaqatOnly(cid);
            if (res.data) setHalaqat(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_committees', filter },
        () =>
          scheduleTableFetch('committees', 'تحديث اللجان القرآنية...', 'تم تحديث اللجان لحظياً', async () => {
            const res = await fetchComplexCommitteesOnly(cid);
            if (res.data) setCommittees(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_day_schedules', filter },
        () =>
          scheduleTableFetch('schedule', 'تحديث جدول اليوم القرآني...', 'تم تحديث الجدولة لحظياً', async () => {
            const res = await fetchComplexScheduleOnly(cid);
            if (res.data !== undefined) setSchedule(res.data);
          })
      )
      .subscribe();

    // Fast broadcast channel (~30ms delivery for task creation/claim/completion)
    const fastChannel = sb
      .channel(`complex-fast-sync-${cid}`)
      .on('broadcast', { event: 'task_sync' }, ({ payload }) => {
        const msg = payload as {
          action?: 'upsert' | 'delete';
          task?: SupervisorTaskRecord;
          taskId?: string;
        } | null;
        if (!msg) return;
        if (msg.action === 'delete' && msg.taskId) {
          applyTaskDelete(msg.taskId);
        } else if (msg.action === 'upsert' && msg.task) {
          applyTaskUpsert(msg.task, 'تحديث مهمتك لحظياً...');
        }
      })
      .subscribe();

    return () => {
      Object.values(timers).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
      sb.removeChannel(dbChannel);
      sb.removeChannel(fastChannel);
    };
  }, [complex?.id, currentUser.id, triggerSync, completeSync]);

  const phaseInfo = computeQuranDayPhase(schedule, nowMs);

  // Detect > 2 min idle committees during live Quran Day and auto-create idle_sheikh tasks once
  useEffect(() => {
    if (!complex?.id || phaseInfo.phase !== 'live') return;
    for (const comm of committees) {
      if (comm.status === 'متوقفة') continue;
      const lastAct = comm.lastActivityAt
        ? new Date(comm.lastActivityAt).getTime()
        : new Date(comm.createdAt).getTime();
      if (nowMs - lastAct < TWO_MIN_MS) continue;

      const alreadyOpen = tasks.some(
        (t) =>
          t.status !== 'done' &&
          t.taskType === 'idle_sheikh' &&
          t.targetHalqaName === comm.name
      );
      if (alreadyOpen || idleAutoDispatchedRef.current.has(comm.id)) continue;

      idleAutoDispatchedRef.current.add(comm.id);
      createLiveOperationalTask({
        complexId: complex.id,
        title: `متابعة توقف ${comm.name} لأكثر من دقيقتين`,
        description: `لم يُسجل نشاط تسميع في «${comm.name}» (${comm.sheikhNames || 'المشايخ'}) لأكثر من دقيقتين؛ يرجى تفقد سير اللجنة أو إحضار الطالب التالي.`,
        taskType: 'idle_sheikh',
        targetHalqaName: comm.name,
        createdById: currentUser.id,
      });
    }
  }, [complex?.id, phaseInfo.phase, committees, tasks, nowMs, currentUser.id]);

  // Strict Mosque Scoping for currentUser.mosqueId
  const adminMosque = useMemo(
    () =>
      mosques.find((m) => m.id === currentUser.mosqueId) || null,
    [mosques, currentUser.mosqueId]
  );

  const mosqueUsers = useMemo(
    () =>
      adminMosque ? users.filter((u) => u.mosqueId === adminMosque.id) : [],
    [users, adminMosque]
  );

  const mosqueStudents = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'student'),
    [mosqueUsers]
  );

  const mosqueHalaqat = useMemo(
    () =>
      adminMosque ? halaqat.filter((h) => h.mosqueId === adminMosque.id) : [],
    [halaqat, adminMosque]
  );

  const mosqueCommittees = useMemo(
    () =>
      adminMosque ? committees.filter((c) => c.mosqueId === adminMosque.id) : [],
    [committees, adminMosque]
  );

  const mosqueBus = useMemo(
    () =>
      adminMosque ? buses.find((b) => b.mosqueId === adminMosque.id) || null : null,
    [buses, adminMosque]
  );

  const complexTeachers = useMemo(
    () => users.filter((u) => u.role === 'teacher'),
    [users]
  );

  const myDoingTask = useMemo(
    () =>
      tasks.find((t) => t.assignedToId === currentUser.id && t.status === 'doing') ||
      null,
    [tasks, currentUser.id]
  );

  const claimablePendingTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            t.status === 'pending' &&
            (!t.assignedToId || t.assignedToId === currentUser.id)
        )
        .sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        ),
    [tasks, currentUser.id]
  );

  const pendingTasksCount = claimablePendingTasks.length;

  const activeAlertTask = useMemo(() => {
    if (myDoingTask) return null;
    return claimablePendingTasks.find((t) => !dismissedTaskIds.has(t.id)) || null;
  }, [claimablePendingTasks, dismissedTaskIds, myDoingTask]);

  const handleBannerClaimTask = async (task: SupervisorTaskRecord) => {
    setActiveTab('live_tasks');
    setBannerClaimingId(task.id);
    const res = await claimSupervisorTaskAtomically(task.id, currentUser.id);
    setBannerClaimingId(null);

    if (res.conflict) {
      setToast({
        type: 'error',
        text: res.error || 'معذرة، لقد أخذها إداري آخر قبلك.',
      });
      await loadWorkspace();
      return;
    }
    if (res.error) {
      setToast({ type: 'error', text: res.error });
      return;
    }
    setToast({
      type: 'success',
      text: `تم استلام المهمة بنجاح: ${task.title}`,
    });
    await loadWorkspace();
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
    if (res.error) {
      setToast({ type: 'error', text: res.error });
      return;
    }
    setToast({ type: 'success', text: 'تم إنهاء المهمة بنجاح وفتح مساحة العمل.' });
    await loadWorkspace();
  };

  const complexName = complex?.name || currentUser.assignedComplex || 'مجمعك القرآني';
  const mosqueName = adminMosque?.name || 'مسجدك المعيّن';

  let pageTitle = `${mosqueName} — لوحة الإداري الميداني`;
  let pageSubtitle: string | undefined = `إحصائيات وبيانات ${mosqueName} فقط داخل ${complexName}`;
  let headerAction: React.ReactNode = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  if (activeTab === 'students') {
    pageTitle = `الطلاب — ${mosqueName}`;
    pageSubtitle = 'الطلاب المعتمدون لليوم القرآني وجميع طلاب المسجد وتحديد وسائل النقل';
    headerAction = (
      <button
        type="button"
        onClick={() => setAddStudentModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">person_add</span>
        <span>إضافة طالب</span>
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
  } else if (activeTab === 'accounts') {
    pageTitle = `الحسابات — ${mosqueName}`;
    pageSubtitle = 'إضافة وتعديل وحذف حسابات الطلاب والمعلمين في مسجدك فقط';
    headerAction = undefined;
  } else if (activeTab === 'incidents') {
    pageTitle = `البلاغات الميدانية — ${mosqueName}`;
    pageSubtitle = 'رفع البلاغات الطارئة للمشرف الإداري ومتابعة حالة معالجتها';
    headerAction = undefined;
  }

  return (
    <>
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
        currentUser={currentUser}
        mosqueName={adminMosque?.name}
        complexName={complex?.name}
        activeTab={activeTab}
        pendingTasksCount={pendingTasksCount}
        myDoingTask={myDoingTask}
        title={pageTitle}
        subtitle={pageSubtitle}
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
              صلاحية الإداري الميداني مقيّدة ببيانات مسجده فقط. يرجى من مدير المجمع ربط حسابك ({currentUser.nationalId}) بالمسجد التابع له.
            </p>
          </section>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {activeTab === 'home' && (
                <ComplexDashboard
                  complexId={complex.id}
                  mosques={[adminMosque]}
                  committees={mosqueCommittees.length > 0 ? mosqueCommittees : committees}
                  users={mosqueUsers}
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

              {activeTab === 'transport' && (
                <AdminStaffTransport
                  complexId={complex.id}
                  currentUser={currentUser}
                  mosque={adminMosque}
                  allMosques={mosques}
                  mosqueStudents={mosqueStudents}
                  complexTeachers={complexTeachers}
                  mosqueBus={mosqueBus}
                  schedule={schedule}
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
                  allMosques={mosques}
                  mosqueUsers={mosqueUsers}
                  mosqueBus={mosqueBus}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'allocation' && (
                <AdminStaffAllocation
                  complexId={complex.id}
                  currentUser={currentUser}
                  mosque={adminMosque}
                  allMosques={mosques}
                  allUsers={users}
                  incidents={incidents}
                  nowMs={nowMs}
                  distributionConfirmed={Boolean(schedule?.distributionConfirmed)}
                  onGoToAttendance={() => setActiveTab('attendance')}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'live_tasks' && (
                <AdminStaffTasks
                  currentUser={currentUser}
                  tasks={tasks}
                  users={users}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'history' && (
                <AdminStaffHistory
                  currentUserId={currentUser.id}
                  tasks={tasks}
                />
              )}

              {activeTab === 'accounts' && (
                <ScopedAccountsManager
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={mosques}
                  halaqat={halaqat}
                  users={users}
                  currentUserId={currentUser.id}
                  allowedRoles={['student', 'teacher']}
                  lockedMosqueId={adminMosque.id}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'incidents' && (
                <AdminStaffIncidents
                  complexId={complex.id}
                  currentUser={currentUser}
                  mosque={adminMosque}
                  incidents={incidents}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </AdminStaffLayout>

      {/* Full-Screen Task Lock Overlay while holding an active 'doing' task */}
      {myDoingTask && (
        <div
          role="dialog"
          aria-modal="true"
          dir="rtl"
          className="fixed inset-0 z-50 bg-light-surface/95 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border-2 border-light-primary/35 rounded-md max-w-lg w-full p-6 sm:p-8 shadow-2xl flex flex-col gap-5 text-center">
            <div className="w-16 h-16 mx-auto rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
              <span className="material-symbols-outlined text-[32px]">lock</span>
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="font-label text-label-md text-warning">
                مهمة ميدانية قيد التنفيذ الآن — الشاشة مقفلة حتى الإتمام
              </span>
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
                    حلقة {myDoingTask.targetHalqaName}
                  </strong>
                </div>
              )}
              {myDoingTask.claimedAt && (
                <div>
                  <span className="text-light-on-surface-variant">وقت الاستلام: </span>
                  <span className="font-mono tabular-nums">
                    {new Date(myDoingTask.claimedAt).toLocaleTimeString('ar-SA', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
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
      <LiveSyncToast state={syncState} />
    </>
  );
};
