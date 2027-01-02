import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  buildDirectLoginUrl,
  createDirectLinkGroup,
  createHalqaWithMembers,
  ensureDirectLoginLinksForUsers,
  type DirectLoginLinkInfo,
  fetchAllAccounts,
  fetchComplexes,
  fetchComplexHalaqatOnly,
  fetchComplexMosquesOnly,
  isValidPhoneInput,
  updateAccount,
} from '../services/platformService';
import {
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  ROLE_TO_LABEL,
  STAFF_PHONE_LOGIN_ROLES,
  UserProfile,
  UserRole,
} from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { MultiMosqueSelector, NEW_HALQA_SENTINEL } from './MultiMosqueSelector';
import { PhoneInput } from './PhoneInput';
import { MotherLinkButtons, MotherStatusBadge, readMotherCreator, RegistrationLinksPanel } from './MotherLinkButtons';
import { BulkDisableToolbar } from './BulkDisableAccounts';
import { useRobustCopy } from './ManualCopyDialog';
import {
  bulkDisableEligibleIds,
  canBulkDisableAccount,
  selectAllVisibleBulk,
  toggleBulkSelection,
} from '../lib/motherSync';
import { useMergedMotherPeople } from '../hooks/useMotherSync';
import {
  currentListRole,
  dedupePeopleByPerson,
  getPersonRoles,
  getUserMosqueIds,
  isMultiMosqueRole,
} from '../utils/mosqueHelpers';
import { AlsoRolesNote } from './AlsoRolesNote';

interface AdminAccountsProps {
  linksModalOpen: boolean;
  onCloseLinksModal: () => void;
  onShowToast: (toast: ToastMessage) => void;
  onSchemaMissing: (missing: boolean) => void;
  currentUserId: string;
  onPreviewGroupLink?: (groupId: string) => void;
}

const ACCOUNT_ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'system_admin', label: 'مدير منصة' },
  { value: 'complex_manager', label: 'مدير مجمع' },
  { value: 'edu_supervisor', label: 'مشرف تعليمي' },
  { value: 'admin_supervisor', label: 'مشرف إداري' },
  { value: 'edu_coordinator', label: 'منسق تعليمي' },
  { value: 'admin_staff', label: 'إداري' },
  { value: 'financial_officer', label: 'مالي' },
  { value: 'equipment_officer', label: 'تجهيزات' },
  { value: 'media_officer', label: 'إعلام' },
  { value: 'teacher', label: 'معلم' },
  { value: 'parent', label: 'ولي أمر' },
  { value: 'student', label: 'طالب' },
  { value: 'display', label: 'العارض' },
];

