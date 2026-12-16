import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  bulkImportComplexUsers,
  bulkImportMosques,
  fetchComplexHalaqatOnly,
  fetchComplexMosques,
  fetchComplexUsers,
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
  COMPLEX_JSON_SCHEMA,
  downloadJsonFile,
  exportComplexBackupPayload,
  parseMosquesJson,
  parseParentsJson,
  parseStudentsJson,
  parseSupervisorsJson,
  parseTeachersJson,
} from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { ComplexMosquesTab } from './ComplexMosquesTab';
import { ComplexPeopleTab } from './ComplexPeopleTab';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';

interface AdminComplexDetailProps {
  complex: ComplexRecord;
  activeSection: ComplexSectionTab;
  onChangeSection: (section: ComplexSectionTab) => void;
  onShowToast: (toast: ToastMessage) => void;
  onSchemaMissing: (missing: boolean) => void;
}

export const AdminComplexDetail: React.FC<AdminComplexDetailProps> = ({
  complex,
  activeSection,
  onChangeSection,
  onShowToast,
  onSchemaMissing,
}) => {
  const [mosques, setMosques] = useState<MosqueRecord[]>([]);
  const [halaqat, setHalaqat] = useState<HalqaRecord[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const loadDetail = useCallback(async () => {
    const [mRes, hRes, uRes] = await Promise.all([
      fetchComplexMosques(complex.id),
      fetchComplexHalaqatOnly(complex.id),
      fetchComplexUsers(complex.id),
    ]);
    setLoading(false);
    if (mRes.schemaMissing || hRes.schemaMissing || uRes.schemaMissing) onSchemaMissing(true);
    if (mRes.data) setMosques(mRes.data);
    if (hRes.data) setHalaqat(hRes.data);
    if (uRes.data) setMembers(uRes.data);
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
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          scheduleRefresh('استعادة المزامنة اللحظية...');
        }
      });

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      sb.removeChannel(channel);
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

  const handleCopyComplexSchema = async () => {
    try {
      await navigator.clipboard?.writeText(COMPLEX_JSON_SCHEMA);
      onShowToast({
        type: 'success',
        text: 'تم نسخ بنية JSON التفصيلية للمجمع كاملًا.',
      });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  const handleUploadComplexBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const raw = JSON.parse(await file.text()) as Record<string, unknown>;
      let importedTotal = 0;

      if (Array.isArray(raw.mosques)) {
        const mItems = parseMosquesJson(raw.mosques);
        if (mItems.length) {
          const r = await bulkImportMosques(complex.id, mItems);
          if (r.data) importedTotal += r.data;
        }
      }

      const combinedUsers = [
        ...(Array.isArray(raw.supervisors) ? parseSupervisorsJson(raw.supervisors) : []),
        ...(Array.isArray(raw.teachers) ? parseTeachersJson(raw.teachers) : []),
        ...(Array.isArray(raw.parents) ? parseParentsJson(raw.parents) : []),
        ...(Array.isArray(raw.students) ? parseStudentsJson(raw.students) : []),
      ];

      if (combinedUsers.length) {
        const r = await bulkImportComplexUsers(complex.id, complex.name, combinedUsers);
        if (r.data) importedTotal += r.data;
      }

      await loadDetail();
      if (importedTotal > 0) {
        onShowToast({
          type: 'success',
          text: `تم استيراد النسخة الاحتياطية للمجمع بنجاح (${importedTotal} سجل).`,
        });
      } else {
        onShowToast({
          type: 'error',
          text: 'لم يتم العثور على سجلات صالحة داخل ملف النسخة الاحتياطية.',
        });
      }
    } catch {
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
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-light-surface-container border border-light-outline-variant text-light-on-surface font-label text-label-md cursor-pointer hover:bg-light-surface-container-high">
                <span className="material-symbols-outlined text-[18px]">upload</span>
                <span>رفع نسخة للمجمع</span>
                <input
                  type="file"
                  accept=".json"
                  onChange={handleUploadComplexBackup}
                  className="hidden"
                />
              </label>
              <button
                type="button"
                onClick={handleCopyComplexSchema}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md"
              >
                <span className="material-symbols-outlined text-[18px]">content_copy</span>
                <span>نسخ بنية JSON للمجمع</span>
              </button>
            </div>
          </section>

          {/* 5 Square Tabs Side-by-Side (Exact Order) */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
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
          {/* Compact 5-Tab Square Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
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
              {activeSection === 'mosques' && (
                <ComplexMosquesTab
                  complexId={complex.id}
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
      <LiveSyncToast state={syncState} />
    </div>
  );
};
