import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import {
  fetchComplexBusesOnly,
  fetchComplexCommitteesOnly,
  fetchComplexHalaqatOnly,
  fetchComplexIncidentsOnly,
  fetchComplexMosques,
  fetchComplexScheduleOnly,
  fetchComplexTasksOnly,
  fetchComplexUsers,
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  AdminIncidentRecord,
  AdminSupTab,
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
import { AdminSupAdmins } from './AdminSupAdmins';
import { AdminSupIncidents, computeUnifiedIncidents } from './AdminSupIncidents';
import { AdminSupLayout } from './AdminSupLayout';
import { AdminSupTasks } from './AdminSupTasks';
import { ComplexAttendance } from './ComplexAttendance';
import { ComplexDashboard } from './ComplexDashboard';
import { computeQuranDayPhase } from './ComplexQuranDay';
import { ComplexReports, ReportKind } from './ComplexReports';
import { ComplexTransport } from './ComplexTransport';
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
  const [activeTab, setActiveTab] = useState<AdminSupTab>('home');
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

  const [attendanceSaveTrigger, setAttendanceSaveTrigger] = useState(0);
  const [attendancePendingCount, setAttendancePendingCount] = useState(0);
  const [createIncidentModalOpen, setCreateIncidentModalOpen] = useState(false);
  const [reportKind, setReportKind] = useState<ReportKind>('student');
  const [reportPdfTrigger, setReportPdfTrigger] = useState(0);
  const [reportExcelTrigger, setReportExcelTrigger] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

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

  // Pure event-driven Supabase Realtime (zero DB polling): only refreshes the exact table that changed
  useEffect(() => {
    const sb = supabase;
    const cid = complex?.id;
    if (!sb || !cid) return;

    const timers: Partial<Record<string, number>> = {};
    const scheduleFetch = (key: string, fn: () => Promise<void>) => {
      if (timers[key] !== undefined) {
        window.clearTimeout(timers[key]);
      }
      timers[key] = window.setTimeout(() => {
        delete timers[key];
        void fn();
      }, 250);
    };

    const filter = `complex_id=eq.${cid}`;
    const ch = sb
      .channel(`admin-sup-live-${cid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'supervisor_tasks', filter },
        () =>
          scheduleFetch('tasks', async () => {
            const res = await fetchComplexTasksOnly(cid);
            if (res.data) setTasks(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter },
        () =>
          scheduleFetch('users', async () => {
            const res = await fetchComplexUsers(cid);
            if (res.data) setUsers(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'transport_buses', filter },
        () =>
          scheduleFetch('buses', async () => {
            const res = await fetchComplexBusesOnly(cid);
            if (res.data) setBuses(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'admin_incidents', filter },
        () =>
          scheduleFetch('incidents', async () => {
            const res = await fetchComplexIncidentsOnly(cid);
            if (res.data) setIncidents(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'mosques', filter },
        () =>
          scheduleFetch('mosques', async () => {
            const res = await fetchComplexMosques(cid);
            if (res.data) setMosques(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'halaqat', filter },
        () =>
          scheduleFetch('halaqat', async () => {
            const res = await fetchComplexHalaqatOnly(cid);
            if (res.data) setHalaqat(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_committees', filter },
        () =>
          scheduleFetch('committees', async () => {
            const res = await fetchComplexCommitteesOnly(cid);
            if (res.data) setCommittees(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'quran_day_schedules', filter },
        () =>
          scheduleFetch('schedule', async () => {
            const res = await fetchComplexScheduleOnly(cid);
            if (res.data !== undefined) setSchedule(res.data);
          })
      )
      .subscribe();

    return () => {
      Object.values(timers).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
      sb.removeChannel(ch);
    };
  }, [complex?.id]);

  const handleNavigateTab = (tab: AdminSupTab) => {
    if (tab === activeTab) return;
    setTabSwitching(true);
    setActiveTab(tab);
    window.setTimeout(() => setTabSwitching(false), 180);
  };

  const phaseInfo = computeQuranDayPhase(schedule, nowMs);
  const complexName = complex?.name || currentUser.assignedComplex || 'مجمعك القرآني';

  const openIncidentsCount = useMemo(() => {
    const list = computeUnifiedIncidents({
      buses,
      mosques,
      users,
      tasks,
      schedule,
      incidents,
      nowMs,
    });
    return list.filter((i) => !i.solved).length;
  }, [buses, mosques, users, tasks, schedule, incidents, nowMs]);

  let pageTitle = `${complexName} — لوحة المشرف الإداري`;
  let pageSubtitle: string | undefined = 'متابعة الحضور المباشر والإداريين والنقل والبلاغات';
  let headerAction: React.ReactNode = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  if (activeTab === 'admins') {
    pageTitle = 'الإداريون — المتابعة اللحظية والمهام';
    pageSubtitle = 'المهمة الحالية والمهام المنجزة ونسبة المشاركة لكل إداري بتحديث لحظي مباشر';
  } else if (activeTab === 'accounts') {
    pageTitle = 'الحسابات — إدارة كادر وطلاب المجمع';
    pageSubtitle = 'إضافة وتعديل وحذف الطلاب والمعلمين والإداريين والمنسقين التعليميين';
    headerAction = undefined;
  } else if (activeTab === 'fleets') {
    pageTitle = 'الباصات والنقل — المتابعة والمسار الحي';
    pageSubtitle = 'إدارة الباصات والركاب وتتبع مسار الرحلات وزمن الوصول المتوقع';
  } else if (activeTab === 'attendance') {
    pageTitle = 'التحضير — الطلاب والمعلمون والإداريون';
    pageSubtitle = 'تحضير الطلاب والمعلمين والإداريين في المجمع';
    headerAction = (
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
    pageTitle = 'البلاغات — التنبيهات التلقائية والبلاغات الميدانية';
    pageSubtitle = 'تأخر تعبئة الباصات أو الوصول، المهام غير المستلمة، ومعالجة المشكلات الميدانية';
    headerAction = (
      <button
        type="button"
        onClick={() => setCreateIncidentModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add_alert</span>
        <span>بلاغ ميداني</span>
      </button>
    );
  } else if (activeTab === 'tasks') {
    pageTitle = 'تعيين المهام — التوزيع والمتابعة الحية';
    pageSubtitle = 'إسناد المهام للإداريين واستلامها وإتمامها ومتابعة المتفرغين';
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
    <AdminSupLayout
      currentUser={currentUser}
      complexName={complex?.name}
      activeTab={activeTab}
      openIncidentsCount={openIncidentsCount}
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
            key={activeTab}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
          >
            {activeTab === 'home' && (
              <ComplexDashboard
                complexId={complex.id}
                mosques={mosques}
                committees={committees}
                users={users}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'admins' && (
              <AdminSupAdmins
                mosques={mosques}
                users={users}
                tasks={tasks}
                phaseInfo={phaseInfo}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'fleets' && (
              <ComplexTransport
                complexId={complex.id}
                complexName={complex.name}
                mosques={mosques}
                buses={buses}
                users={users}
                schedule={schedule}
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
                mosques={mosques}
                halaqat={halaqat}
                users={users}
                saveTrigger={attendanceSaveTrigger}
                restrictSupervisorsToAdminsOnly={true}
                allowUnnominateStudents={true}
                complexId={complex.id}
                recordedByName={currentUser.name}
                onPendingCountChange={setAttendancePendingCount}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'incidents' && (
              <AdminSupIncidents
                complexId={complex.id}
                mosques={mosques}
                buses={buses}
                users={users}
                tasks={tasks}
                schedule={schedule}
                incidents={incidents}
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
                currentUserId={currentUser.id}
                mosques={mosques}
                users={users}
                tasks={tasks}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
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
                allowedRoles={['student', 'teacher', 'admin_staff', 'edu_coordinator']}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'reports' && (
              <ComplexReports
                complexName={complex.name}
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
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
  );
};
