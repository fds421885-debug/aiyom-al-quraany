import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  formatIssuesForClipboard,
  getCopyableJsonGuide,
  JSON_SCHEMA_GUIDES,
  JSON_SCHEMA_TEMPLATES,
  JSON_SCOPE_META,
  JSON_SCOPE_ORDER,
  JsonImportReport,
  JsonImportScope,
} from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { ModalShell } from './ModalShell';

interface JsonSchemaGuideModalProps {
  open: boolean;
  onClose: () => void;
  allowScopeSelect?: boolean;
  initialScope?: JsonImportScope;
  onShowToast: (toast: ToastMessage) => void;
}

export const JsonSchemaGuideModal: React.FC<JsonSchemaGuideModalProps> = ({
  open,
  onClose,
  allowScopeSelect = false,
  initialScope = 'full_complex',
  onShowToast,
}) => {
  const [scope, setScope] = useState<JsonImportScope>(initialScope);
  const [copiedMode, setCopiedMode] = useState<'guide' | 'json' | null>(null);

  useEffect(() => {
    if (open) {
      setScope(initialScope);
      setCopiedMode(null);
    }
  }, [open, initialScope]);

  const guide = JSON_SCHEMA_GUIDES[scope];
  const template = JSON_SCHEMA_TEMPLATES[scope];
  const meta = JSON_SCOPE_META[scope];

  const handleCopy = async (kind: 'guide' | 'json') => {
    const text = kind === 'guide' ? getCopyableJsonGuide(scope) : template;
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedMode(kind);
      onShowToast({
        type: 'success',
        text:
          kind === 'guide'
            ? `تم نسخ شرح الإنشاء وبنية JSON (${meta.label}) بالكامل.`
            : `تم نسخ صيغة JSON (${meta.label}) للحافظة.`,
      });
      window.setTimeout(() => setCopiedMode(null), 2400);
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="دليل إنشاء وبنية ملف JSON"
      subtitle="شرح تفصيلي لكيفية تجهيز البيانات وصيغة JSON المعتمدة"
      maxWidthClass="max-w-3xl"
      closeOnBackdropClick
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopy('guide')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
            >
              <span className="material-symbols-outlined text-[18px]">
                {copiedMode === 'guide' ? 'check' : 'content_copy'}
              </span>
              <span>
                {copiedMode === 'guide' ? 'تم نسخ الشرح والبنية!' : 'نسخ البنية والشرح بالكامل'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleCopy('json')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90"
            >
              <span className="material-symbols-outlined text-[18px]">
                {copiedMode === 'json' ? 'check' : 'code'}
              </span>
              <span>{copiedMode === 'json' ? 'تم نسخ JSON!' : 'نسخ كود JSON فقط'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low"
          >
            إغلاق
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {allowScopeSelect && (
          <div className="flex flex-col gap-2">
            <span className="font-label text-label-md text-light-on-surface">
              اختر القسم الذي تريد نسخ بنيته (أو انسخ بنية المجمع كاملة):
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {JSON_SCOPE_ORDER.map((itemScope) => {
                const itemMeta = JSON_SCOPE_META[itemScope];
                const active = scope === itemScope;
                return (
                  <button
                    key={itemScope}
                    type="button"
                    onClick={() => {
                      setScope(itemScope);
                      setCopiedMode(null);
                    }}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-sm border text-right transition-colors ${
                      active
                        ? 'bg-light-primary text-light-on-primary border-light-primary'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface hover:border-light-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px] shrink-0">
                      {itemMeta.icon}
                    </span>
                    <span className="font-label text-label-md truncate">{itemMeta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="bg-info-container/35 border border-info-container rounded-md p-4 flex flex-col gap-3">
          <div className="flex items-start gap-2.5">
            <span className="material-symbols-outlined text-[22px] text-on-info-container shrink-0 mt-0.5">
              menu_book
            </span>
            <div className="flex flex-col gap-1 min-w-0">
              <h3 className="font-headline text-title-md text-light-on-surface">{guide.title}</h3>
              <p className="text-body-sm text-light-on-surface-variant">{guide.intro}</p>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 text-body-sm text-light-on-surface bg-light-surface-container-lowest/80 rounded p-3 border border-light-outline-variant/60">
            <strong className="font-label text-label-md text-light-primary mb-0.5">
              تفاصيل الحقول والخطوات:
            </strong>
            {guide.steps.map((step, i) => (
              <p key={i} className="leading-relaxed">
                {step}
              </p>
            ))}
          </div>

          <div className="flex flex-col gap-1 text-body-sm text-light-on-surface-variant">
            <strong className="font-label text-label-md text-light-on-surface">
              قواعد منع التكرار ومعالجة البيانات الناقصة:
            </strong>
            {guide.rules.map((rule, i) => (
              <p key={i} className="flex items-start gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-success shrink-0 mt-0.5">
                  verified
                </span>
                <span>{rule}</span>
              </p>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="font-label text-label-md text-light-on-surface">
              مثال وصيغة JSON المطلوبة ({meta.label}):
            </span>
            <span className="text-[11px] font-mono text-light-on-surface-variant">UTF-8 .json</span>
          </div>
          <pre
            dir="ltr"
            className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-3.5 text-xs font-mono text-light-on-surface overflow-x-auto max-h-72 leading-relaxed select-all text-left"
          >
            {template}
          </pre>
        </div>
      </div>
    </ModalShell>
  );
};

interface JsonUploadModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'create_complex' | 'scoped_complex';
  initialScope?: JsonImportScope;
  allowScopeSelect?: boolean;
  complexName?: string;
  busy?: boolean;
  onOpenGuide?: (scope: JsonImportScope) => void;
  onSubmitFile: (args: {
    scope: JsonImportScope;
    file: File;
    overrideComplexName?: string;
  }) => Promise<void>;
}

export const JsonUploadModal: React.FC<JsonUploadModalProps> = ({
  open,
  onClose,
  mode,
  initialScope = 'full_complex',
  allowScopeSelect = false,
  complexName,
  busy = false,
  onOpenGuide,
  onSubmitFile,
}) => {
  const [scope, setScope] = useState<JsonImportScope>(initialScope);
  const [overrideComplexName, setOverrideComplexName] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setScope(initialScope);
      setOverrideComplexName('');
    }
  }, [open, initialScope]);

  const meta = JSON_SCOPE_META[scope];

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onSubmitFile({
      scope,
      file,
      overrideComplexName: overrideComplexName.trim() || undefined,
    });
  };

  return (
    <ModalShell
      open={open}
      onClose={busy ? undefined : onClose}
      title={
        mode === 'create_complex'
          ? 'رفع ملف JSON لإنشاء مجمع من الصفر'
          : `رفع نسخة JSON — ${complexName || 'المجمع'}`
      }
      subtitle={
        mode === 'create_complex'
          ? 'يضيف المجمع ومساجده ومشرفيه ومعلميه وأولياء أموره وطلابه دفعة واحدة'
          : 'اختر نوع البيانات المراد استيرادها من ملف JSON'
      }
      maxWidthClass="max-w-2xl"
      closeOnBackdropClick={!busy}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          {onOpenGuide ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onOpenGuide(scope)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">content_copy</span>
              <span>عرض ونسخ بنية JSON ({meta.shortLabel})</span>
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low disabled:opacity-60"
          >
            إلغاء
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {mode === 'scoped_complex' && allowScopeSelect && (
          <div className="flex flex-col gap-2">
            <span className="font-label text-label-md text-light-on-surface">
              حدد نوع البيانات الموجودة في الملف:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {JSON_SCOPE_ORDER.map((itemScope) => {
                const itemMeta = JSON_SCOPE_META[itemScope];
                const active = scope === itemScope;
                return (
                  <button
                    key={itemScope}
                    type="button"
                    disabled={busy}
                    onClick={() => setScope(itemScope)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-sm border text-right transition-colors disabled:opacity-60 ${
                      active
                        ? 'bg-light-primary text-light-on-primary border-light-primary'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface hover:border-light-primary'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[18px] shrink-0">
                      {itemMeta.icon}
                    </span>
                    <span className="font-label text-label-md truncate">{itemMeta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="bg-light-surface-container-low border border-light-outline-variant rounded p-3.5 text-body-sm text-light-on-surface-variant flex flex-col gap-1.5">
          <strong className="font-label text-label-md text-light-on-surface">{meta.label}</strong>
          <p>{meta.description}</p>
          <p className="text-[12px] text-success">
            • يتم حذف السجلات المكررة المتطابقة 100% تلقائياً، وعرض أي اسم مكرر ببيانات مختلفة أو تنقصه بيانات مع قائمة قابلة للنسخ.
          </p>
        </div>

        {mode === 'create_complex' && (
          <label className="flex flex-col gap-1.5">
            <span className="font-label text-label-md text-light-on-surface">
              اسم المجمع (اختياري — يُؤخذ تلقائياً من حقل complexName داخل الملف إذا كان مكتوباً)
            </span>
            <input
              type="text"
              disabled={busy}
              value={overrideComplexName}
              onChange={(e) => setOverrideComplexName(e.target.value)}
              placeholder="اتركه فارغاً لاستخدام اسم المجمع الموجود داخل ملف JSON"
              className="w-full rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2.5 text-body-md"
            />
          </label>
        )}

        <div className="border-2 border-dashed border-light-outline-variant rounded-md p-6 text-center flex flex-col items-center gap-3 bg-light-surface-container-lowest">
          <div className="w-12 h-12 rounded-full bg-info-container text-on-info-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]">
              {busy ? 'hourglass_top' : 'upload_file'}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <strong className="font-headline text-title-md text-light-on-surface">
              {busy ? 'جاري فحص الملف واستيراد البيانات...' : `اختر ملف JSON (${meta.label})`}
            </strong>
            <span className="text-body-sm text-light-on-surface-variant">
              يدعم صيغة .json — يتم التحقق من كل سجل وفحص التكرارات والنواقص تلقائياً
            </span>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChange}
            disabled={busy}
            className="hidden"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-[18px]">upload</span>
            <span>{busy ? 'جاري الاستيراد...' : 'اختيار ملف JSON وبدء الرفع'}</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

interface JsonImportReportModalProps {
  report: JsonImportReport | null;
  onClose: () => void;
  onShowToast: (toast: ToastMessage) => void;
}

export const JsonImportReportModal: React.FC<JsonImportReportModalProps> = ({
  report,
  onClose,
  onShowToast,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'missing' | 'conflict'>('all');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (report) {
      setFilterKind('all');
      setCopied(false);
    }
  }, [report]);

  const filteredIssues = useMemo(() => {
    if (!report) return [];
    if (filterKind === 'missing') {
      return report.issues.filter((i) => i.issueKind === 'missing_fields');
    }
    if (filterKind === 'conflict') {
      return report.issues.filter(
        (i) => i.issueKind === 'duplicate_conflict' || i.issueKind === 'link_error'
      );
    }
    return report.issues;
  }, [report, filterKind]);

  if (!report) return null;

  const totalImported =
    report.importedCounts.manager +
    report.importedCounts.mosques +
    report.importedCounts.supervisors +
    report.importedCounts.teachers +
    report.importedCounts.parents +
    report.importedCounts.students;

  const missingCount = report.issues.filter((i) => i.issueKind === 'missing_fields').length;
  const conflictCount = report.issues.filter(
    (i) => i.issueKind === 'duplicate_conflict' || i.issueKind === 'link_error'
  ).length;

  const handleCopyIssues = async () => {
    const text = formatIssuesForClipboard(filteredIssues, report.complexName);
    try {
      await navigator.clipboard?.writeText(text);
      setCopied(true);
      onShowToast({
        type: 'success',
        text: `تم نسخ قائمة الأسماء (${filteredIssues.length}) مع بياناتها المتوفرة.`,
      });
      window.setTimeout(() => setCopied(false), 2400);
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  const countCards = [
    { label: 'مساجد مضافة', value: report.importedCounts.mosques },
    { label: 'حلقات منشأة', value: report.autoCreatedHalaqat },
    { label: 'مشرفون ومنسقون', value: report.importedCounts.supervisors },
    { label: 'معلمون', value: report.importedCounts.teachers },
    { label: 'أولياء أمور', value: report.importedCounts.parents },
    { label: 'طلاب', value: report.importedCounts.students },
    ...(report.importedCounts.manager > 0
      ? [{ label: 'مدير المجمع', value: report.importedCounts.manager }]
      : []),
  ].filter((c) => c.value > 0);

  return (
    <ModalShell
      open={Boolean(report)}
      onClose={onClose}
      title={`تقرير استيراد JSON — ${report.complexName}`}
      subtitle={
        report.createdComplex
          ? 'تم إنشاء المجمع واستيراد بياناته وفحص التكرارات والنواقص'
          : `ملخص نتائج الاستيراد (${JSON_SCOPE_META[report.scope].label})`
      }
      maxWidthClass="max-w-3xl"
      closeOnBackdropClick={false}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            موافق وإغلاق
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Top Summary Badges */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-md border border-success/30 bg-success-container/45 p-3.5 flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-success text-white flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">check_circle</span>
            </span>
            <div>
              <span className="text-body-sm text-light-on-surface-variant block">تمت إضافته بنجاح</span>
              <strong className="font-headline text-title-md text-light-on-surface tabular-nums">
                {totalImported} سجل
              </strong>
            </div>
          </div>

          <div className="rounded-md border border-info-container bg-info-container/40 p-3.5 flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-light-primary text-white flex items-center justify-center shrink-0">
              <span className="material-symbols-outlined text-[20px]">auto_delete</span>
            </span>
            <div>
              <span className="text-body-sm text-light-on-surface-variant block">
                مكرر متطابق 100% (حُذف)
              </span>
              <strong className="font-headline text-title-md text-light-on-surface tabular-nums">
                {report.exactDuplicatesRemoved} سجل
              </strong>
            </div>
          </div>

          <div
            className={`rounded-md border p-3.5 flex items-center gap-3 ${
              report.issues.length > 0
                ? 'border-warning/40 bg-warning-container/45'
                : 'border-light-outline-variant bg-light-surface-container-low'
            }`}
          >
            <span
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                report.issues.length > 0
                  ? 'bg-warning text-white'
                  : 'bg-light-surface-container text-light-on-surface-variant'
              }`}
            >
              <span className="material-symbols-outlined text-[20px]">
                {report.issues.length > 0 ? 'warning' : 'verified'}
              </span>
            </span>
            <div>
              <span className="text-body-sm text-light-on-surface-variant block">
                مكرر مختلف / بيانات ناقصة
              </span>
              <strong className="font-headline text-title-md text-light-on-surface tabular-nums">
                {report.issues.length} اسم
              </strong>
            </div>
          </div>
        </div>

        {/* Breakdown counts */}
        {countCards.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {countCards.map((c) => (
              <span
                key={c.label}
                className="px-3 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-body-sm text-light-on-surface font-label"
              >
                {c.label}: <strong className="font-mono tabular-nums text-light-primary">{c.value}</strong>
              </span>
            ))}
          </div>
        )}

        {/* Flagged Issues List + Copy Button Underneath */}
        {report.issues.length === 0 ? (
          <div className="rounded-md border border-success/25 bg-success-container/25 p-5 text-center flex flex-col items-center gap-2">
            <span className="material-symbols-outlined text-[32px] text-success">task_alt</span>
            <strong className="font-headline text-title-md text-light-on-surface">
              جميع السجلات مكتملة وسليمة دون أي نقص أو تعارض
            </strong>
            {report.exactDuplicatesRemoved > 0 && (
              <p className="text-body-sm text-light-on-surface-variant">
                تم اكتشاف وحذف {report.exactDuplicatesRemoved} سجل مكرر مطابق 100% تلقائياً.
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-col">
                <h3 className="font-headline text-title-md text-light-on-surface">
                  قائمة الأسماء المكررة (ببيانات مختلفة) أو الناقصة بياناتها
                </h3>
                <span className="text-body-sm text-light-on-surface-variant">
                  يظهر بجانب كل اسم جميع البيانات المتوفرة منه لتسهيل إكماله أو تعديله
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterKind('all')}
                  className={`px-2.5 py-1 rounded-sm font-label text-label-sm border ${
                    filterKind === 'all'
                      ? 'bg-light-primary text-light-on-primary border-light-primary'
                      : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
                  }`}
                >
                  الكل ({report.issues.length})
                </button>
                {missingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterKind('missing')}
                    className={`px-2.5 py-1 rounded-sm font-label text-label-sm border ${
                      filterKind === 'missing'
                        ? 'bg-light-primary text-light-on-primary border-light-primary'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    ناقص ({missingCount})
                  </button>
                )}
                {conflictCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilterKind('conflict')}
                    className={`px-2.5 py-1 rounded-sm font-label text-label-sm border ${
                      filterKind === 'conflict'
                        ? 'bg-light-primary text-light-on-primary border-light-primary'
                        : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    مكرر / تعارض ({conflictCount})
                  </button>
                )}
              </div>
            </div>

            <div className="border border-light-outline-variant rounded-md divide-y divide-light-outline-variant max-h-80 overflow-y-auto bg-light-surface-container-lowest">
              {filteredIssues.map((item, idx) => (
                <div key={item.id} className="p-3.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="font-mono text-label-sm text-light-on-surface-variant tabular-nums">
                        {idx + 1}.
                      </span>
                      <strong className="font-headline text-title-sm text-light-on-surface">
                        {item.name}
                      </strong>
                      <span className="px-2 py-0.5 rounded-sm bg-info-container text-on-info-container font-label text-[11px]">
                        {item.sectionLabel}
                      </span>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-sm font-label text-[11px] ${
                        item.issueKind === 'missing_fields'
                          ? 'bg-light-error-container text-light-on-error-container'
                          : 'bg-warning-container text-on-warning-container'
                      }`}
                    >
                      {item.issueKind === 'missing_fields'
                        ? 'بيانات ناقصة'
                        : item.issueKind === 'duplicate_conflict'
                        ? 'مكرر ببيانات مختلفة'
                        : 'تعذر الربط'}
                    </span>
                  </div>

                  <p className="text-body-sm text-light-error font-label">{item.reason}</p>

                  <div className="flex flex-wrap items-center gap-1.5 bg-light-surface-container-low rounded px-2.5 py-2 border border-light-outline-variant/60">
                    <span className="font-label text-[11px] text-light-on-surface-variant ml-1">
                      البيانات المتوفرة:
                    </span>
                    {item.availableFields.length === 0 ? (
                      <span className="text-[12px] text-light-on-surface-variant">
                        لا توجد بيانات إضافية متوفرة
                      </span>
                    ) : (
                      item.availableFields.map((f, fIdx) => (
                        <span
                          key={`${item.id}-${f.label}-${fIdx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-[12px] text-light-on-surface"
                        >
                          <span className="text-light-on-surface-variant">{f.label}:</span>
                          <span className="font-medium font-mono" dir="auto">
                            {f.value}
                          </span>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Copy button directly below the list */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-body-sm text-light-on-surface-variant">
                انسخ القائمة كاملةً لإكمال النواقص أو مراجعة التكرارات بسهولة.
              </span>
              <button
                type="button"
                onClick={handleCopyIssues}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90"
              >
                <span className="material-symbols-outlined text-[18px]">
                  {copied ? 'check' : 'content_copy'}
                </span>
                <span>{copied ? 'تم نسخ القائمة!' : `نسخ القائمة (${filteredIssues.length})`}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
};
