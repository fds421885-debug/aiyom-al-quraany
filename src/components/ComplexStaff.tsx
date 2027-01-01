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
import { RoleContextBadges } from './ExistingAccountLinkModal';
import { MultiMosqueSelector } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { MotherLinkButtons, MotherStatusBadge, RegistrationLinksPanel } from './MotherLinkButtons';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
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
    label: 'عارض',
    subLabel: 'قراءة فقط لمجمعه ومسجده — بلا حلقة',
  },
];

const needsMosque = (role: string): boolean =>
  role === 'edu_coordinator' || role === 'admin_staff' || role === 'display';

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
  const adminStaff = useMemo(
    () => users.filter((u) => userHasRole(u, 'admin_staff')),
    [users]
  );
  const officers = useMemo(
    () =>
      users.filter(
        (u) =>
          userHasRole(u, 'financial_officer') ||
          userHasRole(u, 'equipment_officer') ||
          userHasRole(u, 'media_officer')
      ),
    [users]
  );
  const viewers = useMemo(() => users.filter((u) => userHasRole(u, 'display')), [users]);
  // Committee heads are teachers/supervisors (shown in their own
  // sections/lists), not a separate judge category here.
  const complexManagers = useMemo(
    () => users.filter((u) => userHasRole(u, 'complex_manager') || userHasRole(u, 'system_admin')),
    [users]
  );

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
            {sectionRole === 'display' && (
              <span className="inline-flex shrink-0 items-center rounded-full bg-info-container px-2 py-0.5 text-label-sm font-label text-on-info-container">
                عارض
              </span>
            )}
            <MotherStatusBadge motherStatus={u.motherStatus} fromMother={u.fromMother} />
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
      {/* «رابط العارضين» — accounts section only (complex manager's
          accounts/staff area); mosque chosen in the themed dialog. */}
      <RegistrationLinksPanel
        section="accounts"
        roles={['viewer']}
        complexId={complexId}
        complexName={complexName}
        mosques={mosques}
        onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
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
              eduSupervisors.map((u) => renderMemberCard(u, 'نطاق: جميع مساجد المجمع', 'edu_supervisor'))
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
                  'edu_coordinator'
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
              complexManagers.map((u) => renderMemberCard(u, u.role === 'system_admin' ? 'مدير منصة' : 'مدير مجمع'))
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
              officers.map((u) =>
                renderMemberCard(
                  u,
                  u.role === 'financial_officer'
                    ? 'مالي — نطاق المجمع'
                    : u.role === 'equipment_officer'
                      ? 'تجهيزات — نطاق المجمع'
                      : 'إعلام — نطاق المجمع'
                )
              )
            )}
          </div>
        </section>

        <section className="md:col-span-2 bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
            <h2 className="font-headline text-headline-sm text-light-on-surface">
              العارضون ({viewers.length})
            </h2>
            <span className="text-body-sm text-light-primary">عارض — قراءة فقط، مجمع + مسجد، بلا حلقة</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {viewers.length === 0 ? (
              <p className="md:col-span-2 text-body-sm text-light-on-surface-variant py-3">
                لا توجد حسابات عارض بعد.
              </p>
            ) : (
              viewers.map((u) =>
                renderMemberCard(
                  u,
                  `عارض — ${formatUserMosquesLabel(u, mosqueObjById, undefined, 'مسجد غير محدد')}`,
                  'display'
                )
              )
            )}
          </div>
        </section>
      </div>

    </div>
  );
};
