import React, { useEffect, useMemo, useState } from 'react';
import {
  buildTelLink,
  buildWhatsAppLink,
  createAccount,
  createHalqaWithMembers,
  deleteAccount,
  syncTeacherHalqaLink,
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
import { AppSelect, AppSelectOption } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { PhoneInput } from './PhoneInput';

interface ComplexTeachersProps {
  complexId: string;
  complexName: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  committees: QuranCommitteeRecord[];
  users: UserProfile[];
  defaultMode?: QuranDayMode;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const MOSQUE_BADGE_CLASSES = [
  'bg-info-container text-on-info-container',
  'bg-success-container text-on-success-container',
  'bg-warning-container text-on-warning-container',
  'bg-light-secondary-container text-light-on-secondary-container',
];

export const ComplexTeachers: React.FC<ComplexTeachersProps> = ({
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
  const [selectedTeacher, setSelectedTeacher] = useState<UserProfile | null>(null);

  // Add Teacher Top Form State
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [mosqueId, setMosqueId] = useState('');
  const [halqaId, setHalqaId] = useState('');
  const [createNewHalqa, setCreateNewHalqa] = useState(false);
  const [newHalqaName, setNewHalqaName] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Edit Teacher Modal State
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editMosqueId, setEditMosqueId] = useState('');
  const [editHalqaId, setEditHalqaId] = useState('');
  const [editCreateNewHalqa, setEditCreateNewHalqa] = useState(false);
  const [editNewHalqaName, setEditNewHalqaName] = useState('');

  // Delete & Missing Fields Popup State
  const [deleting, setDeleting] = useState<UserProfile | null>(null);
  const [missingFields, setMissingFields] = useState<string[] | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const userById = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const mosqueBadgeMap = useMemo(() => {
    const map = new Map<string, string>();
    mosques.forEach((m, idx) => {
      map.set(m.id, MOSQUE_BADGE_CLASSES[idx % MOSQUE_BADGE_CLASSES.length]);
    });
    return map;
  }, [mosques]);

  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);

  const teachers = useMemo(() => users.filter((u) => u.role === 'teacher'), [users]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const mosqueOptions = useMemo<AppSelectOption[]>(
    () => [
      { value: '', label: '— اختر المسجد —' },
      ...mosques.map((m) => ({
        value: m.id,
        label: m.name,
        subLabel: m.location,
      })),
    ],
    [mosques]
  );

  const buildHalqaOptions = (targetMosqueId: string, currentTeacherId?: string): AppSelectOption[] => {
    const filtered = targetMosqueId
      ? halaqat.filter((h) => h.mosqueId === targetMosqueId)
      : halaqat;
    return filtered.map((h) => {
      const occupiedBy =
        h.teacherId && h.teacherId !== currentTeacherId ? userById.get(h.teacherId) : null;
      const mName = mosqueById.get(h.mosqueId)?.name;
      return {
        value: h.id,
        label: h.name,
        subLabel: occupiedBy
          ? `مرتبطة حالياً بالمعلم: ${occupiedBy.name}`
          : mName
            ? `مسجد: ${mName}`
            : undefined,
        disabled: Boolean(occupiedBy),
      };
    });
  };

  const addHalqaOptions = useMemo(
    () => buildHalqaOptions(mosqueId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mosqueId, halaqat, userById, mosqueById]
  );

  const editHalqaOptions = useMemo(
    () => buildHalqaOptions(editMosqueId, editing?.id),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editMosqueId, editing?.id, halaqat, userById, mosqueById]
  );

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: string[] = [];
    if (!name.trim()) missing.push('اسم المعلم الكامل');
    if (!/^\d{10}$/.test(nationalId.trim())) missing.push('رقم الهوية (10 أرقام صحيحة)');
    if (!mosqueId) missing.push('اختيار المسجد');
    if (createNewHalqa) {
      if (!newHalqaName.trim()) missing.push('اسم الحلقة الجديدة');
    } else if (!halqaId) {
      missing.push('اختيار الحلقة (إلزامي)');
    }

    if (missing.length > 0) {
      setMissingFields(missing);
      return;
    }

    const chosenHalqa = !createNewHalqa && halqaId ? halqaById.get(halqaId) : undefined;
    if (chosenHalqa?.teacherId) {
      onShowToast({ type: 'error', text: `الحلقة «${chosenHalqa.name}» مرتبطة بالفعل بمعلم آخر.` });
      return;
    }

    setSubmitting(true);
    let targetHalqaId = halqaId;
    let targetHalqaName = chosenHalqa?.name || null;

    if (createNewHalqa) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId,
        name: newHalqaName.trim(),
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
      name: name.trim(),
      nationalId: nationalId.trim(),
      phone: phone.trim(),
      role: 'teacher',
      complexId,
      assignedComplex: complexName,
      mosqueId,
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
    });

    if (res.error || !res.data) {
      setSubmitting(false);
      onShowToast({ type: 'error', text: res.error || 'تعذر إضافة المعلم.' });
      return;
    }

    const linkRes = await syncTeacherHalqaLink(res.data.id, targetHalqaId);
    if (linkRes.error) {
      setSubmitting(false);
      onShowToast({ type: 'error', text: linkRes.error });
      await onRefresh();
      return;
    }

    setSubmitting(false);
    setName('');
    setNationalId('');
    setPhone('');
    setMosqueId('');
    setHalqaId('');
    setCreateNewHalqa(false);
    setNewHalqaName('');
    onShowToast({ type: 'success', text: `تمت إضافة المعلم «${res.data.name}» بنجاح.` });
    await onRefresh();
  };

  const openEdit = (t: UserProfile) => {
    const linkedHalqa =
      (t.halqaId && halqaById.get(t.halqaId)) || halaqat.find((h) => h.teacherId === t.id);
    const resolvedM = t.mosqueId || linkedHalqa?.mosqueId || mosques[0]?.id || '';
    const hasFreeInMosque = halaqat.some(
      (h) => h.mosqueId === resolvedM && (!h.teacherId || h.teacherId === t.id)
    );
    setEditing(t);
    setEditName(t.name);
    setEditNid(t.nationalId);
    setEditPhone(t.phone || '');
    setEditMosqueId(resolvedM);
    setEditHalqaId(linkedHalqa?.id || t.halqaId || '');
    setEditCreateNewHalqa(!linkedHalqa && !hasFreeInMosque);
    setEditNewHalqaName('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;

    const missing: string[] = [];
    if (!editName.trim()) missing.push('اسم المعلم الكامل');
    if (!/^\d{10}$/.test(editNid.trim())) missing.push('رقم الهوية (10 أرقام صحيحة)');
    if (!editMosqueId) missing.push('اختيار المسجد');
    if (editCreateNewHalqa) {
      if (!editNewHalqaName.trim()) missing.push('اسم الحلقة الجديدة');
    } else if (!editHalqaId) {
      missing.push('اختيار الحلقة (إلزامي)');
    }

    if (missing.length > 0) {
      setMissingFields(missing);
      return;
    }

    const chosenHalqa = !editCreateNewHalqa && editHalqaId ? halqaById.get(editHalqaId) : undefined;
    if (chosenHalqa?.teacherId && chosenHalqa.teacherId !== editing.id) {
      onShowToast({ type: 'error', text: `الحلقة «${chosenHalqa.name}» مرتبطة بالفعل بمعلم آخر.` });
      return;
    }

    setSubmitting(true);
    let targetHalqaId = editHalqaId;
    let targetHalqaName = chosenHalqa?.name || null;

    if (editCreateNewHalqa) {
      const hRes = await createHalqaWithMembers({
        complexId,
        mosqueId: editMosqueId,
        name: editNewHalqaName.trim(),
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

    const linkRes = await syncTeacherHalqaLink(editing.id, targetHalqaId);
    if (linkRes.error) {
      setSubmitting(false);
      onShowToast({ type: 'error', text: linkRes.error });
      return;
    }

    const res = await updateAccount(editing.id, {
      name: editName.trim(),
      nationalId: editNid.trim(),
      phone: editPhone.trim(),
      mosqueId: editMosqueId,
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setEditing(null);
    onShowToast({ type: 'success', text: 'تم تحديث بيانات المعلم بنجاح.' });
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setSubmitting(true);
    await syncTeacherHalqaLink(deleting.id, null);
    const res = await deleteAccount(deleting.id);
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setDeleting(null);
    onShowToast({ type: 'success', text: 'تم حذف المعلم بنجاح.' });
    await onRefresh();
  };

  const resolveTeacherInfo = (t: UserProfile) => {
    const halqa =
      (t.halqaId && halqaById.get(t.halqaId)) || halaqat.find((h) => h.teacherId === t.id);
    const origMosqueId = t.mosqueId || halqa?.mosqueId;
    const origMosqueName = (origMosqueId && mosqueById.get(origMosqueId)?.name) || 'مسجد غير محدد';
    const halqaName = halqa?.name || t.halqaName || 'بدون حلقة';

    const committee =
      (t.quranCommitteeId && committeeById.get(t.quranCommitteeId)) ||
      committees.find((c) => c.leadTeacherId === t.id);

    const origStudents = halqa
      ? students.filter((s) => s.halqaId === halqa.id)
      : students.filter((s) => t.halqaName && s.halqaName === t.halqaName);

    const qStudents = committee
      ? students.filter((s) => s.quranCommitteeId === committee.id)
      : [];

    const recitingStudent = committee?.currentlyRecitingStudentId
      ? qStudents.find((s) => s.id === committee.currentlyRecitingStudentId) ||
        students.find((s) => s.id === committee.currentlyRecitingStudentId)
      : qStudents.find((s) => s.recitationStatus === 'قيد التسميع');

    return {
      origMosqueName,
      halqaName,
      committee,
      origStudents,
      qStudents,
      recitingStudent,
    };
  };

  const selectedInfo = selectedTeacher ? resolveTeacherInfo(selectedTeacher) : null;

  return (
    <div className="flex flex-col gap-5">
      {/* Top Add Teacher Card */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2 border-b border-light-outline-variant pb-3">
          <span className="material-symbols-outlined text-[20px] text-light-primary">
            person_add
          </span>
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            إضافة معلم جديد للمجمع
          </h2>
        </div>

        <form
          onSubmit={handleCreateTeacher}
          noValidate
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">اسم المعلم *</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="الاسم الكامل"
              className="h-10 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 text-body-md"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">رقم الهوية (10 أرقام) *</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value.replace(/\D/g, ''))}
              placeholder="10xxxxxxxx"
              dir="ltr"
              className="h-10 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 text-body-md font-mono"
            />
          </label>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">رقم الجوال / الهاتف</span>
            <PhoneInput
              value={phone}
              onChange={setPhone}
              placeholder="05xxxxxxxx"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">المسجد *</span>
            <AppSelect
              value={mosqueId}
              onChange={(val) => {
                setMosqueId(val);
                const freeHalqa = halaqat.find((h) => h.mosqueId === val && !h.teacherId);
                setHalqaId(freeHalqa?.id || '');
                setCreateNewHalqa(Boolean(val && !freeHalqa));
                if (!val) setNewHalqaName('');
              }}
              options={mosqueOptions}
              placeholder="— اختر المسجد —"
              searchPlaceholder="ابحث باسم المسجد..."
            />
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-label text-label-md">الحلقة *</span>
              {mosqueId && (
                <button
                  type="button"
                  onClick={() => setCreateNewHalqa((prev) => !prev)}
                  className="text-label-sm font-label text-light-primary hover:underline"
                >
                  {createNewHalqa ? 'اختيار حلقة' : '+ حلقة جديدة'}
                </button>
              )}
            </div>
            {createNewHalqa && mosqueId ? (
              <input
                type="text"
                value={newHalqaName}
                onChange={(e) => setNewHalqaName(e.target.value)}
                placeholder="اسم الحلقة الجديدة..."
                className="h-10 rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 text-body-md"
              />
            ) : (
              <AppSelect
                value={halqaId}
                onChange={setHalqaId}
                options={addHalqaOptions}
                disabled={!mosqueId}
                placeholder={mosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                searchPlaceholder="ابحث باسم الحلقة..."
              />
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-5 flex justify-end pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>{submitting ? 'جارٍ الإضافة...' : 'إضافة المعلم'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Mode Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-3">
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
            خارج اليوم القرآني (مساجدهم الأصلية)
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
            داخل اليوم القرآني (لجان التسميع)
          </button>
        </div>
      </div>

      {teachers.length === 0 ? (
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-10 text-center text-light-on-surface-variant">
          لا يوجد معلمون مسجلون في هذا المجمع حتى الآن.
        </section>
      ) : (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {teachers.map((t) => {
            const info = resolveTeacherInfo(t);
            const sub =
              mode === 'outside'
                ? `${info.origMosqueName} • ${info.halqaName}`
                : `${info.origMosqueName} (أصلي) • اليوم القرآني: ${
                    info.committee?.name || t.assignedCommittee || 'غير موزع'
                  }`;
            const count = mode === 'outside' ? info.origStudents.length : info.qStudents.length;
            const wa = buildWhatsAppLink(t.phone);

            return (
              <article
                key={t.id}
                onClick={() => setSelectedTeacher(t)}
                className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3 cursor-pointer hover:border-light-primary transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-col gap-1 min-w-0">
                    <strong className="font-headline text-title-md text-light-on-surface truncate">
                      {t.name}
                    </strong>
                    <span className="text-body-sm text-light-on-surface-variant truncate">{sub}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {t.attendanceStatus === 'حاضر' ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-sm font-label">
                        حاضر
                      </span>
                    ) : t.attendanceStatus === 'متأخر' ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-sm font-label">
                        متأخر
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-light-error/10 text-light-error text-label-sm font-label">
                        غائب
                      </span>
                    )}
                    <span className="font-label text-label-md text-light-primary tabular-nums">
                      {count} طلاب
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60 text-body-sm text-light-on-surface-variant">
                  <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                    <span>هوية: {t.nationalId}</span>
                    {t.phone && <span dir="ltr">{t.phone}</span>}
                  </div>
                  <div
                    className="flex items-center gap-3"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {wa && (
                      <a
                        href={wa}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-success font-label text-label-sm hover:underline"
                      >
                        واتساب
                      </a>
                    )}
                    {buildTelLink(t.phone) && (
                      <a
                        href={buildTelLink(t.phone)}
                        className="text-light-primary font-label text-label-sm hover:underline"
                      >
                        اتصال
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(t)}
                      className="text-light-primary font-label text-label-md hover:underline"
                    >
                      تعديل
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleting(t)}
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

      {/* Teacher Students Modal */}
      {selectedTeacher && selectedInfo && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-xl w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  {selectedTeacher.name}
                </h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  {mode === 'outside'
                    ? `طلابه الأصليون في ${selectedInfo.halqaName} (${selectedInfo.origMosqueName})`
                    : `طلابه الآن في اليوم القرآني (${
                        selectedInfo.committee?.name ||
                        selectedTeacher.assignedCommittee ||
                        'لجنة غير محددة'
                      })`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeacher(null)}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            {mode === 'inside' && selectedInfo.recitingStudent && (
              <div className="p-3 rounded bg-success-container text-on-success-container font-label text-label-md">
                يُسمّع الآن للطالب: {selectedInfo.recitingStudent.name} (
                {(() => {
                  const sidMosque =
                    selectedInfo.recitingStudent.mosqueId ||
                    (selectedInfo.recitingStudent.halqaId
                      ? halqaById.get(selectedInfo.recitingStudent.halqaId)?.mosqueId
                      : undefined);
                  return (sidMosque && mosqueById.get(sidMosque)?.name) || 'مسجد بالمجمع';
                })()}
                )
              </div>
            )}

            <div className="flex flex-col gap-2">
              {mode === 'inside' ? (
                selectedInfo.qStudents.length === 0 ? (
                  <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                    لا يوجد طلاب مخصصون لهذه اللجنة حالياً.
                  </div>
                ) : (
                  selectedInfo.qStudents.map((s) => {
                    const sMosqueId =
                      s.mosqueId || (s.halqaId ? halqaById.get(s.halqaId)?.mosqueId : undefined);
                    const sMosqueName =
                      (sMosqueId && mosqueById.get(sMosqueId)?.name) || 'مسجد بالمجمع';
                    const badgeClass =
                      (sMosqueId && mosqueBadgeMap.get(sMosqueId)) ||
                      'bg-info-container text-on-info-container';

                    return (
                      <div
                        key={s.id}
                        className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant flex items-center justify-between gap-2"
                      >
                        <span className="font-medium">{s.name}</span>
                        <span className={`px-2.5 py-0.5 rounded-full ${badgeClass} text-label-md`}>
                          {sMosqueName}
                        </span>
                      </div>
                    );
                  })
                )
              ) : selectedInfo.origStudents.length === 0 ? (
                <div className="p-3 rounded bg-light-surface-container-low text-light-on-surface-variant">
                  لا يوجد طلاب مرتبطون بحلقة هذا المعلم الأصلية بعد.
                </div>
              ) : (
                selectedInfo.origStudents.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded bg-light-surface-container-low border border-light-outline-variant font-medium flex items-center justify-between gap-2"
                  >
                    <span>{s.name}</span>
                    <span className="text-body-sm text-light-on-surface-variant">
                      {s.attendanceStatus}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Teacher Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-lg w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل بيانات المعلم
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

            <form onSubmit={handleSaveEdit} noValidate className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">اسم المعلم *</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="h-10 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 text-body-md"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">رقم الهوية *</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={editNid}
                    onChange={(e) => setEditNid(e.target.value.replace(/\D/g, ''))}
                    dir="ltr"
                    className="h-10 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 text-body-md font-mono"
                  />
                </label>

                <div className="flex flex-col gap-1 min-w-0">
                  <span className="font-label text-label-md">رقم الجوال / الهاتف</span>
                  <PhoneInput
                    value={editPhone}
                    onChange={setEditPhone}
                    placeholder="05xxxxxxxx"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد *</span>
                <AppSelect
                  value={editMosqueId}
                  onChange={(val) => {
                    setEditMosqueId(val);
                    const freeHalqa = halaqat.find(
                      (h) => h.mosqueId === val && (!h.teacherId || h.teacherId === editing?.id)
                    );
                    setEditHalqaId(freeHalqa?.id || '');
                    setEditCreateNewHalqa(Boolean(val && !freeHalqa));
                  }}
                  options={mosqueOptions}
                  placeholder="— اختر المسجد —"
                />
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md">الحلقة *</span>
                  {editMosqueId && (
                    <button
                      type="button"
                      onClick={() => setEditCreateNewHalqa((prev) => !prev)}
                      className="text-label-sm font-label text-light-primary hover:underline"
                    >
                      {editCreateNewHalqa ? 'اختيار من الحلقات الحالية' : '+ إنشاء حلقة جديدة'}
                    </button>
                  )}
                </div>
                {editCreateNewHalqa && editMosqueId ? (
                  <input
                    type="text"
                    value={editNewHalqaName}
                    onChange={(e) => setEditNewHalqaName(e.target.value)}
                    placeholder="اكتب اسم الحلقة الجديدة..."
                    className="h-10 rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 text-body-md"
                  />
                ) : (
                  <AppSelect
                    value={editHalqaId}
                    onChange={setEditHalqaId}
                    options={editHalqaOptions}
                    disabled={!editMosqueId}
                    placeholder={editMosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                  />
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-light-outline-variant">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-60"
                >
                  {submitting ? 'جارٍ الحفظ...' : 'حفظ التعديلات'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Missing Fields Alert Popup */}
      {missingFields && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-light-on-surface/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-error/40 rounded-md max-w-md w-full p-4 sm:p-5 flex flex-col gap-4 shadow-xl max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-start gap-3">
              <span className="w-10 h-10 rounded-full bg-light-error-container text-light-on-error-container flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">error_outline</span>
              </span>
              <div>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  يرجى إكمال البيانات الناقصة
                </h3>
                <p className="text-body-sm text-light-on-surface-variant mt-1">
                  الحقول المطلوبة التالية غير مكتملة:
                </p>
              </div>
            </div>
            <ul className="bg-light-error-container/35 border border-light-error/20 rounded-sm p-3.5 flex flex-col gap-1.5 text-body-sm text-light-on-error-container font-label">
              {missingFields.map((f) => (
                <li key={f} className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[16px] shrink-0">arrow_left</span>
                  <span>{f}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setMissingFields(null)}
                className="px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                حسناً، سأكمل البيانات
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleting}
        title="تأكيد حذف المعلم"
        description={`هل أنت متأكد من حذف المعلم «${deleting?.name || ''}»؟`}
        isBusy={submitting}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
