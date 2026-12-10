import React, { useMemo, useState } from 'react';
import {
  bulkImportComplexUsers,
  categoryToRole,
  createAccount,
  deleteAccount,
  isValidPhoneInput,
  roleToSupervisorCategory,
  updateAccount,
} from '../services/platformService';
import {
  ROLE_TO_LABEL,
  SUPERVISOR_CATEGORY_TO_ROLE,
  SupervisorCategory,
  UserProfile,
  UserRole,
} from '../types';
import {
  downloadJsonFile,
  parseParentsJson,
  parseStudentsJson,
  parseSupervisorsJson,
  parseTeachersJson,
  SECTION_JSON_SCHEMAS,
} from '../utils/jsonHelpers';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { AppSelect } from './AppSelect';

type PeopleSectionKind = 'supervisors' | 'teachers' | 'parents' | 'students';

interface ComplexPeopleTabProps {
  kind: PeopleSectionKind;
  complexId: string;
  complexName: string;
  members: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const SUPERVISOR_CATEGORIES: SupervisorCategory[] = [
  'مشرف تعليمي',
  'مشرف إداري',
  'منسق تعليمي',
  'إداري',
];

export const ComplexPeopleTab: React.FC<ComplexPeopleTabProps> = ({
  kind,
  complexId,
  complexName,
  members,
  onRefresh,
  onShowToast,
}) => {
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [studentAge, setStudentAge] = useState('');
  const [phone, setPhone] = useState('');
  const [supCategory, setSupCategory] = useState<SupervisorCategory>('مشرف تعليمي');
  const [halqaName, setHalqaName] = useState('');
  const [track, setTrack] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [childrenNames, setChildrenNames] = useState('');
  const [supFilter, setSupFilter] = useState<'الكل' | SupervisorCategory>('الكل');
  const [busy, setBusy] = useState(false);

  // Edit modal
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCat, setEditCat] = useState<SupervisorCategory>('مشرف تعليمي');
  const [editHalqa, setEditHalqa] = useState('');
  const [editTrack, setEditTrack] = useState('');
  const [editParentPhone, setEditParentPhone] = useState('');
  const [editKids, setEditKids] = useState('');

  // Delete modal
  const [deleting, setDeleting] = useState<UserProfile | null>(null);

  const filteredList = useMemo(() => {
    if (kind === 'supervisors') {
      const supRoles = new Set<UserRole>(Object.values(SUPERVISOR_CATEGORY_TO_ROLE));
      const allSups = members.filter((m) => supRoles.has(m.role));
      if (supFilter === 'الكل') return allSups;
      const targetRole = SUPERVISOR_CATEGORY_TO_ROLE[supFilter];
      return allSups.filter((m) => m.role === targetRole);
    }
    if (kind === 'teachers') return members.filter((m) => m.role === 'teacher');
    if (kind === 'parents') return members.filter((m) => m.role === 'parent');
    return members.filter((m) => m.role === 'student');
  }, [kind, members, supFilter]);

  const supCounts = useMemo(() => {
    return {
      edu: members.filter((m) => m.role === 'edu_supervisor').length,
      adm: members.filter((m) => m.role === 'admin_supervisor').length,
      crd: members.filter((m) => m.role === 'edu_coordinator').length,
      ops: members.filter((m) => m.role === 'admin_staff').length,
    };
  }, [members]);

