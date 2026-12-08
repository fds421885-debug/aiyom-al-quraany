import React, { useEffect, useState } from 'react';
import {
  createEvaluationCriterion,
  deleteEvaluationCriterion,
  getSavedPassingPercentage,
  updateComplexPassingPercentage,
  updateEvaluationCriterion,
} from '../services/platformService';
import { CriterionMode, EvaluationCriterionRecord } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';

interface EduSupCriteriaProps {
  complexId: string;
  criteria: EvaluationCriterionRecord[];
  passingPercentage?: number;
  createModalOpen: boolean;
  onCloseCreateModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const CriterionPreviewWidget: React.FC<{
  mode: CriterionMode;
  maxValue: number;
  value: number;
  onChange: (v: number) => void;
}> = ({ mode, maxValue, value, onChange }) => {
  const safeMax = Math.max(1, Math.min(20, maxValue));

  if (mode === 'stars') {
    return (
      <div className="flex flex-wrap items-center gap-1" dir="ltr">
        {Array.from({ length: safeMax }).map((_, i) => {
          const starVal = i + 1;
          const active = starVal <= value;
          return (
            <button
              key={starVal}
              type="button"
              onClick={() => onChange(starVal)}
              className="p-1 rounded-sm hover:scale-110 transition-transform"
              aria-label={`${starVal} من ${safeMax}`}
            >
              <span
                className={`material-symbols-outlined text-[24px] ${
                  active ? 'text-warning' : 'text-light-outline-variant'
                }`}
                style={
                  active
                    ? { fontVariationSettings: "'FILL' 1, 'wght' 500, 'GRAD' 0, 'opsz' 24" }
                    : undefined
                }
              >
                star
              </span>
            </button>
          );
        })}
        <span className="ml-2 font-mono text-body-sm text-light-on-surface-variant tabular-nums">
          {value}/{safeMax}
        </span>
      </div>
    );
  }

  return (
    <div className="max-w-[200px]">
      <AppSelect
        value={String(value)}
        onChange={(v) => onChange(Number(v) || 0)}
        searchable={false}
        options={Array.from({ length: safeMax + 1 }).map((_, i) => ({
          value: String(i),
          label: `${i} من ${safeMax}`,
        }))}
      />
    </div>
  );
};

export const EduSupCriteria: React.FC<EduSupCriteriaProps> = ({
  complexId,
  criteria,
  passingPercentage,
  createModalOpen,
  onCloseCreateModal,
  onRefresh,
  onShowToast,
}) => {
  const [editingCriterion, setEditingCriterion] = useState<EvaluationCriterionRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<EvaluationCriterionRecord | null>(null);

  const [name, setName] = useState('');
  const [mode, setMode] = useState<CriterionMode>('numbers');
  const [maxValue, setMaxValue] = useState(5);
  const [modalPreviewVal, setModalPreviewVal] = useState(3);
  const [cardPreviewValues, setCardPreviewValues] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);

  const [passPct, setPassPct] = useState<number>(() =>
    getSavedPassingPercentage(complexId, passingPercentage)
  );
  const [savingPct, setSavingPct] = useState(false);

  useEffect(() => {
    setPassPct(getSavedPassingPercentage(complexId, passingPercentage));
  }, [complexId, passingPercentage]);

  const totalMaxCriteria = criteria.reduce((acc, c) => acc + c.maxValue, 0);
  const exampleTotal = totalMaxCriteria > 0 ? totalMaxCriteria : 80;
  const exampleMinScore = Math.ceil((exampleTotal * passPct) / 100);

