import React, { useMemo, useState } from 'react';
import {
  buildTelLink,
  buildWhatsAppLink,
  createHalqaWithMembers,
  deleteHalqaWithDisposition,
  updateHalqaWithMembers,
} from '../services/platformService';
import {
  HalqaDeleteDisposition,
  HalqaRecord,
  MosqueRecord,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { NoTeacherBadge } from './NoTeacherBadge';
import { PhoneInput } from './PhoneInput';
import { StudentEvaluationDetails } from './StudentEvaluationDetails';
import { MotherLinkButtons } from './MotherLinkButtons';
import { peopleInRole } from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

interface EduCoordHalaqatProps {
  complexId: string;
  complexName: string;
  mosque: MosqueRecord;
  mosqueHalaqat: HalqaRecord[];
  mosqueUsers: UserProfile[];
  allUsers: UserProfile[];
  addHalqaModalOpen: boolean;
  onCloseAddHalqaModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

type DetailModalState =
  | { type: 'halqa'; halqa: HalqaRecord }
  | { type: 'teacher'; teacher: UserProfile; halqa: HalqaRecord }
  | { type: 'student'; student: UserProfile; halqa: HalqaRecord }
  | null;

export const EduCoordHalaqat: React.FC<EduCoordHalaqatProps> = ({
  complexId,
  complexName,
  mosque,
  mosqueHalaqat,
  mosqueUsers,
  allUsers,
  addHalqaModalOpen,
  onCloseAddHalqaModal,
  onRefresh,
  onShowToast,
}) => {
  const [editingHalqa, setEditingHalqa] = useState<HalqaRecord | null>(null);
  const [hName, setHName] = useState('');
  const [hTeacherId, setHTeacherId] = useState('');

  const [deletingHalqa, setDeletingHalqa] = useState<HalqaRecord | null>(null);
  const [delDisposition, setDelDisposition] = useState<HalqaDeleteDisposition>('keep');

  const [addStudentHalqa, setAddStudentHalqa] = useState<HalqaRecord | null>(null);
  const [sName, setSName] = useState('');
  const [sNid, setSNid] = useState('');
  const [sAge, setSAge] = useState('');
  const [sParentPhone, setSParentPhone] = useState('');
  const [sTrack, setSTrack] = useState('5 أجزاء');

  const [detail, setDetail] = useState<DetailModalState>(null);
  const [busy, setBusy] = useState(false);

  const mosqueTeachers = useMemo(
    () => peopleInRole(mosqueUsers, 'teacher', mosqueHalaqat),
    [mosqueUsers, mosqueHalaqat]
  );
  const mosqueStudents = useMemo(
    () => peopleInRole(mosqueUsers, 'student', mosqueHalaqat),
    [mosqueUsers, mosqueHalaqat]
  );
  const userById = useMemo(() => new Map(allUsers.map((u) => [u.id, u])), [allUsers]);

  const studentsForHalqa = (h: HalqaRecord) =>
    mosqueStudents.filter((s) => s.halqaId === h.id || s.halqaName === h.name);

  const teacherForHalqa = (h: HalqaRecord) =>
    (h.teacherId && userById.get(h.teacherId)) ||
    mosqueTeachers.find((t) => t.halqaId === h.id) ||
    null;

  const halqaFormOpen = addHalqaModalOpen || Boolean(editingHalqa);

  const openEditHalqa = (h: HalqaRecord) => {
    setEditingHalqa(h);
    setHName(h.name);
    setHTeacherId(teacherForHalqa(h)?.id || '');
  };

  const closeHalqaForm = () => {
    setEditingHalqa(null);
    setHName('');
    setHTeacherId('');
    onCloseAddHalqaModal();
  };

  const handleSaveHalqa = async () => {
    const cleanName = hName.trim();
    if (!cleanName) {
      onShowToast({ type: 'error', text: 'يرجى إدخال اسم الحلقة.' });
      return;
    }
    setBusy(true);
    const res = editingHalqa
      ? await updateHalqaWithMembers(editingHalqa.id, {
          mosqueId: mosque.id,
          name: cleanName,
          teacherId: hTeacherId || null,
          studentIds: studentsForHalqa(editingHalqa).map((s) => s.id),
        })
      : await createHalqaWithMembers({
          complexId,
          mosqueId: mosque.id,
          name: cleanName,
          teacherId: hTeacherId || null,
          studentIds: [],
        });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    closeHalqaForm();
    await onRefresh();
    onShowToast({
      type: 'success',
      text: editingHalqa ? 'تم تحديث بيانات الحلقة.' : 'تمت إضافة الحلقة بنجاح.',
    });
  };

  const handleConfirmDeleteHalqa = async () => {
    if (!deletingHalqa) return;
    setBusy(true);
    const res = await deleteHalqaWithDisposition(deletingHalqa.id, delDisposition);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeletingHalqa(null);
    setDelDisposition('keep');
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف الحلقة بنجاح.' });
  };

  return (
    <div className="flex flex-col gap-5">
      {mosqueHalaqat.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center flex flex-col items-center gap-3">
          <span className="material-symbols-outlined text-[38px] text-light-primary">menu_book</span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            لا توجد حلقات مسجلة في {mosque.name} بعد
          </h2>
          <p className="text-body-md text-light-on-surface-variant max-w-md">
            اضغط على زر «إضافة حلقة» في أعلى الصفحة لإنشاء حلقات مسجدك وربط المعلمين والطلاب بها.
          </p>
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {mosqueHalaqat.map((h) => {
            const teacher = teacherForHalqa(h);
            const hStudents = studentsForHalqa(h);
            return (
              <article
                key={h.id}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => setDetail({ type: 'halqa', halqa: h })}
                      className="font-headline text-title-md text-light-on-surface hover:text-light-primary text-right block truncate max-w-full transition-colors"
                    >
                      {h.name}
                    </button>
                    {teacher ? (
                      <button
                        type="button"
                        onClick={() => setDetail({ type: 'teacher', teacher, halqa: h })}
                        className="text-body-sm text-light-primary hover:underline text-right mt-0.5 block truncate max-w-full"
                      >
                        {teacher.name}
                        <AlsoRolesNote user={teacher} currentRole="teacher" halaqat={mosqueHalaqat} />
                      </button>
                    ) : (
                      <NoTeacherBadge compact className="mt-1" />
                    )}
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditHalqa(h)}
                      className="text-light-primary hover:underline font-label text-label-md"
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletingHalqa(h)}
                      className="text-light-error hover:underline font-label text-label-md"
                    >
                      حذف
                    </button>
                  </div>
                </div>

                {/* Vertical timeline line with circular dots for each student */}
                <div className="mr-2 border-r-2 border-light-primary/35 flex flex-col gap-1">
                  {hStudents.length === 0 ? (
                    <span className="pr-4 py-1 text-body-sm text-light-on-surface-variant">
                      لا يوجد طلاب بعد
                    </span>
                  ) : (
                    hStudents.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setDetail({ type: 'student', student: s, halqa: h })}
                        className="relative flex items-center justify-between gap-2 text-right py-1.5 pr-4 hover:text-light-primary group transition-colors"
                      >
                        <span
                          className={`absolute -right-[7px] w-3 h-3 rounded-full border-2 border-light-surface-container-lowest group-hover:scale-110 transition-transform ${
                            s.hasTested
                              ? s.failedParts && s.failedParts.length > 0
                                ? 'bg-light-error'
                                : 'bg-success'
                              : 'bg-light-primary'
                          }`}
                        />
                        <span className="text-body-md font-medium truncate">
                          {s.name}{' '}
                          <AlsoRolesNote user={s} currentRole="student" halaqat={mosqueHalaqat} />
                          {s.age ? (
                            <span className="text-body-sm text-light-on-surface-variant font-normal">
                              ({s.age} سنة)
                            </span>
                          ) : null}
                        </span>
                        {s.hasTested && typeof s.examScore === 'number' && (
                          <span
                            className={`font-mono text-[11px] shrink-0 tabular-nums ${
                              s.failedParts && s.failedParts.length > 0
                                ? 'text-light-error'
                                : 'text-success'
                            }`}
                          >
                            {Math.round(s.examScore)}%
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>

                <MotherLinkButtons createLabel="تسجيل طالب" fixedRole="student" complexId={complexId} complexName={complexName} mosqueId={mosque.id} mosqueName={mosque.name} circleId={h.id} circleName={h.name} className="w-full [&>*]:w-full" />
              </article>
            );
          })}
        </section>
      )}

      {/* Add / Edit Halqa Modal */}
      <ModalShell
        open={halqaFormOpen}
        onClose={closeHalqaForm}
        title={editingHalqa ? 'تعديل الحلقة' : 'إضافة حلقة جديدة'}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={closeHalqaForm}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveHalqa}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {busy ? 'جارٍ الحفظ...' : 'حفظ'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">اسم الحلقة *</span>
            <input
              type="text"
              value={hName}
              onChange={(e) => setHName(e.target.value)}
              placeholder="مثال: حلقة الإتقان"
              className="min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">المعلم المسؤول</span>
            <AppSelect
              value={hTeacherId}
              onChange={setHTeacherId}
              searchable
              placeholder="اختر معلماً من مسجدك..."
              options={[
                { value: '', label: '— بدون معلم حالياً —' },
                ...mosqueTeachers.map((t) => ({
                  value: t.id,
                  label: t.name,
                  subLabel: t.attendanceStatus,
                })),
              ]}
            />
          </div>
        </div>
      </ModalShell>

      {/* Delete Halqa Disposition Modal */}
      <ModalShell
        open={Boolean(deletingHalqa)}
        onClose={() => setDeletingHalqa(null)}
        title="حذف الحلقة وتحديد مصير الأعضاء"
        subtitle={deletingHalqa ? `حذف «${deletingHalqa.name}»` : undefined}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDeletingHalqa(null)}
              className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDeleteHalqa}
              className="px-4 py-2 rounded-sm bg-light-error text-light-on-error font-label text-label-md disabled:opacity-60"
            >
              تنفيذ الحذف
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-2 text-body-md">
          {(
            [
              ['keep', 'حذف الحلقة فقط وإبقاء حسابات الطلاب والمعلم'],
              ['students', 'حذف الحلقة مع طلابها فقط'],
              ['teacher', 'حذف الحلقة مع معلمها فقط'],
              ['all', 'حذف الحلقة مع طلابها ومعلمها'],
            ] as const
          ).map(([val, label]) => (
            <label
              key={val}
              className="flex items-center gap-2 p-2.5 rounded border border-light-outline-variant cursor-pointer"
            >
              <input
                type="radio"
                name="coord-halqa-del"
                checked={delDisposition === val}
                onChange={() => setDelDisposition(val)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </ModalShell>

    </div>
  );
};
