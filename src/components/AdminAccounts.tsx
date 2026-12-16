import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  buildDirectLoginUrl,
  createAccount,
  createDirectLinkGroup,
  deleteAccount,
  ensureDirectTokensForUsers,
  fetchAllAccounts,
  fetchComplexes,
  isValidPhoneInput,
  updateAccount,
} from '../services/platformService';
import { ComplexRecord, ROLE_TO_LABEL, UserProfile, UserRole } from '../types';
import { ToastMessage } from './AdminLayout';
import { ConfirmModal } from './ConfirmModal';
import { LiveSyncToast, useLiveSyncIndicator } from './LiveSyncToast';
import { SectionSkeleton } from './LoadingViews';
import { AppSelect } from './AppSelect';
import { ModalShell } from './ModalShell';
import { PhoneInput } from './PhoneInput';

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

  // Add account form
  const [name, setName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [age, setAge] = useState('');
  const [phone, setPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [role, setRole] = useState<UserRole>('complex_manager');
  const [scope, setScope] = useState('');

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
  const [editScope, setEditScope] = useState('');

  // Delete modal
  const [deleting, setDeleting] = useState<UserProfile | null>(null);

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

  const formatUserScope = (u: UserProfile): string => {
    const parts = [u.assignedComplex, u.halqaName].filter(Boolean);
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

  const matchedComplexForScope = (scopeText: string): ComplexRecord | undefined => {
    const clean = scopeText.trim();
    if (!clean) return undefined;
    return complexes.find((c) => clean.includes(c.name) || c.name.includes(clean));
  };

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
    }

    if (role === 'student') {
      const parsedAge = Number(age);
      if (!Number.isFinite(parsedAge) || parsedAge < 4 || parsedAge > 80) {
        onShowToast({ type: 'error', text: 'عمر الطالب إلزامي (بين 4 و 80 سنة).' });
        return;
      }
    }

    const matchedComplex = matchedComplexForScope(scope);
    const cleanScope = scope.trim();

    setBusy(true);
    const res = await createAccount({
      name: cleanName,
      nationalId: cleanNid,
      age: role === 'student' ? Number(age) : null,
      phone,
      parentPhone: role === 'student' ? parentPhone : undefined,
      role,
      roleTitle: ROLE_TO_LABEL[role],
      complexId: matchedComplex?.id || null,
      assignedComplex: matchedComplex?.name || (cleanScope ? cleanScope : null),
      halqaName:
        cleanScope && matchedComplex && cleanScope !== matchedComplex.name ? cleanScope : null,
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
    setScope('');
    await loadData();
    onShowToast({ type: 'success', text: `تم حفظ حساب «${cleanName}» بنجاح.` });
  };

  const openEdit = (a: UserProfile) => {
    setEditing(a);
    setEditName(a.name);
    setEditNid(a.role === 'parent' && (a.nationalId.startsWith('05') || a.nationalId.startsWith('99')) ? '' : a.nationalId);
    setEditAge(typeof a.age === 'number' && Number.isFinite(a.age) ? String(a.age) : '');
    setEditPhone(a.phone || '');
    setEditParentPhone(a.parentPhone || '');
    setEditRole(a.role);
    setEditScope(
      [a.assignedComplex, a.halqaName].filter(Boolean).join(' — ')
    );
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

    const matchedComplex = matchedComplexForScope(editScope);
    const cleanScope = editScope.trim();

    setBusy(true);
    const res = await updateAccount(editing.id, {
      name: editName,
      nationalId: cleanEditNid,
      age: editRole === 'student' ? Number(editAge) : editing.age ?? null,
      phone: editPhone,
      parentPhone: editRole === 'student' ? editParentPhone : undefined,
      role: editRole,
      roleTitle: ROLE_TO_LABEL[editRole],
      complexId: matchedComplex?.id || editing.complexId || null,
      assignedComplex: matchedComplex?.name || (cleanScope ? cleanScope : null),
      halqaName:
        cleanScope && matchedComplex && cleanScope !== matchedComplex.name
          ? cleanScope
          : editing.halqaName || null,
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
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          إنشاء أو إضافة حساب جديد (بما في ذلك مدراء المنصة)
        </h2>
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
              {role === 'parent' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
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
              onChange={(val) => setRole(val as UserRole)}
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
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">المجمع / المسجد / الحلقة</span>
            <input
              type="text"
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="مثال: مجمع النور"
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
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
        maxWidthClass="max-w-md"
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
              {editRole === 'parent' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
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
              onChange={(val) => setEditRole(val as UserRole)}
              options={ACCOUNT_ROLE_OPTIONS}
            />
          </div>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">المجمع / المسجد / الحلقة</span>
            <input
              type="text"
              value={editScope}
              onChange={(e) => setEditScope(e.target.value)}
              className="rounded-sm border border-light-outline-variant bg-light-surface-container-lowest px-3 py-2 text-body-md"
            />
          </label>
        </div>
      </ModalShell>

      <ConfirmModal
        open={!!deleting}
        description={`هل أنت متأكد من حذف حساب «${deleting?.name || ''}»؟`}
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
      <LiveSyncToast state={syncState} />
    </div>
  );
};
