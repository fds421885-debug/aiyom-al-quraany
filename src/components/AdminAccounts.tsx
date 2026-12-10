import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAutoRefreshOnReturn } from '../hooks/useAutoRefreshOnReturn';
import { supabase } from '../lib/supabase';
import {
  buildDirectLoginUrl,
  createAccount,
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

interface AdminAccountsProps {
  linksModalOpen: boolean;
  onCloseLinksModal: () => void;
  onShowToast: (toast: ToastMessage) => void;
  onSchemaMissing: (missing: boolean) => void;
  currentUserId: string;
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
];

export const AdminAccounts: React.FC<AdminAccountsProps> = ({
  linksModalOpen,
  onCloseLinksModal,
  onShowToast,
  onSchemaMissing,
  currentUserId,
}) => {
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
  const [role, setRole] = useState<UserRole>('complex_manager');
  const [scope, setScope] = useState('');

  // Search & filter
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState('الكل');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [resolvedTokens, setResolvedTokens] = useState<Map<string, string>>(new Map());

  // Edit modal
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [editName, setEditName] = useState('');
  const [editNid, setEditNid] = useState('');
  const [editPhone, setEditPhone] = useState('');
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
    setScope('');
    await loadData();
    onShowToast({ type: 'success', text: `تم حفظ حساب «${cleanName}» بنجاح.` });
  };

  const openEdit = (a: UserProfile) => {
    setEditing(a);
    setEditName(a.name);
    setEditNid(a.role === 'parent' && (a.nationalId.startsWith('05') || a.nationalId.startsWith('99')) ? '' : a.nationalId);
    setEditPhone(a.phone || '');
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

    const matchedComplex = matchedComplexForScope(editScope);
    const cleanScope = editScope.trim();

    setBusy(true);
    const res = await updateAccount(editing.id, {
      name: editName,
      nationalId: cleanEditNid,
      phone: editPhone,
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
    if (!linksModalOpen) return;
    if (selectedUsers.length === 0) {
      onShowToast({ type: 'error', text: 'يرجى تحديد فرد أو مجموعة من الجدول أولًا.' });
      onCloseLinksModal();
      return;
    }
    ensureDirectTokensForUsers(selectedUsers).then((map) => {
      setResolvedTokens(map);
    });
  }, [linksModalOpen, selectedUsers, onCloseLinksModal, onShowToast]);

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
    const lines = selectedUsers
      .map((u) => {
        const token = u.directToken || resolvedTokens.get(u.id) || '';
        if (!token) return null;
        return `${u.name} (${ROLE_TO_LABEL[u.role]}): ${buildDirectLoginUrl(u.nationalId, token)}`;
      })
      .filter(Boolean);

    if (!lines.length) return;
    try {
      await navigator.clipboard?.writeText(lines.join('\n'));
      onCloseLinksModal();
      onShowToast({
        type: 'success',
        text: `تم نسخ روابط الدخول المباشر لجميع المحددين (${lines.length}).`,
      });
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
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
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">
              {role === 'parent' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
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
          <div className="flex flex-col gap-1">
            <span className="font-label text-label-md">الدور</span>
            <AppSelect
              value={role}
              onChange={(val) => setRole(val as UserRole)}
              options={ACCOUNT_ROLE_OPTIONS}
            />
          </div>
          {role === 'student' && (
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
                    <td className="px-4 py-3 font-mono tabular-nums text-light-on-surface-variant">
                      {a.phone || '—'}
                    </td>
                    <td className="px-4 py-3">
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
                    <td className="px-4 py-3 flex flex-wrap gap-3">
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
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Direct Login Links Modal */}
      {linksModalOpen && selectedUsers.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-2xl w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  روابط الدخول المباشر للمحددين
                </h2>
                <span className="text-body-sm text-light-on-surface-variant">
                  يمكنك نسخ رابط كل فرد وإرساله أو نسخ القائمة كاملة
                </span>
              </div>
              <button
                type="button"
                onClick={onCloseLinksModal}
                className="p-1 text-light-on-surface-variant"
                aria-label="إغلاق"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="flex flex-col gap-2.5 max-h-80 overflow-y-auto">
              {selectedUsers.map((u) => {
                const token = u.directToken || resolvedTokens.get(u.id);
                const url = token ? buildDirectLoginUrl(u.nationalId, token) : 'جاري توليد الرابط...';
                return (
                  <div
                    key={u.id}
                    className="p-3 rounded border border-light-outline-variant bg-light-surface-container-low flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <strong className="block text-body-md">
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
                      className="px-3 py-1.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-light-primary font-label text-label-md shrink-0"
                    >
                      نسخ
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2 border-t border-light-outline-variant pt-3">
              <button
                type="button"
                onClick={onCloseLinksModal}
                className="px-4 py-2 rounded-sm border border-light-outline-variant font-label text-label-md"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={handleCopyAllLinks}
                className="px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md"
              >
                نسخ جميع الروابط
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Account Modal */}
      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-6 flex flex-col gap-4 shadow-md">
            <div className="flex items-center justify-between border-b border-light-outline-variant pb-3">
              <h2 className="font-headline text-headline-sm text-light-on-surface">
                تعديل بيانات الحساب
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
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">
                  {editRole === 'parent' ? 'رقم الجوال (لتسجيل الدخول) *' : 'رقم الجوال'}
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
        description={`هل أنت متأكد من حذف حساب «${deleting?.name || ''}»؟`}
        isBusy={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
      <LiveSyncToast state={syncState} />
    </div>
  );
};
