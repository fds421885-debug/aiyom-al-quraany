import React, { useMemo, useState } from 'react';
import {
  createHalqaWithMembers,
  isUserOnlineAt,
  isValidPhoneInput,
} from '../services/platformService';
import { HalqaRecord, MosqueRecord, normalizeLegacyAdminRole, ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { AppSelect } from './AppSelect';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';
import { MultiMosqueSelector, NEW_HALQA_SENTINEL } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { MotherLinkButtons, MotherStatusBadge, readMotherCreator, RegistrationLinksPanel } from './MotherLinkButtons';
import { BulkDisableToolbar } from './BulkDisableAccounts';
import {
  bulkDisableEligibleIds,
  canBulkDisableAccount,
  selectAllVisibleBulk,
  toggleBulkSelection,
  type RegistrationFixedRole,
} from '../lib/motherSync';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import {
  currentListRole,
  dedupePeopleByPerson,
  formatUserMosquesLabel,
  getPersonRoles,
  getUserMosqueIds,
  isMultiMosqueRole,
  personHasAnyRole,
  userBelongsToMosque,
} from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

interface ScopedAccountsManagerProps {
  complexId: string;
  complexName: string;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  users: UserProfile[];
  currentUserId: string;
  allowedRoles: UserRole[];
  /** When set (e.g. admin_staff or edu_coordinator), restricts all CRUD to this mosque only. */
  lockedMosqueId?: string | null;
  nowMs?: number;
  onRefresh: () => Promise<void>;
  onShowToast: (toast: ToastMessage) => void;
}

const ROLE_META: Record<
  string,
  { label: string; plural: string; icon: string; badgeClass: string }
> = {
  student: {
    label: 'طالب',
    plural: 'الطلاب',
    icon: 'school',
    badgeClass: 'bg-info-container text-on-info-container',
  },
  teacher: {
    label: 'معلم',
    plural: 'المعلمون',
    icon: 'menu_book',
    badgeClass: 'bg-success-container text-on-success-container',
  },
  admin_staff: {
    label: 'إداري',
    plural: 'الإداريون',
    icon: 'badge',
    badgeClass: 'bg-warning-container text-on-warning-container',
  },
  edu_coordinator: {
    label: 'منسق تعليمي',
    plural: 'المنسقون التعليميون',
    icon: 'co_present',
    badgeClass: 'bg-light-primary/15 text-light-primary',
  },
  display: {
    label: 'العارض',
    plural: 'شاشات العرض',
    icon: 'cast',
    badgeClass: 'bg-info-container text-on-info-container',
  },
};

export const ScopedAccountsManager: React.FC<ScopedAccountsManagerProps> = ({
  complexId,
  complexName,
  mosques,
  halaqat,
  users: localUsers,
  currentUserId,
  allowedRoles,
  lockedMosqueId,
  nowMs,
  onRefresh,
  onShowToast,
}) => {
  const users = useMergedMotherPeople(localUsers, { complexId, complexName, mosqueId: lockedMosqueId, mosqueName: lockedMosqueId ? mosques.find((m) => m.id === lockedMosqueId)?.name : null, mosques });
  const allowedSet = useMemo(() => new Set<UserRole>(allowedRoles), [allowedRoles]);
  const mosqueById = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const halqaById = useMemo(() => new Map(halaqat.map((h) => [h.id, h])), [halaqat]);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | UserRole>('all');
  const [mosqueFilter, setMosqueFilter] = useState(lockedMosqueId || '');
  const [busy, setBusy] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [regLinkModalOpen, setRegLinkModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [formRole, setFormRole] = useState<UserRole>(allowedRoles[0] || 'student');
  const [formName, setFormName] = useState('');
  const [formNationalId, setFormNationalId] = useState('');
  const [formAge, setFormAge] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formParentPhone, setFormParentPhone] = useState('');
  const [formParentNid, setFormParentNid] = useState('');
  const [formMosqueId, setFormMosqueId] = useState(lockedMosqueId || mosques[0]?.id || '');
  const [formHalqaId, setFormHalqaId] = useState('');
  const [formCreateHalqa, setFormCreateHalqa] = useState(false);
  const [formNewHalqaName, setFormNewHalqaName] = useState('');
  const [formMosqueIds, setFormMosqueIds] = useState<string[]>(
    lockedMosqueId ? [lockedMosqueId] : mosques[0]?.id ? [mosques[0].id] : []
  );
  const [formTeacherHalqaByMosque, setFormTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [formNewHalqaNamesByMosque, setFormNewHalqaNamesByMosque] = useState<Record<string, string>>({});
  const [formTrack, setFormTrack] = useState('');

  // Delete modal
  const [deletingUser, setDeletingUser] = useState<UserProfile | null>(null);

  const normalizeRole = (r: UserRole): UserRole =>
    r === 'coordinator' ? 'edu_coordinator' : normalizeLegacyAdminRole(r);

  const isRoleAllowed = (r: UserRole): boolean => allowedSet.has(normalizeRole(r));

  const scopedUsers = useMemo(() => {
    return dedupePeopleByPerson(users).filter((u) => {
      if (!getPersonRoles(u, halaqat).some((r) => isRoleAllowed(r))) return false;
      if (lockedMosqueId) {
        if (!userBelongsToMosque(u, lockedMosqueId, halaqat)) return false;
      }
      return true;
    });
  }, [users, allowedSet, lockedMosqueId, halaqat]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedUsers.filter((u) => {
      const nr = normalizeRole(u.role);
      if (
        roleFilter !== 'all' &&
        !getPersonRoles(u, halaqat).some((r) => normalizeRole(r) === roleFilter)
      )
        return false;
      if (!lockedMosqueId && mosqueFilter) {
        if (!userBelongsToMosque(u, mosqueFilter, halaqat)) return false;
      }
      if (!q) return true;
      const mName = formatUserMosquesLabel(u, mosqueById, halaqat, '');
      const tHalaqatNames =
        personHasAnyRole(u, 'teacher', halaqat)
          ? halaqat
              .filter((h) => h.teacherId === u.id || h.id === u.halqaId)
              .map((h) => h.name)
              .join(' ')
          : '';
      const hName =
        tHalaqatNames || (u.halqaId ? halqaById.get(u.halqaId)?.name : u.halqaName) || '';
      return (
        u.name.toLowerCase().includes(q) ||
        u.nationalId.includes(q) ||
        (u.phone || '').includes(q) ||
        (u.parentPhone || '').includes(q) ||
        mName.toLowerCase().includes(q) ||
        hName.toLowerCase().includes(q)
      );
    });
  }, [scopedUsers, search, roleFilter, mosqueFilter, lockedMosqueId, mosqueById, halqaById, halaqat]);

  // «تعطيل المحدد»: only accounts within this user's role ceiling and
  // complex/mosque scope are selectable, and never himself.
  const creatorScope = {
    complexId,
    complexName,
    mosqueId: lockedMosqueId ?? null,
    mosqueName: lockedMosqueId ? mosqueById.get(lockedMosqueId)?.name ?? null : null,
  };
  const creator = readMotherCreator(creatorScope);
  const creatorRoleFallback = allowedRoles.includes('admin_staff')
    ? 'edu_supervisor'
    : 'admin_staff';
  const bulkEligibility = {
    creatorRole: creator.role || creatorRoleFallback,
    currentUserId,
    currentMotherPersonId: creator.motherPersonId,
    currentNationalId: creator.nationalId,
    allowedRoles,
    complexId,
    mosqueId: lockedMosqueId ?? null,
  };
  const isBulkEligible = (u: UserProfile) => canBulkDisableAccount(u, bulkEligibility);
  const eligibleFilteredIds = bulkDisableEligibleIds(filteredUsers, bulkEligibility);
  const selectedEligibleUsers = users.filter(
    (u) => selectedIds.has(u.id) && isBulkEligible(u)
  );
  const allFilteredSelected =
    eligibleFilteredIds.length > 0 &&
    eligibleFilteredIds.every((id) => selectedIds.has(id));

  const roleCounts = useMemo(() => {
    const map = new Map<UserRole, { total: number; online: number }>();
    for (const r of allowedRoles) {
      map.set(r, { total: 0, online: 0 });
    }
    for (const u of scopedUsers) {
      for (const r of getPersonRoles(u, halaqat)) {
        const entry = map.get(normalizeRole(r));
        if (entry) {
          entry.total += 1;
          if (isUserOnlineAt(u, nowMs)) entry.online += 1;
        }
      }
    }
    return map;
  }, [scopedUsers, allowedRoles, nowMs, halaqat]);

  const availableHalaqatForForm = useMemo(() => {
    const targetM = lockedMosqueId || formMosqueId;
    if (!targetM) return halaqat;
    return halaqat.filter((h) => h.mosqueId === targetM);
  }, [halaqat, formMosqueId, lockedMosqueId]);

  const lockedMosqueName = lockedMosqueId ? mosqueById.get(lockedMosqueId)?.name : null;
  const panelRoles = allowedRoles
    .map((r): RegistrationFixedRole | null =>
      r === 'admin_supervisor' ? 'edu_admin'
      : r === 'coordinator' ? 'edu_coordinator'
      : r === 'supervisor' ? 'edu_supervisor'
      : (['student', 'teacher', 'admin_staff', 'edu_coordinator', 'edu_supervisor', 'complex_manager', 'financial_officer', 'equipment_officer', 'media_officer', 'system_admin'] as string[]).includes(r)
        ? (r as RegistrationFixedRole)
        : null,
    )
    .filter((r): r is RegistrationFixedRole => Boolean(r));

  return (
    <div className="flex flex-col gap-5">
      {/* KPI Summary Cards for Allowed Roles */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {allowedRoles.map((r) => {
          const meta = ROLE_META[r] || {
            label: ROLE_TO_LABEL[r] || r,
            plural: ROLE_TO_LABEL[r] || r,
            icon: 'person',
            badgeClass: 'bg-light-surface-container-high text-light-on-surface',
          };
          const stat = roleCounts.get(r) || { total: 0, online: 0 };
          const isSelected = roleFilter === r;
          return (
            <button
              key={r}
              type="button"
              onClick={() => setRoleFilter(isSelected ? 'all' : r)}
              className={`text-right p-4 rounded-md border transition-colors flex flex-col gap-1.5 ${
                isSelected
                  ? 'bg-light-primary/8 border-light-primary'
                  : 'bg-light-surface-container-lowest/95 border-light-outline-variant hover:border-light-primary/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-label text-label-md text-light-on-surface-variant">
                  {meta.plural}
                </span>
                <span className="material-symbols-outlined text-[20px] text-light-primary">
                  {meta.icon}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <strong className="font-headline text-headline-sm text-light-on-surface tabular-nums">
                  {stat.total}
                </strong>
                <span className="inline-flex items-center gap-1 text-[12px] font-label text-success">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      stat.online > 0 ? 'bg-success animate-pulse' : 'bg-light-outline-variant'
                    }`}
                  />
                  <span>{stat.online} متصل</span>
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {(roleFilter === 'student' ||
        roleFilter === 'teacher' ||
        roleFilter === 'admin_staff' ||
        roleFilter === 'edu_coordinator') && (
      <RegistrationLinksPanel
        section={
          roleFilter === 'student'
            ? 'students'
            : roleFilter === 'teacher'
              ? 'teachers'
              : 'staff'
        }
        complexId={complexId}
        complexName={complexName}
        mosqueId={lockedMosqueId}
        mosqueName={lockedMosqueName}
        mosques={lockedMosqueId ? undefined : mosques}
        circles={halaqat}
        roles={panelRoles}
        onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
      />
      )}

      {/* Toolbar: Search, Filters & Add Button */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
            <div className="relative min-w-0 flex-1 basis-[200px] max-w-sm">
              <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-3 top-1/2 -translate-y-1/2">
                search
              </span>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ابحث بالاسم أو الهوية أو الجوال أو الحلقة..."
                className="w-full h-10 pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm focus:border-light-primary focus:outline-none"
              />
            </div>

            {!lockedMosqueId && mosques.length > 1 && (
              <div className="w-full sm:w-auto sm:min-w-[180px]">
                <AppSelect
                  value={mosqueFilter}
                  onChange={setMosqueFilter}
                  placeholder="كل مساجد المجمع"
                  options={[
                    { value: '', label: 'كل مساجد المجمع' },
                    ...mosques.map((m) => ({ value: m.id, label: m.name })),
                  ]}
                />
              </div>
            )}
          </div>

        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-light-outline-variant/60">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setRoleFilter('all')}
              className={`px-3 py-1 rounded-full font-label text-label-sm transition-colors ${
                roleFilter === 'all'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
              }`}
            >
              الكل ({scopedUsers.length})
            </button>
            {allowedRoles.map((r) => {
              const meta = ROLE_META[r];
              const cnt = roleCounts.get(r)?.total ?? 0;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`px-3 py-1 rounded-full font-label text-label-sm transition-colors ${
                    roleFilter === r
                      ? 'bg-light-primary text-light-on-primary'
                      : 'bg-light-surface-container-low text-light-on-surface-variant hover:text-light-on-surface'
                  }`}
                >
                  {meta?.plural || ROLE_TO_LABEL[r]} ({cnt})
                </button>
              );
            })}
          </div>

          {lockedMosqueName && (
            <span className="text-body-sm text-light-on-surface-variant">
              النطاق المسموح: <strong className="text-light-primary">{lockedMosqueName}</strong>
            </span>
          )}
        </div>
      </section>

      <BulkDisableToolbar
        selectedAccounts={selectedEligibleUsers}
        creatorScope={creatorScope}
        creatorRoleFallback={creatorRoleFallback}
        selectAll={{
          checked: allFilteredSelected,
          disabled: eligibleFilteredIds.length === 0,
          onChange: (checked) =>
            setSelectedIds((prev) => selectAllVisibleBulk(prev, eligibleFilteredIds, checked)),
        }}
        onClearSelection={() => setSelectedIds(new Set())}
        onRefresh={onRefresh}
        onShowToast={onShowToast}
      />

      {/* Accounts List / Table */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md overflow-hidden">
        {filteredUsers.length === 0 ? (
          <div className="p-10 text-center flex flex-col items-center gap-2 text-light-on-surface-variant">
            <span className="material-symbols-outlined text-[38px] opacity-60">manage_accounts</span>
            <p className="font-headline text-title-md text-light-on-surface">
              لا توجد حسابات مطابقة للتصفية الحالية
            </p>
            <p className="text-body-sm">
              اختر قسم الحسابات من البطاقات في الأعلى ليظهر رابط تسجيل ذلك القسم وحده.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-light-surface-container-low border-b border-light-outline-variant text-label-sm font-label text-light-on-surface-variant">
                  <th className="py-3 px-4 w-10">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      disabled={eligibleFilteredIds.length === 0}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          selectAllVisibleBulk(prev, eligibleFilteredIds, e.target.checked)
                        )
                      }
                      aria-label="تحديد كل الحسابات الظاهرة"
                      className="rounded-sm accent-[#004352] disabled:opacity-50"
                    />
                  </th>
                  <th className="py-3 px-4">الاسم والحالة</th>
                  <th className="py-3 px-3">رقم الهوية</th>
                  <th className="py-3 px-3">الدور</th>
                  <th className="py-3 px-3">المسجد / الحلقة</th>
                  <th className="py-3 px-3">الجوال</th>
                  <th className="py-3 px-4 text-left">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-light-outline-variant/60 text-body-sm">
                {filteredUsers.map((u) => {
                  const nr =
                    roleFilter !== 'all'
                      ? roleFilter
                      : (currentListRole(u, allowedRoles, halaqat) ?? normalizeRole(u.role));
                  const meta = ROLE_META[nr];
                  const mName = lockedMosqueId
                    ? mosqueById.get(lockedMosqueId)?.name || '—'
                    : formatUserMosquesLabel(u, mosqueById, halaqat, '—');
                  const teacherHalaqat =
                    personHasAnyRole(u, 'teacher', halaqat)
                      ? halaqat.filter(
                          (h) =>
                            (h.teacherId === u.id || h.id === u.halqaId) &&
                            (!lockedMosqueId || h.mosqueId === lockedMosqueId)
                        )
                      : [];
                  const hName =
                    teacherHalaqat.length > 0
                      ? teacherHalaqat.map((h) => h.name).join('، ')
                      : (u.halqaId ? halqaById.get(u.halqaId)?.name : null) || u.halqaName || '';
                  const canDelete = u.id !== currentUserId;
                  const isOnline = isUserOnlineAt(u, nowMs);

                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-light-surface-container-low/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(u.id)}
                          disabled={!isBulkEligible(u)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              toggleBulkSelection(prev, u.id, e.target.checked)
                            )
                          }
                          aria-label={`تحديد ${u.name}`}
                          title={
                            isBulkEligible(u)
                              ? undefined
                              : 'لا يمكن تعطيل هذا الحساب من هنا (حسابك الحالي أو خارج صلاحيتك)'
                          }
                          className="rounded-sm accent-[#004352] disabled:opacity-50"
                        />
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                              isOnline ? 'bg-success animate-pulse' : 'bg-light-outline-variant'
                            }`}
                            title={isOnline ? 'متصل الآن' : 'غير متصل'}
                          />
                          <div className="min-w-0">
                            <strong className="text-light-on-surface font-medium block truncate">
                              {u.name}{' '}
                              <MotherStatusBadge motherStatus={u.motherStatus} fromMother={u.fromMother} />
                              {personHasAnyRole(u, 'student', halaqat) && u.age ? (
                                <span className="text-[12px] font-normal text-light-on-surface-variant mr-1.5">
                                  ({u.age} سنة)
                                </span>
                              ) : null}
                            </strong>
                            <AlsoRolesNote user={u} currentRole={nr} halaqat={halaqat} />
                            <span className="text-[11px] text-light-on-surface-variant">
                              {isOnline ? 'متصل الآن' : 'غير متصل'}
                              {personHasAnyRole(u, 'student', halaqat) && u.track ? ` • ${u.track}` : ''}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-light-on-surface" dir="ltr">
                        {nr === 'parent' &&
                        (u.nationalId.startsWith('05') || u.nationalId.startsWith('99')) ? (
                          <span className="font-sans text-[12px] text-light-on-surface-variant">
                            دخول بالجوال
                          </span>
                        ) : (
                          u.nationalId
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full font-label text-[12px] ${
                            meta?.badgeClass || 'bg-light-surface-container-high text-light-on-surface'
                          }`}
                        >
                          {meta?.label || ROLE_TO_LABEL[nr] || nr}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-light-on-surface-variant">
                        <span className="block text-light-on-surface">{mName}</span>
                        {hName && <span className="text-[12px]">{hName}</span>}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-light-on-surface-variant" dir="ltr">
                        {u.phone || u.parentPhone || '—'}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <MotherLinkButtons
                          personId={u.motherPersonId} nationalId={u.nationalId} phone={u.phone} personName={u.name}
                          hideCreate
                          showPersonActions
                          editLabel="تعديل"
                          disableLabel="تعطيل"
                        />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

    </div>
  );
};
