import React, { useMemo, useState } from 'react';
import {
  attachExistingUserToRoleAndMosque,
  buildTelLink,
  buildWhatsAppLink,
  ExistingAccountMatch,
  findExistingAccountByNationalId,
} from '../services/platformService';
import { MosqueRecord, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect, AppSelectOption } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { AlsoRolesNote } from './AlsoRolesNote';
import { MultiMosqueSelector } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { MotherLinkButtons, MotherStatusBadge, readMotherCreator, RegistrationLinksPanel } from './MotherLinkButtons';
import { BulkDisableToolbar } from './BulkDisableAccounts';
import {
  bulkDisableEligibleIds,
  canBulkDisableAccount,
  selectAllVisibleBulk,
  toggleBulkSelection,
} from '../lib/motherSync';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import {
  currentListRole,
  formatUserMosquesLabel,
  getUserMosqueIds,
  getUserMosqueIdsForRole,
  peopleInRole,
  personHasAnyRole,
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
  users: localUsers,
  onRefresh,
  onShowToast,
}) => {
  const users = useMergedMotherPeople(localUsers, { complexId, complexName, mosques });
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const eduSupervisors = useMemo(
    () => peopleInRole(users, ['edu_supervisor', 'supervisor']),
    [users]
  );
  const adminSupervisors = useMemo(
    () => peopleInRole(users, 'admin_supervisor'),
    [users]
  );
  const eduCoordinators = useMemo(
    () => peopleInRole(users, ['edu_coordinator', 'coordinator']),
    [users]
  );
  const adminStaff = useMemo(
    () => peopleInRole(users, 'admin_staff'),
    [users]
  );
  const officers = useMemo(
    () =>
      peopleInRole(users, ['financial_officer', 'equipment_officer', 'media_officer']),
    [users]
  );
  const displayScreens = useMemo(() => peopleInRole(users, 'display'), [users]);
  // Committee heads are teachers/supervisors (shown in their own
  // sections/lists), not a separate judge category here.
  const complexManagers = useMemo(
    () => peopleInRole(users, ['complex_manager', 'system_admin']),
    [users]
  );

  // «تعطيل المحدد»: complex-manager ceiling over his complex's staff
  // (never another complex/platform manager, never himself).
  const creatorScope = { complexId, complexName };
  const creator = readMotherCreator(creatorScope);
  const bulkEligibility = {
    creatorRole: creator.role || 'complex_manager',
    currentUserId: creator.id,
    currentMotherPersonId: creator.motherPersonId,
    currentNationalId: creator.nationalId,
    complexId,
  };
  const isBulkEligible = (u: UserProfile) => canBulkDisableAccount(u, bulkEligibility);
  const visibleStaff = useMemo(() => {
    const byId = new Map<string, UserProfile>();
    for (const group of [
      eduSupervisors, adminSupervisors, eduCoordinators, adminStaff,
      complexManagers, officers, displayScreens,
    ]) {
      for (const u of group) if (!byId.has(u.id)) byId.set(u.id, u);
    }
    return [...byId.values()];
  }, [eduSupervisors, adminSupervisors, eduCoordinators, adminStaff, complexManagers, officers, displayScreens]);
  const eligibleVisibleIds = bulkDisableEligibleIds(visibleStaff, bulkEligibility);
  const selectedEligibleUsers = visibleStaff.filter(
    (u) => selectedIds.has(u.id) && isBulkEligible(u)
  );
  const allVisibleSelected =
    eligibleVisibleIds.length > 0 &&
    eligibleVisibleIds.every((id) => selectedIds.has(id));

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

  const renderMemberCard = (u: UserProfile, subText: string, sectionRole?: UserRole) => {
    const wa = buildWhatsAppLink(u.phone);
    return (
      <div
        key={`${sectionRole || 'member'}-${u.id}`}
        className="p-3.5 rounded bg-light-surface-container-low border border-light-outline-variant/60 flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-2">
          <input
            type="checkbox"
            checked={selectedIds.has(u.id)}
            disabled={!isBulkEligible(u)}
            onChange={(e) =>
              setSelectedIds((prev) => toggleBulkSelection(prev, u.id, e.target.checked))
            }
            aria-label={`تحديد ${u.name}`}
            title={
              isBulkEligible(u)
                ? undefined
                : 'لا يمكن تعطيل هذا الحساب من هنا (حسابك الحالي أو خارج صلاحيتك)'
            }
            className="mt-1 shrink-0 rounded-sm accent-[#004352] disabled:opacity-50"
          />
          <div className="min-w-0 flex-1">
            <strong className="block font-medium text-light-on-surface truncate">{u.name}</strong>
            <MotherStatusBadge motherStatus={u.motherStatus} fromMother={u.fromMother} />
            <AlsoRolesNote user={u} currentRole={sectionRole} />
            <span className="text-body-sm text-light-primary block truncate">{subText}</span>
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
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {wa && (
              <a
                href={wa}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[40px] items-center px-1 text-success font-label text-label-sm hover:underline"
              >
                واتساب
              </a>
            )}
            {buildTelLink(u.phone) && (
              <a
                href={buildTelLink(u.phone)}
                className="inline-flex min-h-[40px] items-center px-1 text-light-primary font-label text-label-sm hover:underline"
              >
                اتصال
              </a>
            )}
            <MotherLinkButtons personId={u.motherPersonId} nationalId={u.nationalId} phone={u.phone} personName={u.name} hideCreate showPersonActions editLabel="تعديل" disableLabel="تعطيل" />
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <RegistrationLinksPanel
        section="staff"
        complexId={complexId}
        complexName={complexName}
        mosques={mosques}
        onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
      />

      <BulkDisableToolbar
        selectedAccounts={selectedEligibleUsers}
        creatorScope={creatorScope}
        creatorRoleFallback="complex_manager"
        selectAll={{
          checked: allVisibleSelected,
          disabled: eligibleVisibleIds.length === 0,
          onChange: (checked) =>
            setSelectedIds((prev) => selectAllVisibleBulk(prev, eligibleVisibleIds, checked)),
        }}
        onClearSelection={() => setSelectedIds(new Set())}
        onRefresh={onRefresh}
        onShowToast={onShowToast}
      />

      {/* 4 Role Groups */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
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
              eduSupervisors.map((u) => renderMemberCard(u, 'نطاق: جميع مساجد المجمع', currentListRole(u, ['edu_supervisor', 'supervisor']) ?? undefined))
            )}
          </div>
        </section>

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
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

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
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
                  currentListRole(u, ['edu_coordinator', 'coordinator']) ?? undefined,
                )
              )
            )}
          </div>
        </section>

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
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

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              مدراء المجمع ({complexManagers.length})
            </h2>
            <span className="text-body-sm text-light-primary">جميع المساجد</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {complexManagers.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant py-3">
                لا يوجد مدراء مجمع مسجلون بعد.
              </p>
            ) : (
              complexManagers.map((u) =>
                renderMemberCard(
                  u,
                  personHasAnyRole(u, 'system_admin') && !personHasAnyRole(u, 'complex_manager')
                    ? 'مدير منصة'
                    : 'مدير مجمع',
                  currentListRole(u, ['complex_manager', 'system_admin']) ?? undefined,
                ),
              )
            )}
          </div>
        </section>

        <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              الماليون والتجهيزات والإعلاميون ({officers.length})
            </h2>
            <span className="text-body-sm text-light-primary">نطاق المجمع</span>
          </div>
          <div className="flex flex-col gap-2.5">
            {officers.length === 0 ? (
              <p className="text-body-sm text-light-on-surface-variant py-3">
                لا يوجد ماليون أو تجهيزات أو إعلاميون مسجلون بعد.
              </p>
            ) : (
              officers.map((u) => {
                const officerRole =
                  currentListRole(u, ['financial_officer', 'equipment_officer', 'media_officer']) ??
                  undefined;
                return renderMemberCard(
                  u,
                  officerRole === 'financial_officer'
                    ? 'مالي — نطاق المجمع'
                    : officerRole === 'equipment_officer'
                      ? 'تجهيزات — نطاق المجمع'
                      : 'إعلام — نطاق المجمع',
                  officerRole,
                );
              })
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
                لا توجد شاشات عرض بعد.
              </p>
            ) : (
              displayScreens.map((u) => renderMemberCard(u, 'نطاق: شاشة عرض مباشرة للمجمع', 'display'))
            )}
          </div>
        </section>
      </div>

    </div>
  );
};