export const AdminAccounts: React.FC<AdminAccountsProps> = ({
  linksModalOpen,
  onCloseLinksModal,
  onShowToast,
  onSchemaMissing,
  currentUserId,
  onPreviewGroupLink,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [localAccounts, setAccounts] = useState<UserProfile[]>([]);
  const [complexes, setComplexes] = useState<ComplexRecord[]>([]);
  const accounts = useMergedMotherPeople(localAccounts, { complexes });
  const [loading, setLoading] = useState(true);
  const { syncState, triggerSync, completeSync } = useLiveSyncIndicator();

  const [complexDetailsMap, setComplexDetailsMap] = useState<
    Record<string, { mosques: MosqueRecord[]; halaqat: HalqaRecord[] }>
  >({});

  // Add account form
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [role, setRole] = useState<UserRole>('complex_manager');
  const [selectedComplexId, setSelectedComplexId] = useState('');
  const [selectedMosqueId, setSelectedMosqueId] = useState('');
  const [selectedHalqaId, setSelectedHalqaId] = useState('');
  const [createNewHalqa, setCreateNewHalqa] = useState(false);
  const [newHalqaName, setNewHalqaName] = useState('');
  const [selectedMosqueIds, setSelectedMosqueIds] = useState<string[]>([]);
  const [teacherHalqaByMosque, setTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [newHalqaNamesByMosque, setNewHalqaNamesByMosque] = useState<Record<string, string>>({});

  // Search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('الكل');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [resolvedTokens, setResolvedTokens] = useState<Map<string, DirectLoginLinkInfo>>(new Map());
  const [copyOptionsOpen, setCopyOptionsOpen] = useState(false);
  const [creatingGroupLink, setCreatingGroupLink] = useState(false);
  const [generatedGroupLink, setGeneratedGroupLink] = useState<{
    groupId: string;
    url: string;
  } | null>(null);
  const [groupUrlCopied, setGroupUrlCopied] = useState(false);
  // Robust copy: clipboard -> execCommand -> themed «انسخ يدويًا» dialog.
  const { copy: copyRobust, manualCopyDialog } = useRobustCopy();

  // Edit modal
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editAge, setEditAge] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editParentPhone, setEditParentPhone] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('complex_manager');
  const [editComplexId, setEditComplexId] = useState('');
  const [editMosqueId, setEditMosqueId] = useState('');
  const [editHalqaId, setEditHalqaId] = useState('');
  const [editCreateHalqa, setEditCreateHalqa] = useState(false);
  const [editNewHalqaName, setEditNewHalqaName] = useState('');
  const [editMosqueIds, setEditMosqueIds] = useState<string[]>([]);
  const [editTeacherHalqaByMosque, setEditTeacherHalqaByMosque] = useState<Record<string, string>>({});
  const [editNewHalqaNamesByMosque, setEditNewHalqaNamesByMosque] = useState<Record<string, string>>({});

  // Delete modals & Registration Link modal
  const [deleting, setDeleting] = useState<UserProfile | null>(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [regLinkModalOpen, setRegLinkModalOpen] = useState(false);

  const ensureComplexDetails = useCallback(async (cid: string, force = false) => {
    if (!cid) return;
    setComplexDetailsMap((prev) => {
      if (!force && prev[cid]) return prev;
      return prev;
    });
    const [mRes, hRes] = await Promise.all([
      fetchComplexMosquesOnly(cid),
      fetchComplexHalaqatOnly(cid),
    ]);
    setComplexDetailsMap((prev) => ({
      ...prev,
      [cid]: {
        mosques: mRes.data || prev[cid]?.mosques || [],
        halaqat: hRes.data || prev[cid]?.halaqat || [],
      },
    }));
  }, []);

  useEffect(() => {
    if (selectedComplexId) void ensureComplexDetails(selectedComplexId);
  }, [selectedComplexId, ensureComplexDetails]);

  useEffect(() => {
    if (editComplexId) void ensureComplexDetails(editComplexId);
  }, [editComplexId, ensureComplexDetails]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const [aRes, cRes] = await Promise.all([fetchAllAccounts(), fetchComplexes()]);
      if (!silent) setLoading(false);
      if (aRes.schemaMissing || cRes.schemaMissing) onSchemaMissing(true);
      if (aRes.error && !silent) onShowToast({ type: 'error', text: aRes.error });
      if (aRes.data) setAccounts(aRes.data);
      if (cRes.data) setComplexes(cRes.data);
    },
    [onSchemaMissing, onShowToast]
  );

  useAutoRefreshOnReturn({
    onRefresh: () => loadData(true),
    triggerSync,
    completeSync,
    syncTitle: 'تحديث جدول الحسابات...',
    syncSubtitle: 'مزامنة تلقائية عند العودة للتبويب',
    doneTitle: 'تم تحديث الحسابات لحظياً',
    doneSubtitle: 'تمت المزامنة مع قاعدة البيانات',
  });

  useEffect(() => {
    loadData(false);

    const sb = supabase;
    if (!sb) return;

    let timer: number | undefined;
    let hadDisconnect = false;
    const scheduleRefresh = (title = 'تحديث جدول الحسابات...') => {
      triggerSync(title, 'جاري جلب أحدث حالات الاتصال');
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void loadData(true).finally(() => {
          completeSync('تم تحديث الحسابات لحظياً', 'تمت المزامنة بدون تحديث الصفحة');
        });
      }, 40);
    };

    const channel = sb
      .channel('admin-accounts-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'platform_users' },
        () => scheduleRefresh()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'complexes' },
        () => scheduleRefresh()
      )
      .subscribe((status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadDisconnect = true;
        } else if (status === 'SUBSCRIBED' && hadDisconnect) {
          hadDisconnect = false;
          scheduleRefresh('استعادة المزامنة اللحظية...');
        }
      });

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      sb.removeChannel(channel);
    };
  }, [loadData, triggerSync, completeSync]);

  const complexById = useMemo(() => new Map(complexes.map((c) => [c.id, c])), [complexes]);
  const accountById = useMemo(() => new Map(accounts.map((u) => [u.id, u])), [accounts]);
  const activeAddDetails = selectedComplexId ? complexDetailsMap[selectedComplexId] : undefined;
  const activeEditDetails = editComplexId ? complexDetailsMap[editComplexId] : undefined;

  useEffect(() => {
    if (!selectedComplexId || !activeAddDetails) return;
    const { mosques, halaqat } = activeAddDetails;

    if (isMultiMosqueRole(role)) {
      const validIds = selectedMosqueIds.filter((id) => mosques.some((m) => m.id === id));
      const nextIds =
        validIds.length > 0 ? validIds : mosques[0]?.id ? [mosques[0].id] : [];
      if (
        nextIds.length !== selectedMosqueIds.length ||
        nextIds.some((id, idx) => id !== selectedMosqueIds[idx])
      ) {
        setSelectedMosqueIds(nextIds);
      }
      if (role === 'teacher') {
        setTeacherHalqaByMosque((prev) => {
          let changed = false;
          const next: Record<string, string> = { ...prev };
          for (const mid of nextIds) {
            const cur = next[mid];
            const validCur =
              cur === NEW_HALQA_SENTINEL ||
              halaqat.some((h) => h.id === cur && h.mosqueId === mid && !h.teacherId);
            if (!validCur) {
              const firstFree = halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
              next[mid] = firstFree?.id || NEW_HALQA_SENTINEL;
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      }
      return;
    }

    if (role !== 'student') return;
    const validM =
      selectedMosqueId && mosques.some((m) => m.id === selectedMosqueId)
        ? selectedMosqueId
        : mosques[0]?.id || '';
    if (validM !== selectedMosqueId) setSelectedMosqueId(validM);
    const validH = halaqat.some((h) => h.id === selectedHalqaId && h.mosqueId === validM);
    if (!validH) {
      const firstH = halaqat.find((h) => h.mosqueId === validM);
      setSelectedHalqaId(firstH?.id || '');
      setCreateNewHalqa(Boolean(validM && !firstH));
    }
  }, [role, selectedComplexId, selectedMosqueId, selectedHalqaId, selectedMosqueIds, activeAddDetails]);

  useEffect(() => {
    if (!editing || !editComplexId || !activeEditDetails) return;
    if (editing.complexId !== editComplexId) return;
    const { mosques, halaqat } = activeEditDetails;
    if (!isMultiMosqueRole(editRole)) return;

    const hydratedMosques = getUserMosqueIds(editing, halaqat).filter((id) =>
      mosques.some((m) => m.id === id)
    );
    if (hydratedMosques.length > 0 && editMosqueIds.length === 0) {
      setEditMosqueIds(hydratedMosques);
    }
    if (editRole === 'teacher') {
      setEditTeacherHalqaByMosque((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const next: Record<string, string> = {};
        const targets = hydratedMosques.length > 0 ? hydratedMosques : editMosqueIds;
        for (const mid of targets) {
          const own =
            halaqat.find(
              (h) => h.mosqueId === mid && (h.teacherId === editing.id || h.id === editing.halqaId)
            ) || halaqat.find((h) => h.mosqueId === mid && !h.teacherId);
          next[mid] = own?.id || NEW_HALQA_SENTINEL;
        }
        return next;
      });
    }
  }, [editing, editComplexId, editRole, activeEditDetails, editMosqueIds]);

  const formatUserScope = (u: UserProfile): string => {
    const cName = u.assignedComplex || (u.complexId ? complexById.get(u.complexId)?.name : undefined);
    const details = u.complexId ? complexDetailsMap[u.complexId] : undefined;
    const mIds = getUserMosqueIds(u, details?.halaqat);
    const mNames = details
      ? mIds
          .map((mid) => details.mosques.find((m) => m.id === mid)?.name)
          .filter((v): v is string => Boolean(v))
      : [];
    const teacherHalaqatNames =
      u.role === 'teacher' && details
        ? details.halaqat
            .filter((h) => h.teacherId === u.id || (u.halqaId && h.id === u.halqaId))
            .map((h) => h.name)
        : [];
    const hName =
      teacherHalaqatNames.length > 0
        ? teacherHalaqatNames.join('، ')
        : (u.halqaId && details ? details.halaqat.find((h) => h.id === u.halqaId)?.name : undefined) ||
          u.halqaName;
    const parts: string[] = [];
    for (const p of [cName, mNames.length > 0 ? mNames.join('، ') : undefined, hName]) {
      if (p && !parts.includes(p)) parts.push(p);
    }
    return parts.length ? parts.join(' — ') : 'عام (المنصة)';
  };

  const scopeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of complexes) {
      if (c.name) set.add(c.name);
    }
    for (const u of accounts) {
      if (u.assignedComplex) set.add(u.assignedComplex);
      if (u.halqaName) set.add(u.halqaName);
    }
    return Array.from(set);
  }, [accounts, complexes]);

  // Roles behind each accounts filter; a multi-role person matches
  // the filter of EACH role he holds.
  const filterRoles = (filter: string): UserRole[] | null => {
    switch (filter) {
      case 'مدير منصة': return ['system_admin'];
      case 'مدير مجمع': return ['complex_manager'];
      case 'مشرف':
        return [
          'edu_supervisor', 'admin_supervisor', 'edu_coordinator',
          'admin_staff', 'supervisor', 'coordinator',
          'financial_officer', 'equipment_officer', 'media_officer',
        ];
      case 'معلم': return ['teacher'];
      case 'ولي أمر': return ['parent'];
      case 'طالب': return ['student'];
      case 'العارض': return ['display'];
      default: return null;
    }
  };
  const listRoleFor = (a: UserProfile): UserRole => {
    const wanted = filterRoles(roleFilter);
    if (wanted) return currentListRole(a, wanted) ?? a.role;
    return a.role;
  };

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim();
    return dedupePeopleByPerson(accounts).filter((a) => {
      const scopeStr = formatUserScope(a);
      const roleLabels = getPersonRoles(a).map((r) => ROLE_TO_LABEL[r]);
      const matchQ =
        !q ||
        a.name.includes(q) ||
        a.nationalId.includes(q) ||
        (a.phone || '').includes(q) ||
        scopeStr.includes(q) ||
        roleLabels.some((l) => l.includes(q)) ||
        (a.roleTitle || '').includes(q);

      const roles = getPersonRoles(a);
      let matchR = true;
      if (roleFilter === 'بانتظار الاعتماد') matchR = a.motherStatus === 'pending';
      else if (roleFilter === 'مدير منصة') matchR = roles.includes('system_admin');
      else if (roleFilter === 'مدير مجمع') matchR = roles.includes('complex_manager');
      else if (roleFilter === 'مشرف')
        matchR = roles.some((r) =>
          [
            'edu_supervisor',
            'admin_supervisor',
            'edu_coordinator',
            'admin_staff',
            'supervisor',
            'coordinator',
            'financial_officer',
            'equipment_officer',
            'media_officer',
          ].includes(r)
        );
      else if (roleFilter === 'معلم') matchR = roles.includes('teacher');
      else if (roleFilter === 'ولي أمر') matchR = roles.includes('parent');
      else if (roleFilter === 'طالب') matchR = roles.includes('student');
      else if (roleFilter === 'العارض') matchR = roles.includes('display');

      return matchQ && matchR;
    });
  }, [accounts, roleFilter, searchQuery]);

  // «تعطيل المحدد»: only accounts the logged-in user may manage are
  // selectable (this page is the platform manager's; never himself).
  const creator = readMotherCreator({});
  const bulkEligibility = {
    creatorRole: creator.role || 'system_admin',
    currentUserId,
    currentMotherPersonId: creator.motherPersonId,
    currentNationalId: creator.nationalId,
  };
  const isBulkEligible = (a: UserProfile) => canBulkDisableAccount(a, bulkEligibility);
  const eligibleFilteredIds = bulkDisableEligibleIds(filteredAccounts, bulkEligibility);

  const toggleOne = (id: string, checked: boolean) => {
    setSelectedIds((prev) => toggleBulkSelection(prev, id, checked));
  };

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds((prev) => selectAllVisibleBulk(prev, eligibleFilteredIds, checked));
  };

  const handleSelectByScope = (scopePart: string) => {
    if (!scopePart) return;
    const matched = dedupePeopleByPerson(accounts).filter(
      (a) => formatUserScope(a).includes(scopePart) && isBulkEligible(a)
    );
    setSelectedIds(new Set(matched.map((a) => a.id)));
    onShowToast({
      type: 'success',
      text: `تم تحديد أفراد «${scopePart}» تلقائيًا (${matched.length}).`,
    });
  };

  const selectedUsers = useMemo(
    () => dedupePeopleByPerson(accounts).filter((a) => selectedIds.has(a.id)),
    [accounts, selectedIds]
  );


  useEffect(() => {
    if (!linksModalOpen) {
      setCopyOptionsOpen(false);
      setCreatingGroupLink(false);
      setGeneratedGroupLink(null);
      setGroupUrlCopied(false);
      return;
    }
    if (selectedUsers.length === 0) {
      onShowToast({ type: 'error', text: 'يرجى تحديد فرد أو مجموعة من الجدول أولًا.' });
      onCloseLinksModal();
      return;
    }
    ensureDirectLoginLinksForUsers(selectedUsers).then((map) => {
      setResolvedTokens(map);
    });
  }, [linksModalOpen, selectedUsers, onCloseLinksModal, onShowToast]);

  useEffect(() => {
    setGeneratedGroupLink(null);
    setGroupUrlCopied(false);
  }, [selectedIds]);

  const handleCopySingleLink = async (user: UserProfile) => {
    // Always resolve through the repair path: a synced مدير منصة may
    // have no local row/token yet, and a stale token must not be copied.
    let info = resolvedTokens.get(user.id);
    if (!info) {
      const map = await ensureDirectLoginLinksForUsers([user]);
      info = map.get(user.id);
      if (info) {
        setResolvedTokens((prev) => new Map(prev).set(user.id, info!));
      }
    }
    if (!info?.token || !info.loginId) {
      onShowToast({ type: 'error', text: 'تعذر توليد رابط الدخول لهذا الحساب.' });
      return;
    }
    const url = buildDirectLoginUrl(info.loginId, info.token);
    if (await copyRobust(url, `رابط الدخول المباشر لـ «${user.name}»`)) {
      onShowToast({ type: 'success', text: `تم نسخ رابط الدخول المباشر لـ «${user.name}».` });
    }
  };

  const handleCopyAllLinks = async () => {
    const tokenMap = await ensureDirectLoginLinksForUsers(selectedUsers);
    setResolvedTokens(tokenMap);

    const lines = selectedUsers
      .map((u) => {
        const info = tokenMap.get(u.id) || resolvedTokens.get(u.id);
        if (!info?.token || !info.loginId) return null;
        return `${u.name} (${ROLE_TO_LABEL[u.role] || u.roleTitle}): ${buildDirectLoginUrl(info.loginId, info.token)}`;
      })
      .filter(Boolean);

    if (!lines.length) {
      onShowToast({ type: 'error', text: 'تعذر تجهيز روابط الدخول للمحددين.' });
      return;
    }
    if (await copyRobust(lines.join('\n'), 'روابط الدخول المباشر')) {
      onCloseLinksModal();
      onShowToast({
        type: 'success',
        text: `تم نسخ روابط الدخول المباشر كرسالة (${lines.length}).`,
      });
    }
  };

  const handleCreatePrivateGroupLink = async () => {
    if (creatingGroupLink || selectedUsers.length === 0) return;
    setCreatingGroupLink(true);
    const res = await createDirectLinkGroup(selectedUsers);
    setCreatingGroupLink(false);

    if (res.error || !res.data) {
      onShowToast({
        type: 'error',
        text: res.error || 'تعذر إنشاء الرابط الخاص بالمحددين.',
      });
      return;
    }

    const { groupId, url } = res.data;
    setGeneratedGroupLink({ groupId, url });
    if (await copyRobust(url, 'الرابط الخاص بالمحددين')) {
      setGroupUrlCopied(true);
      window.setTimeout(() => setGroupUrlCopied(false), 2400);
      onShowToast({
        type: 'success',
        text: 'تم إنشاء الرابط الخاص بالمحددين ونسخه بنجاح.',
      });
    } else {
      onShowToast({
        type: 'success',
        text: 'تم إنشاء الرابط الخاص بالمحددين بنجاح.',
      });
    }
  };

  const handleCopyGeneratedGroupUrl = async () => {
    if (!generatedGroupLink) return;
    if (await copyRobust(generatedGroupLink.url, 'الرابط الخاص بالمحددين')) {
      setGroupUrlCopied(true);
      window.setTimeout(() => setGroupUrlCopied(false), 2400);
      onShowToast({ type: 'success', text: 'تم نسخ الرابط الخاص بالمحددين.' });
    }
  };

  const selectedEligibleUsers = selectedUsers.filter(isBulkEligible);
  const allFilteredSelected =
    eligibleFilteredIds.length > 0 &&
    eligibleFilteredIds.every((id) => selectedIds.has(id));

  return (
    <div className="flex flex-col gap-6">
      {manualCopyDialog}
      <RegistrationLinksPanel
        section="accounts"
        complexes={complexes}
        mosques={Object.values(complexDetailsMap).flatMap((d) => d.mosques)}
        circles={Object.values(complexDetailsMap).flatMap((d) => d.halaqat)}
        onComplexChange={(id) => setSelectedComplexId(id)}
        onCopied={(_scoped, linkLabel) => onShowToast({ type: 'success', text: `تم نسخ «${linkLabel}».` })}
        onNotice={(text) => onShowToast({ type: 'error', text })}
        onError={() => onShowToast({ type: 'error', text: 'تعذر نسخ رابط التسجيل.' })}
      />

      {/* Search + Group Filter + Table */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">بحث بالاسم أو الهوية</span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث هنا..."
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">تصفية حسب الفئة</span>
            <AppSelect
              value={roleFilter}
              onChange={setRoleFilter}
              searchable={false}
              options={[
                { value: 'الكل', label: 'جميع الفئات' },
                { value: 'بانتظار الاعتماد', label: 'بانتظار الاعتماد' },
                { value: 'مدير منصة', label: 'مدراء المنصة' },
                { value: 'مدير مجمع', label: 'مدراء المجمعات' },
                { value: 'مشرف', label: 'المشرفون والمنسقون' },
                { value: 'معلم', label: 'المعلمون' },
                { value: 'ولي أمر', label: 'أولياء الأمور' },
                { value: 'طالب', label: 'الطلاب' },
                { value: 'العارض', label: 'العارض (شاشات العرض)' },
              ]}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">تخصيص مجموعة (مجمع / مسجد / حلقة)</span>
            <AppSelect
              value=""
              onChange={(val) => {
                if (val) handleSelectByScope(val);
              }}
              placeholder="اختر مجموعة لتحديدها تلقائيًا..."
              options={[
                { value: '', label: 'اختر مجموعة لتحديدها تلقائيًا...' },
                ...scopeOptions.map((opt) => ({
                  value: opt,
                  label: `أفراد «${opt}»`,
                })),
              ]}
            />
          </div>
        </div>

        <BulkDisableToolbar
          selectedAccounts={selectedEligibleUsers}
          creatorRoleFallback="system_admin"
          selectAll={{
            checked: allFilteredSelected,
            disabled: eligibleFilteredIds.length === 0,
            onChange: toggleSelectAll,
          }}
          onClearSelection={() => setSelectedIds(new Set())}
          onRefresh={() => loadData(true)}
          onShowToast={onShowToast}
        />

        <div className="overflow-x-auto border border-light-outline-variant rounded">
          <table className="w-full min-w-[780px] text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    disabled={eligibleFilteredIds.length === 0}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                    aria-label="تحديد كل الحسابات الظاهرة"
                    className="rounded-sm accent-[#004352] disabled:opacity-50"
                  />
                </th>
                <th className="px-4 py-3 font-medium">الاسم</th>
                <th className="px-4 py-3 font-medium">رقم الهوية</th>
                <th className="px-4 py-3 font-medium">رقم الجوال</th>
                <th className="px-4 py-3 font-medium">الدور</th>
                <th className="px-4 py-3 font-medium">النطاق (المجمع / الحلقة)</th>
                <th className="px-4 py-3 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant text-body-md">
              {loading ? (
                <tr>
                  <td colSpan={7} className="p-4">
                    <SectionSkeleton cardsCount={0} rowsCount={4} compact />
                  </td>
                </tr>
              ) : filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-light-on-surface-variant">
                    لا توجد حسابات مطابقة للبحث الحالي.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3">
                      <input
                        type="checkbox"
                        checked={selectedIds.has(a.id)}
                        disabled={!isBulkEligible(a)}
                        onChange={(e) => toggleOne(a.id, e.target.checked)}
                        aria-label={`تحديد ${a.name}`}
                        title={
                          isBulkEligible(a)
                            ? undefined
                            : 'لا يمكن تعطيل هذا الحساب من هنا (حسابك الحالي أو خارج صلاحيتك)'
                        }
                        className="rounded-sm accent-[#004352] disabled:opacity-50"
                      />
                    </td>
                    <td className="px-4 py-3 font-medium">
                      <div className="flex items-center gap-2">
                        <span>{a.name}</span>
                        <MotherStatusBadge motherStatus={a.motherStatus} fromMother={a.fromMother} />
                        {a.isOnline && (
                          <span
                            className="w-2 h-2 rounded-full bg-success inline-block shrink-0"
                            title="متصل الآن"
                          />
                        )}
                      </div>
                      <AlsoRolesNote user={a} currentRole={listRoleFor(a)} />
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums">
                      {a.role === 'parent' &&
                      (a.nationalId.startsWith('05') || a.nationalId.startsWith('99')) ? (
                        <span className="text-body-sm font-sans text-light-on-surface-variant">
                          دخول بالجوال
                        </span>
                      ) : (
                        a.nationalId
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant whitespace-nowrap" dir="ltr">
                      {a.phone || '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-label-md ${
                          listRoleFor(a) === 'system_admin'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-info-container text-on-info-container'
                        }`}
                      >
                        {ROLE_TO_LABEL[listRoleFor(a)] || a.roleTitle}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-light-on-surface-variant">
                      {formatUserScope(a)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopySingleLink(a)}
                          className="inline-flex min-h-[40px] items-center px-1 text-light-primary font-label text-label-md hover:underline"
                        >
                          نسخ الرابط
                        </button>
                        <MotherLinkButtons
                          personId={a.motherPersonId} nationalId={a.nationalId} phone={a.phone} personName={a.name}
                          hideCreate
                          showPersonActions
                          editLabel="تعديل"
                          disableLabel="تعطيل"
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Direct Login Links Modal */}
      <ModalShell
        open={linksModalOpen && selectedUsers.length > 0}
        onClose={onCloseLinksModal}
        title="روابط الدخول المباشر للمحددين"
        subtitle="يمكنك نسخ رابط كل فرد أو اختيار طريقة مشاركة القائمة للمحددين"
        maxWidthClass="max-w-2xl"
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2.5 w-full">
            <button
              type="button"
              onClick={onCloseLinksModal}
              className="min-h-[40px] px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md hover:bg-light-surface-container-low transition-colors"
            >
              إغلاق
            </button>
            <motion.button
              type="button"
              whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
              onClick={() => setCopyOptionsOpen((prev) => !prev)}
              className="min-h-[40px] px-4 py-2 rounded-sm bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-md inline-flex items-center gap-2 whitespace-nowrap transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">content_copy</span>
              <span>نسخ جميع الروابط</span>
              <span
                className={`material-symbols-outlined text-[18px] transition-transform duration-200 ${
                  copyOptionsOpen ? 'rotate-180' : ''
                }`}
              >
                expand_more
              </span>
            </motion.button>
          </div>
        }
      >
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-2.5 max-h-64 overflow-y-auto pr-0.5">
            {selectedUsers.map((u) => {
              const info = resolvedTokens.get(u.id);
              const url = info?.token && info.loginId ? buildDirectLoginUrl(info.loginId, info.token) : 'جاري توليد الرابط...';
              return (
                <div
                  key={u.id}
                  className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <strong className="block text-body-md leading-relaxed">
                      {u.name} ({ROLE_TO_LABEL[u.role] || u.roleTitle})
                    </strong>
                    <span
                      className="font-mono text-body-sm text-light-primary block truncate"
                      dir="ltr"
                    >
                      {url}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopySingleLink(u)}
                    className="min-h-[36px] px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-primary hover:bg-light-surface-container-low font-label text-label-md shrink-0 whitespace-nowrap transition-colors"
                  >
                    نسخ
                  </button>
                </div>
              );
            })}
          </div>

          <AnimatePresence initial={false}>
            {(copyOptionsOpen || generatedGroupLink) && (
              <motion.div
                key="copy-options-drawer"
                initial={
                  prefersReducedMotion
                    ? false
                    : { opacity: 0, y: 12, scale: 0.98 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 8, scale: 0.98 }
                }
                transition={{
                  type: 'spring',
                  stiffness: 380,
                  damping: 30,
                }}
                className="rounded-lg border border-light-outline-variant bg-light-surface-container-low/80 p-3.5 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md text-light-on-surface font-semibold">
                    اختر طريقة مشاركة روابط المحددين ({selectedUsers.length})
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <motion.button
                    type="button"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: prefersReducedMotion ? 0 : 0.04 }}
                    whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                    onClick={handleCopyAllLinks}
                    className="text-right p-3.5 rounded-md border border-light-outline-variant bg-light-surface-container-lowest hover:border-light-primary hover:bg-light-surface-container-lowest/80 transition-colors flex items-start gap-3"
                  >
                    <div className="w-9 h-9 rounded-md bg-light-surface-container-low text-light-primary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-[20px]">chat</span>
                    </div>
                    <div className="min-w-0">
                      <span className="block font-headline text-sm font-bold text-light-on-surface leading-relaxed">
                        نسخ كرسالة
                      </span>
                      <span className="block text-xs text-light-on-surface-variant leading-relaxed mt-0.5">
                        نسخ جميع الأسماء والروابط في رسالة نصية جاهزة للإرسال
                      </span>
                    </div>
                  </motion.button>

                  <motion.button
                    type="button"
                    disabled={creatingGroupLink}
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.22, delay: prefersReducedMotion ? 0 : 0.09 }}
                    whileHover={prefersReducedMotion ? undefined : { y: -2 }}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                    onClick={handleCreatePrivateGroupLink}
                    className="text-right p-3.5 rounded-md border border-light-primary/40 bg-light-primary/5 hover:border-light-primary hover:bg-light-primary/10 disabled:opacity-60 transition-colors flex items-start gap-3"
                  >
                    <div className="w-9 h-9 rounded-md bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                      {creatingGroupLink ? (
                        <span className="w-4 h-4 border-2 border-light-on-primary/35 border-t-light-on-primary rounded-full animate-spin" />
                      ) : (
                        <span className="material-symbols-outlined text-[20px]">share_reviews</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <span className="block font-headline text-sm font-bold text-light-on-surface leading-relaxed">
                        {creatingGroupLink
                          ? 'جاري إنشاء الرابط الخاص...'
                          : 'إنشاء رابط خاص بالمحددين'}
                      </span>
                      <span className="block text-xs text-light-on-surface-variant leading-relaxed mt-0.5">
                        رابط واحد يفتح قائمة مرتبة بأسماءهم مع أزرار فتح الحساب والنسخ
                      </span>
                    </div>
                  </motion.button>
                </div>

                <AnimatePresence>
                  {generatedGroupLink && (
                    <motion.div
                      key={generatedGroupLink.groupId}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 4 }}
                      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                      className="rounded-md border border-emerald-200 bg-emerald-50/70 p-3 flex flex-col gap-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-emerald-900 inline-flex items-center gap-1.5">
                          <span className="material-symbols-outlined text-[16px]">check_circle</span>
                          الرابط الخاص بالمحددين جاهز
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={handleCopyGeneratedGroupUrl}
                            className="min-h-[34px] px-3 py-1 rounded bg-white border border-emerald-300 text-emerald-900 hover:bg-emerald-100/70 font-label text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                          >
                            <span className="material-symbols-outlined text-[15px]">
                              {groupUrlCopied ? 'check' : 'content_copy'}
                            </span>
                            <span>{groupUrlCopied ? 'تم النسخ' : 'نسخ الرابط'}</span>
                          </button>
                          {onPreviewGroupLink && (
                            <button
                              type="button"
                              onClick={() => {
                                onCloseLinksModal();
                                onPreviewGroupLink(generatedGroupLink.groupId);
                              }}
                              className="min-h-[34px] px-3 py-1 rounded bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                            >
                              <span className="material-symbols-outlined text-[15px]">visibility</span>
                              <span>معاينة الصفحة</span>
                            </button>
                          )}
                        </div>
                      </div>
                      <span
                        dir="ltr"
                        className="font-mono text-xs text-emerald-950 bg-white/80 border border-emerald-200/80 rounded px-2.5 py-1.5 truncate select-all"
                      >
                        {generatedGroupLink.url}
                      </span>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </ModalShell>

      <LiveSyncToast state={syncState} />
    </div>
  );
};
