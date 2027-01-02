import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useUrlTabState, writeUrlParam } from '../hooks/useUrlTabState';
import { AnimatePresence, motion } from 'motion/react';
import { useComplexRealtimeSync } from '../hooks/useComplexRealtimeSync';
import { useLiveQuranDayClock } from '../hooks/useLiveQuranDayClock';
import {
  fetchComplexWorkspaceSnapshot,
  fetchQuranDayArchives,
  finalizeEndedQuranDayTasks,
  resolveManagerComplex,
  setGlobalActiveQuranDayArchive,
} from '../services/platformService';
import {
  ComplexManagerTab,
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayArchiveRecord,
  QuranDayMode,
  QuranDayScheduleRecord,
  TransportBusRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { useMergedMotherStructure } from '../hooks/useMotherSync';
import { AppSelect } from './AppSelect';
import { ComplexAllDaysSummary } from './ComplexAllDaysSummary';
import { ComplexAttendance } from './ComplexAttendance';
import { ComplexCommittees } from './ComplexCommittees';
import { ComplexComparisons } from './ComplexComparisons';
import { ComplexDashboard } from './ComplexDashboard';
import { ComplexHalaqat } from './ComplexHalaqat';
import { ComplexLayout } from './ComplexLayout';
import { ComplexMosqueDetail } from './ComplexMosqueDetail';
import { ComplexMosques } from './ComplexMosques';
import { ComplexQuranDay } from './ComplexQuranDay';
import { ComplexReports, ReportKind } from './ComplexReports';
import { ComplexResults } from './ComplexResults';
import { ComplexStaff } from './ComplexStaff';
import { ComplexStudents } from './ComplexStudents';
import { ComplexTeachers } from './ComplexTeachers';
import { ComplexTransport } from './ComplexTransport';
import { HonorRollBoard } from './HonorRollBoard';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { personHasAnyRole } from '../utils/mosqueHelpers';

interface ComplexManagerWorkspaceProps {
  currentUser: UserProfile;
  onLogout: () => void;
}

export const ComplexManagerWorkspace: React.FC<ComplexManagerWorkspaceProps> = ({
  currentUser,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useUrlTabState<ComplexManagerTab>('tab', 'home', ['home', 'quran_day', 'mosques', 'halaqat', 'students', 'teachers', 'staff', 'transport', 'attendance', 'committees', 'results', 'honor_roll', 'comparisons', 'reports']);
  // ?mosqueId= captures the opened mosque so returnUrl lands exactly there.
  const [selectedMosqueId, setSelectedMosqueId] = useState<string | null>(() =>
    typeof window === 'undefined'
      ? null
      : new URLSearchParams(window.location.search).get('mosqueId'),
  );
  useEffect(() => {
    writeUrlParam('mosqueId', selectedMosqueId);
  }, [selectedMosqueId]);
  const [tabSwitching, setTabSwitching] = useState(false);

  const [complex, setComplex] = useState<ComplexRecord | null>(null);
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [committees, setCommittees] = useState<QuranCommitteeRecord[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [schedule, setSchedule] = useState<QuranDayScheduleRecord | null>(null);
  const [buses, setBuses] = useState<TransportBusRecord[]>([]);
  const [archives, setArchives] = useState<QuranDayArchiveRecord[]>([]);
  const [selectedArchiveId, setSelectedArchiveId] = useState<string | null>(null);
  const [viewAllDays, setViewAllDays] = useState(false);
  const [latestArchive, setLatestArchive] = useState<QuranDayArchiveRecord | null>(null);
  const [archiveSwitching, setArchiveSwitching] = useState(false);

  const [loading, setLoading] = useState(true);
  const [schemaMissing, setSchemaMissing] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();
  const activeArchive = useMemo(
    () =>
      selectedArchiveId
        ? archives.find((a) => a.id === selectedArchiveId) || null
        : null,
    [archives, selectedArchiveId]
  );
  const endedCleanupKeyRef = useRef<string | null>(null);
  const endedCleanupInFlightRef = useRef(false);
  const autoEndContextRef = useRef<{
    complexId?: string;
    activeArchiveId?: string | null;
    refresh?: () => Promise<void>;
  }>({});
  const { nowMs, setNowMs, phaseInfo } = useLiveQuranDayClock({
    schedule,
    activeArchive,
    latestArchive,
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

  const [addMosqueModalOpen, setAddMosqueModalOpen] = useState(false);
  const [addHalqaModalOpen, setAddHalqaModalOpen] = useState(false);
  const [addBusModalOpen, setAddBusModalOpen] = useState(false);
  const [attendanceSaveTrigger, setAttendanceSaveTrigger] = useState(0);
  const [attendancePendingCount, setAttendancePendingCount] = useState(0);
  const [reportKind, setReportKind] = useState<ReportKind>('student');
  const [reportPdfTrigger, setReportPdfTrigger] = useState(0);
  const [reportExcelTrigger, setReportExcelTrigger] = useState(0);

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

    const [snap, archRes] = await Promise.all([
      fetchComplexWorkspaceSnapshot(targetComplex.id),
      fetchQuranDayArchives(targetComplex.id),
    ]);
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
      setNowMs(Date.now());
    }

    const loadedArchives = archRes.data || [];
    setArchives(loadedArchives);
    const globalArchId = snap.data?.activeArchiveId ?? null;
    setLatestArchive(snap.data?.latestArchive ?? loadedArchives[0] ?? null);
    setSelectedArchiveId(
      globalArchId && loadedArchives.some((a) => a.id === globalArchId)
        ? globalArchId
        : null
    );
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
    if (phaseInfo.phase !== 'ended') {
      endedCleanupKeyRef.current = null;
      return;
    }
    if (activeArchive || !complex?.id) return;
    const scheduleKey = schedule?.endsAt || 'ended';
    if (endedCleanupKeyRef.current === scheduleKey || endedCleanupInFlightRef.current) return;

    endedCleanupInFlightRef.current = true;
    void finalizeEndedQuranDayTasks(complex.id)
      .then(() => {
        endedCleanupKeyRef.current = scheduleKey;
      })
      .finally(() => {
        endedCleanupInFlightRef.current = false;
      });
  }, [phaseInfo.phase, activeArchive, complex?.id, schedule?.endsAt]);

  useComplexRealtimeSync({
    complexId: complex?.id,
    currentUserId: currentUser.id,
    mode: 'complex_manager',
    setComplex,
    setMosques,
    setHalaqat,
    setCommittees,
    setUsers,
    setSchedule,
    setBuses,
    refreshKey: `${activeTab}:${selectedMosqueId || ''}:${selectedArchiveId || ''}`,
    onArchiveChange: loadWorkspace,
    onRefreshAll: loadWorkspace,
    triggerSync,
    completeSync,
  });

  const liveCurrentUser = useMemo(
    () => users.find((u) => u.id === currentUser.id) || currentUser,
    [users, currentUser]
  );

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

  const selectedMosque = useMemo(
    () =>
      selectedMosqueId
        ? displayMosques.find((m) => m.id === selectedMosqueId) || null
        : null,
    [displayMosques, selectedMosqueId]
  );

  const handleNavigateTab = (tab: ComplexManagerTab) => {
    if (tab === activeTab && !selectedMosqueId && !viewAllDays) return;
    setTabSwitching(true);
    setViewAllDays(false);
    setActiveTab(tab);
    setSelectedMosqueId(null);
    window.setTimeout(() => setTabSwitching(false), 180);
  };

  const handleEnterMosque = (mosque: MosqueRecord) => {
    setTabSwitching(true);
    setSelectedMosqueId(mosque.id);
    window.setTimeout(() => setTabSwitching(false), 180);
  };

  const handleSelectArchive = async (archiveId: string | null) => {
    if (!complex) return;
    setViewAllDays(false);
    setArchiveSwitching(true);
    setSelectedArchiveId(archiveId);
    setSelectedMosqueId(null);
    const res = await setGlobalActiveQuranDayArchive(complex.id, archiveId);
    setArchiveSwitching(false);
    if (res.error) {
      setToast({ type: 'error', text: res.error });
      await loadWorkspace();
      return;
    }
    if (archiveId) {
      const target = archives.find((a) => a.id === archiveId);
      setToast({
        type: 'success',
        text: target
          ? `تم إرجاع بيانات «${target.title}» عند جميع المستخدمين في المجمع.`
          : 'تم تفعيل بيانات اليوم السابق عند الجميع.',
      });
    } else {
      setToast({
        type: 'success',
        text: 'تمت العودة إلى بيانات آخر يوم قرآني لدى جميع المستخدمين.',
      });
    }
  };

  const hasInsideDayData =
    Boolean(activeArchive) ||
    phaseInfo.phase === 'live' ||
    displayCommittees.length > 0 ||
    displayUsers.some((u) => Boolean(u.temporaryHalqaName || u.temporaryTeacherId));
  const autoMode: QuranDayMode = activeArchive
    ? 'inside'
    : phaseInfo.phase === 'live'
      ? 'inside'
      : (phaseInfo.phase === 'ended' || Boolean(latestArchive)) && hasInsideDayData
        ? 'inside'
        : 'outside';
  const complexName = complex?.name || liveCurrentUser.assignedComplex || 'مجمعك القرآني';

  const statusBadge = (
    <span className={`px-3 py-1 rounded-full font-label text-label-md shrink-0 whitespace-nowrap ${phaseInfo.badgeClass}`}>
      {phaseInfo.badgeText}
    </span>
  );

  let pageTitle = `${complexName} — لوحة مدير المجمع`;
  let pageSubtitle: string | undefined = 'متابعة الحضور المباشر والاختبارات واللجان';
  let headerAction: React.ReactNode = undefined;

  if (activeTab === 'quran_day') {
    pageTitle = 'اليوم القرآني — الجدولة والضبط الزمني';
    pageSubtitle = 'تحديد وقت البداية والنهاية والتحويل التلقائي لقوائم المجمع';
  } else if (activeTab === 'mosques') {
    if (selectedMosque) {
      pageTitle = `${selectedMosque.name} — تفاصيل المسجد`;
      pageSubtitle = 'الحلقات والكوادر والطلاب وإحصائيات المسجد المباشرة';
      headerAction = (
        <button
          type="button"
          onClick={() => setSelectedMosqueId(null)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition-colors shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
          <span>رجوع للمساجد</span>
        </button>
      );
    } else {
      pageTitle = 'المساجد التابعة للمجمع';
      pageSubtitle = 'إدارة المساجد وإضافة مسجد جديد أو الدخول لتفاصيله';
      headerAction = activeArchive ? undefined : (
        <button
          type="button"
          onClick={() => setAddMosqueModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">add</span>
          <span>إضافة مسجد</span>
        </button>
      );
    }
  } else if (activeTab === 'halaqat') {
    pageTitle = 'حلقات المجمع — مجمعة حسب المساجد';
    pageSubtitle = 'يُمنع إرفاق معلم أو طالب مسجّل في حلقة أخرى';
    headerAction = activeArchive ? undefined : (
      <button
        type="button"
        onClick={() => setAddHalqaModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        <span>أضف حلقة</span>
      </button>
    );
  } else if (activeTab === 'students') {
    pageTitle = 'طلاب المجمع — المتابعة والنقل والاختبارات';
    pageSubtitle = 'اضغط على أي طالب لعرض التسميع والأسئلة التي جاءته في الاختبار';
    headerAction = undefined;
  } else if (activeTab === 'teachers') {
    pageTitle = 'معلمو المجمع — الحضور والتوزيع';
    pageSubtitle = 'اضغط على أي معلم لرؤية طلابه الأصليين أو طلابه في اليوم القرآني';
    headerAction = undefined;
  } else if (activeTab === 'staff') {
    pageTitle = 'المشرفون والمنسقون والإداريون';
    pageSubtitle = 'متابعة حضور وغياب الطاقم الإشرافي والتنسيقي والإداري';
    headerAction = undefined;
  } else if (activeTab === 'transport') {
    pageTitle = 'النقل والباصات — متابعة الرحلات والركاب';
    pageSubtitle = 'حالة الباصات والسائقين وإدارة ركاب كل باص ونقلهم بين الباصات';
    headerAction = activeArchive ? undefined : (
      <button
        type="button"
        onClick={() => setAddBusModalOpen(true)}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
      >
        <span className="material-symbols-outlined text-[18px]">add</span>
        <span>إضافة باص</span>
      </button>
    );
  } else if (activeTab === 'attendance') {
    pageTitle = 'الحضور والغياب — التحضير اليومي الشامل';
    pageSubtitle = 'رصد حضور وتأخر وغياب الطلاب والمعلمين والمشرفين والطاقم';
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
  } else if (activeTab === 'committees') {
    pageTitle = 'اللجان — اللجان القرآنية وتوزيع الاختبارات';
    pageSubtitle = 'مراقبة اكتمال اللجان ومعالجة النقص ومتابعة الطالب والمختبِر الآن';
    headerAction = undefined;
  } else if (activeTab === 'results') {
    pageTitle = 'النتائج — الترتيب التفصيلي والبحث السريع';
    pageSubtitle = 'استعراض نتائج المساجد والحلقات والطلاب وتفاصيل الاختبار والأخطاء';
    headerAction = undefined;
  } else if (activeTab === 'honor_roll') {
    pageTitle = 'لوحة الشرف والسحب العشوائي';
    pageSubtitle = 'ترتيب الطلاب الأوائل وإجراء السحب العشوائي من غير العشرة الأوائل';
    headerAction = undefined;
  } else if (activeTab === 'comparisons') {
    pageTitle = 'المقارنات — التحليل المقارن للأداء';
    pageSubtitle = 'مقارنة مسجد بمسجد أو حلقة بحلقة أو طالب بطالب جنباً إلى جنب';
    headerAction = undefined;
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

  const transitionKey = `${selectedArchiveId || 'live'}-${
    activeTab === 'mosques' && selectedMosque ? `mosque-${selectedMosque.id}` : activeTab
  }`;

  return (
    <>
    <ComplexLayout
      currentUser={liveCurrentUser}
      complexName={complex?.name}
      activeTab={activeTab}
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
            يرجى التواصل مع مدير النظام لربط حسابك ({currentUser.nationalId}) بأحد المجمعات في لوحة إدارة المجمعات.
          </p>
        </section>
      ) : (
        <div className="flex flex-col gap-4">
          {(archives.length > 0 || Boolean(schedule) || users.some((u) => personHasAnyRole(u, 'student'))) && (
            <div
              className={`rounded-md border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
                viewAllDays || activeArchive
                  ? 'bg-info-container/40 border-light-primary/40'
                  : 'bg-light-surface-container-lowest/95 border-light-outline-variant'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0">
                  {viewAllDays ? 'analytics' : activeArchive ? 'history' : 'calendar_clock'}
                </span>
                {viewAllDays ? (
                  <div className="text-body-sm text-light-on-surface">
                    <strong>عرض إحصائية جميع الأيام القرآنية:</strong>{' '}
                    <span>تشاهد الآن الإحصائيات والدرجات التراكمية لجميع الطلاب عبر كل الأيام.</span>
                  </div>
                ) : activeArchive ? (
                  <div className="text-body-sm text-light-on-surface">
                    <strong>وضع الأرشيف (للقراءة فقط):</strong>{' '}
                    <span>تستعرض الآن «{activeArchive.title}»</span>
                    <span className="text-light-on-surface-variant">
                      {' '}
                      • حضور: {activeArchive.summary.presentStudents}/
                      {activeArchive.summary.totalStudents} • المتوسط:{' '}
                      {activeArchive.summary.avgScore !== null
                        ? `${activeArchive.summary.avgScore}%`
                        : '—'}
                    </span>
                  </div>
                ) : (
                  <span className="text-body-sm text-light-on-surface-variant">
                    {archives.length > 0 ? (
                      <>
                        يتوفر سجل لـ{' '}
                        <strong className="text-light-on-surface">{archives.length}</strong>{' '}
                        {archives.length === 1 ? 'يوم قرآني سابق' : 'أيام قرآنية سابقة'} أو استعراض جميع الأيام.
                      </>
                    ) : (
                      'اختر استعراض بيانات اليوم الحالي أو الإحصائية الشاملة لجميع الأيام القرآنية.'
                    )}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                <div className="w-full sm:w-72">
                  <AppSelect
                    aria-label="اختيار اليوم القرآني أو جميع الأيام"
                    disabled={archiveSwitching}
                    value={viewAllDays ? '__ALL__' : selectedArchiveId || ''}
                    onChange={(val) => {
                      if (val === '__ALL__') {
                        setViewAllDays(true);
                        setSelectedMosqueId(null);
                      } else {
                        void handleSelectArchive(val || null);
                      }
                    }}
                    placeholder="اختر اليوم القرآني..."
                    options={[
                      {
                        value: '',
                        label: 'بيانات آخر يوم قرآني (الحالي عند الجميع)',
                      },
                      {
                        value: '__ALL__',
                        label: 'جميع الأيام القرآنية (الإحصائية والدرجات الشاملة)',
                      },
                      ...archives.map((arch) => ({
                        value: arch.id,
                        label: `اليوم ${arch.dayNumber}: ${arch.title} (${arch.summary.presentStudents}/${arch.summary.totalStudents})`,
                      })),
                    ]}
                  />
                </div>
                {(activeArchive || viewAllDays) && (
                  <button
                    type="button"
                    disabled={archiveSwitching}
                    onClick={() => {
                      if (viewAllDays && !activeArchive) {
                        setViewAllDays(false);
                      } else {
                        void handleSelectArchive(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm hover:bg-light-primary-container disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[16px]">today</span>
                    <span>
                      {activeArchive
                        ? 'العودة لبيانات آخر يوم عند الجميع'
                        : 'العودة لبيانات آخر يوم'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={viewAllDays ? 'all-days-summary' : transitionKey}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              {viewAllDays ? (
                <ComplexAllDaysSummary
                  archives={archives}
                  currentSchedule={schedule}
                  currentMosques={mosques}
                  currentHalaqat={halaqat}
                  currentCommittees={committees}
                  currentUsers={users}
                  onBackToCurrent={() => setViewAllDays(false)}
                />
              ) : (
              <>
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

              {activeTab === 'quran_day' && (
                <ComplexQuranDay
                  complexId={complex.id}
                  mosques={mosques}
                  schedule={schedule}
                  phaseInfo={phaseInfo}
                  archives={archives}
                  selectedArchiveId={selectedArchiveId}
                  archiveSwitching={archiveSwitching}
                  onSelectArchive={handleSelectArchive}
                  onOpenAllDaysSummary={() => {
                    setViewAllDays(true);
                    setSelectedMosqueId(null);
                  }}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'mosques' && !selectedMosque && (
                <ComplexMosques
                  complexId={complex.id}
                  mosques={displayMosques}
                  halaqat={displayHalaqat}
                  users={displayUsers}
                  addModalOpen={addMosqueModalOpen}
                  onOpenAddModal={() => setAddMosqueModalOpen(true)}
                  onCloseAddModal={() => setAddMosqueModalOpen(false)}
                  onEnterMosque={handleEnterMosque}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'mosques' && selectedMosque && (
                <ComplexMosqueDetail
                  complexId={complex.id}
                  complexName={complex.name}
                  mosque={selectedMosque}
                  halaqat={displayHalaqat}
                  allUsers={displayUsers}
                  onBack={() => setSelectedMosqueId(null)}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'halaqat' && (
                <ComplexHalaqat
                  complexId={complex.id}
                  mosques={displayMosques}
                  halaqat={displayHalaqat}
                  committees={displayCommittees}
                  users={displayUsers}
                  defaultMode={autoMode}
                  addModalOpen={addHalqaModalOpen}
                  onOpenAddModal={() => setAddHalqaModalOpen(true)}
                  onCloseAddModal={() => setAddHalqaModalOpen(false)}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'students' && (
                <ComplexStudents
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={displayMosques}
                  halaqat={displayHalaqat}
                  committees={displayCommittees}
                  users={displayUsers}
                  defaultMode={autoMode}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'teachers' && (
                <ComplexTeachers
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={displayMosques}
                  halaqat={displayHalaqat}
                  committees={displayCommittees}
                  users={displayUsers}
                  defaultMode={autoMode}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'staff' && (
                <ComplexStaff
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={displayMosques}
                  users={displayUsers}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'transport' && (
                <ComplexTransport
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={displayMosques}
                  buses={activeArchive ? [] : buses}
                  users={displayUsers}
                  schedule={activeArchive ? null : schedule}
                  addModalOpen={addBusModalOpen}
                  onOpenAddModal={() => setAddBusModalOpen(true)}
                  onCloseAddModal={() => setAddBusModalOpen(false)}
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
                  allowUnnominateStudents={!activeArchive}
                  complexId={complex.id}
                  markerRole="complex_manager"
                  markerUserId={liveCurrentUser.id}
                  recordedByName={liveCurrentUser.name}
                  onPendingCountChange={setAttendancePendingCount}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'committees' && (
                <ComplexCommittees
                  mosques={displayMosques}
                  committees={displayCommittees}
                  users={displayUsers}
                  onRefresh={loadWorkspace}
                  onShowToast={setToast}
                />
              )}

              {activeTab === 'results' && (
                <ComplexResults
                  mosques={displayMosques}
                  halaqat={displayHalaqat}
                  committees={displayCommittees}
                  users={displayUsers}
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

              {activeTab === 'comparisons' && (
                <ComplexComparisons
                  mosques={displayMosques}
                  halaqat={displayHalaqat}
                  users={displayUsers}
                />
              )}

              {activeTab === 'reports' && (
                <ComplexReports
                  complexName={activeArchive ? `${complex.name} — ${activeArchive.title}` : complex.name}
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
              </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </ComplexLayout>
    <LiveSyncToast state={syncState} />
    </>
  );
};
