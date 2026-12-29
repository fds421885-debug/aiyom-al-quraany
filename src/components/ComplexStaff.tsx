import React, { useMemo, useState } from 'react';
import {
  attachExistingUserToRoleAndMosque,
  buildTelLink,
  buildWhatsAppLink,
  createAccount,
  deleteAccount,
  ExistingAccountMatch,
  findExistingAccountByNationalId,
  updateAccount,
} from '../services/platformService';
import { MosqueRecord, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect, AppSelectOption } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { ExistingAccountLinkModal, RoleContextBadges } from './ExistingAccountLinkModal';
import { MultiMosqueSelector } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { RegistrationLinkModal } from './RegistrationLinkModal';
import {
  formatUserMosquesLabel,
  getUserMosqueIds,
  getUserMosqueIdsForRole,
  userHasRole,
} from '../utils/mosqueHelpers';

interface ComplexStaffProps {
  complexId: string;
  complexName: string;
  mosques: MosqueRecord[];
  users: UserProfile[];
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

type StaffRoleValue =
  | 'edu_supervisor'
  | 'admin_supervisor'
  | 'edu_coordinator'
  | 'admin_staff'
  | 'display';

const STAFF_ROLE_OPTIONS: AppSelectOption[] = [
  { value: '', label: '— اختر الصفة الإدارية / الإشرافية —' },
  {
    value: 'edu_supervisor',
    label: 'مشرف تعليمي',
    subLabel: 'عام على جميع مساجد المجمع',
  },
  {
    value: 'admin_supervisor',
    label: 'مشرف إداري',
    subLabel: 'عام على جميع مساجد المجمع',
  },
  {
    value: 'edu_coordinator',
    label: 'منسق تعليمي',
    subLabel: 'يرتبط بمسجد واحد أو أكثر',
  },
  {
    value: 'admin_staff',
    label: 'إداري',
    subLabel: 'يرتبط بمسجد واحد أو أكثر',
  },
  {
    value: 'display',
    label: 'العارض (شاشة العرض)',
    subLabel: 'عرض مباشر للحلقات واللجان ولوحة الشرف',
  },
];

const needsMosque = (role: string): boolean =>
  role === 'edu_coordinator' || role === 'admin_staff';

export const ComplexStaff: React.FC<ComplexStaffProps> = ({
  complexId,
  complexName,
  mosques,
  users,
  onRefresh,
  onShowToast,
}) => {
  const mosqueObjById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);

  // Add Form State
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<StaffRoleValue | ''>('');
  const [mosqueIds, setMosqueIds] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Edit Modal State
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<StaffRoleValue>('edu_supervisor');
  const [editRoleChanged, setEditRoleChanged] = useState(false);
  const [editMosqueIds, setEditMosqueIds] = useState<string[]>([]);

  // Delete, Missing-Fields, Existing-Account & Registration Link Modal State
  const [deleting, setDeleting] = useState<UserProfile | null>(null);
  const [missingFields, setMissingFields] = useState<string[] | null>(null);
  const [existingMatch, setExistingMatch] = useState<ExistingAccountMatch | null>(null);
  const [regLinkModalOpen, setRegLinkModalOpen] = useState(false);

  const eduSupervisors = useMemo(
    () => users.filter((u) => userHasRole(u, 'edu_supervisor') || userHasRole(u, 'supervisor')),
    [users]
  );
  const adminSupervisors = useMemo(
    () => users.filter((u) => userHasRole(u, 'admin_supervisor')),
    [users]
  );
  const eduCoordinators = useMemo(
    () => users.filter((u) => userHasRole(u, 'edu_coordinator') || userHasRole(u, 'coordinator')),
    [users]
  );
  const adminStaff = useMemo(() => users.filter((u) => userHasRole(u, 'admin_staff')), [users]);
  const displayScreens = useMemo(() => users.filter((u) => userHasRole(u, 'display')), [users]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing: string[] = [];
    if (!name.trim()) missing.push('الاسم الكامل');
    if (!/^\d{10}$/.test(nationalId.trim())) missing.push('رقم الهوية (10 أرقام صحيحة)');
    if (!role) missing.push('الصفة (مشرف تعليمي، مشرف إداري، منسق تعليمي، إداري، أو العارض)');
    if (role && needsMosque(role) && mosqueIds.length === 0) {
      missing.push('اختيار مسجد واحد على الأقل');
    }

    if (missing.length > 0) {
      setMissingFields(missing);
      return;
    }

    const mNames = mosqueIds
      .map((mid) => mosqueObjById.get(mid)?.name)
      .filter((v): v is string => Boolean(v));

    setSubmitting(true);
    const existingRes = await findExistingAccountByNationalId(nationalId.trim(), complexId);
    if (existingRes.data) {
      setSubmitting(false);
      setExistingMatch(existingRes.data);
      return;
    }

    const res = await createAccount({
      name: name.trim(),
      nationalId: nationalId.trim(),
      phone: phone.trim(),
      role: role as UserRole,
      complexId,
      assignedComplex: complexName,
      mosqueId: needsMosque(role) ? mosqueIds[0] || null : null,
      mosqueIds: needsMosque(role) ? mosqueIds : [],
      halqaName: needsMosque(role) && mNames.length > 0 ? mNames.join('، ') : null,
    });
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setName('');
    setNationalId('');
    setPhone('');
    setRole('');
    setMosqueIds([]);
    onShowToast({ type: 'success', text: `تمت إضافة «${res.data?.name}» بنجاح.` });
    await onRefresh();
  };