  const handleSavePassPct = async () => {
    const clamped = Math.max(10, Math.min(100, Math.round(passPct)));
    setPassPct(clamped);
    setSavingPct(true);
    const res = await updateComplexPassingPercentage(complexId, clamped);
    setSavingPct(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تم اعتماد أقل درجة للنجاح بنسبة ${clamped}% في جميع اللجان.`,
    });
  };

  const formOpen = createModalOpen || Boolean(editingCriterion);

  const openEdit = (c: EvaluationCriterionRecord) => {
    setEditingCriterion(c);
    setName(c.name);
    setMode(c.mode);
    setMaxValue(c.maxValue);
    setModalPreviewVal(Math.min(c.maxValue, Math.max(1, Math.ceil(c.maxValue * 0.6))));
  };

  const closeForm = () => {
    setEditingCriterion(null);
    setName('');
    setMode('numbers');
    setMaxValue(5);
    setModalPreviewVal(3);
    onCloseCreateModal();
  };

  const handleSave = async () => {
    if (!name.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم معيار التقييم.' });
      return;
    }

    setSubmitting(true);
    const res = editingCriterion
      ? await updateEvaluationCriterion(editingCriterion.id, {
          name,
          mode,
          maxValue,
        })
      : await createEvaluationCriterion({
          complexId,
          name,
          mode,
          maxValue,
        });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    closeForm();
    await onRefresh();
    onShowToast({
      type: 'success',
      text: editingCriterion ? 'تم تعديل معيار التقييم بنجاح.' : 'تم إدراج معيار التقييم بنجاح.',
    });
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setSubmitting(true);
    const res = await deleteEvaluationCriterion(confirmDelete.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setConfirmDelete(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف معيار التقييم.' });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Minimum Passing Percentage Card */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[22px] text-success">verified</span>
            <h2 className="font-headline text-title-md text-light-on-surface">
              أقل درجة للنجاح في الاختبار (من 100%)
            </h2>
          </div>
          <p className="text-body-sm text-light-on-surface-variant">
            يجمع البرنامج جميع معايير التقييم تلقائياً لكل جزء أو وجه؛ مثال حي: مجموع المعايير{' '}
            <strong className="font-mono text-light-primary">{exampleTotal}</strong> ← ينجح الطالب من{' '}
            <strong className="font-mono text-success">{exampleMinScore}</strong> فأكثر ({passPct}%).
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 bg-light-surface-container-low border border-light-outline-variant rounded-sm px-3 py-1.5">
            <input
              type="number"
              min={10}
              max={100}
              value={passPct}
              onChange={(e) => setPassPct(Number(e.target.value) || 0)}
              aria-label="نسبة النجاح المئوية"
              className="w-16 bg-transparent border-0 p-0 text-center font-mono text-title-md font-bold text-light-primary focus:ring-0"
            />
            <span className="font-mono text-body-md text-light-on-surface-variant">%</span>
          </div>
          <button
            type="button"
            disabled={savingPct}
            onClick={handleSavePassPct}
            className="px-4 py-2.5 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            {savingPct ? 'جارٍ الحفظ...' : 'حفظ النسبة'}
          </button>
        </div>
      </section>

      {criteria.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[36px] text-light-primary">tune</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لم تُدرج معايير تقييم بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            أدرج معايير التقييم المعتمدة للجان الاختبار (مثل: الحفظ، التجويد، حسن الصوت) بنظام الأرقام أو النجوم.
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {criteria.map((c) => {
            const previewVal =
              cardPreviewValues[c.id] ?? Math.max(1, Math.ceil(c.maxValue * 0.8));

            return (
              <article
                key={c.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-headline text-title-md text-light-on-surface">{c.name}</h2>
                    <span className="text-body-sm text-light-on-surface-variant">
                      النمط: {c.mode === 'stars' ? 'نجوم' : 'أرقام'} • الحد الأقصى: {c.maxValue}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(c)}
                      className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-outline-variant text-light-primary font-label text-label-md hover:bg-light-surface-container-low"
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(c)}
                      className="px-3 py-1.5 min-h-[38px] rounded-sm border border-light-error/30 text-light-error font-label text-label-md hover:bg-light-error-container/30"
                    >
                      حذف
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2">
                  <span className="font-label text-label-sm text-light-on-surface-variant">
                    معاينة تفاعلية للمحكّم:
                  </span>
                  <CriterionPreviewWidget
                    mode={c.mode}
                    maxValue={c.maxValue}
                    value={previewVal}
                    onChange={(v) =>
                      setCardPreviewValues((prev) => ({ ...prev, [c.id]: v }))
                    }
                  />
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Create / Edit Criterion Modal */}
      <ModalShell
        open={formOpen}
        onClose={closeForm}
        title={editingCriterion ? 'تعديل معيار التقييم' : 'إدراج معيار تقييم جديد'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={closeForm}
              className="px-4 py-2 min-h-[44px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSave}
              className="px-4 py-2 min-h-[44px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {submitting ? 'جارٍ الحفظ...' : editingCriterion ? 'حفظ التعديل' : 'إدراج المعيار'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">اسم المعيار</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: جودة الحفظ / أحكام التجويد / حسن الأداء"
              className="min-h-[44px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">طريقة التقييم</span>
              <AppSelect
                value={mode}
                onChange={(val) => {
                  const next = val === 'stars' ? 'stars' : 'numbers';
                  setMode(next);
                  if (next === 'stars' && maxValue > 10) {
                    setMaxValue(5);
                    setModalPreviewVal(3);
                  }
                }}
                searchable={false}
                options={[
                  { value: 'numbers', label: 'أرقام (قائمة من 0 إلى الحد)' },
                  { value: 'stars', label: 'نجوم (تحديد تفاعلي)' },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">الحد الأعلى للدرجة</span>
              <AppSelect
                value={String(maxValue)}
                onChange={(v) => {
                  const num = Number(v) || 5;
                  setMaxValue(num);
                  setModalPreviewVal(Math.min(num, modalPreviewVal));
                }}
                searchable={false}
                options={(mode === 'stars'
                  ? [3, 4, 5, 7, 10]
                  : [3, 5, 10, 15, 20]
                ).map((n) => ({
                  value: String(n),
                  label: mode === 'stars' ? `${n} نجوم` : `${n} درجات`,
                }))}
              />
            </div>
          </div>

          <div className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant flex flex-col gap-2">
            <span className="font-label text-label-md text-light-primary">
              معاينة شكل المعيار في اللجنة:
            </span>
            <CriterionPreviewWidget
              mode={mode}
              maxValue={maxValue}
              value={modalPreviewVal}
              onChange={setModalPreviewVal}
            />
          </div>
        </div>
      </ModalShell>

      <ConfirmModal
        open={Boolean(confirmDelete)}
        title="حذف معيار التقييم"
        description={
          confirmDelete
            ? `هل أنت متأكد من حذف معيار «${confirmDelete.name}»؟`
            : ''
        }
        confirmLabel="حذف المعيار"
        isBusy={submitting}
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  );
};
