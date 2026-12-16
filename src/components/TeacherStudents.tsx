import React, { useMemo, useState } from 'react';
import {
  buildTelLink,
  createMosqueStudent,
  deleteAccount,
  updateAccount,
} from '../services/platformService';
import { HalqaRecord, MosqueRecord, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';
import { PhoneInput } from './PhoneInput';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';

interface TeacherStudentsProps {
  complexId: string;
  mosque: MosqueRecord | null;
  originalHalqa: HalqaRecord | null;
  students: UserProfile[];
  addModalOpen: boolean;
  onCloseAddModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const TeacherStudents: React.FC<TeacherStudentsProps> = ({
  complexId,
  mosque,
  originalHalqa,
  students,
  addModalOpen,
  onCloseAddModal,
  onRefresh,
  onShowToast,
}) => {
  const [search, setSearch] = useState('');
  const [editingStudent, setEditingStudent] = useState<UserProfile | null>(null);
  const [statsStudent, setStatsStudent] = useState<UserProfile | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<UserProfile | null>(null);
  const [busy, setBusy] = useState(false);

  const [fName, setFName] = useState('');
  const [fAge, setFAge] = useState('');
  const [fNationalId, setFNationalId] = useState('');
  const [fParentPhone, setFParentPhone] = useState('');

  const isFormOpen = addModalOpen || editingStudent !== null;

  const openEdit = (stu: UserProfile) => {
    setEditingStudent(stu);
    setFName(stu.name);
    setFAge(stu.age ? String(stu.age) : '');
    setFNationalId(stu.nationalId || '');
    setFParentPhone(stu.parentPhone || '');
  };

  const closeForm = () => {
    setEditingStudent(null);
    setFName('');
    setFAge('');
    setFNationalId('');
    setFParentPhone('');
    onCloseAddModal();
  };

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.nationalId.includes(q) ||
        (s.track || '').toLowerCase().includes(q)
    );
  }, [students, search]);

  const handleSave = async () => {
    const cleanName = fName.trim();
    const ageNum = Number(fAge);
    if (!cleanName) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم الطالب.' });
      return;
    }
    if (!fAge.trim() || !Number.isFinite(ageNum) || ageNum < 4 || ageNum > 60) {
      onShowToast({ type: 'error', text: 'العمر حقل إلزامي (بين 4 و 60 سنة).' });
      return;
    }

    setBusy(true);
    if (editingStudent) {
      const res = await updateAccount(editingStudent.id, {
        name: cleanName,
        age: Math.round(ageNum),
        parentPhone: fParentPhone.trim(),
      });
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      onShowToast({ type: 'success', text: 'تم تحديث بيانات الطالب بنجاح.' });
    } else {
      const cleanNid = fNationalId.trim();
      if (!/^\d{10}$/.test(cleanNid)) {
        setBusy(false);
        onShowToast({
          type: 'error',
          text: 'يرجى إدخال رقم هوية وطنية صحيح مكوّن من 10 أرقام.',
        });
        return;
      }
      if (!mosque || !originalHalqa?.id) {
        setBusy(false);
        onShowToast({ type: 'error', text: 'يجب أن يكون حسابك مرتبطاً بمسجد وحلقة قبل إضافة الطلاب.' });
        return;
      }
      const res = await createMosqueStudent({
        complexId,
        mosqueId: mosque.id,
        halqaId: originalHalqa.id,
        halqaName: originalHalqa.name,
        name: cleanName,
        nationalId: cleanNid,
        age: Math.round(ageNum),
        parentPhone: fParentPhone.trim(),
      });
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      onShowToast({ type: 'success', text: 'تمت إضافة الطالب إلى حلقتك بنجاح.' });
    }

    closeForm();
    await onRefresh();
  };

  const handleDelete = async () => {
    if (!deletingStudent) return;
    setBusy(true);
    const res = await deleteAccount(deletingStudent.id);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeletingStudent(null);
    onShowToast({ type: 'success', text: 'تم حذف الطالب بنجاح.' });
    await onRefresh();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم الطالب أو رقم الهوية..."
            className="w-full pr-9 pl-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-md"
          />
        </div>
        <span className="text-body-sm text-light-on-surface-variant font-label">
          إجمالي طلاب الحلقة: <strong className="font-mono text-light-primary">{students.length}</strong>
        </span>
      </div>

      {filteredStudents.length === 0 ? (
        <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-8 text-center text-body-md text-light-on-surface-variant">
          {students.length === 0
            ? 'لا يوجد طلاب مسجلون في حلقتك بعد. اضغط «إضافة طالب» لبدء الإضافة.'
            : 'لا توجد نتائج مطابقة للبحث.'}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filteredStudents.map((stu) => {
            const scoreLabel =
              typeof stu.examScore === 'number'
                ? `${stu.examScore}% — ${stu.hasTested ? 'اختبر' : 'مسجّل'}`
                : typeof stu.outsideExamScore === 'number'
                ? `${stu.outsideExamScore}% (تقييم سابق)`
                : 'لم يختبر بعد';

            return (
              <article
                key={stu.id}
                onClick={() => setStatsStudent(stu)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div className="min-w-0">
                  <strong className="font-title text-title-md text-light-on-surface block truncate">
                    {stu.name}{' '}
                    {stu.age ? (
                      <span className="text-body-sm font-normal text-light-on-surface-variant">
                        ({stu.age} سنة)
                      </span>
                    ) : null}
                  </strong>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-body-sm mt-0.5">
                    <span className="text-light-primary font-label">{scoreLabel}</span>
                    {stu.track && (
                      <span className="text-light-on-surface-variant truncate max-w-[280px]">
                        • {stu.track}
                      </span>
                    )}
                    <span className="text-light-on-surface-variant">
                      • الحضور: {stu.attendanceStatus}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStatsStudent(stu);
                    }}
                    className="px-2.5 py-1 rounded-sm bg-light-surface-container-low border border-light-outline-variant text-light-on-surface font-label text-label-sm hover:border-light-primary"
                  >
                    الإحصائيات
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openEdit(stu);
                    }}
                    className="text-light-primary font-label text-label-md hover:underline"
                  >
                    تعديل
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeletingStudent(stu);
                    }}
                    className="text-light-error font-label text-label-md hover:underline"
                  >
                    حذف
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Edit Student Modal (Age Mandatory) */}
      <ModalShell
        open={isFormOpen}
        onClose={closeForm}
        title={editingStudent ? 'تعديل بيانات الطالب' : 'إضافة طالب جديد للحلقة'}
        subtitle="إدخال العمر إلزامي لتوزيع الطلاب المتقاربين عمرًا في اليوم القرآني."
        maxWidthClass="max-w-md"
      >
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">اسم الطالب *</span>
            <input
              type="text"
              value={fName}
              onChange={(e) => setFName(e.target.value)}
              placeholder="مثال: عبد الله بن سعد القحطاني"
              className="rounded-sm border border-light-outline-variant px-3 py-2 text-body-md"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">العمر (إلزامي) *</span>
            <input
              type="number"
              min={4}
              max={60}
              required
              value={fAge}
              onChange={(e) => setFAge(e.target.value)}
              placeholder="مثال: 12"
              className="rounded-sm border border-light-outline-variant px-3 py-2 font-mono text-body-md"
            />
          </label>

          {!editingStudent && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">رقم الهوية الوطنية (10 أرقام) *</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={fNationalId}
                onChange={(e) => setFNationalId(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10XXXXXXXX"
                className="rounded-sm border border-light-outline-variant px-3 py-2 font-mono text-body-md"
              />
            </label>
          )}

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">رقم جوال ولي الأمر (اختياري)</span>
            <PhoneInput
              value={fParentPhone}
              onChange={setFParentPhone}
              placeholder="05XXXXXXXX"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-light-outline-variant">
            <button
              type="button"
              onClick={closeForm}
              className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSave}
              className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {busy ? 'جارٍ الحفظ...' : 'حفظ'}
            </button>
          </div>
        </div>
      </ModalShell>

      {/* Full Student Statistics & Evaluations Modal */}
      <ModalShell
        open={statsStudent !== null}
        onClose={() => setStatsStudent(null)}
        title={statsStudent?.name || 'بيانات الطالب'}
        subtitle={
          statsStudent
            ? `الهوية: ${statsStudent.nationalId} • العمر: ${
                statsStudent.age ? `${statsStudent.age} سنة` : 'غير مسجّل'
              }`
            : undefined
        }
        maxWidthClass="max-w-2xl"
      >
        {statsStudent && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-body-sm">
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">العمر</span>
                <strong className="font-mono text-title-md text-light-on-surface">
                  {statsStudent.age ? `${statsStudent.age} سنة` : '—'}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">الحضور</span>
                <strong className="text-title-md text-light-primary">
                  {statsStudent.attendanceStatus}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">آخر نتيجة</span>
                <strong className="font-mono text-title-md text-success">
                  {typeof statsStudent.examScore === 'number'
                    ? `${statsStudent.examScore}%`
                    : typeof statsStudent.outsideExamScore === 'number'
                    ? `${statsStudent.outsideExamScore}%`
                    : '—'}
                </strong>
              </div>
              <div className="p-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant">
                <span className="text-light-on-surface-variant block">جوال ولي الأمر</span>
                {buildTelLink(statsStudent.parentPhone) ? (
                  <a
                    href={buildTelLink(statsStudent.parentPhone)}
                    dir="ltr"
                    className="font-mono text-body-sm text-light-primary underline tabular-nums inline-block"
                  >
                    {statsStudent.parentPhone}
                  </a>
                ) : (
                  <strong className="text-body-sm text-light-on-surface-variant">—</strong>
                )}
              </div>
            </div>

            {statsStudent.track && (
              <div className="p-3 rounded-sm bg-info-container/40 border border-light-primary/20 text-body-sm">
                <span className="font-label text-light-primary">المقرر / المسار الحالي: </span>
                <span className="text-light-on-surface">{statsStudent.track}</span>
              </div>
            )}

            <StudentEvaluationDetails student={statsStudent} />
          </div>
        )}
      </ModalShell>

      {/* Delete Confirmation */}
      <ConfirmModal
        open={deletingStudent !== null}
        title="حذف الطالب من الحلقة؟"
        description={`هل أنت متأكد من حذف الطالب «${deletingStudent?.name || ''}»؟ لا يمكن التراجع عن هذا الإجراء.`}
        confirmLabel="نعم، حذف"
        isBusy={busy}
        onCancel={() => setDeletingStudent(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
};
