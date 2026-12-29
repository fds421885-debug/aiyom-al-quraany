import React, { useEffect, useMemo, useState } from 'react';
import {
  attachExistingUserToRoleAndMosque,
  buildTelLink,
  buildWhatsAppLink,
  createAccount,
  createHalqaWithMembers,
  deleteAccount,
  ExistingAccountMatch,
  findExistingAccountByNationalId,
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
import { ConfirmModal } from './ConfirmModal';
import { ExistingAccountLinkModal, RoleContextBadges } from './ExistingAccountLinkModal';
import { MultiMosqueSelector, NEW_HALQA_SENTINEL } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import {
  formatUserMosquesLabel,
  getUserMosqueIds,
  getUserMosqueIdsForRole,
  userHasRole,
} from '../utils/mosqueHelpers';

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
  const [mosqueIds, setMosqueIds] = useState<string[]>([]);
  const [teacherHalqaByMosque, setTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [newHalqaNamesByMosque, setNewHalqaNamesByMosque] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  // Edit Teacher Modal State
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editMosqueIds, setEditMosqueIds] = useState<string[]>([]);
  const [editTeacherHalqaByMosque, setEditTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [editNewHalqaNamesByMosque, setEditNewHalqaNamesByMosque] = useState<Record<string, string>>({});

  // Delete & Missing Fields Popup State
  const [deleting, setDeleting] = useState<UserProfile | null>(null);
  const [missingFields, setMissingFields] = useState<string[] | null>(null);
  const [existingMatch, setExistingMatch] = useState<ExistingAccountMatch | null>(null);

  useEffect(() => {
    setMode(defaultMode);
  }, [defaultMode]);

  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const mosqueBadgeMap = useMemo(() => {
    const map = new Map<string, string>();
    mosques.forEach((m, idx) => {
      map.set(m.id, MOSQUE_BADGE_CLASSES[idx % MOSQUE_BADGE_CLASSES.length]);
    });
    return map;
  }, [mosques]);

  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);
  const committeeById = useMemo(() => new Map(committees.map((c) => [c.id, c])), [committees]);

  const teachers = useMemo(() => users.filter((u) => userHasRole(u, 'teacher', halaqat)), [users, halaqat]);
  const students = useMemo(() => users.filter((u) => u.role === 'student'), [users]);

  const handleCreateTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: string[] = [];
    if (!name.trim()) missing.push('اسم المعلم الكامل');
    if (!/^\d{10}$/.test(nationalId.trim())) missing.push('رقم الهوية (10 أرقام صحيحة)');
    if (mosqueIds.length === 0) missing.push('اختيار مسجد واحد على الأقل');

    for (const mid of mosqueIds) {
      const val = teacherHalqaByMosque[mid] || '';
      const mName = mosqueById.get(mid)?.name || 'المسجد';
      if (!val) {
        missing.push(`اختيار الحلقة في ${mName}`);
      } else if (val === NEW_HALQA_SENTINEL && !(newHalqaNamesByMosque[mid] || '').trim()) {
        missing.push(`اسم الحلقة الجديدة في ${mName}`);
      }
    }

    if (missing.length > 0) {
      setMissingFields(missing);
      return;
    }

    setSubmitting(true);
    const existingRes = await findExistingAccountByNationalId(nationalId.trim(), complexId);
    if (existingRes.data) {
      setSubmitting(false);
      setExistingMatch(existingRes.data);
      return;
    }

    for (const mid of mosqueIds) {
      const val = teacherHalqaByMosque[mid];
      if (val && val !== NEW_HALQA_SENTINEL) {
        const chosenHalqa = halqaById.get(val);
        if (chosenHalqa?.teacherId) {
          setSubmitting(false);
          onShowToast({
            type: 'error',
            text: `الحلقة «${chosenHalqa.name}» مرتبطة بالفعل بمعلم آخر.`,
          });
          return;
        }
      }
    }

    const finalHalqaIds: string[] = [];
    const finalHalqaNames: string[] = [];

    for (const mid of mosqueIds) {
      const val = teacherHalqaByMosque[mid];
      if (val === NEW_HALQA_SENTINEL) {
        const hRes = await createHalqaWithMembers({
          complexId,
          mosqueId: mid,
          name: (newHalqaNamesByMosque[mid] || '').trim(),
          teacherId: null,
          studentIds: [],
        });
        if (hRes.error || !hRes.data) {
          setSubmitting(false);
          onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
          return;
        }
        finalHalqaIds.push(hRes.data.id);
        finalHalqaNames.push(hRes.data.name);
      } else {
        finalHalqaIds.push(val);
        const hObj = halqaById.get(val);
        if (hObj?.name) finalHalqaNames.push(hObj.name);
      }
    }

    const res = await createAccount({
      name: name.trim(),
      nationalId: nationalId.trim(),
      phone: phone.trim(),
      role: 'teacher',
      complexId,
      assignedComplex: complexName,
      mosqueId: mosqueIds[0] || null,
      mosqueIds,
      halqaId: finalHalqaIds[0] || null,
      halqaIds: finalHalqaIds,
      halqaName: finalHalqaNames.join('، ') || null,
    });

    setSubmitting(false);
    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر إضافة المعلم.' });
      return;
    }

    setName('');
    setNationalId('');
    setPhone('');
    setMosqueIds([]);
    setTeacherHalqaByMosque({});
    setNewHalqaNamesByMosque({});
    onShowToast({ type: 'success', text: `تمت إضافة المعلم «${res.data.name}» بنجاح.` });
    await onRefresh();
  };

  const handleConfirmLinkExisting = async ({ syncSharedProfile }: { syncSharedProfile: boolean }) => {
    if (!existingMatch) return;

    for (const mid of mosqueIds) {
      const val = teacherHalqaByMosque[mid];
      if (val && val !== NEW_HALQA_SENTINEL) {
        const chosenHalqa = halqaById.get(val);
        if (chosenHalqa?.teacherId && chosenHalqa.teacherId !== existingMatch.user.id) {
          onShowToast({
            type: 'error',
            text: `الحلقة «${chosenHalqa.name}» مرتبطة بالفعل بمعلم آخر.`,
          });
          return;
        }
      }
    }

    setSubmitting(true);
    const finalHalqaIds: string[] = [];
    const halqaByMosque: Record<string, string> = {};

    for (const mid of mosqueIds) {
      const val = teacherHalqaByMosque[mid];
      if (val === NEW_HALQA_SENTINEL) {
        const hRes = await createHalqaWithMembers({
          complexId,
          mosqueId: mid,
          name: (newHalqaNamesByMosque[mid] || '').trim(),
          teacherId: null,
          studentIds: [],
        });
        if (hRes.error || !hRes.data) {
          setSubmitting(false);
          onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
          return;
        }
        finalHalqaIds.push(hRes.data.id);
        halqaByMosque[mid] = hRes.data.id;
      } else if (val) {
        finalHalqaIds.push(val);
        halqaByMosque[mid] = val;
      }
    }

    const res = await attachExistingUserToRoleAndMosque({
      existingUserId: existingMatch.user.id,
      complexId,
      role: 'teacher',
      mosqueIds,
      halqaIds: finalHalqaIds,
      halqaByMosque,
      syncSharedProfile,
      name: name.trim(),
      phone: phone.trim(),
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر ربط الحساب بالمسجد الجديد.' });
      return;
    }

    setExistingMatch(null);
    setName('');
    setNationalId('');
    setPhone('');
    setMosqueIds([]);
    setTeacherHalqaByMosque({});
    setNewHalqaNamesByMosque({});
    onShowToast({
      type: 'success',
      text: `تم ربط المعلم «${res.data.name}» بنفس الحساب الموحد في المسجد بنجاح.`,
    });
    await onRefresh();
  };

  const openEdit = (t: UserProfile) => {
    const roleMosqueIds = getUserMosqueIdsForRole(t, 'teacher', halaqat);
    const initialMosqueIds = roleMosqueIds.length > 0 ? roleMosqueIds : getUserMosqueIds(t, halaqat);
    const resolvedMosques =
      initialMosqueIds.length > 0 ? initialMosqueIds : mosques[0]?.id ? [mosques[0].id] : [];
    const halqaMap: Record<string, string> = {};
    for (const mid of resolvedMosques) {
      const own =
        halaqat.find(
          (h) => h.mosqueId === mid && (h.teacherId === t.id || h.id === t.halqaId)
        ) || halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
      halqaMap[mid] = own?.id || NEW_HALQA_SENTINEL;
    }

    setEditing(t);
    setEditName(t.name);
    setEditNid(t.nationalId);
    setEditPhone(t.phone || '');
    setEditMosqueIds(resolvedMosques);
    setEditTeacherHalqaByMosque(halqaMap);
    setEditNewHalqaNamesByMosque({});
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;

    const missing: string[] = [];
    if (!editName.trim()) missing.push('اسم المعلم الكامل');
    if (!/^\d{10}$/.test(editNid.trim())) missing.push('رقم الهوية (10 أرقام صحيحة)');
    if (editMosqueIds.length === 0) missing.push('اختيار مسجد واحد على الأقل');

    for (const mid of editMosqueIds) {
      const val = editTeacherHalqaByMosque[mid] || '';
      const mName = mosqueById.get(mid)?.name || 'المسجد';
      if (!val) {
        missing.push(`اختيار الحلقة في ${mName}`);
      } else if (val === NEW_HALQA_SENTINEL && !(editNewHalqaNamesByMosque[mid] || '').trim()) {
        missing.push(`اسم الحلقة الجديدة في ${mName}`);
      }
    }

    if (missing.length > 0) {
      setMissingFields(missing);
      return;
    }

    for (const mid of editMosqueIds) {
      const val = editTeacherHalqaByMosque[mid];
      if (val && val !== NEW_HALQA_SENTINEL) {
        const chosenHalqa = halqaById.get(val);
        if (chosenHalqa?.teacherId && chosenHalqa.teacherId !== editing.id) {
          onShowToast({
            type: 'error',
            text: `الحلقة «${chosenHalqa.name}» مرتبطة بالفعل بمعلم آخر.`,
          });
          return;
        }
      }
    }

    setSubmitting(true);
    const finalHalqaIds: string[] = [];
    const finalHalqaNames: string[] = [];

    for (const mid of editMosqueIds) {
      const val = editTeacherHalqaByMosque[mid];
      if (val === NEW_HALQA_SENTINEL) {
        const hRes = await createHalqaWithMembers({
          complexId,
          mosqueId: mid,
          name: (editNewHalqaNamesByMosque[mid] || '').trim(),
          teacherId: null,
          studentIds: [],
        });
        if (hRes.error || !hRes.data) {
          setSubmitting(false);
          onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
          return;
        }
        finalHalqaIds.push(hRes.data.id);
        finalHalqaNames.push(hRes.data.name);
      } else {
        finalHalqaIds.push(val);
        const hObj = halqaById.get(val);
        if (hObj?.name) finalHalqaNames.push(hObj.name);
      }
    }

    const res = await updateAccount(editing.id, {
      name: editName.trim(),
      nationalId: editNid.trim(),
      phone: editPhone.trim(),
      mosqueId: editMosqueIds[0] || null,
      mosqueIds: editMosqueIds,
      halqaId: finalHalqaIds[0] || null,
      halqaIds: finalHalqaIds,
      halqaName: finalHalqaNames.join('، ') || null,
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
    const teacherHalaqat = halaqat.filter(
      (h) => h.teacherId === t.id || (t.halqaId && h.id === t.halqaId)
    );
    const teacherHalqaIds = new Set(teacherHalaqat.map((h) => h.id));
    const origMosqueName = formatUserMosquesLabel(t, mosqueById, halaqat, 'مسجد غير محدد');
    const halqaName =
      teacherHalaqat.length > 0
        ? teacherHalaqat.map((h) => h.name).join('، ')
        : t.halqaName || 'بدون حلقة';

    const committee =
      (t.quranCommitteeId && committeeById.get(t.quranCommitteeId)) ||
      committees.find((c) => c.leadTeacherId === t.id);

    const origStudents =
      teacherHalqaIds.size > 0
        ? students.filter((s) => s.halqaId && teacherHalqaIds.has(s.halqaId))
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
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end"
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

          <div className="sm:col-span-2 lg:col-span-3">
            <MultiMosqueSelector
              mosques={mosques}
              selectedMosqueIds={mosqueIds}
              onChangeMosqueIds={(nextIds) => {
                setMosqueIds(nextIds);
                setTeacherHalqaByMosque((prev) => {
                  const next = { ...prev };
                  for (const mid of nextIds) {
                    if (!next[mid]) {
                      const freeH = halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
                      next[mid] = freeH?.id || NEW_HALQA_SENTINEL;
                    }
                  }
                  return next;
                });
              }}
              isTeacher
              halaqat={halaqat}
              teacherHalqaByMosque={teacherHalqaByMosque}
              onChangeTeacherHalqa={(mid, hid) =>
                setTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
              }
              allowCreateHalqa
              newHalqaNamesByMosque={newHalqaNamesByMosque}
              onChangeNewHalqaName={(mid, val) =>
                setNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: val }))
              }
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-1">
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
                    <RoleContextBadges user={t} excludeRole="teacher" halaqat={halaqat} className="mt-0.5" />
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

              <MultiMosqueSelector
                mosques={mosques}
                selectedMosqueIds={editMosqueIds}
                onChangeMosqueIds={(nextIds) => {
                  setEditMosqueIds(nextIds);
                  setEditTeacherHalqaByMosque((prev) => {
                    const next = { ...prev };
                    for (const mid of nextIds) {
                      if (!next[mid]) {
                        const freeH = halaqat.find(
                          (h) => h.mosqueId === mid && (!h.teacherId || h.teacherId === editing?.id)
                        );
                        next[mid] = freeH?.id || NEW_HALQA_SENTINEL;
                      }
                    }
                    return next;
                  });
                }}
                isTeacher
                halaqat={halaqat}
                teacherHalqaByMosque={editTeacherHalqaByMosque}
                onChangeTeacherHalqa={(mid, hid) =>
                  setEditTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
                }
                allowCreateHalqa
                newHalqaNamesByMosque={editNewHalqaNamesByMosque}
                onChangeNewHalqaName={(mid, val) =>
                  setEditNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: val }))
                }
                editingTeacherId={editing?.id}
              />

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

      <ExistingAccountLinkModal
        open={!!existingMatch}
        match={existingMatch}
        targetRole="teacher"
        targetMosqueNames={mosqueIds.map((id) => mosqueById.get(id)?.name || '').filter(Boolean)}
        pendingName={name}
        pendingPhone={phone}
        isBusy={submitting}
        onCancel={() => setExistingMatch(null)}
        onConfirm={handleConfirmLinkExisting}
      />
    </div>
  );
};