  const handleAdd = async () => {
    const cleanName = name.trim();
    const cleanNid = nationalId.trim();
    if (kind === 'parents') {
      if (!cleanName || !isValidPhoneInput(phone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى كتابة اسم ولي الأمر ورقم الجوال (لتسجيل الدخول).',
        });
        return;
      }
      if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
        onShowToast({
          type: 'error',
          text: 'في حال إدخال رقم الهوية يجب أن يتكون من 10 أرقام صحيحة.',
        });
        return;
      }
    } else if (!cleanName || !/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'يرجى كتابة الاسم الكامل ورقم هوية من 10 أرقام.' });
      return;
    }

    let role: UserRole = 'student';
    if (kind === 'supervisors') role = categoryToRole(supCategory);
    else if (kind === 'teachers') role = 'teacher';
    else if (kind === 'parents') role = 'parent';

    if (kind === 'students') {
      const parsedAge = Number(studentAge);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
        return;
      }
    }

    setBusy(true);
    const res = await createAccount({
      name: cleanName,
      nationalId: cleanNid,
      age: kind === 'students' ? Number(studentAge) : null,
      phone,
      parentPhone: kind === 'students' ? parentPhone.trim() : undefined,
      role,
      roleTitle: ROLE_TO_LABEL[role],
      complexId,
      assignedComplex: complexName,
      halqaName: kind === 'teachers' || kind === 'students' ? halqaName.trim() || 'غير محدد' : null,
      track: kind === 'students' ? track.trim() || '5 أجزاء' : null,
      childrenNames: kind === 'parents' ? childrenNames.trim() || '—' : null,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setName('');
    setNationalId('');
    setStudentAge('');
    setPhone('');
    setHalqaName('');
    setTrack('');
    setParentPhone('');
    setChildrenNames('');
    await onRefresh();
    onShowToast({ type: 'success', text: `تمت إضافة «${cleanName}» بنجاح.` });
  };

  const openEdit = (u: UserProfile) => {
    setEditing(u);
    setEditName(u.name);
    setEditNid(
      u.role === 'parent' && (u.nationalId.startsWith('05') || u.nationalId.startsWith('99'))
        ? ''
        : u.nationalId
    );
    setEditPhone(u.phone || '');
    setEditCat(roleToSupervisorCategory(u.role) || 'مشرف تعليمي');
    setEditHalqa(u.halqaName || '');
    setEditTrack(u.track || '');
    setEditParentPhone(u.parentPhone || '');
    setEditKids(u.childrenNames || '');
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const cleanEditNid = editNid.trim();
    if (kind === 'parents') {
      if (!editName.trim() || !isValidPhoneInput(editPhone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى كتابة اسم ولي الأمر ورقم الجوال (لتسجيل الدخول).',
        });
        return;
      }
      if (cleanEditNid && !/^\d{10}$/.test(cleanEditNid)) {
        onShowToast({
          type: 'error',
          text: 'رقم الهوية في حال إدخاله يجب أن يتكون من 10 أرقام.',
        });
        return;
      }
    } else if (!editName.trim() || !/^\d{10}$/.test(cleanEditNid)) {
      onShowToast({ type: 'error', text: 'يرجى كتابة الاسم ورقم هوية من 10 أرقام.' });
      return;
    }

    setBusy(true);
    const role: UserRole =
      kind === 'supervisors' ? categoryToRole(editCat) : editing.role;

    const res = await updateAccount(editing.id, {
      name: editName,
      nationalId: cleanEditNid,
      phone: editPhone,
      parentPhone: kind === 'students' ? editParentPhone.trim() : undefined,
      role,
      roleTitle: ROLE_TO_LABEL[role],
      halqaName: kind === 'teachers' || kind === 'students' ? editHalqa.trim() || 'غير محدد' : undefined,
      track: kind === 'students' ? editTrack.trim() || '5 أجزاء' : undefined,
      childrenNames: kind === 'parents' ? editKids.trim() || '—' : undefined,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setEditing(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حفظ التعديلات بنجاح.' });
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    const res = await deleteAccount(deleting.id);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeleting(null);
    await onRefresh();
    onShowToast({ type: 'success', text: 'تم حذف السجل.' });
  };

  const handleDownloadJson = () => {
    if (kind === 'supervisors') {
      downloadJsonFile(
        'supervisors.json',
        filteredList.map((u) => ({
          name: u.name,
          nationalId: u.nationalId,
          phone: u.phone || '',
          category: ROLE_TO_LABEL[u.role],
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON للمشرفين.' });
    } else if (kind === 'teachers') {
      downloadJsonFile(
        'teachers.json',
        filteredList.map((u) => ({
          name: u.name,
          nationalId: u.nationalId,
          phone: u.phone || '',
          mosqueHalqa: u.halqaName || '',
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON للمعلمين.' });
    } else if (kind === 'parents') {
      downloadJsonFile(
        'parents.json',
        filteredList.map((u) => ({
          name: u.name,
          phone: u.phone || '',
          childrenNames: u.childrenNames || '',
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON لأولياء الأمور.' });
    } else {
      downloadJsonFile(
        'students.json',
        filteredList.map((u) => ({
          name: u.name,
          nationalId: u.nationalId,
          phone: u.phone || '',
          mosqueHalqa: u.halqaName || '',
          track: u.track || '',
          parentPhone: u.parentPhone || '',
        }))
      );
      onShowToast({ type: 'success', text: 'تم تنزيل ملف JSON للطلاب.' });
    }
  };

  const handleUploadJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const items =
        kind === 'supervisors'
          ? parseSupervisorsJson(parsed)
          : kind === 'teachers'
          ? parseTeachersJson(parsed)
          : kind === 'parents'
          ? parseParentsJson(parsed)
          : parseStudentsJson(parsed);

      if (!items.length) {
        onShowToast({ type: 'error', text: 'لم يتم العثور على سجلات صالحة في الملف.' });
        return;
      }

      setBusy(true);
      const res = await bulkImportComplexUsers(complexId, complexName, items);
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }
      await onRefresh();
      onShowToast({ type: 'success', text: `تم استيراد ${res.data} سجل بنجاح.` });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر قراءة ملف JSON.' });
    }
  };

  const handleCopySchema = async () => {
    try {
      await navigator.clipboard?.writeText(SECTION_JSON_SCHEMAS[kind]);
      onShowToast({ type: 'success', text: 'تم نسخ بنية JSON المطلوبة لهذا القسم.' });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  const sectionTitle =
    kind === 'supervisors'
      ? 'إضافة مشرف أو منسق جديد'
      : kind === 'teachers'
      ? 'إضافة معلم جديد'
      : kind === 'parents'
      ? 'إضافة ولي أمر جديد'
      : 'إضافة طالب أو إرفاق عبر JSON';

  return (
    <div className="flex flex-col gap-6">
      {kind === 'supervisors' && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => setSupFilter('مشرف تعليمي')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'مشرف تعليمي'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">مشرف تعليمي</span>
            <strong className="font-headline text-headline-lg text-light-primary tabular-nums">
              {supCounts.edu}
            </strong>
          </button>
          <button
            type="button"
            onClick={() => setSupFilter('مشرف إداري')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'مشرف إداري'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">مشرف إداري</span>
            <strong className="font-headline text-headline-lg text-light-secondary tabular-nums">
              {supCounts.adm}
            </strong>
          </button>
          <button
            type="button"
            onClick={() => setSupFilter('منسق تعليمي')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'منسق تعليمي'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">منسق تعليمي</span>
            <strong className="font-headline text-headline-lg text-success tabular-nums">
              {supCounts.crd}
            </strong>
          </button>
          <button
            type="button"
            onClick={() => setSupFilter('إداري')}
            className={`bg-light-surface-container-lowest/95 border rounded p-4 text-right transition-colors ${
              supFilter === 'إداري'
                ? 'border-light-primary ring-1 ring-light-primary'
                : 'border-light-outline-variant hover:border-light-primary'
            }`}
          >
            <span className="text-body-sm text-light-on-surface-variant block">إداري</span>
            <strong className="font-headline text-headline-lg text-warning tabular-nums">
              {supCounts.ops}
            </strong>
          </button>
        </section>
      )}

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">{sectionTitle}</h2>
          <div className="flex flex-wrap gap-2">
            {kind === 'supervisors' && (
              <button
                type="button"
                onClick={() => setSupFilter('الكل')}
                className={`px-3 py-1.5 rounded-sm font-label text-label-md ${
                  supFilter === 'الكل'
                    ? 'bg-light-primary text-light-on-primary'
                    : 'bg-light-surface-container text-light-on-surface'
                }`}
              >
                عرض الكل
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container font-label text-label-md hover:bg-light-surface-container-high"
            >
              <span className="material-symbols-outlined text-[16px]">download</span>
              <span>تنزيل JSON</span>
            </button>
            <label className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container font-label text-label-md cursor-pointer hover:bg-light-surface-container-high">
              <span className="material-symbols-outlined text-[16px]">upload</span>
              <span>رفع JSON</span>
              <input type="file" accept=".json" onChange={handleUploadJson} className="hidden" />
            </label>
            <button
              type="button"
              onClick={handleCopySchema}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-md"
            >
              <span className="material-symbols-outlined text-[16px]">content_copy</span>
              <span>نسخ بنية JSON</span>
            </button>
          </div>
        </div>

        <div
          className={`grid grid-cols-1 sm:grid-cols-2 ${
            kind === 'students' ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
          } gap-3 items-end`}
        >
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">الاسم الكامل</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="الاسم الكامل"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          {kind !== 'parents' && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">رقم الهوية</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={10}
                value={nationalId}
                onChange={(e) => setNationalId(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                placeholder="10 أرقام"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
              />
            </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              {kind === 'parents'
                ? 'رقم الجوال (لتسجيل الدخول) *'
                : kind === 'students'
                ? 'جوال الطالب (اختياري)'
                : 'رقم الجوال'}
            </span>
            <input
              type="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, '').slice(0, 15))}
              placeholder="05xxxxxxxx"
              dir="ltr"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md text-right"
            />
          </label>

          {kind === 'students' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">جوال ولي الأمر</span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={parentPhone}
                  onChange={(e) =>
                    setParentPhone(e.target.value.replace(/[^\d+]/g, '').slice(0, 15))
                  }
                  placeholder="05xxxxxxxx"
                  dir="ltr"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md text-right"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">العمر (إلزامي) *</span>
                <input
                  type="number"
                  min={4}
                  max={80}
                  required
                  value={studentAge}
                  onChange={(e) => setStudentAge(e.target.value)}
                  placeholder="مثال: 13"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                />
              </label>
            </>
          )}

          {kind === 'supervisors' && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">الفئة</span>
              <AppSelect
                value={supCategory}
                onChange={(val) => setSupCategory(val as SupervisorCategory)}
                searchable={false}
                options={SUPERVISOR_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          )}

          {(kind === 'teachers' || kind === 'students') && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">المسجد / الحلقة</span>
              <input
                type="text"
                value={halqaName}
                onChange={(e) => setHalqaName(e.target.value)}
                placeholder="جامع أبي بكر — حلقة الإتقان"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
          )}

          {kind === 'students' && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">المسار (الأجزاء)</span>
              <input
                type="text"
                value={track}
                onChange={(e) => setTrack(e.target.value)}
                placeholder="10 أجزاء"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
          )}

          {kind === 'parents' && (
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md">الأبناء المرتبطون</span>
              <input
                type="text"
                value={childrenNames}
                onChange={(e) => setChildrenNames(e.target.value)}
                placeholder="مثال: عبد الله، عمر"
                className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
              />
            </label>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={handleAdd}
            className="px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            {kind === 'supervisors'
              ? 'أضف المشرف'
              : kind === 'teachers'
              ? 'أضف المعلم'
              : kind === 'parents'
              ? 'أضف ولي الأمر'
              : 'أضف الطالب'}
          </button>
        </div>
      </section>

      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 font-medium">الاسم</th>
                {kind !== 'parents' && <th className="px-4 py-3 font-medium">رقم الهوية</th>}
                <th className="px-4 py-3 font-medium">
                  {kind === 'parents' ? 'رقم الجوال (للدخول)' : 'رقم الجوال'}
                </th>
                {kind === 'supervisors' && <th className="px-4 py-3 font-medium">الفئة</th>}
                {(kind === 'teachers' || kind === 'students') && (
                  <th className="px-4 py-3 font-medium">المسجد / الحلقة</th>
                )}
                {kind === 'students' && <th className="px-4 py-3 font-medium">المسار</th>}
                {kind === 'parents' && <th className="px-4 py-3 font-medium">الأبناء</th>}
                <th className="px-4 py-3 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {filteredList.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-light-on-surface-variant">
                    لا توجد بيانات مسجلة في هذا القسم حاليًا.
                  </td>
                </tr>
              ) : (
                filteredList.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3 font-medium">{u.name}</td>
                    {kind !== 'parents' && (
                      <td className="px-4 py-3 font-mono tabular-nums">{u.nationalId}</td>
                    )}
                    <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                      {u.phone || '—'}
                    </td>
                    {kind === 'supervisors' && (
                      <td className="px-4 py-3">
                        <span className="px-2.5 py-0.5 rounded-full bg-info-container text-on-info-container text-label-md">
                          {ROLE_TO_LABEL[u.role]}
                        </span>
                      </td>
                    )}
                    {(kind === 'teachers' || kind === 'students') && (
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        {u.halqaName || 'غير محدد'}
                      </td>
                    )}
                    {kind === 'students' && (
                      <td className="px-4 py-3">{u.track || '5 أجزاء'}</td>
                    )}
                    {kind === 'parents' && (
                      <td className="px-4 py-3 text-light-on-surface-variant">
                        {u.childrenNames || '—'}
                      </td>
                    )}
                    <td className="px-4 py-3 flex gap-3">
                      <button
                        type="button"
                        onClick={() => openEdit(u)}
                        className="text-light-primary font-label text-label-md hover:underline"
                      >
                        تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(u)}
                        className="text-light-error font-label text-label-md hover:underline"
                      >
                        حذف
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل البيانات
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
                <span className="font-label text-label-md">الاسم</span>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                />
              </label>
              {kind !== 'parents' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">رقم الهوية</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={10}
                    value={editNid}
                    onChange={(e) => setEditNid(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                  />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  {kind === 'parents' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value.replace(/[^\d+]/g, '').slice(0, 15))}
                  placeholder="05xxxxxxxx"
                  dir="ltr"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md text-right"
                />
              </label>

              {kind === 'supervisors' && (
                <div className="flex flex-col gap-1">
                  <span className="font-label text-label-md">الفئة</span>
                  <AppSelect
                    value={editCat}
                    onChange={(val) => setEditCat(val as SupervisorCategory)}
                    searchable={false}
                    options={SUPERVISOR_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  />
                </div>
              )}

              {(kind === 'teachers' || kind === 'students') && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">المسجد / الحلقة</span>
                  <input
                    type="text"
                    value={editHalqa}
                    onChange={(e) => setEditHalqa(e.target.value)}
                    className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                </label>
              )}

              {kind === 'students' && (
                <>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">المسار (الأجزاء)</span>
                    <input
                      type="text"
                      value={editTrack}
                      onChange={(e) => setEditTrack(e.target.value)}
                      className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="font-label text-label-md">
                      جوال ولي الأمر (لتسجيل دخوله وتفعيل حسابه تلقائياً)
                    </span>
                    <input
                      type="tel"
                      inputMode="tel"
                      value={editParentPhone}
                      onChange={(e) =>
                        setEditParentPhone(e.target.value.replace(/[^\d+]/g, '').slice(0, 15))
                      }
                      placeholder="05xxxxxxxx"
                      dir="ltr"
                      className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md text-right"
                    />
                  </label>
                </>
              )}

              {kind === 'parents' && (
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">الأبناء المرتبطون</span>
                  <input
                    type="text"
                    value={editKids}
                    onChange={(e) => setEditKids(e.target.value)}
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
                disabled={busy}
                onClick={handleSaveEdit}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                حفظ التعديلات
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={!!deleting}
        description={`هل أنت متأكد من حذف «${deleting?.name || ''}»؟`}
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
