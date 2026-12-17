import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  fetchComplexHalaqatOnly,
  fetchComplexMosques,
  fetchComplexSpreadsheetDrafts,
  fetchComplexUsers,
  smartImportScopedJsonToComplex,
} from '../services/platformService';
import {
  ComplexRecord,
  ComplexSectionTab,
  HalqaRecord,
  MosqueRecord,
  SUPERVISOR_CATEGORY_TO_ROLE,
  UserProfile,
  UserRole,
} from '../types';
import {
  downloadJsonFile,
  exportComplexBackupPayload,
  JsonImportReport,
  JsonImportScope,
  JSON_SCOPE_META,
} from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { ComplexMosquesTab } from './ComplexMosquesTab';
import { ComplexPeopleTab } from './ComplexPeopleTab';
import { ComplexSpreadsheetWorkspace } from './ComplexSpreadsheetWorkspace';
import {
  JsonImportReportModal,
  JsonSchemaGuideModal,
  JsonUploadModal,
} from './JsonImportModals';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';

interface AdminComplexDetailProps {
  complex: ComplexRecord;
  activeSection: ComplexSectionTab;
  onChangeSection: (section: ComplexSectionTab) => void;
  onBackToComplexes?: () => void;
  onShowToast: (toast: ToastMessage) => void;
  onSchemaMissing: (missing: boolean) => void;
}

