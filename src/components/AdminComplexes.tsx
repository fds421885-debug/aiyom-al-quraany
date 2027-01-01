import React, { useCallback, useEffect, useState } from 'react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  createComplex,
  deleteComplex,
  fetchAllAccounts,
  fetchComplexes,
  smartImportFullComplexFromJson,
  updateComplex,
} from '../services/platformService';
import { ComplexRecord, UserProfile } from '../types';
import { getCopyableJsonGuide, JsonImportReport } from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import {
  JsonImportReportModal,
  JsonSchemaGuideModal,
  JsonUploadModal,
} from './JsonImportModals';
import { LiveAnimatedNumber } from './LiveAnimatedNumber';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { PhoneInput } from './PhoneInput';
import { MotherLinkButtons } from './MotherLinkButtons';
import { useRobustCopy } from './ManualCopyDialog';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import { countPeopleInRole, otherRolesNote, peopleInRole } from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

interface AdminComplexesProps {
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
  onOpenCreateModal: () => void;
  jsonUploadModalOpen: boolean;
  onCloseJsonUploadModal: () => void;
  onOpenJsonUploadModal: () => void;
  jsonGuideModalOpen: boolean;
  onCloseJsonGuideModal: () => void;
  onOpenJsonGuideModal: () => void;
  onOpenComplex: (complex: ComplexRecord) => void;
  onShowToast: (toast: ToastMessage) => void;
  onSchemaMissing: (missing: boolean) => void;
}

/** Multi-manager picker: a complex may have more than one manager. */
const ManagerCheckboxes: React.FC<{
  managers: UserProfile[];
  selected: string[];
  onChange: (ids: string[]) => void;
}> = ({ managers, selected, onChange }) => (
  <div className="flex max-h-48 flex-col gap-1 overflow-y-auto rounded-sm border border-light-outline-variant p-2">
    {managers.length === 0 && (
      <span className="px-2 py-1 text-body-sm text-light-on-surface-variant">
        لا يوجد مدراء مجمعات بعد — أضف مديرًا من رابط التسجيل.
      </span>
    )}
    {managers.map((m) => (
      <label key={m.id} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 hover:bg-light-surface-container-low">
        <input
          type="checkbox"
          checked={selected.includes(m.id)}
          onChange={(e) =>
            onChange(e.target.checked ? [...selected, m.id] : selected.filter((id) => id !== m.id))
          }
          className="rounded-sm accent-[#004352]"
        />
        <span className="min-w-0 flex-1 text-body-md">
          <span className="block truncate">{m.name}</span>
          <AlsoRolesNote user={m} currentRole="complex_manager" />
        </span>
        {m.assignedComplex && (
          <span className="shrink-0 text-body-sm text-light-on-surface-variant">{m.assignedComplex}</span>
        )}
      </label>
    ))}
  </div>
);

