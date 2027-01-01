import React, { useEffect, useMemo, useState } from 'react';
import { normalizeQuranHeading } from '../data/madinahMushafData';
import {
  createHalqaWithMembers,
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
import { MotherLinkButtons, MotherStatusBadge, RegistrationLinksPanel } from './MotherLinkButtons';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import { peopleInRole } from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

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
  users: localUsers,
  defaultMode = 'outside',
  onRefresh,
  onShowToast,
}) => {
  const users = useMergedMotherPeople(localUsers, { complexId, complexName, mosques });
  const [mode, setMode] = useState<QuranDayMode>(defaultMode);
  const [mosqueFilter, setMosqueFilter] = useState('');
  const [halqaFilter, setHalqaFilter] = useState('');
  const [submitting, setSubmitting] = useState(false);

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
    // A multi-role person who is also a student appears here too;
    // his student mosque/halqa may live on the student assignment.
    const base = peopleInRole(users, 'student', halaqat);
    return base
      .filter((s) => {
        const stuAssign = (s.roleAssignments ?? []).find((a) => a.role === 'student');
        const sHalqaId = s.halqaId || stuAssign?.halqaId || undefined;
        const sMosqueId =
          (s.role === 'student' ? s.mosqueId : stuAssign?.mosqueId) ||
          s.mosqueId ||
          (sHalqaId ? halqaById.get(sHalqaId)?.mosqueId : undefined);
        const matchM = !mosqueFilter || sMosqueId === mosqueFilter;
        const matchH = !halqaFilter || sHalqaId === halqaFilter;
        return matchM && matchH;
      })
      .sort((a, b) => (a.halqaId || '').localeCompare(b.halqaId || ''));
  }, [users, mosqueFilter, halqaFilter, halqaById, halaqat]);

  const resolvedComplexId = complexId || mosques[0]?.complexId || '';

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
    const cleanName = editingStudent.name;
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

  return (
    <div className="flex flex-col gap-5">
      {/* Mode Toggle & Filters */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setMode('outside')}
              className={`max-sm:flex-1 min-h-[40px] px-3.5 py-2 rounded-sm font-label text-label-md leading-snug text-center transition-colors duration-state-change ${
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
              className={`max-sm:flex-1 min-h-[40px] px-3.5 py-2 rounded-sm font-label text-label-md leading-snug text-center transition-colors duration-state-change ${
                mode === 'inside'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low border border-light-outline-variant text-light-on-surface'
              }`}
            >
              داخل اليوم القرآني (التوزيع المباشر)
            </button>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <div className="min-w-[150px] flex-1 sm:flex-none sm:min-w-[170px]">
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
            <div className="min-w-[150px] flex-1 sm:flex-none sm:min-w-[170px]">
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
          </div>
        </div>
      </section>

      <RegistrationLinksPanel
        section="students"
        complexId={complexId}
        complexName={complexName}
        mosques={mosques}
        circles={halaqat}
        onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
      />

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
                    <MotherStatusBadge motherStatus={s.motherStatus} fromMother={s.fromMother} />
                    <AlsoRolesNote user={s} currentRole="student" halaqat={halaqat} />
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

                <div className="flex flex-wrap items-center justify-end gap-3 sm:gap-4 max-sm:w-full">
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
                    <span onClick={(e) => e.stopPropagation()}>
                      <MotherLinkButtons personId={s.motherPersonId} nationalId={s.nationalId} phone={s.phone} personName={s.name} hideCreate showPersonActions />
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEdit(s);
                      }}
                      className="inline-flex min-h-[40px] items-center px-1 text-light-primary font-label text-label-md hover:underline"
                    >
                      نقل / حلقة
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
                نقل الطالب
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

    </div>
  );
};
