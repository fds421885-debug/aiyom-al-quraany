import React, { useMemo, useState } from 'react';
import {
  buildTelLink,
  buildWhatsAppLink,
  createHalqaWithMembers,
  createMosqueStudent,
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
    () => mosqueUsers.filter((u) => u.role === 'teacher'),
    [mosqueUsers]
  );
  const mosqueStudents = useMemo(
    () => mosqueUsers.filter((u) => u.role === 'student'),
    [mosqueUsers]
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

  const openAddStudent = (h: HalqaRecord) => {
    setAddStudentHalqa(h);
    setSName('');
    setSNid('');
    setSAge('');
    setSParentPhone('');
    setSTrack('5 أجزاء');
  };

  const handleSaveStudent = async () => {
    if (!addStudentHalqa) return;
    const parsedAge = Number(sAge);
    if (!sName.trim()) {
      onShowToast({ type: 'error', text: 'اسم الطالب إلزامي.' });
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
      onShowToast({
        type: 'error',
        text: 'عمر الطالب إلزامي (بين 4 و 80 سنة) للتوزيع المتقارب في العمر.',
      });
      return;
    }
    if (!/^\d{10}$/.test(sNid.trim())) {
      onShowToast({ type: 'error', text: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' });
      return;
    }
    if (!sParentPhone.trim() || sParentPhone.replace(/\D/g, '').length < 9) {
      onShowToast({ type: 'error', text: 'رقم جوال ولي الأمر إلزامي.' });
      return;
    }

    setBusy(true);
    const res = await createMosqueStudent({
      complexId,
      assignedComplex: complexName,
      mosqueId: mosque.id,
      name: sName,
      nationalId: sNid,
      age: parsedAge,
      parentPhone: sParentPhone,
      halqaId: addStudentHalqa.id,
      halqaName: addStudentHalqa.name,
      track: sTrack.trim() || '5 أجزاء',
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setAddStudentHalqa(null);
    await onRefresh();
    onShowToast({
      type: 'success',
      text: `تمت إضافة الطالب بعمر ${parsedAge} سنة إلى ${addStudentHalqa.name}.`,
    });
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

                <button
                  type="button"
                  onClick={() => openAddStudent(h)}
                  className="mt-auto px-3 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant hover:border-light-primary font-label text-label-md text-light-on-surface self-start transition-colors"
                >
                  + إضافة طالب
                </button>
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

      {/* Add Student Modal (Mandatory Age!) */}
      <ModalShell
        open={Boolean(addStudentHalqa)}
        onClose={() => setAddStudentHalqa(null)}
        title="إضافة طالب للحلقة"
        subtitle={addStudentHalqa ? `${addStudentHalqa.name} — ${mosque.name}` : undefined}
        maxWidthClass="max-w-md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddStudentHalqa(null)}
              className="px-4 py-2 min-h-[42px] rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveStudent}
              className="px-4 py-2 min-h-[42px] rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {busy ? 'جارٍ الإضافة...' : 'إضافة الطالب'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="sm:col-span-2 flex flex-col gap-1">
              <span className="font-label text-label-md">اسم الطالب *</span>
              <input
                type="text"
                value={sName}
                onChange={(e) => setSName(e.target.value)}
                placeholder="الاسم الثلاثي أو الرباعي"
                className="min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">العمر (إلزامي) *</span>
              <input
                type="number"
                min={4}
                max={80}
                required
                value={sAge}
                onChange={(e) => setSAge(e.target.value)}
                placeholder="مثال: 13"
                className="min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">رقم الهوية (10 أرقام) *</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={sNid}
                onChange={(e) => setSNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10xxxxxxxx"
                dir="ltr"
                className="min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
              />
            </label>
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">جوال ولي الأمر *</span>
              <PhoneInput
                value={sParentPhone}
                onChange={setSParentPhone}
                placeholder="05xxxxxxxx"
                required
              />
            </div>
          </div>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">المسار (أجزاء أو أوجه)</span>
            <input
              type="text"
              value={sTrack}
              onChange={(e) => setSTrack(e.target.value)}
              placeholder="مثال: من الجزء 8 إلى 12 أو 7 أوجه من البقرة"
              className="min-h-[42px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
        </div>
      </ModalShell>

      {/* Detail Modal: Halqa / Teacher / Student */}
      <ModalShell
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={
          detail?.type === 'halqa'
            ? `${detail.halqa.name} — الأداء في اليوم القرآني`
            : detail?.type === 'teacher'
            ? detail.teacher.name
            : detail?.type === 'student'
            ? detail.student.name
            : ''
        }
        maxWidthClass={detail?.type === 'student' ? 'max-w-2xl' : 'max-w-lg'}
      >
        {detail?.type === 'halqa' &&
          (() => {
            const hStudents = studentsForHalqa(detail.halqa);
            const t = teacherForHalqa(detail.halqa);
            const present = hStudents.filter((s) => s.attendanceStatus === 'حاضر').length;
            const tested = hStudents.filter((s) => s.hasTested);
            const passed = tested.filter((s) => !s.failedParts || s.failedParts.length === 0).length;
            const scores = tested
              .map((s) => s.examScore)
              .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
            const avgScore =
              scores.length > 0
                ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)
                : '—';
            const completionPct =
              hStudents.length > 0 ? Math.round((tested.length / hStudents.length) * 100) : 0;

            return (
              <div className="flex flex-col gap-4 text-body-md">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                  <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
                    <span className="text-body-sm text-light-on-surface-variant block">الطلاب</span>
                    <strong className="font-mono text-title-md text-light-primary tabular-nums">
                      {present}/{hStudents.length}
                    </strong>
                  </div>
                  <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant">
                    <span className="text-body-sm text-light-on-surface-variant block">الإنجاز</span>
                    <strong className="font-mono text-title-md text-light-primary tabular-nums">
                      {completionPct}%
                    </strong>
                  </div>
                  <div className="p-3 rounded bg-success-container/60 border border-success/20">
                    <span className="text-body-sm text-on-success-container block">اجتازوا</span>
                    <strong className="font-mono text-title-md text-success tabular-nums">
                      {passed}
                    </strong>
                  </div>
                  <div className="p-3 rounded bg-info-container/60 border border-info/20">
                    <span className="text-body-sm text-on-info-container block">المتوسط</span>
                    <strong className="font-mono text-title-md text-light-primary tabular-nums">
                      {avgScore === '—' ? '—' : `${avgScore}%`}
                    </strong>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <strong>المعلم:</strong>
                  {t ? (
                    <span>
                      {t.name} ({t.attendanceStatus || '—'})
                    </span>
                  ) : (
                    <NoTeacherBadge compact />
                  )}
                </div>
                <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
                  نسبة الإنجاز {completionPct}% • {tested.length} مختبرين • {passed} اجتازوا اليوم القرآني.
                </div>
              </div>
            );
          })()}

        {detail?.type === 'teacher' &&
          (() => {
            const t = detail.teacher;
            const hStudents = studentsForHalqa(detail.halqa);
            const hostedStudents = allUsers.filter(
              (u) => u.role === 'student' && u.temporaryTeacherId === t.id
            );
            const testedCount = hStudents.filter((s) => s.hasTested).length;
            const scores = hStudents
              .map((s) => s.examScore)
              .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
            const avg =
              scores.length > 0
                ? `${(scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)}%`
                : '—';
            const wa = buildWhatsAppLink(t.phone);

            return (
              <div className="flex flex-col gap-3 text-body-md">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-label-md ${
                      t.attendanceStatus === 'حاضر'
                        ? 'bg-success-container text-on-success-container'
                        : t.attendanceStatus === 'متأخر'
                        ? 'bg-warning-container text-on-warning-container'
                        : 'bg-light-error-container text-light-on-error-container'
                    }`}
                  >
                    {t.attendanceStatus}
                  </span>
                  <span className="text-body-sm text-light-on-surface-variant font-mono">
                    الهوية: {t.nationalId}
                  </span>
                </div>
                <p>
                  <strong>الحلقة الأساسية:</strong> {detail.halqa.name} ({hStudents.length} طالب)
                </p>
                {hostedStudents.length > 0 && (
                  <p>
                    <strong>حلقة التوزيع (اليوم القرآني):</strong> حلقة{' '}
                    {hostedStudents[0]?.temporaryHalqaName || '—'} ({hostedStudents.length} طلاب)
                  </p>
                )}
                <div className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant text-body-sm">
                  اختبر من حلقته اليوم: <strong>{testedCount}</strong> • متوسط درجات الحلقة:{' '}
                  <strong className="font-mono text-success">{avg}</strong>
                </div>
                {t.phone && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {buildTelLink(t.phone) && (
                      <a
                        href={buildTelLink(t.phone)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-light-outline-variant font-label text-label-md text-light-primary"
                      >
                        <span className="material-symbols-outlined text-[16px]">call</span>
                        <span dir="ltr" className="tabular-nums">{t.phone}</span>
                      </a>
                    )}
                    {wa && (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-success-container text-on-success-container font-label text-label-md"
                      >
                        <span>واتساب</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

        {detail?.type === 'student' && (
          <div className="flex flex-col gap-4 text-body-md">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-body-sm bg-light-surface-container-low border border-light-outline-variant rounded p-3.5">
              <div>
                <strong>العمر:</strong> {detail.student.age ? `${detail.student.age} سنة` : 'غير مسجل'}
              </div>
              <div>
                <strong>الحلقة:</strong> {detail.halqa.name}
              </div>
              <div>
                <strong>المسار المرفوع:</strong> {detail.student.track || 'لم يُرفع بعد'}
              </div>
              <div>
                <strong>الحضور:</strong> {detail.student.attendanceStatus}
              </div>
              {detail.student.failedParts && detail.student.failedParts.length > 0 && (
                <div className="sm:col-span-2 text-light-error font-label">
                  الأجزاء/الأوجه المطلوب مراجعتها فقط: {detail.student.failedParts.join('، ')}
                </div>
              )}
            </div>
            <StudentEvaluationDetails student={detail.student} />
          </div>
        )}
      </ModalShell>
    </div>
  );
};