export const AdminComplexes: React.FC<AdminComplexesProps> = ({
  createModalOpen,
  onCloseCreateModal,
  onOpenCreateModal,
  jsonUploadModalOpen,
  onCloseJsonUploadModal,
  onOpenJsonUploadModal,
  jsonGuideModalOpen,
  onCloseJsonGuideModal,
  onOpenJsonGuideModal,
  onOpenComplex,
  onShowToast,
  onSchemaMissing,
}) => {
  const [complexes, setComplexes] = useState<ComplexRecord[]>([]);
  const [localAccounts, setLocalAccounts] = useState<UserProfile[]>([]);
  // Merged with القاعدة الأساسية: synced complex managers appear too,
  // and a complex may have more than one manager.
  const mergedAccounts = useMergedMotherPeople(localAccounts, { complexes });
  const managers = peopleInRole(mergedAccounts, 'complex_manager');
  const [loading, setLoading] = useState(true);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  // Create modal state
  const [newName, setNewName] = useState('');
  const [selectedMgrIds, setSelectedMgrIds] = useState<string[]>([]);
  const [showInlineMgr, setShowInlineMgr] = useState(false);
  const [inlineMgrName, setInlineMgrName] = useState('');
  const [inlineMgrNid, setInlineMgrNid] = useState('');
  const [inlineMgrPhone, setInlineMgrPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit modal state
  const [editingComplex, setEditingComplex] = useState<ComplexRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editMgrIds, setEditMgrIds] = useState<string[]>([]);

  // Delete modal state
  const [deletingComplex, setDeletingComplex] = useState<ComplexRecord | null>(null);

  // Smart JSON Import Report state
  const [jsonBusy, setJsonBusy] = useState(false);
  const [importReport, setImportReport] = useState<JsonImportReport | null>(null);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const [cRes, aRes] = await Promise.all([fetchComplexes(), fetchAllAccounts()]);
      if (!silent) setLoading(false);

      if (cRes.schemaMissing || aRes.schemaMissing) onSchemaMissing(true);
      if (cRes.error && !silent) onShowToast({ type: 'error', text: cRes.error });
      if (cRes.data) setComplexes(cRes.data);

      if (aRes.data) setLocalAccounts(aRes.data);
    },
    [onSchemaMissing, onShowToast]
  );

  useAutoRefreshOnReturn({
    onRefresh: () => loadData(true),
    triggerSync,
    completeSync,
    syncTitle: 'تحديث بيانات المجمعات...',
    syncSubtitle: 'مزامنة تلقائية عند العودة للتبويب',
    doneTitle: 'تم تحديث المجمعات لحظياً',
    doneSubtitle: 'تمت المزامنة مع قاعدة البيانات',
  });

  useEffect(() => {
    loadData(false);

    const sb = supabase;
    if (!sb) return;

    let timer: number | undefined;
    let hadDisconnect = false;
    const scheduleRefresh = (title = 'تحديث بيانات المجمعات...') => {
      triggerSync(title, 'جاري مزامنة قاعدة البيانات لحظياً');
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void loadData(true).finally(() => {
          completeSync('تم تحديث المجمعات لحظياً', 'تمت المزامنة بدون تحديث الصفحة');
        });
      }, 40);
    };

    const channel = sb
      .channel('admin-complexes-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users' },
        () => scheduleRefresh()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'complexes' },
        () => scheduleRefresh()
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
  }, [loadData, triggerSync, completeSync]);

  const handleCreateComplex = async () => {
    if (!newName.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم المجمع.' });
      return;
    }
    setSubmitting(true);
    const res = await createComplex(newName.trim(), selectedMgrIds);
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setNewName('');
    setShowInlineMgr(false);
    onCloseCreateModal();
    await loadData();
    onShowToast({ type: 'success', text: `تم إنشاء «${res.data?.name}» بنجاح.` });
  };

  const openEditModal = (c: ComplexRecord) => {
    setEditingComplex(c);
    setEditName(c.name);
    // All current managers (local + synced), not just the legacy pointer.
    const current = managers
      .filter((m) => m.complexId === c.id || m.assignedComplex === c.name || (c.managerIds ?? []).includes(m.id))
      .map((m) => m.id);
    setEditMgrIds(current.length ? current : c.managerId ? [c.managerId] : []);
  };

  const handleSaveEdit = async () => {
    if (!editingComplex) return;
    if (!editName.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم المجمع.' });
      return;
    }
    setSubmitting(true);
    const res = await updateComplex(editingComplex.id, editName.trim(), editMgrIds);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setEditingComplex(null);
    await loadData();
    onShowToast({ type: 'success', text: 'تم تعديل بيانات المجمع بنجاح.' });
  };

  const handleConfirmDelete = async () => {
    if (!deletingComplex) return;
    setSubmitting(true);
    const res = await deleteComplex(deletingComplex.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeletingComplex(null);
    await loadData();
    onShowToast({ type: 'success', text: 'تم حذف المجمع.' });
  };

  const handleJsonComplexUpload = async ({
    file,
    overrideComplexName,
  }: {
    file: File;
    overrideComplexName?: string;
  }) => {
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      setJsonBusy(true);
      const res = await smartImportFullComplexFromJson(parsed, { overrideComplexName });
      setJsonBusy(false);

      if (res.schemaMissing) onSchemaMissing(true);
      if (res.error || !res.data) {
        onShowToast({ type: 'error', text: res.error || 'تعذر استيراد ملف المجمع.' });
        return;
      }

      onCloseJsonUploadModal();
      await loadData();
      setImportReport(res.data);
      const totalAdded =
        res.data.importedCounts.manager +
        res.data.importedCounts.mosques +
        res.data.importedCounts.supervisors +
        res.data.importedCounts.teachers +
        res.data.importedCounts.parents +
        res.data.importedCounts.students;
      onShowToast({
        type: res.data.issues.length > 0 ? 'warning' : 'success',
        text: `تم إنشاء مجمع «${res.data.complexName}» واستيراد ${totalAdded} سجل.`,
      });
    } catch {
      setJsonBusy(false);
      onShowToast({ type: 'error', text: 'صيغة ملف JSON غير صالحة أو تعذر قراءتها.' });
    }
  };

  const { copy: copyRobust, manualCopyDialog } = useRobustCopy();
  const handleQuickCopyComplexGuide = () => {
    void copyRobust(getCopyableJsonGuide('full_complex'), 'دليل إنشاء المجمع').then(
      (copied) => {
        if (copied) {
          onShowToast({
            type: 'success',
            text: 'تم نسخ دليل إنشاء المجمع من الصفر وصيغة JSON المطلوبة.',
          });
        }
      },
    );
    onOpenJsonGuideModal();
  };

  if (loading) {
    return (
      <>
        <SectionSkeleton cardsCount={3} rowsCount={3} />
        <LiveSyncToast state={syncState} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {manualCopyDialog}
      {complexes.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-info-container text-on-info-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]">domain_add</span>
          </div>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد مجمعات مضافة حتى الآن
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            ابدأ بإنشاء أول مجمع قرآني يدوياً.
          </p>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>إنشاء مجمع جديد</span>
            </button>
          </div>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {complexes.map((c) => (
            <div
              key={c.id}
              className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4 hover:border-light-primary transition-colors duration-state-change"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-headline text-headline-sm text-light-on-surface truncate">
                    {c.name}
                  </h2>
                  <span className="text-body-sm text-light-on-surface-variant block mt-1">
                    مدراء المجمع:{' '}
                    <strong className="text-light-primary">
                      {(() => {
                        const cardManagers = managers.filter(
                          (m) => m.complexId === c.id || m.assignedComplex === c.name,
                        );
                        const labels = cardManagers.map((m) => {
                          const note = otherRolesNote(m, 'complex_manager');
                          return note ? `${m.name} (${note})` : m.name;
                        });
                        const extraNames = (c.managerNames ?? []).filter(
                          (n) => !cardManagers.some((m) => m.name === n),
                        );
                        return [...labels, ...extraNames].join('، ') || c.managerName || 'غير محدد';
                      })()}
                    </strong>
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(c)}
                    className="p-1.5 rounded-sm text-light-primary hover:bg-info-container/40"
                    aria-label="تعديل المجمع"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingComplex(c)}
                    className="p-1.5 rounded-sm text-light-error hover:bg-light-error-container/50"
                    aria-label="حذف المجمع"
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
              </div>

              {(() => {
                const cardPeople = mergedAccounts.filter(
                  (u) => u.complexId === c.id || u.assignedComplex === c.name,
                );
                const teachersCount = mergedAccounts.length
                  ? countPeopleInRole(cardPeople, 'teacher')
                  : c.teachersCount;
                const studentsCount = mergedAccounts.length
                  ? countPeopleInRole(cardPeople, 'student')
                  : c.studentsCount;
                return (
              <div className="grid grid-cols-3 gap-2 text-center bg-light-surface-container-low rounded p-3">
                <div>
                  <strong className="block font-headline text-title-md tabular-nums">
                    <LiveAnimatedNumber value={c.mosquesCount} />
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant">مساجد</span>
                </div>
                <div>
                  <strong className="block font-headline text-title-md tabular-nums">
                    <LiveAnimatedNumber value={teachersCount} />
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant">معلمون</span>
                </div>
                <div>
                  <strong className="block font-headline text-title-md tabular-nums text-light-primary">
                    <LiveAnimatedNumber value={studentsCount} />
                  </strong>
                  <span className="text-body-sm text-light-on-surface-variant">طلاب</span>
                </div>
              </div>
                );
              })()}

              <button
                type="button"
                onClick={() => onOpenComplex(c)}
                className="w-full py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md text-center hover:bg-light-primary-container transition-colors duration-state-change"
              >
                فتح المجمع وإدارة أقسامه
              </button>
            </div>
          ))}
        </section>
      )}

      {/* Create Complex Modal (with inline Create Complex Manager) */}
      {createModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-lg w-full p-4 sm:p-6 flex flex-col gap-5 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                إنشاء مجمع جديد
              </h2>
              <button
                type="button"
                onClick={onCloseCreateModal}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="flex flex-col gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="font-label text-label-md text-light-on-surface">اسم المجمع</span>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="مثال: مجمع البيان القرآني"
                  className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2.5 text-body-md"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 flex-1 basis-[160px] font-label text-label-md text-light-on-surface">
                    اختر مدراء المجمع (يمكن اختيار أكثر من مدير)
                  </span>
                  <MotherLinkButtons createLabel="إضافة مدير مجمع" fixedRole="complex_manager" complexes={complexes} />
                </div>
                <ManagerCheckboxes
                  managers={managers}
                  selected={selectedMgrIds}
                  onChange={setSelectedMgrIds}
                />
              </div>

            </div>

            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={onCloseCreateModal}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreateComplex}
                className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                إنشاء المجمع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Complex Modal */}
      {editingComplex && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل بيانات المجمع
              </h2>
              <button
                type="button"
                onClick={() => setEditingComplex(null)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-light-outline-variant text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low font-label text-label-sm"
                aria-label="رجوع"
              >
                <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
                <span>رجوع</span>
              </button>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">اسم المجمع</span>
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">مدراء المجمع (يمكن اختيار أكثر من مدير)</span>
              <ManagerCheckboxes
                managers={managers}
                selected={editMgrIds}
                onChange={setEditMgrIds}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingComplex(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSaveEdit}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ التعديل
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deletingComplex}
        title="تأكيد حذف المجمع"
        description={`هل أنت متأكد من حذف «${deletingComplex?.name || ''}»؟ سيتم فك ارتباط الأعضاء وحذف مساجد المجمع.`}
        isBusy={submitting}
        onCancel={() => setDeletingComplex(null)}
        onConfirm={handleConfirmDelete}
      />

    </div>
  );
};
