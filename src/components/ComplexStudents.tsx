import React, { useEffect, useMemo, useState } from 'react';
import { normalizeQuranHeading } from '../data/madinahMushafData';
import {
  createAccount,
  createHalqaWithMembers,
  deleteAccount,
  isValidPhoneInput,
  transferOrUpdateStudent,
  updateAccount,
} from '../services/platformService';
import {
  HalqaRecord,
  MosqueRecord,
  QuranCommitteeRecord,
  QuranDayMode,
  UserProfile,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';
import { PhoneInput } from './PhoneInput';
import { MotherLinkButtons } from './MotherLinkButtons';
import { useMotherSyncOnMount } from '../hooks/useMotherSync';

interface ComplexStudentsProps {
  complexId?: string;
  complexName?: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  defaultMode?: QuranDayMode;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const HALQA_BORDER_COLORS = [
  'border-r-4 border-r-light-primary',
  'border-r-4 border-r-success',
  'border-r-4 border-r-brand-terracotta',
  'border-r-4 border-r-warning',
];

export const ComplexStudents: React.FC<ComplexStudentsProps> = ({
  complexId,
  complexName,
  mosques,
  halaqat,
  committees,
  users,
  defaultMode = 'outside',
  onRefresh,
  onShowToast,
}) => {
  const [mode, setMode] = useState<QuranDayMode>(defaultMode);
  const [mosqueFilter, setMosqueFilter] = useState('');
  const [halqaFilter, setHalqaFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);
  // Mother-platform sync catch-up on admin screen load (no-op when env unset).
  useMotherSyncOnMount();

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const [detailStudent, setDetailStudent] = useState<UserProfile | null>(null);

  // Add student modal state
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNid, setNewNid] = useState('');
  const [newAge, setNewAge] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newParentPhone, setNewParentPhone] = useState('');
  const [newParentNid, setNewParentNid] = useState('');
  const [newMosqueId, setNewMosqueId] = useState('');
  const [newHalqaId, setNewHalqaId] = useState('');
  const [newCreateHalqa, setNewCreateHalqa] = useState(false);
  const [newCustomHalqaName, setNewCustomHalqaName] = useState('');
  const [newTrack, setNewTrack] = useState('');

  // Edit / transfer student modal state
  const [editingStudent, setEditingStudent] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editAge, setEditAge] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editParentPhone, setEditParentPhone] = useState('');
  const [editTrack, setEditTrack] = useState('');
  const [editMosqueId, setEditMosqueId] = useState('');
  const [editHalqaId, setEditHalqaId] = useState('');
  const [editCreateHalqa, setEditCreateHalqa] = useState(false);
  const [editCustomHalqaName, setEditCustomHalqaName] = useState('');
  const [editCommitteeId, setEditCommitteeId] = useState('');

  const [deletingStudent, setDeletingStudent] = useState<UserProfile | null>(null);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);

  const halqaColorMap = useMemo(() => {
    const map = new Map<string, string>();
    halaqat.forEach((h, idx) => {
      map.set(h.id, HALQA_BORDER_COLORS[idx % HALQA_BORDER_COLORS.length]);
    });
    return map;
  }, [halaqat]);

  const students = useMemo(() => {
    const base = users.filter((u) => u.role === 'student');
    return base
      .filter((s) => {
        const sMosqueId = s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
        const matchM = !mosqueFilter || sMosqueId === mosqueFilter;
        const matchH = !halqaFilter || s.halqaId === halqaFilter;
        return matchM && matchH;
      })
      .sort((a, b) => (a.halqaId || '').localeCompare(b.halqaId || ''));
  }, [users, mosqueFilter, halqaFilter, halqaById]);

  const resolvedComplexId = complexId || mosques[0]?.complexId || '';

  const openAddModal = () => {
    const defaultMosqueId = mosqueFilter || mosques[0]?.id || '';
    const firstHalqa = halaqat.find((h) => h.mosqueId === defaultMosqueId);
    setNewName('');
    setNewNid('');
    setNewAge('');
    setNewPhone('');
    setNewParentPhone('');
    setNewParentNid('');
    setNewMosqueId(defaultMosqueId);
    setNewHalqaId(firstHalqa?.id || '');
    setNewCreateHalqa(Boolean(defaultMosqueId && !firstHalqa));
    setNewCustomHalqaName('');
    setNewTrack('');
    setAddOpen(true);
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newName.trim();
    const cleanNid = newNid.replace(/\D/g, '').trim();
    const parsedAge = Number(newAge);

    if (!cleanName) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم الطالب.' });
      return;
    }
    if (!/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' });
      return;
    }
    if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
      onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
      return;
    }
    if (newPhone.trim() && !isValidPhoneInput(newPhone)) {
      onShowToast({ type: 'error', text: 'رقم جوال الطالب غير صحيح.' });
      return;
    }
    if (newParentPhone.trim() && !isValidPhoneInput(newParentPhone)) {
      onShowToast({ type: 'error', text: 'رقم جوال ولي الأمر غير صحيح.' });
      return;
    }
    const cleanParentNid = newParentNid.replace(/\D/g, '').trim();
    if (cleanParentNid && !/^\d{10}$/.test(cleanParentNid)) {
      onShowToast({ type: 'error', text: 'رقم هوية ولي الأمر يجب أن يتكون من 10 أرقام.' });
      return;
    }
    if (!newMosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي للطالب.' });
      return;
    }
    if (newCreateHalqa) {
      if (!newCustomHalqaName.trim()) {
        onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
        return;
      }
    } else if (!newHalqaId) {
      onShowToast({ type: 'error', text: 'اختيار الحلقة شرط إلزامي للطالب.' });
      return;
    }

    setSubmitting(true);
    let targetHalqaId = newHalqaId;
    let targetHalqaName = halqaById.get(newHalqaId)?.name || null;
    if (newCreateHalqa) {
      const hRes = await createHalqaWithMembers({
        complexId: resolvedComplexId,
        mosqueId: newMosqueId,
        name: newCustomHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setSubmitting(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
    }

    const res = await createAccount({
      name: cleanName,
      nationalId: cleanNid,
      age: Math.round(parsedAge),
      phone: newPhone.trim(),
      parentPhone: newParentPhone.trim(),
      parentNationalId: newParentNid.replace(/\D/g, '').trim() || null,
      role: 'student',
      roleTitle: 'طالب',
      complexId: resolvedComplexId || null,
      assignedComplex: complexName || null,
      mosqueId: newMosqueId,
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
      track: newTrack.trim() || null,
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setAddOpen(false);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم إضافة الطالب «${cleanName}» بنجاح.` });
  };

  const openEdit = (s: UserProfile) => {
    const resolvedM =
      s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : '') || mosques[0]?.id || '';
    const hasHalqaInM = halaqat.some((h) => h.mosqueId === resolvedM);
    setEditingStudent(s);
    setEditName(s.name);
    setEditNid(s.nationalId);
    setEditAge(typeof s.age === 'number' ? String(s.age) : '');
    setEditPhone(s.phone || '');
    setEditParentPhone(s.parentPhone || '');
    setEditTrack(s.track || '');
    setEditMosqueId(resolvedM);
    setEditHalqaId(s.halqaId || halaqat.find((h) => h.mosqueId === resolvedM)?.id || '');
    setEditCreateHalqa(Boolean(resolvedM && !hasHalqaInM));
    setEditCustomHalqaName('');
    setEditCommitteeId(s.quranCommitteeId || '');
  };

  const handleSaveEdit = async () => {
    if (!editingStudent) return;
    const cleanName = editName.trim();
    const cleanNid = editNid.replace(/\D/g, '').trim();
    if (!cleanName) {
      onShowToast({ type: 'error', text: 'يرجى كتابة اسم الطالب.' });
      return;
    }
    if (!/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.' });
      return;
    }
    const parsedAge = editAge.trim() ? Number(editAge) : editingStudent.age ?? null;
    if (parsedAge !== null && (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80)) {
      onShowToast({ type: 'error', text: 'عمر الطالب يجب أن يكون بين 4 و 80 سنة.' });
      return;
    }
    if (editPhone.trim() && !isValidPhoneInput(editPhone)) {
      onShowToast({ type: 'error', text: 'رقم جوال الطالب غير صحيح.' });
      return;
    }
    if (editParentPhone.trim() && !isValidPhoneInput(editParentPhone)) {
      onShowToast({ type: 'error', text: 'رقم جوال ولي الأمر غير صحيح.' });
      return;
    }
    if (!editMosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي للطالب.' });
      return;
    }
    if (editCreateHalqa) {
      if (!editCustomHalqaName.trim()) {
        onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
        return;
      }
    } else if (!editHalqaId) {
      onShowToast({ type: 'error', text: 'اختيار الحلقة شرط إلزامي للطالب.' });
      return;
    }

    setSubmitting(true);
    let targetHalqaId = editHalqaId;
    let targetHalqaName = halqaById.get(editHalqaId)?.name || null;
    if (editCreateHalqa) {
      const hRes = await createHalqaWithMembers({
        complexId: resolvedComplexId,
        mosqueId: editMosqueId,
        name: editCustomHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setSubmitting(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
    }

    const chosenCommittee = editCommitteeId ? committeeById.get(editCommitteeId) : undefined;
    const resolvedMosque =
      (targetHalqaId && halqaById.get(targetHalqaId)?.mosqueId) || editMosqueId;

    const [uRes, tRes] = await Promise.all([
      updateAccount(editingStudent.id, {
        name: cleanName,
        nationalId: cleanNid,
        age: parsedAge !== null ? Math.round(parsedAge) : null,
        phone: editPhone.trim(),
        parentPhone: editParentPhone.trim(),
        track: editTrack.trim() || null,
        mosqueId: resolvedMosque,
        halqaId: targetHalqaId,
        halqaName: targetHalqaName,
      }),
      transferOrUpdateStudent(editingStudent.id, {
        name: cleanName,
        halqaId: targetHalqaId,
        mosqueId: resolvedMosque,
        halqaName: targetHalqaName,
        quranCommitteeId: editCommitteeId || null,
        assignedCommittee: chosenCommittee?.name || null,
      }),
    ]);
    setSubmitting(false);

    const errMsg = uRes.error || tRes.error;
    if (errMsg) {
      onShowToast({ type: 'error', text: errMsg });
      return;
    }

    setEditingStudent(null);
    await onRefresh();
    onShowToast({ type: 'success', text: `تم حفظ تعديل ونقل الطالب «${cleanName}».` });
  };

  const handleConfirmDelete = async () => {
    if (!deletingStudent) return;
    setSubmitting(true);
    const res = await deleteAccount(deletingStudent.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeletingStudent(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف الطالب.' });
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Mode Toggle & Filters */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode('outside')}
              className={`px-3.5 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
                mode === 'outside'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
              }`}
            >
              خارج اليوم القرآني (الحلقات الأساسية)
            </button>
            <button
              type="button"
              onClick={() => setMode('inside')}
              className={`px-3.5 py-2 rounded-sm font-label text-label-md transition-colors duration-state-change ${
                mode === 'inside'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
              }`}
            >
              داخل اليوم القرآني (التوزيع المباشر)
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-[170px]">
              <AppSelect
                value={mosqueFilter}
                onChange={setMosqueFilter}
                placeholder="كل المساجد"
                options={[
                  { value: '', label: 'كل المساجد' },
                  ...mosques.map((m) => ({ value: m.id, label: m.name })),
                ]}
              />
            </div>
            <div className="min-w-[170px]">
              <AppSelect
                value={halqaFilter}
                onChange={setHalqaFilter}
                placeholder="كل الحلقات"
                options={[
                  { value: '', label: 'كل الحلقات' },
                  ...halaqat.map((h) => ({ value: h.id, label: h.name })),
                ]}
              />
            </div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container shrink-0"
            >
              <span className="material-symbols-outlined text-[18px]">person_add</span>
              <span>إضافة طالب</span>
            </button>
            {/* Mother platform (قواعد عزم): تسجيل طالب — opens mother person page */}
            <MotherLinkButtons />
          </div>
        </div>
      </section>

      {/* Students List Grouped/Colored by Halqa */}
      <section className="flex flex-col gap-3">
        {students.length === 0 ? (
          <div className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
            لا يوجد طلاب مطابقون للتصفية الحالية في المجمع.
          </div>
        ) : (
          students.map((s) => {
            const halqaObj = s.halqaId ? halqaById.get(s.halqaId) : undefined;
            const resolvedMosqueId = s.mosqueId || halqaObj?.mosqueId;
            const mosqueName =
              (resolvedMosqueId && mosqueById.get(resolvedMosqueId)?.name) || 'غير محدد';
            const halqaLabel = halqaObj?.name || s.halqaName || 'غير مرفق بحلقة';
            const committeeObj = s.quranCommitteeId
              ? committeeById.get(s.quranCommitteeId)
              : undefined;
            const borderClass =
              (s.halqaId && halqaColorMap.get(s.halqaId)) || 'border-r-4 border-r-light-outline-variant';

            return (
              <article
                key={s.id}
                onClick={() => setDetailStudent(s)}
                className={`bg-light-surface-container-lowest/95 border border-light-outline-variant ${borderClass} rounded-md p-4 flex flex-wrap items-center justify-between gap-3 cursor-pointer hover:border-light-primary transition-colors`}
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="font-headline text-title-md text-light-on-surface">
                      {s.name}
                    </strong>
                    {s.attendanceStatus === 'حاضر' ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-md">
                        حاضر
                      </span>
                    ) : s.attendanceStatus === 'متأخر' ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-md">
                        متأخر
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-light-error/10 text-light-error text-label-md">
                        غائب
                      </span>
                    )}
                    {mode === 'inside' &&
                      (s.attendanceStatus === 'حاضر' || s.attendanceStatus === 'متأخر') && (
                      <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-label-md">
                        {committeeObj
                          ? `${committeeObj.name}${
                              committeeObj.sheikhNames ? ` — ${committeeObj.sheikhNames}` : ''
                            }`
                          : s.assignedCommittee || 'بانتظار التوزيع على لجنة'}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-body-sm text-light-on-surface-variant">
                    <span className="font-mono tabular-nums">الهوية: {s.nationalId}</span>
                    <span>
                      • {mosqueName} — {halqaLabel}
                    </span>
                    <span>• {s.arrivalMethod}</span>
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <div>
                    {s.hasTested && s.examScore !== null && s.examScore !== undefined ? (
                      <span className="font-mono tabular-nums font-semibold text-success">
                        اختبر: {s.examScore}
                      </span>
                    ) : (
                      <span className="text-light-on-surface-variant">لم يختبر بعد</span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {s.motherPersonId && (
                      <span onClick={(e) => e.stopPropagation()}>
                        <MotherLinkButtons personId={s.motherPersonId} hideCreate />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(s);
                      }}
                      className="text-light-primary font-label text-label-md hover:underline"
                    >
                      تعديل / نقل
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingStudent(s);
                      }}
                      className="text-light-error font-label text-label-md hover:underline"
                    >
                      حذف
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* Student Detail & Exam Questions Modal */}
      {detailStudent && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-xl w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {detailStudent.name}
                </h2>
                <span className="font-mono text-body-sm text-light-on-surface-variant tabular-nums">
                  رقم الهوية: {detailStudent.nationalId} •{' '}
                  {(detailStudent.halqaId && halqaById.get(detailStudent.halqaId)?.name) ||
                    detailStudent.halqaName ||
                    'غير مرفق بحلقة'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailStudent(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  الحضور والوصول
                </span>
                <strong className="font-title text-body-md text-success">
                  {detailStudent.attendanceStatus} ({detailStudent.arrivalMethod})
                </strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">التسميع</span>
                <strong className="font-title text-body-md text-light-primary">
                  {detailStudent.recitationStatus}
                </strong>
              </div>
              <div className="p-3 rounded bg-light-surface-container-low">
                <span className="block text-body-sm text-light-on-surface-variant">
                  درجة الاختبار
                </span>
                <strong className="font-headline text-title-md text-success tabular-nums">
                  {detailStudent.hasTested &&
                  detailStudent.examScore !== null &&
                  detailStudent.examScore !== undefined
                    ? detailStudent.examScore
                    : 'لم يختبر بعد'}
                </strong>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="font-headline text-title-md text-light-on-surface">
                الأسئلة التي جاءته في الاختبار
              </h3>
              <div className="flex flex-col gap-2 text-body-md">
                {detailStudent.examQuestions.length === 0 ? (
                  <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                    لم يدخل الطالب الاختبار أو لم تُسجل أسئلة اختبار بعد.
                  </div>
                ) : (
                  detailStudent.examQuestions.map((q, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded bg-light-surface-container-low border border-light-outline-variant"
                    >
                      س{idx + 1}: {normalizeQuranHeading(q)}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Student Modal */}
      <ModalShell
        open={addOpen}
        onClose={() => !submitting && setAddOpen(false)}
        title="إضافة طالب جديد"
        subtitle="أدخل بيانات الطالب لإضافته مباشرة إلى المجمع"
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleCreateStudent} noValidate className="flex flex-col gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">اسم الطالب *</span>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="الاسم الكامل"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">رقم الهوية (10 أرقام) *</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                required
                dir="ltr"
                value={newNid}
                onChange={(e) => setNewNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10XXXXXXXX"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">العمر (سنة) *</span>
              <input
                type="number"
                min={4}
                max={80}
                required
                value={newAge}
                onChange={(e) => setNewAge(e.target.value)}
                placeholder="مثال: 12"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono"
              />
            </label>
            <div className="flex flex-col gap-1 min-w-0">
              <span className="font-label text-label-md">
                جوال ولي الأمر (يُفعّل حساب ولي الأمر تلقائياً للدخول برقم الجوال)
              </span>
              <PhoneInput
                value={newParentPhone}
                onChange={setNewParentPhone}
                placeholder="05XXXXXXXX"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1 min-w-0">
              <span className="font-label text-label-md">جوال الطالب (اختياري)</span>
              <PhoneInput
                value={newPhone}
                onChange={setNewPhone}
                placeholder="05XXXXXXXX"
              />
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">هوية ولي الأمر (اختياري — الدخول بالجوال)</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                dir="ltr"
                value={newParentNid}
                onChange={(e) => setNewParentNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10XXXXXXXX"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">المسجد *</span>
              <AppSelect
                value={newMosqueId}
                onChange={(v) => {
                  setNewMosqueId(v);
                  const firstH = halaqat.find((h) => h.mosqueId === v);
                  setNewHalqaId(firstH?.id || '');
                  setNewCreateHalqa(Boolean(v && !firstH));
                }}
                placeholder="اختر المسجد"
                options={mosques.map((m) => ({ value: m.id, label: m.name }))}
              />
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-md">الحلقة *</span>
                {newMosqueId && (
                  <button
                    type="button"
                    onClick={() => setNewCreateHalqa((prev) => !prev)}
                    className="text-label-sm font-label text-light-primary hover:underline"
                  >
                    {newCreateHalqa ? 'اختيار حلقة' : '+ حلقة جديدة'}
                  </button>
                )}
              </div>
              {newCreateHalqa && newMosqueId ? (
                <input
                  type="text"
                  value={newCustomHalqaName}
                  onChange={(e) => setNewCustomHalqaName(e.target.value)}
                  placeholder="اسم الحلقة الجديدة..."
                  className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-sm"
                />
              ) : (
                <AppSelect
                  value={newHalqaId}
                  onChange={setNewHalqaId}
                  disabled={!newMosqueId}
                  placeholder={newMosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                  options={halaqat
                    .filter((h) => !newMosqueId || h.mosqueId === newMosqueId)
                    .map((h) => ({ value: h.id, label: h.name }))}
                />
              )}
            </div>
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">المسار / المقرر (اختياري)</span>
            <input
              type="text"
              value={newTrack}
              onChange={(e) => setNewTrack(e.target.value)}
              placeholder="مثال: 3 أجزاء / جزء عم"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm"
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
            >
              {submitting ? 'جارٍ الإضافة...' : 'إضافة الطالب'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Edit / Transfer Student Modal */}
      {editingStudent && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-lg w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل أو نقل الطالب
              </h2>
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">اسم الطالب *</span>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">رقم الهوية (10 أرقام) *</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    dir="ltr"
                    value={editNid}
                    onChange={(e) => setEditNid(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 sm:col-span-2">
                  <span className="font-label text-label-md">العمر (سنة)</span>
                  <input
                    type="number"
                    min={4}
                    max={80}
                    value={editAge}
                    onChange={(e) => setEditAge(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm font-mono"
                  />
                </label>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-label text-label-md">جوال الطالب</span>
                  <PhoneInput
                    value={editPhone}
                    onChange={setEditPhone}
                    placeholder="05XXXXXXXX"
                  />
                </div>
                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-label text-label-md">جوال ولي الأمر</span>
                  <PhoneInput
                    value={editParentPhone}
                    onChange={setEditParentPhone}
                    placeholder="05XXXXXXXX"
                  />
                </div>
              </div>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسار / المقرر</span>
                <input
                  type="text"
                  value={editTrack}
                  onChange={(e) => setEditTrack(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-sm"
                />
              </label>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد *</span>
                <AppSelect
                  value={editMosqueId}
                  onChange={(v) => {
                    setEditMosqueId(v);
                    const firstH = halaqat.find((h) => h.mosqueId === v);
                    setEditHalqaId(firstH?.id || '');
                    setEditCreateHalqa(Boolean(v && !firstH));
                  }}
                  placeholder="— اختر المسجد —"
                  options={mosques.map((m) => ({ value: m.id, label: m.name }))}
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md">الحلقة الأساسية في المجمع *</span>
                  {editMosqueId && (
                    <button
                      type="button"
                      onClick={() => setEditCreateHalqa((prev) => !prev)}
                      className="text-label-sm font-label text-light-primary hover:underline"
                    >
                      {editCreateHalqa ? 'اختيار من الحلقات الحالية' : '+ إنشاء حلقة جديدة'}
                    </button>
                  )}
                </div>
                {editCreateHalqa && editMosqueId ? (
                  <input
                    type="text"
                    value={editCustomHalqaName}
                    onChange={(e) => setEditCustomHalqaName(e.target.value)}
                    placeholder="اكتب اسم الحلقة الجديدة..."
                    className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-sm"
                  />
                ) : (
                  <AppSelect
                    value={editHalqaId}
                    onChange={setEditHalqaId}
                    disabled={!editMosqueId}
                    placeholder={editMosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                    options={halaqat
                      .filter((h) => !editMosqueId || h.mosqueId === editMosqueId)
                      .map((h) => ({
                        value: h.id,
                        label: h.name,
                        subLabel: mosqueById.get(h.mosqueId)?.name || undefined,
                      }))}
                  />
                )}
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  نقل إلى حلقة / شيخ في اليوم القرآني
                </span>
                <AppSelect
                  value={editCommitteeId}
                  onChange={setEditCommitteeId}
                  placeholder="— غير موزع على لجنة بعد —"
                  options={[
                    { value: '', label: '— غير موزع على لجنة بعد —' },
                    ...committees.map((c) => ({
                      value: c.id,
                      label: c.name,
                      subLabel: c.sheikhNames || undefined,
                    })),
                  ]}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={() => setEditingStudent(null)}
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
                {submitting ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deletingStudent}
        description={`هل أنت متأكد من حذف الطالب «${deletingStudent?.name || ''}»؟`}
        isBusy={submitting}
        onCancel={() => setDeletingStudent(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
