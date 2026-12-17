import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  buildDirectLoginUrl,
  createAccount,
  createDirectLinkGroup,
  createHalqaWithMembers,
  deleteAccount,
  deleteAccountsBulk,
  ensureDirectTokensForUsers,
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
import { RegistrationLinkModal } from './RegistrationLinkModal';
import { getUserMosqueIds, isMultiMosqueRole } from '../utils/mosqueHelpers';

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
  const [accounts, setAccounts] = useState<UserProfile[]>([]);
  const [complexes, setComplexes] = useState<ComplexRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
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
  const [resolvedTokens, setResolvedTokens] = useState<Map<string, string>>(new Map());
  const [copyOptionsOpen, setCopyOptionsOpen] = useState(false);
  const [creatingGroupLink, setCreatingGroupLink] = useState(false);
  const [generatedGroupLink, setGeneratedGroupLink] = useState<{
    groupId: string;
    url: string;
  } | null>(null);
  const [groupUrlCopied, setGroupUrlCopied] = useState(false);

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

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim();
    return accounts.filter((a) => {
      const scopeStr = formatUserScope(a);
      const roleLabel = ROLE_TO_LABEL[a.role] || a.roleTitle;
      const matchQ =
        !q ||
        a.name.includes(q) ||
        a.nationalId.includes(q) ||
        (a.phone || '').includes(q) ||
        scopeStr.includes(q) ||
        roleLabel.includes(q);

      let matchR = true;
      if (roleFilter === 'مدير منصة') matchR = a.role === 'system_admin';
      else if (roleFilter === 'مدير مجمع') matchR = a.role === 'complex_manager';
      else if (roleFilter === 'مشرف')
        matchR = [
          'edu_supervisor',
          'admin_supervisor',
          'edu_coordinator',
          'admin_staff',
          'supervisor',
          'coordinator',
        ].includes(a.role);
      else if (roleFilter === 'معلم') matchR = a.role === 'teacher';
      else if (roleFilter === 'ولي أمر') matchR = a.role === 'parent';
      else if (roleFilter === 'طالب') matchR = a.role === 'student';
      else if (roleFilter === 'العارض') matchR = a.role === 'display';

      return matchQ && matchR;
    });
  }, [accounts, roleFilter, searchQuery]);

  const handleAddAccount = async () => {
    const cleanName = name.trim();
    const cleanNid = nationalId.trim();
    if (role === 'parent') {
      if (!cleanName || !isValidPhoneInput(phone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى كتابة الاسم الكامل ورقم الجوال (لتسجيل دخول ولي الأمر).',
        });
        return;
      }
      if (cleanNid && !/^\d{10}$/.test(cleanNid)) {
        onShowToast({
          type: 'error',
          text: 'في حال إدخال رقم الهوية لولي الأمر، يجب أن يتكون من 10 أرقام صحيحة.',
        });
        return;
      }
    } else if (!cleanName || !/^\d{10}$/.test(cleanNid)) {
      onShowToast({ type: 'error', text: 'يرجى كتابة الاسم ورقم هوية صحيح من 10 أرقام.' });
      return;
    } else if (phone.trim() && !isValidPhoneInput(phone)) {
      onShowToast({
        type: 'error',
        text: 'رقم الجوال المدخل غير صحيح. يرجى كتابته بشكل صحيح (مثال: 05XXXXXXXX).',
      });
      return;
    }

    if (role === 'student') {
      const parsedAge = Number(age);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
        return;
      }
      if (parentPhone.trim() && !isValidPhoneInput(parentPhone)) {
        onShowToast({ type: 'error', text: 'رقم جوال ولي الأمر المدخل غير صحيح.' });
        return;
      }
    }

    const needsComplex = role !== 'system_admin';
    const isMulti = isMultiMosqueRole(role);
    const isStudent = role === 'student';

    if (needsComplex && !selectedComplexId) {
      onShowToast({ type: 'error', text: 'اختيار المجمع القرآني شرط إلزامي لهذا الدور.' });
      return;
    }

    const mosques = activeAddDetails?.mosques || [];
    const halaqat = activeAddDetails?.halaqat || [];
    const chosenComplex = selectedComplexId ? complexById.get(selectedComplexId) : undefined;

    if (isMulti) {
      if (selectedMosqueIds.length === 0) {
        onShowToast({ type: 'error', text: 'اختيار مسجد واحد على الأقل شرط إلزامي لهذا الدور.' });
        return;
      }
      if (role === 'teacher') {
        for (const mid of selectedMosqueIds) {
          const val = teacherHalqaByMosque[mid] || '';
          const mName = mosques.find((m) => m.id === mid)?.name || 'المسجد';
          if (!val) {
            onShowToast({ type: 'error', text: `يرجى تحديد حلقة للمعلم في «${mName}».` });
            return;
          }
          if (val === NEW_HALQA_SENTINEL && !(newHalqaNamesByMosque[mid] || '').trim()) {
            onShowToast({ type: 'error', text: `يرجى كتابة اسم الحلقة الجديدة في «${mName}».` });
            return;
          }
        }
      }

      setBusy(true);
      const finalHalqaIds: string[] = [];
      const finalHalqaNames: string[] = [];
      if (role === 'teacher') {
        for (const mid of selectedMosqueIds) {
          const val = teacherHalqaByMosque[mid];
          if (val === NEW_HALQA_SENTINEL) {
            const hRes = await createHalqaWithMembers({
              complexId: selectedComplexId,
              mosqueId: mid,
              name: (newHalqaNamesByMosque[mid] || '').trim(),
              teacherId: null,
              studentIds: [],
            });
            if (hRes.error || !hRes.data) {
              setBusy(false);
              onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
              return;
            }
            finalHalqaIds.push(hRes.data.id);
            finalHalqaNames.push(hRes.data.name);
          } else {
            finalHalqaIds.push(val);
            const hObj = halaqat.find((h) => h.id === val);
            if (hObj?.name) finalHalqaNames.push(hObj.name);
          }
        }
        if (selectedComplexId) void ensureComplexDetails(selectedComplexId, true);
      } else {
        for (const mid of selectedMosqueIds) {
          const mObj = mosques.find((m) => m.id === mid);
          if (mObj?.name) finalHalqaNames.push(mObj.name);
        }
      }

      const res = await createAccount({
        name: cleanName,
        nationalId: cleanNid,
        age: null,
        phone,
        role,
        roleTitle: ROLE_TO_LABEL[role],
        complexId: chosenComplex?.id || null,
        assignedComplex: chosenComplex?.name || null,
        mosqueId: selectedMosqueIds[0] || null,
        mosqueIds: selectedMosqueIds,
        halqaId: role === 'teacher' ? finalHalqaIds[0] || null : null,
        halqaIds: role === 'teacher' ? finalHalqaIds : null,
        halqaName: finalHalqaNames.length > 0 ? finalHalqaNames.join('، ') : null,
      });
      setBusy(false);
      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      setName('');
      setNationalId('');
      setAge('');
      setPhone('');
      setParentPhone('');
      setNewHalqaName('');
      setTeacherHalqaByMosque({});
      setNewHalqaNamesByMosque({});
      await loadData();
      onShowToast({ type: 'success', text: `تم حفظ حساب «${cleanName}» بنجاح.` });
      return;
    }

    if (isStudent && !selectedMosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي لهذا الدور.' });
      return;
    }
    if (isStudent) {
      if (createNewHalqa) {
        if (!newHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
          return;
        }
      } else if (!selectedHalqaId) {
        onShowToast({ type: 'error', text: 'إلحاق الطالب بمسجد وحلقة شرط إلزامي.' });
        return;
      }
    }

    setBusy(true);
    let targetHalqaId: string | null = isStudent ? selectedHalqaId || null : null;
    let targetHalqaName: string | null =
      isStudent && targetHalqaId
        ? halaqat.find((h) => h.id === targetHalqaId)?.name || null
        : null;

    if (isStudent && createNewHalqa && selectedComplexId && selectedMosqueId) {
      const hRes = await createHalqaWithMembers({
        complexId: selectedComplexId,
        mosqueId: selectedMosqueId,
        name: newHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setBusy(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
      void ensureComplexDetails(selectedComplexId, true);
    }

    const res = await createAccount({
      name: cleanName,
      nationalId: cleanNid,
      age: isStudent ? Number(age) : null,
      phone,
      parentPhone: isStudent ? parentPhone : undefined,
      role,
      roleTitle: ROLE_TO_LABEL[role],
      complexId: chosenComplex?.id || null,
      assignedComplex: chosenComplex?.name || null,
      mosqueId: isStudent ? selectedMosqueId : selectedMosqueId || null,
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setName('');
    setNationalId('');
    setAge('');
    setPhone('');
    setParentPhone('');
    setNewHalqaName('');
    await loadData();
    onShowToast({ type: 'success', text: `تم حفظ حساب «${cleanName}» بنجاح.` });
  };

  const openEdit = (a: UserProfile) => {
    const details = a.complexId ? complexDetailsMap[a.complexId] : undefined;
    const initialMosqueIds = getUserMosqueIds(a, details?.halaqat);
    const initialHalqaMap: Record<string, string> = {};
    if (a.role === 'teacher' && details) {
      for (const h of details.halaqat) {
        if (h.teacherId === a.id || (a.halqaId && h.id === a.halqaId)) {
          if (h.mosqueId && !initialHalqaMap[h.mosqueId]) {
            initialHalqaMap[h.mosqueId] = h.id;
          }
        }
      }
    }

    setEditing(a);
    setEditName(a.name);
    setEditNid(a.role === 'parent' && (a.nationalId.startsWith('05') || a.nationalId.startsWith('99')) ? '' : a.nationalId);
    setEditAge(typeof a.age === 'number' && Number.isFinite(a.age) ? String(a.age) : '');
    setEditPhone(a.phone || '');
    setEditParentPhone(a.parentPhone || '');
    setEditRole(a.role);
    setEditComplexId(a.complexId || '');
    setEditMosqueId(a.mosqueId || '');
    setEditHalqaId(a.halqaId || '');
    setEditCreateHalqa(false);
    setEditNewHalqaName('');
    setEditMosqueIds(initialMosqueIds);
    setEditTeacherHalqaByMosque(initialHalqaMap);
    setEditNewHalqaNamesByMosque({});
    if (a.complexId) void ensureComplexDetails(a.complexId);
  };

  const handleSaveEdit = async () => {
    if (!editing) return;
    const cleanEditNid = editNid.trim();
    if (editRole === 'parent') {
      if (!editName.trim() || !isValidPhoneInput(editPhone)) {
        onShowToast({
          type: 'error',
          text: 'يرجى كتابة الاسم الكامل ورقم الجوال (لتسجيل دخول ولي الأمر).',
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

    if (editRole === 'student') {
      const parsedAge = Number(editAge);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
        return;
      }
    }

    const needsComplex = editRole !== 'system_admin';
    const isMulti = isMultiMosqueRole(editRole);
    const isStudent = editRole === 'student';

    if (needsComplex && !editComplexId) {
      onShowToast({ type: 'error', text: 'اختيار المجمع القرآني شرط إلزامي لهذا الدور.' });
      return;
    }

    const chosenComplex = editComplexId ? complexById.get(editComplexId) : undefined;
    const mosques = activeEditDetails?.mosques || [];
    const halaqat = activeEditDetails?.halaqat || [];

    if (isMulti) {
      if (editMosqueIds.length === 0) {
        onShowToast({ type: 'error', text: 'اختيار مسجد واحد على الأقل شرط إلزامي لهذا الدور.' });
        return;
      }
      if (editRole === 'teacher') {
        for (const mid of editMosqueIds) {
          const val = editTeacherHalqaByMosque[mid] || '';
          const mName = mosques.find((m) => m.id === mid)?.name || 'المسجد';
          if (!val) {
            onShowToast({ type: 'error', text: `يرجى تحديد حلقة للمعلم في «${mName}».` });
            return;
          }
          if (val === NEW_HALQA_SENTINEL && !(editNewHalqaNamesByMosque[mid] || '').trim()) {
            onShowToast({ type: 'error', text: `يرجى كتابة اسم الحلقة الجديدة في «${mName}».` });
            return;
          }
        }
      }

      setBusy(true);
      const finalHalqaIds: string[] = [];
      const finalHalqaNames: string[] = [];
      if (editRole === 'teacher') {
        for (const mid of editMosqueIds) {
          const val = editTeacherHalqaByMosque[mid];
          if (val === NEW_HALQA_SENTINEL) {
            const hRes = await createHalqaWithMembers({
              complexId: editComplexId,
              mosqueId: mid,
              name: (editNewHalqaNamesByMosque[mid] || '').trim(),
              teacherId: null,
              studentIds: [],
            });
            if (hRes.error || !hRes.data) {
              setBusy(false);
              onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
              return;
            }
            finalHalqaIds.push(hRes.data.id);
            finalHalqaNames.push(hRes.data.name);
          } else {
            finalHalqaIds.push(val);
            const hObj = halaqat.find((h) => h.id === val);
            if (hObj?.name) finalHalqaNames.push(hObj.name);
          }
        }
        if (editComplexId) void ensureComplexDetails(editComplexId, true);
      } else {
        for (const mid of editMosqueIds) {
          const mObj = mosques.find((m) => m.id === mid);
          if (mObj?.name) finalHalqaNames.push(mObj.name);
        }
      }

      const res = await updateAccount(editing.id, {
        name: editName,
        nationalId: cleanEditNid,
        age: editing.age ?? null,
        phone: editPhone,
        role: editRole,
        roleTitle: ROLE_TO_LABEL[editRole],
        complexId: chosenComplex?.id || null,
        assignedComplex: chosenComplex?.name || null,
        mosqueId: editMosqueIds[0] || null,
        mosqueIds: editMosqueIds,
        halqaId: editRole === 'teacher' ? finalHalqaIds[0] || null : null,
        halqaIds: editRole === 'teacher' ? finalHalqaIds : null,
        halqaName: finalHalqaNames.length > 0 ? finalHalqaNames.join('، ') : null,
      });
      setBusy(false);

      if (res.error) {
        onShowToast({ type: 'error', text: res.error });
        return;
      }

      setEditing(null);
      await loadData();
      onShowToast({ type: 'success', text: `تم حفظ تعديلات حساب «${editName.trim()}».` });
      return;
    }

    if (isStudent && !editMosqueId) {
      onShowToast({ type: 'error', text: 'اختيار المسجد شرط إلزامي لهذا الدور.' });
      return;
    }
    if (isStudent) {
      if (editCreateHalqa) {
        if (!editNewHalqaName.trim()) {
          onShowToast({ type: 'error', text: 'يرجى كتابة اسم الحلقة الجديدة.' });
          return;
        }
      } else if (!editHalqaId) {
        onShowToast({ type: 'error', text: 'إلحاق الطالب بمسجد وحلقة شرط إلزامي.' });
        return;
      }
    }

    setBusy(true);
    let targetHalqaId: string | null = isStudent ? editHalqaId || null : null;
    let targetHalqaName: string | null =
      isStudent && targetHalqaId
        ? halaqat.find((h) => h.id === targetHalqaId)?.name || null
        : null;

    if (isStudent && editCreateHalqa && editComplexId && editMosqueId) {
      const hRes = await createHalqaWithMembers({
        complexId: editComplexId,
        mosqueId: editMosqueId,
        name: editNewHalqaName.trim(),
        teacherId: null,
        studentIds: [],
      });
      if (hRes.error || !hRes.data) {
        setBusy(false);
        onShowToast({ type: 'error', text: hRes.error || 'تعذر إنشاء الحلقة الجديدة.' });
        return;
      }
      targetHalqaId = hRes.data.id;
      targetHalqaName = hRes.data.name;
      void ensureComplexDetails(editComplexId, true);
    }

    const res = await updateAccount(editing.id, {
      name: editName,
      nationalId: cleanEditNid,
      age: isStudent ? Number(editAge) : editing.age ?? null,
      phone: editPhone,
      parentPhone: isStudent ? editParentPhone : undefined,
      role: editRole,
      roleTitle: ROLE_TO_LABEL[editRole],
      complexId: chosenComplex?.id || null,
      assignedComplex: chosenComplex?.name || null,
      mosqueId: isStudent ? editMosqueId : editMosqueId || null,
      mosqueIds: isStudent && editMosqueId ? [editMosqueId] : [],
      halqaId: targetHalqaId,
      halqaName: targetHalqaName,
    });
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    setEditing(null);
    await loadData();
    onShowToast({ type: 'success', text: `تم حفظ تعديلات حساب «${editName.trim()}».` });
  };

  const handleConfirmDelete = async () => {
    if (!deleting) return;
    if (deleting.id === currentUserId) {
      onShowToast({ type: 'error', text: 'لا يمكنك حذف حسابك النشط حاليًا.' });
      setDeleting(null);
      return;
    }
    setBusy(true);
    const res = await deleteAccount(deleting.id);
    setBusy(false);
    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(deleting.id);
      return next;
    });
    setDeleting(null);
    await loadData();
    onShowToast({ type: 'success', text: 'تم حذف الحساب.' });
  };

  const toggleOne = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(new Set(filteredAccounts.map((a) => a.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const handleSelectByScope = (scopePart: string) => {
    if (!scopePart) return;
    const matched = accounts.filter((a) => formatUserScope(a).includes(scopePart));
    setSelectedIds(new Set(matched.map((a) => a.id)));
    onShowToast({
      type: 'success',
      text: `تم تحديد أفراد «${scopePart}» تلقائيًا (${matched.length}).`,
    });
  };

  const selectedUsers = useMemo(
    () => accounts.filter((a) => selectedIds.has(a.id)),
    [accounts, selectedIds]
  );

  const deletableSelectedUsers = useMemo(
    () => selectedUsers.filter((u) => u.id !== currentUserId),
    [selectedUsers, currentUserId]
  );

  const handleConfirmBulkDelete = async () => {
    if (deletableSelectedUsers.length === 0) {
      setBulkDeleteOpen(false);
      onShowToast({ type: 'error', text: 'لا يمكن حذف حسابك النشط حاليًا.' });
      return;
    }

    const idsToDelete = deletableSelectedUsers.map((u) => u.id);
    setBusy(true);
    const res = await deleteAccountsBulk(idsToDelete, currentUserId);
    setBusy(false);

    if (res.error) {
      onShowToast({ type: 'error', text: res.error });
      return;
    }

    const deletedSet = new Set(idsToDelete);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of deletedSet) next.delete(id);
      return next;
    });
    setBulkDeleteOpen(false);
    await loadData();
    const count = res.data ?? idsToDelete.length;
    onShowToast({
      type: 'success',
      text: `تم حذف ${count} حساب بنجاح.`,
    });
  };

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
    ensureDirectTokensForUsers(selectedUsers).then((map) => {
      setResolvedTokens(map);
    });
  }, [linksModalOpen, selectedUsers, onCloseLinksModal, onShowToast]);

  useEffect(() => {
    setGeneratedGroupLink(null);
    setGroupUrlCopied(false);
  }, [selectedIds]);

  const handleCopySingleLink = async (user: UserProfile) => {
    let token = user.directToken || resolvedTokens.get(user.id);
    if (!token) {
      const map = await ensureDirectTokensForUsers([user]);
      token = map.get(user.id);
      if (token) {
        setResolvedTokens((prev) => new Map(prev).set(user.id, token!));
      }
    }
    if (!token) {
      onShowToast({ type: 'error', text: 'تعذر توليد رابط الدخول لهذا الحساب.' });
      return;
    }
    const url = buildDirectLoginUrl(user.nationalId, token);
    try {
      await navigator.clipboard?.writeText(url);
      onShowToast({ type: 'success', text: `تم نسخ رابط الدخول المباشر لـ «${user.name}».` });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  const handleCopyAllLinks = async () => {
    const tokenMap = await ensureDirectTokensForUsers(selectedUsers);
    setResolvedTokens(tokenMap);

    const lines = selectedUsers
      .map((u) => {
        const token = u.directToken || tokenMap.get(u.id) || resolvedTokens.get(u.id) || '';
        if (!token || !u.nationalId) return null;
        return `${u.name} (${ROLE_TO_LABEL[u.role] || u.roleTitle}): ${buildDirectLoginUrl(u.nationalId, token)}`;
      })
      .filter(Boolean);

    if (!lines.length) {
      onShowToast({ type: 'error', text: 'تعذر تجهيز روابط الدخول للمحددين.' });
      return;
    }
    try {
      await navigator.clipboard?.writeText(lines.join('\n'));
      onCloseLinksModal();
      onShowToast({
        type: 'success',
        text: `تم نسخ روابط الدخول المباشر كرسالة (${lines.length}).`,
      });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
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
    try {
      await navigator.clipboard?.writeText(url);
      setGroupUrlCopied(true);
      window.setTimeout(() => setGroupUrlCopied(false), 2400);
      onShowToast({
        type: 'success',
        text: 'تم إنشاء الرابط الخاص بالمحددين ونسخه بنجاح.',
      });
    } catch {
      onShowToast({
        type: 'success',
        text: 'تم إنشاء الرابط الخاص بالمحددين بنجاح.',
      });
    }
  };

  const handleCopyGeneratedGroupUrl = async () => {
    if (!generatedGroupLink) return;
    try {
      await navigator.clipboard?.writeText(generatedGroupLink.url);
      setGroupUrlCopied(true);
      window.setTimeout(() => setGroupUrlCopied(false), 2400);
      onShowToast({ type: 'success', text: 'تم نسخ الرابط الخاص بالمحددين.' });
    } catch {
      onShowToast({ type: 'error', text: 'تعذر النسخ إلى الحافظة.' });
    }
  };

  const allFilteredSelected =
    filteredAccounts.length > 0 && filteredAccounts.every((a) => selectedIds.has(a.id));

  return (
    <div className="flex flex-col gap-6">
      {/* Add Account Card */}
      <section className="bg-light-surface-container-lowest/95 border border-light-outline-variant rounded-md p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-headline text-headline-sm text-light-on-surface">
            إنشاء أو إضافة حساب جديد (بما في ذلك مدراء المنصة)
          </h2>
          <button
            type="button"
            onClick={() => setRegLinkModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-sm bg-info-container text-on-info-container border border-light-primary/25 font-label text-label-md hover:opacity-90"
          >
            <span className="material-symbols-outlined text-[18px]">link</span>
            <span>رابط التسجيل المباشر</span>
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 items-end">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">الاسم الكامل</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="الاسم"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              {role === 'parent' ? 'رقم الهوية (اختياري لولي الأمر)' : 'رقم الهوية'}
            </span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={nationalId}
              onChange={(e) => setNationalId(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
              placeholder={role === 'parent' ? 'يدخل برقم الجوال' : '10 أرقام'}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md">
              {role === 'parent'
                ? 'رقم الجوال (لتسجيل الدخول) *'
                : STAFF_PHONE_LOGIN_ROLES.includes(role)
                ? 'رقم الهاتف (متاح للدخول به أو بالهوية)'
                : 'رقم الجوال'}
            </span>
            <PhoneInput
              value={phone}
              onChange={setPhone}
              placeholder="05xxxxxxxx"
              required={role === 'parent'}
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الدور</span>
            <AppSelect
              value={role}
              onChange={(val) => {
                const nextRole = val as UserRole;
                setRole(nextRole);
                if (nextRole !== 'system_admin' && !selectedComplexId && complexes[0]) {
                  setSelectedComplexId(complexes[0].id);
                }
              }}
              options={ACCOUNT_ROLE_OPTIONS}
            />
          </div>
          {role === 'student' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">العمر (إلزامي) *</span>
                <input
                  type="number"
                  min={4}
                  max={80}
                  required
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="مثال: 13"
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                />
              </label>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-md">جوال ولي الأمر (لربط الأبناء)</span>
                <PhoneInput
                  value={parentPhone}
                  onChange={setParentPhone}
                  placeholder="05xxxxxxxx"
                />
              </div>
            </>
          )}
          {role !== 'system_admin' && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">المجمع القرآني *</span>
              <AppSelect
                value={selectedComplexId}
                onChange={(val) => {
                  setSelectedComplexId(val);
                  setSelectedMosqueId('');
                  setSelectedHalqaId('');
                  setCreateNewHalqa(false);
                  setNewHalqaName('');
                  setSelectedMosqueIds([]);
                  setTeacherHalqaByMosque({});
                  setNewHalqaNamesByMosque({});
                }}
                placeholder="— اختر المجمع —"
                options={complexes.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          )}
          {isMultiMosqueRole(role) && selectedComplexId && (
            <div className="sm:col-span-2 lg:col-span-3 xl:col-span-4">
              <MultiMosqueSelector
                mosques={activeAddDetails?.mosques || []}
                selectedMosqueIds={selectedMosqueIds}
                onChangeMosqueIds={(nextIds) => {
                  setSelectedMosqueIds(nextIds);
                  if (role === 'teacher') {
                    const hList = activeAddDetails?.halaqat || [];
                    setTeacherHalqaByMosque((prev) => {
                      const next = { ...prev };
                      for (const mid of nextIds) {
                        if (!next[mid]) {
                          const firstH = hList.find((h) => h.mosqueId === mid && !h.teacherId);
                          next[mid] = firstH?.id || NEW_HALQA_SENTINEL;
                        }
                      }
                      return next;
                    });
                  }
                }}
                isTeacher={role === 'teacher'}
                halaqat={activeAddDetails?.halaqat || []}
                teacherHalqaByMosque={teacherHalqaByMosque}
                onChangeTeacherHalqa={(mid, hid) =>
                  setTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
                }
                allowCreateHalqa
                newHalqaNamesByMosque={newHalqaNamesByMosque}
                onChangeNewHalqaName={(mid, n) =>
                  setNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: n }))
                }
              />
            </div>
          )}
          {role === 'student' && (
            <>
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد *</span>
                <AppSelect
                  value={selectedMosqueId}
                  onChange={(val) => {
                    setSelectedMosqueId(val);
                    const hList = activeAddDetails?.halaqat || [];
                    const firstH = hList.find((h) => h.mosqueId === val);
                    setSelectedHalqaId(firstH?.id || '');
                    setCreateNewHalqa(Boolean(val && !firstH));
                  }}
                  disabled={!selectedComplexId}
                  placeholder={selectedComplexId ? '— اختر المسجد (إلزامي) —' : 'اختر المجمع أولاً'}
                  options={(activeAddDetails?.mosques || []).map((m) => ({
                    value: m.id,
                    label: m.name,
                  }))}
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md">الحلقة *</span>
                  {selectedMosqueId && (
                    <button
                      type="button"
                      onClick={() => setCreateNewHalqa((prev) => !prev)}
                      className="text-label-sm font-label text-light-primary hover:underline"
                    >
                      {createNewHalqa ? 'اختيار حلقة' : '+ حلقة جديدة'}
                    </button>
                  )}
                </div>
                {createNewHalqa && selectedMosqueId ? (
                  <input
                    type="text"
                    value={newHalqaName}
                    onChange={(e) => setNewHalqaName(e.target.value)}
                    placeholder="اسم الحلقة الجديدة..."
                    className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                ) : (
                  <AppSelect
                    value={selectedHalqaId}
                    onChange={setSelectedHalqaId}
                    disabled={!selectedMosqueId}
                    placeholder={selectedMosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                    options={(activeAddDetails?.halaqat || [])
                      .filter((h) => !selectedMosqueId || h.mosqueId === selectedMosqueId)
                      .map((h) => ({
                        value: h.id,
                        label: h.name,
                      }))}
                  />
                )}
              </div>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleAddAccount}
            className="px-4 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
          >
            حفظ الحساب
          </button>
        </div>
      </section>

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

        {selectedUsers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-low">
            <div className="flex flex-wrap items-center gap-2 text-body-sm text-light-on-surface">
              <span className="font-label text-label-md text-light-primary">
                تم تحديد {selectedUsers.length} حساب
              </span>
              {selectedUsers.some((u) => u.id === currentUserId) && (
                <span className="text-body-sm text-light-on-surface-variant">
                  (سيتم استثناء حسابك النشط تلقائيًا عند الحذف)
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelectedIds(new Set())}
                className="px-3 py-1.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container font-label text-label-sm disabled:opacity-60"
              >
                إلغاء التحديد
              </button>
              <button
                type="button"
                disabled={busy || deletableSelectedUsers.length === 0}
                onClick={() => setBulkDeleteOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-light-error text-light-on-error font-label text-label-sm hover:opacity-90 disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[17px]">delete_sweep</span>
                <span>حذف المحدد ({deletableSelectedUsers.length})</span>
              </button>
            </div>
          </div>
        )}

        <div className="overflow-x-auto border border-light-outline-variant rounded">
          <table className="w-full text-right">
            <thead className="bg-light-surface-container-low border-b border-light-outline-variant text-label-md text-light-on-surface-variant">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={(e) => toggleSelectAll(e.target.checked)}
                    aria-label="تحديد الكل"
                    className="rounded-sm accent-[#004352]"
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
                        onChange={(e) => toggleOne(a.id, e.target.checked)}
                        aria-label={`تحديد ${a.name}`}
                        className="rounded-sm accent-[#004352]"
                      />
                    </td>
                    <td className="px-4 py-3 font-medium">
                      <div className="flex items-center gap-2">
                        <span>{a.name}</span>
                        {a.isOnline && (
                          <span
                            className="w-2 h-2 rounded-full bg-success inline-block shrink-0"
                            title="متصل الآن"
                          />
                        )}
                      </div>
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
                          a.role === 'system_admin'
                            ? 'bg-warning-container text-on-warning-container'
                            : 'bg-info-container text-on-info-container'
                        }`}
                      >
                        {ROLE_TO_LABEL[a.role] || a.roleTitle}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-light-on-surface-variant">
                      {formatUserScope(a)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleCopySingleLink(a)}
                          className="text-light-primary font-label text-label-md hover:underline"
                        >
                          نسخ الرابط
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(a)}
                          className="text-light-on-surface font-label text-label-md hover:underline"
                        >
                          تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(a)}
                          className="text-light-error font-label text-label-md hover:underline"
                        >
                          حذف
                        </button>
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
              const token = u.directToken || resolvedTokens.get(u.id);
              const url = token ? buildDirectLoginUrl(u.nationalId, token) : 'جاري توليد الرابط...';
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

      {/* Edit Account Modal */}
      <ModalShell
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="تعديل بيانات الحساب"
        maxWidthClass="max-w-lg"
        footer={
          <div className="flex justify-end gap-2">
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
        }
      >
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">الاسم الكامل</span>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              {editRole === 'parent' ? 'رقم الهوية (اختياري لولي الأمر)' : 'رقم الهوية'}
            </span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={editNid}
              onChange={(e) => setEditNid(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
              placeholder={editRole === 'parent' ? 'يدخل برقم الجوال' : '10 أرقام'}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
            />
          </label>
          <div className="flex flex-col gap-1 min-w-0">
            <span className="font-label text-label-md">
              {editRole === 'parent'
                ? 'رقم الجوال (لتسجيل الدخول) *'
                : STAFF_PHONE_LOGIN_ROLES.includes(editRole)
                ? 'رقم الهاتف (متاح للدخول به أو بالهوية)'
                : 'رقم الجوال'}
            </span>
            <PhoneInput
              value={editPhone}
              onChange={setEditPhone}
              placeholder="05xxxxxxxx"
              required={editRole === 'parent'}
            />
          </div>
          {editRole === 'student' && (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">العمر (إلزامي) *</span>
                <input
                  type="number"
                  min={4}
                  max={80}
                  value={editAge}
                  onChange={(e) => setEditAge(e.target.value)}
                  className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 font-mono text-body-md"
                />
              </label>
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-label text-label-md">جوال ولي الأمر (لربط الأبناء)</span>
                <PhoneInput
                  value={editParentPhone}
                  onChange={setEditParentPhone}
                  placeholder="05xxxxxxxx"
                />
              </div>
            </>
          )}
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الدور</span>
            <AppSelect
              value={editRole}
              onChange={(val) => {
                const nextRole = val as UserRole;
                setEditRole(nextRole);
                if (nextRole !== 'system_admin' && !editComplexId && complexes[0]) {
                  setEditComplexId(complexes[0].id);
                }
              }}
              options={ACCOUNT_ROLE_OPTIONS}
            />
          </div>
          {editRole !== 'system_admin' && (
            <div className="flex flex-col gap-1">
              <span className="font-label text-label-md">المجمع القرآني *</span>
              <AppSelect
                value={editComplexId}
                onChange={(val) => {
                  setEditComplexId(val);
                  setEditMosqueId('');
                  setEditHalqaId('');
                  setEditCreateHalqa(false);
                  setEditMosqueIds([]);
                  setEditTeacherHalqaByMosque({});
                  setEditNewHalqaNamesByMosque({});
                }}
                placeholder="— اختر المجمع —"
                options={complexes.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          )}
          {isMultiMosqueRole(editRole) && editComplexId && (
            <MultiMosqueSelector
              mosques={activeEditDetails?.mosques || []}
              selectedMosqueIds={editMosqueIds}
              onChangeMosqueIds={(nextIds) => {
                setEditMosqueIds(nextIds);
                if (editRole === 'teacher') {
                  const hList = activeEditDetails?.halaqat || [];
                  setEditTeacherHalqaByMosque((prev) => {
                    const next = { ...prev };
                    for (const mid of nextIds) {
                      if (!next[mid]) {
                        const firstH = hList.find(
                          (h) => h.mosqueId === mid && (!h.teacherId || h.teacherId === editing?.id)
                        );
                        next[mid] = firstH?.id || NEW_HALQA_SENTINEL;
                      }
                    }
                    return next;
                  });
                }
              }}
              isTeacher={editRole === 'teacher'}
              halaqat={activeEditDetails?.halaqat || []}
              teacherHalqaByMosque={editTeacherHalqaByMosque}
              onChangeTeacherHalqa={(mid, hid) =>
                setEditTeacherHalqaByMosque((prev) => ({ ...prev, [mid]: hid }))
              }
              allowCreateHalqa
              newHalqaNamesByMosque={editNewHalqaNamesByMosque}
              onChangeNewHalqaName={(mid, n) =>
                setEditNewHalqaNamesByMosque((prev) => ({ ...prev, [mid]: n }))
              }
              editingTeacherId={editing?.id}
            />
          )}
          {editRole === 'student' && (
            <>
              <div className="flex flex-col gap-1">
                <span className="font-label text-label-md">المسجد *</span>
                <AppSelect
                  value={editMosqueId}
                  onChange={(val) => {
                    setEditMosqueId(val);
                    const hList = activeEditDetails?.halaqat || [];
                    const firstH = hList.find((h) => h.mosqueId === val);
                    setEditHalqaId(firstH?.id || '');
                    setEditCreateHalqa(Boolean(val && !firstH));
                  }}
                  disabled={!editComplexId}
                  placeholder={editComplexId ? '— اختر المسجد (إلزامي) —' : 'اختر المجمع أولاً'}
                  options={(activeEditDetails?.mosques || []).map((m) => ({
                    value: m.id,
                    label: m.name,
                  }))}
                />
              </div>
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-label text-label-md">الحلقة *</span>
                  {editMosqueId && (
                    <button
                      type="button"
                      onClick={() => setEditCreateHalqa((prev) => !prev)}
                      className="text-label-sm font-label text-light-primary hover:underline"
                    >
                      {editCreateHalqa ? 'اختيار حلقة' : '+ حلقة جديدة'}
                    </button>
                  )}
                </div>
                {editCreateHalqa && editMosqueId ? (
                  <input
                    type="text"
                    value={editNewHalqaName}
                    onChange={(e) => setEditNewHalqaName(e.target.value)}
                    placeholder="اسم الحلقة الجديدة..."
                    className="rounded-sm border border-light-primary bg-light-surface-container-lowest px-3 py-2 text-body-md"
                  />
                ) : (
                  <AppSelect
                    value={editHalqaId}
                    onChange={setEditHalqaId}
                    disabled={!editMosqueId}
                    placeholder={editMosqueId ? '— اختر الحلقة (إلزامي) —' : 'اختر المسجد أولاً'}
                    options={(activeEditDetails?.halaqat || [])
                      .filter((h) => !editMosqueId || h.mosqueId === editMosqueId)
                      .map((h) => ({
                        value: h.id,
                        label: h.name,
                      }))}
                  />
                )}
              </div>
            </>
          )}
        </div>
      </ModalShell>

      <ConfirmModal
        open={!!deleting}
        description={`هل أنت متأكد من حذف حساب «${deleting?.name || ''}»؟`}
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
      <ConfirmModal
        open={bulkDeleteOpen && deletableSelectedUsers.length > 0}
        title="تأكيد حذف الحسابات المحددة"
        description={
          selectedUsers.some((u) => u.id === currentUserId)
            ? `سيتم حذف ${deletableSelectedUsers.length} حساب دفعة واحدة بشكل نهائي (مع استثناء حسابك النشط حاليًا). هل تريد المتابعة؟`
            : `هل أنت متأكد من حذف ${deletableSelectedUsers.length} حساب دفعة واحدة بشكل نهائي؟`
        }
        confirmLabel={`حذف ${deletableSelectedUsers.length} حساب`}
        isBusy={busy}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={handleConfirmBulkDelete}
      />
      <RegistrationLinkModal
        open={regLinkModalOpen}
        onClose={() => setRegLinkModalOpen(false)}
        allowedRoles={[
          'complex_manager',
          'edu_supervisor',
          'admin_supervisor',
          'edu_coordinator',
          'admin_staff',
          'teacher',
          'student',
          'display',
        ]}
        complexes={complexes}
        complexDetailsMap={complexDetailsMap}
        onLoadComplexDetails={(cid) => void ensureComplexDetails(cid)}
        currentUserId={currentUserId}
        onShowToast={onShowToast}
      />
      <LiveSyncToast state={syncState} />
    </div>
  );
};