  const handleConfirmLinkExisting = async ({ syncSharedProfile }: { syncSharedProfile: boolean }) => {
    if (!existingMatch || !role) return;
    setSubmitting(true);
    const res = await attachExistingUserToRoleAndMosque({
      existingUserId: existingMatch.user.id,
      complexId,
      role: role as UserRole,
      mosqueIds: needsMosque(role) ? mosqueIds : [],
      syncSharedProfile,
      name: name.trim(),
      phone: phone.trim(),
    });
    setSubmitting(false);

    if (res.error || !res.data) {
      onShowToast({ type: 'error', text: res.error || 'تعذر ربط الحساب بهذا الدور.' });
      return;
    }

    setExistingMatch(null);
    setName('');
    setNationalId('');
    setPhone('');
    setRole('');
    setMosqueIds([]);
    onShowToast({
      type: 'success',
      text: `تم ربط «${res.data.name}» بهذا الدور بنفس الحساب الموحد بنجاح.`,
    });
    await onRefresh();
  };

  const openEdit = (u: UserProfile, sectionRole?: StaffRoleValue) => {
    setEditing(u);
    setEditName(u.name);
    setEditNid(u.nationalId);
    setEditPhone(u.phone || '');
    const mappedRole: StaffRoleValue =
      sectionRole ||
      (u.role === 'admin_supervisor'
        ? 'admin_supervisor'
        : u.role === 'edu_coordinator' || u.role === 'coordinator'
          ? 'edu_coordinator'
          : u.role === 'admin_staff'
            ? 'admin_staff'
            : u.role === 'display'
              ? 'display'
              : 'edu_supervisor');
    setEditRole(mappedRole);
    setEditRoleChanged(false);
    const scopedMids = getUserMosqueIdsForRole(u, mappedRole);
    setEditMosqueIds(scopedMids.length > 0 ? scopedMids : getUserMosqueIds(u));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;

    const missing: string[] = [];
    if (!editName.trim()) missing.push('الاسم الكامل');
    if (!/^\d{10}$/.test(editNid.trim())) missing.push('رقم الهوية (10 أرقام صحيحة)');
    if (needsMosque(editRole) && editMosqueIds.length === 0) {
      missing.push('اختيار مسجد واحد على الأقل');
    }

    if (missing.length > 0) {
      setMissingFields(missing);
      return;
    }

    const mNames = editMosqueIds
      .map((mid) => mosqueObjById.get(mid)?.name)
      .filter((v): v is string => Boolean(v));

    const keepPrimaryRole = !editRoleChanged && editing.role !== editRole;

    setSubmitting(true);
    const res = await updateAccount(
      editing.id,
      keepPrimaryRole
        ? {
            name: editName.trim(),
            nationalId: editNid.trim(),
            phone: editPhone.trim(),
          }
        : {
            name: editName.trim(),
            nationalId: editNid.trim(),
            phone: editPhone.trim(),
            role: editRole,
            mosqueId: needsMosque(editRole) ? editMosqueIds[0] || null : null,
            mosqueIds: needsMosque(editRole) ? editMosqueIds : [],
            halqaName: needsMosque(editRole) && mNames.length > 0 ? mNames.join('، ') : null,
          }
    );
    setSubmitting(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setEditing(null);
    onShowToast({ type: 'success', text: 'تم تحديث البيانات بنجاح.' });
    await onRefresh();
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    setSubmitting(true);
    const res = await deleteAccount(deleting.id);
    setSubmitting(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setDeleting(null);
    onShowToast({ type: 'success', text: 'تم حذف السجل بنجاح.' });
    await onRefresh();
  };

  const renderBadge = (status: UserProfile['attendanceStatus']) =>
    status === 'حاضر' ? (
      <span className="px-2.5 py-0.5 rounded-full bg-success-container text-on-success-container text-label-sm font-label shrink-0">
        حاضر
      </span>
    ) : status === 'متأخر' ? (
      <span className="px-2.5 py-0.5 rounded-full bg-warning-container text-on-warning-container text-label-sm font-label shrink-0">
        متأخر
      </span>
    ) : (
      <span className="px-2.5 py-0.5 rounded-full bg-light-error/10 text-light-error text-label-sm font-label shrink-0">
        غائب
      </span>
    );

  const renderMemberCard = (u: UserProfile, subText: string, sectionRole?: StaffRoleValue) => {
    const wa = buildWhatsAppLink(u.phone);
    return (
      <div
        key={`${sectionRole || 'member'}-${u.id}`}
        className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant/60 flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <strong className="block font-medium text-light-on-surface truncate">{u.name}</strong>
            <span className="text-body-sm text-light-primary block truncate">{subText}</span>
            <RoleContextBadges user={u} excludeRole={sectionRole} className="mt-1" />
          </div>
          {renderBadge(u.attendanceStatus)}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-light-on-surface-variant pt-1.5 border-t border-light-outline-variant/50">
          <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
            <span>هوية: {u.nationalId}</span>
            {u.phone && (
              <span dir="ltr" className="text-light-on-surface">
                {u.phone}
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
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
            {buildTelLink(u.phone) && (
              <a
                href={buildTelLink(u.phone)}
                className="text-light-primary font-label text-label-sm hover:underline"
              >
                اتصال
              </a>
            )}
            <button
              type="button"
              onClick={() => openEdit(u, sectionRole)}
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
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Quick Add Form */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-outline-variant pb-3">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px] text-light-primary">
              person_add
            </span>
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              إضافة مشرف أو منسق أو إداري جديد
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setRegLinkModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-sm bg-info-container text-on-info-container border border-light-primary/25 font-label text-label-md hover:opacity-90"
          >
            <span className="material-symbols-outlined text-[18px]">link</span>
            <span>روابط التسجيل المباشر</span>
          </button>
        </div>

        <form onSubmit={handleCreate} noValidate className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-end">
          <label className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md">الاسم الكامل *</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="الاسم الثلاثي"
              className="h-10 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 text-body-md"
            />
          </label>

          <label className="flex flex-col gap-1 min-w-0">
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

          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md">رقم الجوال / الهاتف</span>
            <PhoneInput
              value={phone}
              onChange={setPhone}
              placeholder="05xxxxxxxx"
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الصفة *</span>
            <AppSelect
              value={role}
              onChange={(val) => {
                setRole(val as StaffRoleValue | '');
                if (!needsMosque(val)) {
                  setMosqueIds([]);
                } else if (mosqueIds.length === 0 && mosques[0]?.id) {
                  setMosqueIds([mosques[0].id]);
                }
              }}
              options={STAFF_ROLE_OPTIONS}
              placeholder="— اختر الصفة —"
            />
          </div>

          {!needsMosque(role) && (
            <div className="h-10 px-3 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60 flex items-center text-body-sm text-light-on-surface-variant">
              {role ? 'عام على جميع مساجد المجمع' : 'اختر الصفة لتحديد النطاق'}
            </div>
          )}

          {needsMosque(role) && (
            <div className="sm:col-span-2 lg:col-span-3">
              <MultiMosqueSelector
                mosques={mosques}
                selectedMosqueIds={mosqueIds}
                onChangeMosqueIds={setMosqueIds}
                isTeacher={false}
              />
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>{submitting ? 'جارٍ الإضافة...' : 'إضافة وحفظ'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* 4 Role Groups */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              المشرفون التعليميون ({eduSupervisors.length})
            </h2>
            <span className="text-body-sm text-light-primary">جميع المساجد</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {eduSupervisors.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant py-3">
                لا يوجد مشرفون تعليميون مسجلون في المجمع بعد.
              </p>
            ) : (
              eduSupervisors.map((u) => renderMemberCard(u, 'نطاق: جميع مساجد المجمع', 'edu_supervisor'))
            )}
          </div>
        </section>

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              المشرفون الإداريون ({adminSupervisors.length})
            </h2>
            <span className="text-body-sm text-light-primary">جميع المساجد</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {adminSupervisors.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant py-3">
                لا يوجد مشرفون إداريون مسجلون في المجمع بعد.
              </p>
            ) : (
              adminSupervisors.map((u) => renderMemberCard(u, 'نطاق: جميع مساجد المجمع', 'admin_supervisor'))
            )}
          </div>
        </section>

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              المنسقون التعليميون ({eduCoordinators.length})
            </h2>
            <span className="text-body-sm text-light-on-surface-variant">مسجد واحد أو أكثر</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {eduCoordinators.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant py-3">
                لا يوجد منسقون تعليميون مسجلون بعد.
              </p>
            ) : (
              eduCoordinators.map((u) =>
                renderMemberCard(
                  u,
                  formatUserMosquesLabel(
                    u,
                    mosqueObjById,
                    undefined,
                    u.halqaName || 'مسجد غير محدد'
                  ),
                  'edu_coordinator'
                )
              )
            )}
          </div>
        </section>

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              الإداريون ({adminStaff.length})
            </h2>
            <span className="text-body-sm text-light-on-surface-variant">مسجد واحد أو أكثر</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {adminStaff.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant py-3">
                لا يوجد إداريون مسجلون بعد.
              </p>
            ) : (
              adminStaff.map((u) =>
                renderMemberCard(
                  u,
                  formatUserMosquesLabel(
                    u,
                    mosqueObjById,
                    undefined,
                    u.halqaName || 'مسجد غير محدد'
                  ),
                  'admin_staff'
                )
              )
            )}
          </div>
        </section>

        <section className="md:col-span-2 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              شاشات العرض — العارض ({displayScreens.length})
            </h2>
            <span className="text-body-sm text-light-primary">عرض مباشر على مستوى المجمع</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {displayScreens.length === 0 ? (
              <p className="md:col-span-2 text-body-sm text-light-on-surface-variant py-3">
                لا توجد حسابات عارض مضافة بعد. يمكنك إضافة حساب «العارض» من النموذج أعلاه لتشغيله على شاشة القاعة.
              </p>
            ) : (
              displayScreens.map((u) => renderMemberCard(u, 'نطاق: شاشة عرض مباشرة للمجمع', 'display'))
            )}
          </div>
        </section>
      </div>

      {/* Edit Staff Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-lg w-full p-4 sm:p-6 flex flex-col gap-4 shadow-md max-h-[90dvh] overflow-y-auto my-auto">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل بيانات {editing.name}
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
                <span className="font-label text-label-md">الاسم الكامل *</span>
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
                <span className="font-label text-label-md">الصفة *</span>
                <AppSelect
                  value={editRole}
                  onChange={(val) => {
                    const next = (val || 'edu_supervisor') as StaffRoleValue;
                    setEditRole(next);
                    setEditRoleChanged(true);
                    if (!needsMosque(next)) {
                      setEditMosqueIds([]);
                    } else if (editMosqueIds.length === 0 && mosques[0]?.id) {
                      setEditMosqueIds([mosques[0].id]);
                    }
                  }}
                  options={STAFF_ROLE_OPTIONS.filter((o) => o.value !== '')}
                />
              </div>

              {needsMosque(editRole) && (
                <MultiMosqueSelector
                  mosques={mosques}
                  selectedMosqueIds={editMosqueIds}
                  onChangeMosqueIds={setEditMosqueIds}
                  isTeacher={false}
                />
              )}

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
        title="تأكيد الحذف"
        description={`هل أنت متأكد من حذف «${deleting?.name || ''}»؟`}
        isBusy={submitting}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />

      <RegistrationLinkModal
        open={regLinkModalOpen}
        onClose={() => setRegLinkModalOpen(false)}
        allowedRoles={[
          'edu_supervisor',
          'admin_supervisor',
          'edu_coordinator',
          'admin_staff',
          'teacher',
          'student',
          'display',
        ]}
        complexId={complexId}
        complexName={complexName}
        mosques={mosques}
        onShowToast={onShowToast}
      />

      <ExistingAccountLinkModal
        open={!!existingMatch}
        match={existingMatch}
        targetRole={(role || 'edu_supervisor') as UserRole}
        targetMosqueNames={mosqueIds.map((id) => mosqueObjById.get(id)?.name || '').filter(Boolean)}
        pendingName={name}
        pendingPhone={phone}
        isBusy={submitting}
        onCancel={() => setExistingMatch(null)}
        onConfirm={handleConfirmLinkExisting}
      />
    </div>
  );
};