export const AdminComplexDetail: React.FC<AdminComplexDetailProps> = ({
  complex,
  activeSection,
  onChangeSection,
  onBackToComplexes,
  onShowToast,
  onSchemaMissing,
}) => {
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [drafts, setDrafts] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [guideModalOpen, setGuideModalOpen] = useState(false);
  const [guideInitialScope, setGuideInitialScope] = useState<JsonImportScope>('full_complex');
  const [jsonBusy, setJsonBusy] = useState(false);
  const [importReport, setImportReport] = useState<JsonImportReport | null>(null);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const loadDetail = useCallback(async () => {
    const [mRes, hRes, uRes, dRes] = await Promise.all([
      fetchComplexMosques(complex.id),
      fetchComplexHalaqatOnly(complex.id),
      fetchComplexUsers(complex.id),
      fetchComplexSpreadsheetDrafts(complex.id),
    ]);
    setLoading(false);
    if (mRes.schemaMissing || hRes.schemaMissing || uRes.schemaMissing || dRes.schemaMissing) {
      onSchemaMissing(true);
    }
    if (mRes.data) setMosques(mRes.data);
    if (hRes.data) setHalaqat(hRes.data);
    if (uRes.data) setMembers(uRes.data);
    if (dRes.data) setDrafts(dRes.data);
  }, [complex.id, onSchemaMissing]);

  const { runSyncRefresh } = useAutoRefreshOnReturn({
    onRefresh: loadDetail,
    triggerSync,
    completeSync,
    syncTitle: 'تحديث أعضاء ومساجد المجمع...',
    syncSubtitle: 'مزامنة تلقائية عند العودة للتبويب',
    doneTitle: 'تم تحديث بيانات المجمع لحظياً',
    doneSubtitle: 'تمت المزامنة مع قاعدة البيانات',
  });

  const prevSectionRef = useRef(activeSection);
  useEffect(() => {
    if (prevSectionRef.current === activeSection) return;
    prevSectionRef.current = activeSection;
    void runSyncRefresh('تحديث بيانات القسم...', 'مزامنة تلقائية مع قاعدة البيانات');
  }, [activeSection, runSyncRefresh]);

  useEffect(() => {
    loadDetail();

    const sb = supabase;
    if (!sb) return;

    let timer: number | undefined;
    let hadDisconnect = false;
    const scheduleRefresh = (title = 'تحديث أعضاء ومساجد المجمع...') => {
      triggerSync(title, 'جاري مزامنة التغييرات لحظياً');
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void loadDetail().finally(() => {
          completeSync('تم تحديث بيانات المجمع لحظياً', 'تمت المزامنة بدون تحديث الصفحة');
        });
      }, 40);
    };

    const channel = sb
      .channel(`admin-complex-detail-live-${complex.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'platform_users',
          filter: `complex_id=eq.${complex.id}`,
        },
        () => scheduleRefresh()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'mosques',
          filter: `complex_id=eq.${complex.id}`,
        },
        () => scheduleRefresh()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'halaqat',
          filter: `complex_id=eq.${complex.id}`,
        },
        () => scheduleRefresh()
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'complexes',
          filter: `id=eq.${complex.id}`,
        },
        () => scheduleRefresh('تحديث بيانات المجمع...')
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'app_settings',
          filter: `key=eq.spreadsheet_drafts:${complex.id}`,
        },
        () => scheduleRefresh('تحديث صفوف الجدول...')
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          scheduleRefresh('استعادة المزامنة اللحظية...');
        }
      });

    const fastTopic = `complex-fast-sync-${complex.id}`;
    const existingFast = sb.getChannels().find((c) => c.topic === `realtime:${fastTopic}`);
    const fastChannel = (existingFast || sb.channel(fastTopic)).on(
      'broadcast',
      { event: 'table_sync' },
      ({ payload }) => {
        const msg = payload as { table?: string } | null;
        if (
          msg?.table === 'platform_users' ||
          msg?.table === 'halaqat' ||
          msg?.table === 'mosques' ||
          msg?.table === 'spreadsheet_drafts'
        ) {
          scheduleRefresh('تحديث بيانات المجمع لحظياً...');
        }
      }
    );
    if (!existingFast) {
      fastChannel.subscribe();
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      sb.removeChannel(channel);
      if (!existingFast) {
        sb.removeChannel(fastChannel);
      }
    };
  }, [complex.id, loadDetail, triggerSync, completeSync]);

  const supervisorRoles = new Set<UserRole>(Object.values(SUPERVISOR_CATEGORY_TO_ROLE));
  const counts = {
    mosques: mosques.length,
    supervisors: members.filter((u) => supervisorRoles.has(u.role)).length,
    teachers: members.filter((u) => u.role === 'teacher').length,
    parents: members.filter((u) => u.role === 'parent').length,
    students: members.filter((u) => u.role === 'student').length,
  };

  const handleDownloadComplexBackup = () => {
    const payload = exportComplexBackupPayload(complex.name, mosques, members);
    downloadJsonFile(`complex-backup-${complex.name}.json`, payload);
    onShowToast({
      type: 'success',
      text: 'تم تنزيل النسخة الاحتياطية للمجمع بالكامل بصيغة JSON.',
    });
  };

  const handleUploadScopedBackup = async ({
    scope,
    file,
  }: {
    scope: JsonImportScope;
    file: File;
  }) => {
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      setJsonBusy(true);
      const res = await smartImportScopedJsonToComplex(
        complex.id,
        complex.name,
        scope,
        raw
      );
      setJsonBusy(false);

      if (res.schemaMissing) onSchemaMissing(true);
      if (res.error || !res.data) {
        onShowToast({ type: 'error', text: res.error || 'تعذر استيراد البيانات من الملف.' });
        return;
      }

      setUploadModalOpen(false);
      await loadDetail();
      setImportReport(res.data);

      const importedTotal =
        res.data.importedCounts.mosques +
        res.data.importedCounts.supervisors +
        res.data.importedCounts.teachers +
        res.data.importedCounts.parents +
        res.data.importedCounts.students;

      onShowToast({
        type: res.data.issues.length > 0 ? 'warning' : 'success',
        text: `تم استيراد ${importedTotal} سجل (${JSON_SCOPE_META[scope].label}).`,
      });
    } catch {
      setJsonBusy(false);
      onShowToast({ type: 'error', text: 'صيغة ملف JSON غير صالحة.' });
    }
  };

  const squareTabs: Array<{
    id: Exclude<ComplexSectionTab, 'overview'>;
    label: string;
    icon: string;
    countLabel: string;
    badgeBg: string;
  }> = [
    {
      id: 'data_sheet',
      label: 'تعديل جداول البيانات',
      icon: 'table_view',
      countLabel:
        drafts.length > 0
          ? `${members.length} مفعل · ${drafts.length} ناقص`
          : `${members.length} سجل`,
      badgeBg: 'bg-light-primary text-light-on-primary',
    },
    {
      id: 'mosques',
      label: 'المساجد المرفقة',
      icon: 'mosque',
      countLabel: `${counts.mosques} مساجد`,
      badgeBg: 'bg-info-container text-on-info-container',
    },
    {
      id: 'supervisors',
      label: 'المشرفين',
      icon: 'supervisor_account',
      countLabel: `${counts.supervisors} مشرفين`,
      badgeBg: 'bg-warning-container text-on-warning-container',
    },
    {
      id: 'teachers',
      label: 'المعلمين',
      icon: 'co_present',
      countLabel: `${counts.teachers} معلمًا`,
      badgeBg: 'bg-light-secondary-container text-light-on-secondary-container',
    },
    {
      id: 'parents',
      label: 'أولياء الأمور',
      icon: 'family_restroom',
      countLabel: `${counts.parents} ولي أمر`,
      badgeBg: 'bg-success-container text-on-success-container',
    },
    {
      id: 'students',
      label: 'الطلاب',
      icon: 'school',
      countLabel: `${counts.students} طلاب`,
      badgeBg: 'bg-info-container text-on-info-container',
    },
  ];

  if (loading) {
    return (
      <>
        <SectionSkeleton cardsCount={3} rowsCount={4} />
        <LiveSyncToast state={syncState} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {activeSection === 'overview' ? (
        <>
          {onBackToComplexes && (
            <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0">
                  domain
                </span>
                <div className="min-w-0">
                  <strong className="font-headline text-title-md text-light-on-surface block truncate">
                    {complex.name}
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant block truncate">
                    أقسام المجمع والإدارة التفصيلية
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onBackToComplexes}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                <span>رجوع للمجمعات</span>
              </button>
            </div>
          )}

          {/* Featured Data Spreadsheet Bar */}
          <section className="bg-light-surface-container-lowest/95 border border-light-primary/35 rounded-md p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-sm bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px]">table_view</span>
              </div>
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  تعديل جداول البيانات للمجمع
                </h2>
                <p className="text-body-sm text-light-on-surface-variant">
                  جدول مباشر شبيه بـ Excel مع حفظ فوري في قاعدة البيانات، تصفية بيانات الناقصين، لصق ورفع JSON مرن، ومشاركة روابط بالصلاحيات والمدة.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChangeSection('data_sheet')}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container transition-colors shrink-0"
            >
              <span className="material-symbols-outlined text-[20px]">edit_note</span>
              <span>فتح تعديل جداول البيانات</span>
            </button>
          </section>

          {/* Complex Backup Bar (Full Complex JSON) */}
          <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                النسخة الاحتياطية للمجمع بالكامل (JSON)
              </h2>
              <p className="text-body-sm text-light-on-surface-variant">
                تنزيل أو رفع نسخة احتياطية شاملة لجميع مساجد ومشرفي ومعلمي وأولياء أمور وطلاب المجمع.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadComplexBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                <span className="material-symbols-outlined text-[18px]">download</span>
                <span>تنزيل نسخة احتياطية للمجمع</span>
              </button>
              <button
                type="button"
                onClick={() => setUploadModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-surface-container border border-light-outline-variant text-light-on-surface font-label text-label-md hover:bg-light-surface-container-high"
              >
                <span className="material-symbols-outlined text-[18px]">upload</span>
                <span>رفع نسخة JSON للمجمع</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setGuideInitialScope('full_complex');
                  setGuideModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[18px]">content_copy</span>
                <span>نسخ بنية JSON للمجمع</span>
              </button>
            </div>
          </section>

          {/* Square Section Tabs */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            {squareTabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeSection(tab.id)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-6 flex flex-col items-center justify-center text-center gap-3 hover:border-light-primary transition-colors duration-state-change aspect-square sm:aspect-auto min-h-[150px]"
              >
                <div
                  className={`w-12 h-12 rounded ${tab.badgeBg} flex items-center justify-center`}
                >
                  <span className="material-symbols-outlined text-[26px]" aria-hidden="true">
                    {tab.icon}
                  </span>
                </div>
                <strong className="font-headline text-title-md text-light-on-surface">
                  {tab.label}
                </strong>
                <span className="px-2.5 py-0.5 rounded-full bg-light-surface-container text-light-on-surface-variant font-mono text-label-md tabular-nums">
                  {loading ? '...' : tab.countLabel}
                </span>
              </button>
            ))}
          </section>
        </>
      ) : (
        <>
          {/* Top Back Bar for Subsections */}
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="material-symbols-outlined text-[20px] text-light-primary shrink-0">
                {squareTabs.find((t) => t.id === activeSection)?.icon || 'domain'}
              </span>
              <div className="min-w-0">
                <strong className="font-headline text-title-md text-light-on-surface block truncate">
                  {complex.name}
                </strong>
                <span className="text-body-sm text-light-on-surface-variant block truncate">
                  {squareTabs.find((t) => t.id === activeSection)?.label || 'تفاصيل المجمع'}
                </span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onChangeSection('overview')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-md transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                <span>رجوع لتفاصيل المجمع</span>
              </button>
              {onBackToComplexes && (
                <button
                  type="button"
                  onClick={onBackToComplexes}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant hover:text-light-on-surface font-label text-label-md transition-colors"
                >
                  <span>كل المجمعات</span>
                </button>
              )}
            </div>
          </div>

          {/* Compact Tab Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {squareTabs.map((tab) => {
              const active = activeSection === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeSection(tab.id)}
                  className={`px-3 py-2.5 rounded font-label text-label-md text-center transition-colors duration-state-change ${
                    active
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-lowest border border-light-outline-variant text-light-on-surface hover:border-light-primary'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {activeSection === 'data_sheet' && (
                <ComplexSpreadsheetWorkspace
                  complex={complex}
                  mosques={mosques}
                  halaqat={halaqat}
                  members={members}
                  drafts={drafts}
                  viewerRole="system_admin"
                  allowJsonUpload={true}
                  allowShareLinks={true}
                  onRefresh={loadDetail}
                  onShowToast={onShowToast}
                />
              )}
              {activeSection === 'mosques' && (
                <ComplexMosquesTab
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={mosques}
                  onRefresh={loadDetail}
                  onShowToast={onShowToast}
                />
              )}
              {(activeSection === 'supervisors' ||
                activeSection === 'teachers' ||
                activeSection === 'parents' ||
                activeSection === 'students') && (
                <ComplexPeopleTab
                  kind={activeSection}
                  complexId={complex.id}
                  complexName={complex.name}
                  mosques={mosques}
                  halaqat={halaqat}
                  members={members}
                  onRefresh={loadDetail}
                  onShowToast={onShowToast}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </>
      )}

      <JsonUploadModal
        open={uploadModalOpen}
        onClose={() => setUploadModalOpen(false)}
        mode="scoped_complex"
        allowScopeSelect={true}
        initialScope="full_complex"
        complexName={complex.name}
        busy={jsonBusy}
        onOpenGuide={(selectedScope) => {
          setUploadModalOpen(false);
          setGuideInitialScope(selectedScope);
          setGuideModalOpen(true);
        }}
        onSubmitFile={handleUploadScopedBackup}
      />

      <JsonSchemaGuideModal
        open={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        allowScopeSelect={true}
        initialScope={guideInitialScope}
        onShowToast={onShowToast}
      />

      <JsonImportReportModal
        report={importReport}
        onClose={() => setImportReport(null)}
        onShowToast={onShowToast}
      />

      <LiveSyncToast state={syncState} />
    </div>
  );
};
