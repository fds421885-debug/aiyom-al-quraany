import React, { useMemo, useState } from 'react';
import { createMosque, deleteMosque, updateMosque } from '../services/platformService';
import { HalqaRecord, MosqueRecord, MosqueType, UserProfile } from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';

interface ComplexMosquesProps {
  complexId: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  addModalOpen: boolean;
  onOpenAddModal: () => void;
  onCloseAddModal: () => void;
  onEnterMosque: (mosque: MosqueRecord) => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

export const ComplexMosques: React.FC<ComplexMosquesProps> = ({
  complexId,
  mosques,
  halaqat,
  users,
  addModalOpen,
  onOpenAddModal,
  onCloseAddModal,
  onEnterMosque,
  onRefresh,
  onShowToast,
}) => {
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [mosqueType, setMosqueType] = useState<MosqueType>('مسجد رئيسي');
  const [branchName, setBranchName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [editing, setEditing] = useState<MosqueRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editLoc, setEditLoc] = useState('');
  const [editType, setEditType] = useState<MosqueType>('مسجد رئيسي');
  const [editBranch, setEditBranch] = useState('');

  const [deleting, setDeleting] = useState<MosqueRecord | null>(null);

  const mosqueMetrics = useMemo(() => {
    const map = new Map<
      string,
      { halaqat: number; teachers: number; students: number; attendancePct: number }
    >();

    for (const m of mosques) {
      const mHalaqat = halaqat.filter((h) => h.mosqueId === m.id);
      const halqaIds = new Set(mHalaqat.map((h) => h.id));
      const mTeachers = users.filter(
        (u) => u.role === 'teacher' && (u.mosqueId === m.id || (u.halqaId && halqaIds.has(u.halqaId)))
      );
      const mStudents = users.filter(
        (u) => u.role === 'student' && (u.mosqueId === m.id || (u.halqaId && halqaIds.has(u.halqaId)))
      );
      const present = mStudents.filter((s) => s.attendanceStatus === 'حاضر').length;
      const pct = mStudents.length > 0 ? Math.round((present / mStudents.length) * 100) : 0;

      map.set(m.id, {
        halaqat: mHalaqat.length,
        teachers: mTeachers.length,
        students: mStudents.length,
        attendancePct: pct,
      });
    }
    return map;
  }, [mosques, halaqat, users]);

  const handleCreate = async () => {
    if (!name.trim() || !location.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم المسجد وموقعه.' });
      return;
    }
    setSubmitting(true);
    const res = await createMosque({
      complexId,
      name,
      location,
      mosqueType,
      branchName: mosqueType === 'مسجد رئيسي' ? 'الجامع الرئيسي' : branchName || 'تابع للرئيسي',
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setName('');
    setLocation('');
    setMosqueType('مسجد رئيسي');
    setBranchName('');
    onCloseAddModal();
    await onRefresh();
    onShowToast({ type: 'success', text: `تمت إضافة «${res.data?.name}» للمجمع.` });
  };

  const openEdit = (m: MosqueRecord) => {
    setEditing(m);
    setEditName(m.name);
    setEditLoc(m.location);
    setEditType(m.mosqueType);
    setEditBranch(m.branchName);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    if (!editName.trim() || !editLoc.trim()) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم المسجد وموقعه.' });
      return;
    }
    setSubmitting(true);
    const res = await updateMosque(editing.id, {
      name: editName,
      location: editLoc,
      mosqueType: editType,
      branchName: editType === 'مسجد رئيسي' ? 'الجامع الرئيسي' : editBranch || 'تابع للرئيسي',
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setEditing(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم تحديث بيانات «${editName.trim()}».` });
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setSubmitting(true);
    const res = await deleteMosque(deleting.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeleting(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف المسجد.' });
  };

  return (
    <div className="flex flex-col gap-6">
      {mosques.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-info-container text-on-info-container flex items-center justify-center">
            <span className="material-symbols-outlined text-[26px]">mosque</span>
          </div>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد مساجد تابعة لهذا المجمع حتى الآن
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            أضف المسجد الرئيسي والمساجد التابعة له لإدارة حلقاتها ومعلميها وطلابها وإحصائياتها.
          </p>
          <button
            type="button"
            onClick={onOpenAddModal}
            className="mt-2 inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
          >
            <span className="material-symbols-outlined text-[18px]">add</span>
            <span>إضافة مسجد للمجمع</span>
          </button>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {mosques.map((m) => {
            const stats = mosqueMetrics.get(m.id) || {
              halaqat: 0,
              teachers: 0,
              students: 0,
              attendancePct: 0,
            };
            return (
              <article
                key={m.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col justify-between gap-4 hover:border-light-primary transition-colors duration-state-change"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="font-headline text-title-md text-light-on-surface truncate">
                      {m.name}
                    </h2>
                    <span className="text-body-sm text-light-on-surface-variant block mt-0.5">
                      {m.location} • {m.mosqueType}
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container font-label text-label-md tabular-nums shrink-0">
                    حضور {stats.attendancePct}%
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 py-2.5 px-3 rounded bg-light-surface-container-low text-center">
                  <div>
                    <strong className="block font-headline text-title-md tabular-nums">
                      {stats.halaqat}
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">حلقات</span>
                  </div>
                  <div>
                    <strong className="block font-headline text-title-md tabular-nums">
                      {stats.teachers}
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">معلمين</span>
                  </div>
                  <div>
                    <strong className="block font-headline text-title-md tabular-nums text-light-primary">
                      {stats.students}
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant">طالباً</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onEnterMosque(m)}
                    className="px-3.5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container transition-colors duration-state-change"
                  >
                    دخول للمسجد
                  </button>
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => openEdit(m)}
                      className="text-light-primary font-label text-label-md hover:underline"
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(m)}
                      className="text-light-error font-label text-label-md hover:underline"
                    >
                      حذف
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Add Mosque Modal */}
      {addModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                إضافة مسجد جديد للمجمع
              </h2>
              <button
                type="button"
                onClick={onCloseAddModal}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم المسجد</span>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: جامع أبي بكر الصديق"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">الحي / الموقع</span>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="مثال: حي النرجس"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">التصنيف</span>
                <select
                  value={mosqueType}
                  onChange={(e) => setMosqueType(e.target.value as MosqueType)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-2 pr-3 pl-8 text-body-md"
                >
                  <option value="مسجد رئيسي">المسجد الرئيسي</option>
                  <option value="تابع للمسجد الرئيسي">مسجد تابع للمسجد الرئيسي</option>
                </select>
              </label>
              {mosqueType === 'تابع للمسجد الرئيسي' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">اسم التابع / الملاحظة (اختياري)</span>
                  <input
                    type="text"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    placeholder="تابع للجامع الرئيسي"
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={onCloseAddModal}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleCreate}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
              >
                حفظ المسجد
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Mosque Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل بيانات المسجد
              </h2>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم المسجد</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">الحي / الموقع</span>
                <input
                  type="text"
                  value={editLoc}
                  onChange={(e) => setEditLoc(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">التصنيف</span>
                <select
                  value={editType}
                  onChange={(e) => setEditType(e.target.value as MosqueType)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-2 pr-3 pl-8 text-body-md"
                >
                  <option value="مسجد رئيسي">المسجد الرئيسي</option>
                  <option value="تابع للمسجد الرئيسي">مسجد تابع للمسجد الرئيسي</option>
                </select>
              </label>
              {editType === 'تابع للمسجد الرئيسي' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">اسم التابع / الملاحظة</span>
                  <input
                    type="text"
                    value={editBranch}
                    onChange={(e) => setEditBranch(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                </label>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setEditing(null)}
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
                حفظ التعديلات
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleting}
        title="تأكيد حذف المسجد"
        description={`هل أنت متأكد من حذف «${deleting?.name || ''}»؟ سيتم حذف حلقات المسجد المرتبطة به.`}
        isBusy={submitting}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
