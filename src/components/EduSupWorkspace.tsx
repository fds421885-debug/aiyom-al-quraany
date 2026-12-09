import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { supabase } from '../lib/supabase';
import {
  fetchComplexCommitteesOnly,
  fetchComplexHalaqatOnly,
  fetchComplexTasksOnly,
  fetchComplexUsers,
  fetchComplexWorkspaceSnapshot,
  resolveManagerComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  EduSupTab,
  EvaluationCriterionRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayScheduleRecord,
  StudentTransferRecord,
  SupervisorTaskRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { ComplexDashboard } from './ComplexDashboard';
import { computeQuranDayPhase } from './ComplexQuranDay';
import { ComplexReports, ReportKind } from './ComplexReports';
import { EduSupApprovedResults } from './EduSupApprovedResults';
import { EduSupCommittees } from './EduSupCommittees';
import { EduSupCriteria } from './EduSupCriteria';
import { EduSupLayout } from './EduSupLayout';
import { EduSupLiveOps } from './EduSupLiveOps';
import { EduSupMembersPerf } from './EduSupMembersPerf';
import { EduSupMosques } from './EduSupMosques';
import { EduSupStumbles } from './EduSupStumbles';
import { EduSupTeachers } from './EduSupTeachers';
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
  const [activeTab, setActiveTab] = useState<EduSupTab>('home');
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
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const [createCriterionModalOpen, setCreateCriterionModalOpen] = useState(false);
  const [reportKind, setReportKind] = useState<ReportKind>('student');
  const [reportPdfTrigger, setReportPdfTrigger] = useState(0);
  const [reportExcelTrigger, setReportExcelTrigger] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15000);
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
      setCriteria(snap.data.criteria);
      setTransfers(snap.data.transfers);
      setTasks(snap.data.tasks);
      setNowMs(Date.now());
    }
  }, [currentUser]);

  useEffect(() => {
    loadWorkspace();
  }, [loadWorkspace]);

  // Event-driven per-table Realtime updates with smooth bottom-right sync indicator
  useEffect(() => {
    const sb = supabase;
    const cid = complex?.id;
    if (!sb || !cid) return;

    const timers: Partial<Record<string, number>> = {};
    const scheduleTableFetch = (
      key: string,
      syncTitle: string,
      doneTitle: string,
      fn: () => Promise<void>
    ) => {
      triggerSync(syncTitle, 'جاري جلب أحدث البيانات لحظياً');
      if (timers[key] !== undefined) window.clearTimeout(timers[key]);
      timers[key] = window.setTimeout(() => {
        delete timers[key];
        void fn().finally(() => {
          completeSync(doneTitle, 'تمت المزامنة بدون إعادة تحميل الصفحة');
        });
      }, 40);
    };

    const filter = `complex_id=eq.${cid}`;
    const ch = sb
      .channel(`edu-sup-live-${cid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users', filter },
        () =>
          scheduleTableFetch('users', 'تحديث بيانات الحسابات والطلاب...', 'تم تحديث الحسابات لحظياً', async () => {
            const res = await fetchComplexUsers(cid);
            if (res.data) setUsers(res.data);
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
        { event: '*', schema: 'public', table: 'halaqat', filter },
        () =>
          scheduleTableFetch('halaqat', 'تحديث الحلقات...', 'تم تحديث الحلقات لحظياً', async () => {
            const res = await fetchComplexHalaqatOnly(cid);
            if (res.data) setHalaqat(res.data);
          })
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'supervisor_tasks', filter },
        () =>
          scheduleTableFetch('tasks', 'تحديث المهام...', 'تم تحديث المهام لحظياً', async () => {
            const res = await fetchComplexTasksOnly(cid);
            if (res.data) setTasks(res.data);
          })
      )
      .subscribe();

    return () => {
      Object.values(timers).forEach((t) => {
        if (t !== undefined) window.clearTimeout(t);
      });
      sb.removeChannel(ch);
    };
  }, [complex?.id, triggerSync, completeSync]);

  const handleNavigateTab = (tab: EduSupTab) => {
    if (tab === activeTab) return;
    setTabSwitching(true);
    setActiveTab(tab);
    window.setTimeout(() => setTabSwitching(false), 160);
  };

  const phaseInfo = computeQuranDayPhase(schedule, nowMs);
  const complexName = complex?.name || currentUser.assignedComplex || 'مجمعك القرآني';

  const delayedTransfersCount = useMemo(() => {
    if (phaseInfo.phase !== 'live') return 0;
    return transfers.filter(
      (t) =>
        t.status === 'transferring' &&
        nowMs - new Date(t.requestedAt).getTime() > 3 * 60 * 1000
    ).length;
  }, [transfers, nowMs, phaseInfo.phase]);

  let pageTitle = `${complexName} — لوحة المشرف التعليمي`;
  let pageSubtitle: string | undefined = 'متابعة الحضور المباشر واللجان والنتائج والعملية التعليمية';
  let headerAction: React.ReactNode = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  if (activeTab === 'committees') {
    pageTitle = 'اللجان — المتابعة الحية ونقل الطلاب';
    pageSubtitle = 'عدد الطلاب في الانتظار، الأسئلة المطروحة الآن، ونقل الطلاب بين اللجان';
    headerAction = undefined;
  } else if (activeTab === 'accounts') {
    pageTitle = 'الحسابات — إدارة كادر وطلاب المجمع';
    pageSubtitle = 'إضافة وتعديل وحذف الطلاب والمعلمين والإداريين والمنسقين التعليميين';
    headerAction = undefined;
  } else if (activeTab === 'approved_results') {
    pageTitle = 'النتائج المعتمدة — التدقيق والاعتماد';
    pageSubtitle = 'التصفية حسب المسجد أو الحلقة أو الشيخ، ومعاينة تقييمات المحكّمين وتعديل الدرجة';
    headerAction = undefined;
  } else if (activeTab === 'criteria') {
    pageTitle = 'معايير التقييم — إدارة بنود التحكيم';
    pageSubtitle = 'إضافة وتعديل معايير التقييم بالأرقام أو النجوم للجان اليوم القرآني';
    headerAction = (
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

  return (
    <EduSupLayout
      currentUser={currentUser}
      complexName={complex?.name}
      activeTab={activeTab}
      delayedTransfersCount={delayedTransfersCount}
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

            {activeTab === 'committees' && (
              <EduSupCommittees
                complexId={complex.id}
                currentUserId={currentUser.id}
                mosques={mosques}
                committees={committees}
                users={users}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'approved_results' && (
              <EduSupApprovedResults
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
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
                mosques={mosques}
                committees={committees}
                users={users}
                tasks={tasks}
                phaseInfo={phaseInfo}
                nowMs={nowMs}
                onRefresh={loadWorkspace}
                onShowToast={setToast}
              />
            )}

            {activeTab === 'members_perf' && (
              <EduSupMembersPerf
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
              />
            )}

            {activeTab === 'teachers' && (
              <EduSupTeachers
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
              />
            )}

            {activeTab === 'mosques' && (
              <EduSupMosques mosques={mosques} halaqat={halaqat} users={users} />
            )}

            {activeTab === 'live_ops' && (
              <EduSupLiveOps
                complexId={complex.id}
                currentUserId={currentUser.id}
                mosques={mosques}
                halaqat={halaqat}
                committees={committees}
                users={users}
                transfers={transfers}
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
      <LiveSyncToast state={syncState} />
    </EduSupLayout>
  );
};
