import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createHalqaWithMembers,
  createMosque,
  createSpreadsheetAccountRow,
  createSpreadsheetShareLink,
  deleteAccount,
  deleteSpreadsheetShareLink,
  fetchComplexSpreadsheetLinks,
  FlexibleJsonImportReport,
  importFlexibleComplexJson,
  toggleSpreadsheetShareLink,
  updateSpreadsheetAccountRow,
  buildSpreadsheetShareUrl,
} from '../services/platformService';
import {
  ComplexRecord,
  HalqaRecord,
  MosqueRecord,
  MosqueType,
  ROLE_TO_LABEL,
  SpreadsheetShareLinkRecord,
  UserProfile,
  UserRole,
} from '../types';
import {
  canViewerCreateHalqa,
  canViewerCreateMosque,
  DATA_SHEET_DISPLAY_ROLE_ORDER,
  FLEXIBLE_JSON_GUIDE_NOTES,
  FLEXIBLE_JSON_TEMPLATE,
  getAccountMissingFields,
  getManageableRolesForViewer,
  getRoleGroupBadgeTone,
  getRoleHierarchyRank,
  getRoleShortLabel,
  isAccountDataIncomplete,
  isMosqueRequiredForAccountRole,
  isPlaceholderNationalId,
  SHAREABLE_SUPERVISORY_ROLES,
} from '../utils/spreadsheetHelpers';
import { getUserMosqueIds } from '../utils/mosqueHelpers';
import { AlertAcknowledgeModal } from './AlertFeedback';
import { ToastMessage } from './AdminLayout';

interface ComplexSpreadsheetWorkspaceProps {
  complex: ComplexRecord;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  members: UserProfile[];
  viewerRole: UserRole;
  allowedMosqueIds?: string[];
  allowJsonUpload?: boolean;
  allowShareLinks?: boolean;
  viewerId?: string | null;
  onRefresh: () => Promise<void> | void;
  onShowToast?: (toast: ToastMessage) => void;
}

const TRACK_OPTIONS = [
  'جزء عمّ',
  'جزءان',
  '3 أجزاء',
  '5 أجزاء',
  '10 أجزاء',
  '15 جزءاً',
  '20 جزءاً',
  '25 جزءاً',
  'القرآن كاملاً (30 جزءاً)',
];

const EXPIRY_PRESETS: Array<{ id: string; label: string; minutes: number | null }> = [
  { id: 'open', label: 'مفتوح (بدون انتهاء)', minutes: null },
  { id: '1h', label: 'ساعة واحدة', minutes: 60 },
  { id: '6h', label: '6 ساعات', minutes: 360 },
  { id: '24h', label: '24 ساعة', minutes: 1440 },
  { id: '3d', label: '3 أيام', minutes: 4320 },
  { id: '7d', label: '7 أيام', minutes: 10080 },
  { id: 'custom', label: 'تاريخ ووقت مخصص', minutes: -1 },
];

interface SyncCellInputProps {
  value: string;
  placeholder?: string;
  missing?: boolean;
  disabled?: boolean;
  dir?: 'rtl' | 'ltr';
  type?: 'text' | 'number';
  maxLength?: number;
  mono?: boolean;
  onCommit: (nextVal: string) => Promise<boolean>;
}

const SyncCellInput: React.FC<SyncCellInputProps> = ({
  value,
  placeholder,
  missing,
  disabled,
  dir = 'rtl',
  type = 'text',
  maxLength,
  mono,
  onCommit,
}) => {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(value);
    }
  }, [value, focused]);

  const handleCommit = async () => {
    setFocused(false);
    const trimmedDraft = draft.trim();
    const trimmedValue = value.trim();
    if (trimmedDraft === trimmedValue) {
      setDraft(value);
      return;
    }
    const ok = await onCommit(draft);
    if (!ok) {
      setDraft(value);
    }
  };

  return (
    <input
      type={type}
      dir={dir}
      maxLength={maxLength}
      disabled={disabled}
      value={draft}
      placeholder={placeholder}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => void handleCommit()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          setFocused(false);
          e.currentTarget.blur();
        }
      }}
      className={`w-full min-w-0 h-8 px-2 text-body-sm rounded-[3px] border transition-colors outline-none ${
        mono ? 'font-mono tabular-nums' : ''
      } ${
        disabled
          ? 'bg-transparent border-transparent text-light-on-surface-variant cursor-not-allowed'
          : missing
          ? 'bg-warning-container/25 border-amber-400/80 text-light-on-surface placeholder:text-amber-800/80 focus:border-light-primary focus:bg-light-surface-container-lowest'
          : 'bg-transparent border-transparent hover:border-light-outline-variant focus:border-light-primary focus:bg-light-surface-container-lowest text-light-on-surface'
      }`}
    />
  );
};

export const ComplexSpreadsheetWorkspace: React.FC<ComplexSpreadsheetWorkspaceProps> = ({
  complex,
  mosques,
  halaqat,
  members,
  viewerRole,
  allowedMosqueIds,
  allowJsonUpload = true,
  allowShareLinks = true,
  viewerId,
  onRefresh,
  onShowToast,
}) => {
  const [activeTab, setActiveTab] = useState<'sheet' | 'upload'>('sheet');
  const [completionFilter, setCompletionFilter] = useState<'all' | 'incomplete'>('all');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [mosqueFilter, setMosqueFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Row status + blocking error modal
  const [savingRowIds, setSavingRowIds] = useState<Record<string, boolean>>({});
  const [savedRowIds, setSavedRowIds] = useState<Record<string, boolean>>({});
  const [errorDialog, setErrorDialog] = useState<{ title: string; message: string } | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserProfile | null>(null);

  // Top Mosque / Halqa strip + quick add
  const [topStructureExpanded, setTopStructureExpanded] = useState(true);
  const [topAddMosqueOpen, setTopAddMosqueOpen] = useState(false);
  const [topMosqueName, setTopMosqueName] = useState('');
  const [topMosqueLocation, setTopMosqueLocation] = useState('');
  const [topMosqueType, setTopMosqueType] = useState<MosqueType>('تابع للمسجد الرئيسي');
  const [topAddHalqaOpen, setTopAddHalqaOpen] = useState(false);
  const [topHalqaMosqueId, setTopHalqaMosqueId] = useState('');
  const [topHalqaName, setTopHalqaName] = useState('');
  const [creatingStructure, setCreatingStructure] = useState(false);

  // Inline cell popovers for creating halqa or mosque right in-place for a specific row
  const [inlineHalqaTarget, setInlineHalqaTarget] = useState<{
    rowId: string;
    role: UserRole;
    mosqueId: string;
    name: string;
  } | null>(null);
  const [inlineMosqueTarget, setInlineMosqueTarget] = useState<{
    rowId: string;
    name: string;
    location: string;
  } | null>(null);

  // Inline quick add new person row bar
  const [addRowOpen, setAddRowOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('student');
  const [newNid, setNewNid] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newParentPhone, setNewParentPhone] = useState('');
  const [newAge, setNewAge] = useState('');
  const [newMosqueId, setNewMosqueId] = useState('');
  const [newHalqaId, setNewHalqaId] = useState('');
  const [newTrack, setNewTrack] = useState('5 أجزاء');
  const [addingRow, setAddingRow] = useState(false);

  // JSON upload/paste tab state
  const [jsonText, setJsonText] = useState('');
  const [copiedSchema, setCopiedSchema] = useState(false);
  const [importingJson, setImportingJson] = useState(false);
  const [importReport, setImportReport] = useState<FlexibleJsonImportReport | null>(null);

  // Ranked share links modal state
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareLinks, setShareLinks] = useState<SpreadsheetShareLinkRecord[]>([]);
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [shareRole, setShareRole] = useState<UserRole>('complex_manager');
  const [shareMosqueIds, setShareMosqueIds] = useState<string[]>([]);
  const [sharePreset, setSharePreset] = useState<string>('24h');
  const [shareCustomExpiresAt, setShareCustomExpiresAt] = useState('');
  const [shareLabel, setShareLabel] = useState('');
  const [creatingLink, setCreatingLink] = useState(false);
  const [copiedLinkToken, setCopiedLinkToken] = useState<string | null>(null);

  const canCreateMosque = canViewerCreateMosque(viewerRole);
  const canCreateHalqa = canViewerCreateHalqa(viewerRole);
  const manageableRoles = useMemo(() => getManageableRolesForViewer(viewerRole), [viewerRole]);

  const notifySuccess = (text: string) => {
    onShowToast?.({ type: 'success', text });
  };

  const notifyError = (title: string, message: string) => {
    setErrorDialog({ title, message });
  };

  const visibleMosques = useMemo(() => {
    if (!allowedMosqueIds || allowedMosqueIds.length === 0 || viewerRole === 'system_admin') {
      return mosques;
    }
    if (
      viewerRole === 'complex_manager' ||
      viewerRole === 'edu_supervisor' ||
      viewerRole === 'admin_supervisor' ||
      viewerRole === 'supervisor'
    ) {
      return mosques;
    }
    const set = new Set(allowedMosqueIds);
    return mosques.filter((m) => set.has(m.id));
  }, [mosques, allowedMosqueIds, viewerRole]);

  const visibleHalaqat = useMemo(() => {
    const mSet = new Set(visibleMosques.map((m) => m.id));
    return halaqat.filter((h) => mSet.has(h.mosqueId));
  }, [halaqat, visibleMosques]);

  useEffect(() => {
    if (!topHalqaMosqueId && visibleMosques.length > 0) {
      setTopHalqaMosqueId(visibleMosques[0].id);
    }
    if (!newMosqueId && visibleMosques.length > 0) {
      setNewMosqueId(visibleMosques[0].id);
    }
  }, [visibleMosques, topHalqaMosqueId, newMosqueId]);

  const mosqueMap = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const memberById = useMemo(() => new Map(members.map((u) => [u.id, u])), [members]);
  const halqaByTeacherId = useMemo(() => {
    const map = new Map<string, HalqaRecord[]>();
    for (const h of halaqat) {
      if (!h.teacherId) continue;
      const list = map.get(h.teacherId) || [];
      list.push(h);
      map.set(h.teacherId, list);
    }
    return map;
  }, [halaqat]);

  // Scope visible members to viewer's rank + allowed mosques, then sort strictly top-to-bottom by hierarchy
  const scopedSortedMembers = useMemo(() => {
    const viewerRank = getRoleHierarchyRank(viewerRole);
    const allowedRoleSet = new Set(manageableRoles);
    const isMosqueScoped =
      viewerRole === 'edu_coordinator' ||
      viewerRole === 'coordinator' ||
      viewerRole === 'admin_staff';
    const mSet = new Set(visibleMosques.map((m) => m.id));

    const filtered = members.filter((u) => {
      if (getRoleHierarchyRank(u.role) <= viewerRank) return false;
      if (viewerRole !== 'system_admin' && !allowedRoleSet.has(u.role)) return false;
      if (isMosqueScoped) {
        const uMids = getUserMosqueIds(u);
        return uMids.some((id) => mSet.has(id));
      }
      return true;
    });

    const roleOrder = new Map<UserRole, number>();
    DATA_SHEET_DISPLAY_ROLE_ORDER.forEach((r, idx) => roleOrder.set(r, idx));

    return [...filtered].sort((a, b) => {
      const ra = roleOrder.get(a.role) ?? 99;
      const rb = roleOrder.get(b.role) ?? 99;
      if (ra !== rb) return ra - rb;
      const ma = mosqueMap.get(a.mosqueId || '')?.name || '';
      const mb = mosqueMap.get(b.mosqueId || '')?.name || '';
      const mc = ma.localeCompare(mb, 'ar');
      if (mc !== 0) return mc;
      return (a.name || '').localeCompare(b.name || '', 'ar');
    });
  }, [members, viewerRole, manageableRoles, visibleMosques, mosqueMap]);

  const incompleteCount = useMemo(
    () => scopedSortedMembers.filter((u) => isAccountDataIncomplete(u)).length,
    [scopedSortedMembers]
  );

  const displayedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedSortedMembers.filter((u) => {
      if (completionFilter === 'incomplete' && !isAccountDataIncomplete(u)) return false;
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (mosqueFilter !== 'all') {
        const uMids = getUserMosqueIds(u);
        if (!uMids.includes(mosqueFilter)) return false;
      }
      if (q) {
        const mName = mosqueMap.get(u.mosqueId || '')?.name || '';
        const hName = u.halqaName || '';
        const nid = isPlaceholderNationalId(u.nationalId, u.role) ? '' : u.nationalId;
        const hay = `${u.name} ${nid} ${u.phone || ''} ${u.parentPhone || ''} ${mName} ${hName} ${getRoleShortLabel(u.role)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedSortedMembers, completionFilter, roleFilter, mosqueFilter, searchQuery, mosqueMap]);

  // Group displayed rows sequentially by role so teachers appear together, supervisors together, students together
  const groupedSections = useMemo(() => {
    const groups: Array<{ role: UserRole; label: string; rows: UserProfile[] }> = [];
    for (const row of displayedRows) {
      const last = groups[groups.length - 1];
      if (!last || last.role !== row.role) {
        groups.push({
          role: row.role,
          label: getRoleShortLabel(row.role),
          rows: [row],
        });
      } else {
        last.rows.push(row);
      }
    }
    return groups;
  }, [displayedRows]);

  const markRowSaved = (rowId: string) => {
    setSavedRowIds((prev) => ({ ...prev, [rowId]: true }));
    window.setTimeout(() => {
      setSavedRowIds((prev) => {
        if (!prev[rowId]) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }, 1800);
  };

  const commitRowPatch = async (
    rowId: string,
    patch: Parameters<typeof updateSpreadsheetAccountRow>[0]['patch']
  ): Promise<boolean> => {
    setSavingRowIds((prev) => ({ ...prev, [rowId]: true }));
    const res = await updateSpreadsheetAccountRow({
      id: rowId,
      complexId: complex.id,
      patch,
    });
    setSavingRowIds((prev) => {
      const next = { ...prev };
      delete next[rowId];
      return next;
    });

    if (res.error) {
      notifyError('تعذر حفظ التعديل', res.error);
      return false;
    }

    markRowSaved(rowId);
    await onRefresh();
    return true;
  };

  const handleTopAddMosque = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topMosqueName.trim()) {
      notifyError('بيانات مطلوبة', 'يرجى كتابة اسم المسجد أولاً.');
      return;
    }
    setCreatingStructure(true);
    const res = await createMosque({
      complexId: complex.id,
      name: topMosqueName.trim(),
      location: topMosqueLocation.trim() || 'غير محدد',
      mosqueType: topMosqueType,
      branchName: '—',
    });
    setCreatingStructure(false);
    if (res.error || !res.data) {
      notifyError('تعذر إضافة المسجد', res.error || 'حدث خطأ غير متوقع.');
      return;
    }
    setTopMosqueName('');
    setTopMosqueLocation('');
    setTopAddMosqueOpen(false);
    setTopHalqaMosqueId(res.data.id);
    notifySuccess(`تمت إضافة مسجد «${res.data.name}» بنجاح.`);
    await onRefresh();
  };

  const handleTopAddHalqa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topHalqaMosqueId || !topHalqaName.trim()) {
      notifyError('بيانات مطلوبة', 'يرجى اختيار المسجد وكتابة اسم الحلقة.');
      return;
    }
    setCreatingStructure(true);
    const res = await createHalqaWithMembers({
      complexId: complex.id,
      mosqueId: topHalqaMosqueId,
      name: topHalqaName.trim(),
    });
    setCreatingStructure(false);
    if (res.error || !res.data) {
      notifyError('تعذر إضافة الحلقة', res.error || 'حدث خطأ غير متوقع.');
      return;
    }
    setTopHalqaName('');
    setTopAddHalqaOpen(false);
    notifySuccess(`تمت إضافة حلقة «${res.data.name}» بنجاح.`);
    await onRefresh();
  };

  const handleInlineCreateHalqaAndAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineHalqaTarget) return;
    if (!inlineHalqaTarget.mosqueId || !inlineHalqaTarget.name.trim()) {
      notifyError('بيانات مطلوبة', 'يرجى تحديد المسجد وكتابة اسم الحلقة الجديدة.');
      return;
    }
    setCreatingStructure(true);
    const res = await createHalqaWithMembers({
      complexId: complex.id,
      mosqueId: inlineHalqaTarget.mosqueId,
      name: inlineHalqaTarget.name.trim(),
    });
    setCreatingStructure(false);
    if (res.error || !res.data) {
      notifyError('تعذر إنشاء الحلقة', res.error || 'حدث خطأ غير متوقع.');
      return;
    }
    const createdHalqa = res.data;
    const targetRowId = inlineHalqaTarget.rowId;
    setInlineHalqaTarget(null);
    await commitRowPatch(targetRowId, {
      mosqueId: createdHalqa.mosqueId,
      halqaId: createdHalqa.id,
    });
    notifySuccess(`تمت إضافة الحلقة «${createdHalqa.name}» وربطها بالصف مباشرة.`);
  };

  const handleInlineCreateMosqueAndAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineMosqueTarget) return;
    if (!inlineMosqueTarget.name.trim()) {
      notifyError('بيانات مطلوبة', 'يرجى كتابة اسم المسجد.');
      return;
    }
    setCreatingStructure(true);
    const res = await createMosque({
      complexId: complex.id,
      name: inlineMosqueTarget.name.trim(),
      location: inlineMosqueTarget.location.trim() || 'غير محدد',
      mosqueType: 'تابع للمسجد الرئيسي',
      branchName: '—',
    });
    setCreatingStructure(false);
    if (res.error || !res.data) {
      notifyError('تعذر إنشاء المسجد', res.error || 'حدث خطأ غير متوقع.');
      return;
    }
    const createdMosque = res.data;
    const targetRowId = inlineMosqueTarget.rowId;
    setInlineMosqueTarget(null);
    await commitRowPatch(targetRowId, {
      mosqueId: createdMosque.id,
      halqaId: null,
    });
    notifySuccess(`تمت إضافة مسجد «${createdMosque.name}» وتعيينه للعضو.`);
  };

  const handleCreateNewRow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      notifyError('بيانات مطلوبة', 'يرجى كتابة الاسم الكامل.');
      return;
    }
    setAddingRow(true);
    const parsedAge = newAge.trim() ? Number(newAge.trim()) : null;
    const res = await createSpreadsheetAccountRow({
      complexId: complex.id,
      complexName: complex.name,
      role: newRole,
      name: newName.trim(),
      nationalId: newNid.trim() || undefined,
      phone: newPhone.trim() || undefined,
      parentPhone: newRole === 'student' ? newParentPhone.trim() || undefined : undefined,
      age: newRole === 'student' ? parsedAge : null,
      mosqueId: isMosqueRequiredForAccountRole(newRole) ? newMosqueId || null : null,
      halqaId: newRole === 'teacher' || newRole === 'student' ? newHalqaId || null : null,
      track: newRole === 'student' ? newTrack : null,
    });
    setAddingRow(false);
    if (res.error || !res.data) {
      notifyError('تعذر إضافة الصف', res.error || 'حدث خطأ غير متوقع.');
      return;
    }
    setNewName('');
    setNewNid('');
    setNewPhone('');
    setNewParentPhone('');
    setNewAge('');
    setNewHalqaId('');
    setAddRowOpen(false);
    notifySuccess(`تمت إضافة «${res.data.name}» وحفظه مباشرة في قاعدة البيانات.`);
    await onRefresh();
  };

  const handleCopyJsonSchema = async () => {
    try {
      await navigator.clipboard.writeText(FLEXIBLE_JSON_TEMPLATE);
      setCopiedSchema(true);
      notifySuccess('تم نسخ صيغة JSON الجاهزة.');
      window.setTimeout(() => setCopiedSchema(false), 2000);
    } catch {
      notifyError('تعذر النسخ', 'تعذر النسخ التلقائي للحافظة، يمكنك التحديد والنسخ يدوياً.');
    }
  };

  const handleJsonFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const content = await file.text();
      setJsonText(content);
    } catch {
      notifyError('تعذر قراءة الملف', 'لم نتمكن من قراءة محتوى ملف JSON.');
    }
  };

  const handleImportPastedJson = async () => {
    const rawStr = jsonText.trim();
    if (!rawStr) {
      notifyError('حقل فارغ', 'يرجى لصق نص JSON أو اختيار ملف أولاً.');
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawStr);
    } catch {
      notifyError('صيغة JSON غير صالحة', 'يرجى التحقق من الأقواس والفواصل وعلامات التنصيص في النص.');
      return;
    }

    setImportingJson(true);
    const res = await importFlexibleComplexJson({
      complexId: complex.id,
      complexName: complex.name,
      rawPayload: parsed,
    });
    setImportingJson(false);

    if (res.error || !res.data) {
      notifyError('تعذر الاستيراد', res.error || 'حدث خطأ أثناء رفع البيانات.');
      return;
    }

    setImportReport(res.data);
    await onRefresh();
    notifySuccess(`تم استيراد ${res.data.totalImported} سجل في الجدول بنجاح.`);
  };

  const loadShareLinks = useCallback(async () => {
    setLoadingLinks(true);
    const res = await fetchComplexSpreadsheetLinks(complex.id);
    setLoadingLinks(false);
    if (res.data) setShareLinks(res.data);
  }, [complex.id]);

  const handleOpenShareModal = () => {
    setShareModalOpen(true);
    void loadShareLinks();
  };

  const handleCreateShareLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const presetObj = EXPIRY_PRESETS.find((p) => p.id === sharePreset);
    setCreatingLink(true);
    const res = await createSpreadsheetShareLink({
      complexId: complex.id,
      complexName: complex.name,
      targetRole: shareRole,
      mosqueIds: shareMosqueIds,
      label: shareLabel,
      expiresInMinutes:
        presetObj && presetObj.minutes !== -1 ? presetObj.minutes : undefined,
      customExpiresAt: sharePreset === 'custom' ? shareCustomExpiresAt : undefined,
      createdById: viewerId ?? null,
    });
    setCreatingLink(false);

    if (res.error || !res.data) {
      notifyError('تعذر إنشاء الرابط', res.error || 'حدث خطأ غير متوقع.');
      return;
    }

    setShareLabel('');
    await loadShareLinks();
    try {
      await navigator.clipboard.writeText(res.data.url);
      setCopiedLinkToken(res.data.record.token);
      window.setTimeout(() => setCopiedLinkToken(null), 2500);
    } catch {
      // ignore clipboard errors
    }
    notifySuccess('تم إنشاء رابط المشاركة ونسخه.');
  };

  const handleToggleShareLink = async (link: SpreadsheetShareLinkRecord) => {
    const res = await toggleSpreadsheetShareLink(complex.id, link.token, !link.isActive);
    if (res.error) {
      notifyError('تعذر تحديث الرابط', res.error);
      return;
    }
    await loadShareLinks();
    notifySuccess(!link.isActive ? 'تم إعادة فتح الرابط.' : 'تم إغلاق الرابط بنجاح.');
  };

  const handleDeleteShareLink = async (link: SpreadsheetShareLinkRecord) => {
    await deleteSpreadsheetShareLink(complex.id, link.token);
    await loadShareLinks();
    notifySuccess('تم حذف رابط المشاركة.');
  };

  const copyShareUrl = async (token: string) => {
    const url = buildSpreadsheetShareUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkToken(token);
      notifySuccess('تم نسخ رابط مشاركة الجدول.');
      window.setTimeout(() => setCopiedLinkToken(null), 2000);
    } catch {
      notifyError('تعذر النسخ', url);
    }
  };

  const handleConfirmDeleteRow = async () => {
    if (!confirmDeleteUser) return;
    const target = confirmDeleteUser;
    setConfirmDeleteUser(null);
    const res = await deleteAccount(target.id);
    if (res.error) {
      notifyError('تعذر حذف السجل', res.error);
      return;
    }
    notifySuccess(`تم حذف «${target.name}» من المجمع.`);
    await onRefresh();
  };

  const selectedShareMeta = SHAREABLE_SUPERVISORY_ROLES.find((r) => r.role === shareRole);
  const newRowMosqueHalaqat = visibleHalaqat.filter((h) => !newMosqueId || h.mosqueId === newMosqueId);

  return (
    <div className="flex flex-col gap-4">
      {/* Top Workspace Header: Mode Tabs + Share Action */}
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('sheet')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-sm font-label text-label-lg transition-colors ${
              activeTab === 'sheet'
                ? 'bg-light-primary text-light-on-primary shadow-sm'
                : 'bg-light-surface-container text-light-on-surface hover:bg-light-surface-container-high'
            }`}
          >
            <span className="material-symbols-outlined text-[19px]">table_view</span>
            <span>جدول البيانات المباشر</span>
            <span className="px-2 py-0.5 rounded-sm bg-black/15 font-mono text-label-sm tabular-nums">
              {scopedSortedMembers.length}
            </span>
          </button>

          {allowJsonUpload && (
            <button
              type="button"
              onClick={() => setActiveTab('upload')}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-sm font-label text-label-lg transition-colors ${
                activeTab === 'upload'
                  ? 'bg-light-primary text-light-on-primary shadow-sm'
                  : 'bg-light-surface-container text-light-on-surface hover:bg-light-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-[19px]">upload_file</span>
              <span>رفع ولصق JSON</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden md:inline-flex items-center gap-1.5 text-label-sm text-light-on-surface-variant px-2.5 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>الحفظ تلقائي ومباشر في قاعدة البيانات</span>
          </span>

          {allowShareLinks && viewerRole === 'system_admin' && (
            <button
              type="button"
              onClick={handleOpenShareModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 transition-opacity"
            >
              <span className="material-symbols-outlined text-[18px]">share</span>
              <span>مشاركة الجدول بالصلاحيات</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === 'sheet' ? (
        <>
          {/* Top Existing Mosques & Halaqat Quick-Bar */}
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden">
            <div className="px-4 py-2.5 bg-light-surface-container-low/70 border-b border-light-outline-variant/70 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTopStructureExpanded((p) => !p)}
                className="inline-flex items-center gap-2 text-light-on-surface font-headline text-title-sm"
              >
                <span className="material-symbols-outlined text-[19px] text-light-primary">
                  mosque
                </span>
                <span>
                  المساجد ({visibleMosques.length}) والحلقات المتوفرة ({visibleHalaqat.length})
                </span>
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant">
                  {topStructureExpanded ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {canCreateMosque && (
                  <button
                    type="button"
                    onClick={() => {
                      setTopAddMosqueOpen((p) => !p);
                      setTopAddHalqaOpen(false);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-surface-container border border-light-outline-variant text-light-on-surface hover:border-light-primary font-label text-label-sm"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    <span>إضافة مسجد</span>
                  </button>
                )}

                {canCreateHalqa && (
                  <button
                    type="button"
                    onClick={() => {
                      setTopAddHalqaOpen((p) => !p);
                      setTopAddMosqueOpen(false);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm"
                  >
                    <span className="material-symbols-outlined text-[16px]">add</span>
                    <span>إضافة حلقة</span>
                  </button>
                )}
              </div>
            </div>

            {topAddMosqueOpen && canCreateMosque && (
              <form
                onSubmit={handleTopAddMosque}
                className="p-3 bg-light-surface-container-low/50 border-b border-light-outline-variant flex flex-wrap items-end gap-2.5"
              >
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    اسم المسجد الجديد *
                  </label>
                  <input
                    type="text"
                    required
                    value={topMosqueName}
                    onChange={(e) => setTopMosqueName(e.target.value)}
                    placeholder="مثال: جامع التقوى"
                    className="w-full h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  />
                </div>
                <div className="flex-1 min-w-[160px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    الموقع / الحي
                  </label>
                  <input
                    type="text"
                    value={topMosqueLocation}
                    onChange={(e) => setTopMosqueLocation(e.target.value)}
                    placeholder="اختياري (مثال: حي النزهة)"
                    className="w-full h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  />
                </div>
                <div className="min-w-[165px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    التصنيف
                  </label>
                  <select
                    value={topMosqueType}
                    onChange={(e) => setTopMosqueType(e.target.value as MosqueType)}
                    className="w-full h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  >
                    <option value="مسجد رئيسي">مسجد رئيسي</option>
                    <option value="تابع للمسجد الرئيسي">تابع للمسجد الرئيسي</option>
                  </select>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="submit"
                    disabled={creatingStructure}
                    className="h-9 px-4 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                  >
                    {creatingStructure ? 'جارٍ الحفظ...' : 'حفظ المسجد'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopAddMosqueOpen(false)}
                    className="h-9 px-3 rounded-sm border border-light-outline-variant text-light-on-surface-variant text-label-sm"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            )}

            {topAddHalqaOpen && canCreateHalqa && (
              <form
                onSubmit={handleTopAddHalqa}
                className="p-3 bg-light-surface-container-low/50 border-b border-light-outline-variant flex flex-wrap items-end gap-2.5"
              >
                <div className="flex-1 min-w-[190px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    اختر المسجد *
                  </label>
                  <select
                    required
                    value={topHalqaMosqueId}
                    onChange={(e) => setTopHalqaMosqueId(e.target.value)}
                    className="w-full h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  >
                    <option value="">-- اختر المسجد --</option>
                    {visibleMosques.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    اسم الحلقة الجديدة *
                  </label>
                  <input
                    type="text"
                    required
                    value={topHalqaName}
                    onChange={(e) => setTopHalqaName(e.target.value)}
                    placeholder="مثال: حلقة عمر بن الخطاب"
                    className="w-full h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="submit"
                    disabled={creatingStructure}
                    className="h-9 px-4 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                  >
                    {creatingStructure ? 'جارٍ الحفظ...' : 'حفظ الحلقة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTopAddHalqaOpen(false)}
                    className="h-9 px-3 rounded-sm border border-light-outline-variant text-light-on-surface-variant text-label-sm"
                  >
                    إلغاء
                  </button>
                </div>
              </form>
            )}

            {topStructureExpanded && (
              <div className="px-4 py-2.5 grid grid-cols-1 lg:grid-cols-2 gap-3 text-body-sm">
                <div>
                  <div className="text-label-sm text-light-on-surface-variant mb-1.5">
                    المساجد المسجلة:
                  </div>
                  {visibleMosques.length === 0 ? (
                    <span className="text-label-sm text-amber-700">
                      لا توجد مساجد مضافة بعد.
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {visibleMosques.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setMosqueFilter((prev) => (prev === m.id ? 'all' : m.id))
                          }
                          className={`px-2.5 py-1 rounded-sm border text-label-sm transition-colors ${
                            mosqueFilter === m.id
                              ? 'bg-light-primary text-light-on-primary border-light-primary'
                              : 'bg-light-surface-container-low border-light-outline-variant/80 text-light-on-surface hover:border-light-primary'
                          }`}
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-label-sm text-light-on-surface-variant mb-1.5">
                    الحلقات الموجودة (المظللة بالرمادي مسندة لمعلم):
                  </div>
                  {visibleHalaqat.length === 0 ? (
                    <span className="text-label-sm text-amber-700">
                      لا توجد حلقات مضافة بعد — يمكنك إضافتها من الأعلى أو مباشرة من الجدول.
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                      {visibleHalaqat.map((h) => {
                        const mName = mosqueMap.get(h.mosqueId)?.name || '';
                        const teacherName = h.teacherId
                          ? memberById.get(h.teacherId)?.name
                          : undefined;
                        return (
                          <span
                            key={h.id}
                            className={`px-2 py-1 rounded-sm border text-label-sm ${
                              teacherName
                                ? 'bg-light-surface-container border-light-outline-variant/70 text-light-on-surface-variant'
                                : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
                            }`}
                          >
                            {h.name}
                            {mName ? ` · ${mName}` : ''}
                            {teacherName ? ` (المعلم: ${teacherName})` : ''}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Filter & Controls Toolbar */}
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-3 flex flex-wrap items-center justify-between gap-3">
            {/* Completion Filter Toggle (All vs Incomplete Only) */}
            <div className="inline-flex rounded-sm border border-light-outline-variant bg-light-surface-container-low p-0.5">
              <button
                type="button"
                onClick={() => setCompletionFilter('all')}
                className={`px-3 py-1.5 rounded-[3px] font-label text-label-md transition-colors ${
                  completionFilter === 'all'
                    ? 'bg-light-primary text-light-on-primary shadow-sm'
                    : 'text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                عرض الكل ({scopedSortedMembers.length})
              </button>
              <button
                type="button"
                onClick={() => setCompletionFilter('incomplete')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] font-label text-label-md transition-colors ${
                  completionFilter === 'incomplete'
                    ? 'bg-amber-600 text-white shadow-sm'
                    : 'text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                <span>بيانات الناقصين فقط</span>
                <span className="font-mono tabular-nums px-1.5 py-0.2 rounded-sm bg-black/15 text-[11px]">
                  {incompleteCount}
                </span>
              </button>
            </div>

            {/* Search, Role Filter, Mosque Filter & Add Row */}
            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
              <div className="relative min-w-[200px] flex-1 max-w-[280px]">
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الهوية أو الجوال..."
                  className="w-full h-9 pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm outline-none focus:border-light-primary"
                />
              </div>

              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
              >
                <option value="all">كل الرتب</option>
                {manageableRoles.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_TO_LABEL[r] || r}
                  </option>
                ))}
              </select>

              {visibleMosques.length > 1 && (
                <select
                  value={mosqueFilter}
                  onChange={(e) => setMosqueFilter(e.target.value)}
                  className="h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm max-w-[190px]"
                >
                  <option value="all">كل المساجد</option>
                  {visibleMosques.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={() => setAddRowOpen((p) => !p)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container"
              >
                <span className="material-symbols-outlined text-[18px]">person_add</span>
                <span>إضافة صف جديد</span>
              </button>
            </div>
          </section>

          {/* Inline Add New Row Drawer */}
          {addRowOpen && (
            <form
              onSubmit={handleCreateNewRow}
              className="bg-light-surface-container-lowest border border-light-primary/40 rounded-md p-4 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between">
                <strong className="font-headline text-title-sm text-light-on-surface">
                  إضافة سجل جديد مباشرة إلى الجدول (يمكن ترك البيانات الناقصة وإكمالها لاحقاً)
                </strong>
                <button
                  type="button"
                  onClick={() => setAddRowOpen(false)}
                  className="text-light-on-surface-variant hover:text-light-on-surface"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="الاسم الكامل *"
                  className="h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                />
                <select
                  value={newRole}
                  onChange={(e) => {
                    const nextR = e.target.value as UserRole;
                    setNewRole(nextR);
                    setNewHalqaId('');
                  }}
                  className="h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                >
                  {manageableRoles.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_TO_LABEL[r] || r}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  dir="ltr"
                  maxLength={10}
                  value={newNid}
                  onChange={(e) => setNewNid(e.target.value.replace(/\D/g, ''))}
                  placeholder="رقم الهوية (اختياري الآن)"
                  className="h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="الجوال (اختياري الآن)"
                  className="h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                />
                {isMosqueRequiredForAccountRole(newRole) && (
                  <select
                    value={newMosqueId}
                    onChange={(e) => {
                      setNewMosqueId(e.target.value);
                      setNewHalqaId('');
                    }}
                    className="h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  >
                    <option value="">-- اختر المسجد --</option>
                    {visibleMosques.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
                {(newRole === 'teacher' || newRole === 'student') && (
                  <select
                    value={newHalqaId}
                    onChange={(e) => setNewHalqaId(e.target.value)}
                    className="h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                  >
                    <option value="">-- بدون حلقة حالياً --</option>
                    {newRowMosqueHalaqat.map((h) => {
                      const occTeacher = h.teacherId ? memberById.get(h.teacherId) : undefined;
                      const blockedForTeacher = newRole === 'teacher' && Boolean(h.teacherId);
                      return (
                        <option
                          key={h.id}
                          value={h.id}
                          disabled={blockedForTeacher}
                          className={blockedForTeacher ? 'text-neutral-400 bg-neutral-100' : ''}
                        >
                          {h.name}
                          {blockedForTeacher
                            ? ` (مشغولة — المعلم: ${occTeacher?.name || 'آخر'})`
                            : occTeacher
                            ? ` (المعلم: ${occTeacher.name})`
                            : ''}
                        </option>
                      );
                    })}
                  </select>
                )}
                {newRole === 'student' && (
                  <>
                    <input
                      type="number"
                      min={4}
                      max={80}
                      value={newAge}
                      onChange={(e) => setNewAge(e.target.value)}
                      placeholder="العمر"
                      className="h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      value={newParentPhone}
                      onChange={(e) => setNewParentPhone(e.target.value)}
                      placeholder="جوال ولي الأمر"
                      className="h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                    />
                    <select
                      value={newTrack}
                      onChange={(e) => setNewTrack(e.target.value)}
                      className="h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                    >
                      {TRACK_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={addingRow}
                  className="h-9 px-4 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                >
                  {addingRow ? 'جارٍ الحفظ...' : 'إضافة وحفظ في الجدول'}
                </button>
              </div>
            </form>
          )}

          {/* Eye-friendly Excel-like Live Spreadsheet */}
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden shadow-xs">
            {displayedRows.length === 0 ? (
              <div className="p-10 text-center flex flex-col items-center gap-2">
                <span className="material-symbols-outlined text-[36px] text-light-on-surface-variant/60">
                  {completionFilter === 'incomplete' ? 'task_alt' : 'table_rows'}
                </span>
                <strong className="font-headline text-title-md text-light-on-surface">
                  {completionFilter === 'incomplete'
                    ? 'جميع البيانات مكتملة في هذا النطاق'
                    : 'لا توجد سجلات مطابقة لخيارات التصفية الحالية'}
                </strong>
                <p className="text-body-sm text-light-on-surface-variant">
                  {completionFilter === 'incomplete'
                    ? 'يمكنك التبديل إلى «عرض الكل» أو إضافة صف جديد أو استيراد بيانات JSON.'
                    : 'جرّب مسح نص البحث أو تغيير الفلاتر بالأعلى.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[68vh]">
                <table className="w-full border-collapse text-right min-w-[1160px]">
                  <thead className="sticky top-0 z-20 bg-light-surface-container text-light-on-surface border-b border-light-outline-variant">
                    <tr className="text-label-sm font-label h-10">
                      <th className="w-16 px-2.5 text-center border-l border-light-outline-variant/60">
                        #
                      </th>
                      <th className="min-w-[180px] px-2.5 border-l border-light-outline-variant/60">
                        الاسم الكامل
                      </th>
                      <th className="w-36 px-2.5 border-l border-light-outline-variant/60">
                        الرتبة
                      </th>
                      <th className="w-36 px-2.5 border-l border-light-outline-variant/60">
                        رقم الهوية
                      </th>
                      <th className="w-36 px-2.5 border-l border-light-outline-variant/60">
                        رقم الجوال
                      </th>
                      <th className="min-w-[190px] px-2.5 border-l border-light-outline-variant/60">
                        المسجد
                      </th>
                      <th className="min-w-[215px] px-2.5 border-l border-light-outline-variant/60">
                        الحلقة
                      </th>
                      <th className="w-20 px-2.5 border-l border-light-outline-variant/60">
                        العمر
                      </th>
                      <th className="w-36 px-2.5 border-l border-light-outline-variant/60">
                        جوال ولي الأمر
                      </th>
                      <th className="w-36 px-2.5">المسار / الخطة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      let globalRowIdx = 0;
                      return groupedSections.map((group) => (
                        <React.Fragment key={`${group.role}-${group.rows[0]?.id}`}>
                          <tr className="bg-light-surface-container-low/95 border-y border-light-outline-variant/80">
                            <td colSpan={10} className="px-3 py-1.5">
                              <div className="flex items-center gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded-sm text-label-sm font-label ${getRoleGroupBadgeTone(
                                    group.role
                                  )}`}
                                >
                                  {group.label}
                                </span>
                                <span className="text-label-sm font-mono tabular-nums text-light-on-surface-variant">
                                  ({group.rows.length})
                                </span>
                              </div>
                            </td>
                          </tr>

                          {group.rows.map((row) => {
                            globalRowIdx += 1;
                            const missingFields = getAccountMissingFields(row);
                            const isIncomplete = missingFields.length > 0;
                            const isSaving = Boolean(savingRowIds[row.id]);
                            const isSaved = Boolean(savedRowIds[row.id]);

                            const isComplexWide =
                              row.role === 'complex_manager' ||
                              row.role === 'edu_supervisor' ||
                              row.role === 'admin_supervisor' ||
                              row.role === 'supervisor';
                            const isTeacher = row.role === 'teacher';
                            const isStudent = row.role === 'student';

                            const teacherAssignedHalaqat = isTeacher
                              ? halqaByTeacherId.get(row.id) || []
                              : [];
                            const effectiveHalqaId =
                              row.halqaId || teacherAssignedHalaqat[0]?.id || '';

                            const rowMosqueId =
                              row.mosqueId ||
                              (effectiveHalqaId
                                ? halaqat.find((h) => h.id === effectiveHalqaId)?.mosqueId || ''
                                : '') ||
                              '';

                            const mosqueHalaqat = visibleHalaqat.filter(
                              (h) => !rowMosqueId || h.mosqueId === rowMosqueId
                            );

                            const nidDisplay = isPlaceholderNationalId(row.nationalId, row.role)
                              ? ''
                              : row.nationalId;

                            const missingNid =
                              row.role !== 'parent' &&
                              isPlaceholderNationalId(row.nationalId, row.role);
                            const missingPhone =
                              (row.role === 'complex_manager' ||
                                row.role === 'edu_supervisor' ||
                                row.role === 'admin_supervisor' ||
                                row.role === 'supervisor' ||
                                row.role === 'edu_coordinator' ||
                                row.role === 'coordinator' ||
                                row.role === 'admin_staff' ||
                                row.role === 'teacher' ||
                                row.role === 'parent') &&
                              (!row.phone || row.phone.replace(/\D/g, '').length < 9);

                            const missingMosque =
                              isMosqueRequiredForAccountRole(row.role) && !rowMosqueId;
                            const missingHalqa = (isTeacher || isStudent) && !effectiveHalqaId;
                            const missingAge =
                              isStudent && (!row.age || row.age < 4 || row.age > 80);
                            const missingParentPhone =
                              isStudent &&
                              (!row.parentPhone || row.parentPhone.replace(/\D/g, '').length < 9);

                            return (
                              <tr
                                key={row.id}
                                className={`border-b border-light-outline-variant/50 transition-colors group ${
                                  globalRowIdx % 2 === 0
                                    ? 'bg-light-surface-container-lowest'
                                    : 'bg-light-surface-container-low/30'
                                } hover:bg-info-container/15`}
                              >
                                {/* Row Number + Live Save Status + Delete */}
                                <td className="px-2 py-1 border-l border-light-outline-variant/50 text-center">
                                  <div className="flex items-center justify-center gap-1">
                                    <span className="font-mono text-label-sm tabular-nums text-light-on-surface-variant">
                                      {globalRowIdx}
                                    </span>
                                    {isSaving ? (
                                      <span
                                        className="w-3 h-3 border-2 border-light-primary border-t-transparent rounded-full animate-spin"
                                        title="جارٍ الحفظ..."
                                      />
                                    ) : isSaved ? (
                                      <span
                                        className="material-symbols-outlined text-[15px] text-emerald-600"
                                        title="تم الحفظ في قاعدة البيانات"
                                      >
                                        check_circle
                                      </span>
                                    ) : isIncomplete ? (
                                      <span
                                        className="w-2 h-2 rounded-full bg-amber-500"
                                        title={`ناقص: ${missingFields.join('، ')}`}
                                      />
                                    ) : null}
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteUser(row)}
                                      title="حذف هذا السجل"
                                      className="opacity-0 group-hover:opacity-100 focus:opacity-100 text-light-on-surface-variant hover:text-light-error transition-opacity"
                                    >
                                      <span className="material-symbols-outlined text-[15px]">
                                        delete
                                      </span>
                                    </button>
                                  </div>
                                </td>

                                {/* Full Name */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  <SyncCellInput
                                    value={row.name}
                                    missing={!row.name?.trim()}
                                    placeholder="الاسم الكامل..."
                                    onCommit={(nextVal) =>
                                      commitRowPatch(row.id, { name: nextVal })
                                    }
                                  />
                                </td>

                                {/* Role */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  <select
                                    value={row.role}
                                    onChange={(e) =>
                                      void commitRowPatch(row.id, {
                                        role: e.target.value as UserRole,
                                      })
                                    }
                                    className="w-full h-8 px-1.5 rounded-[3px] border border-transparent hover:border-light-outline-variant focus:border-light-primary bg-transparent focus:bg-light-surface-container-lowest text-body-sm outline-none"
                                  >
                                    {!manageableRoles.includes(row.role) && (
                                      <option value={row.role}>
                                        {getRoleShortLabel(row.role)}
                                      </option>
                                    )}
                                    {manageableRoles.map((r) => (
                                      <option key={r} value={r}>
                                        {ROLE_TO_LABEL[r] || r}
                                      </option>
                                    ))}
                                  </select>
                                </td>

                                {/* National ID */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  <SyncCellInput
                                    value={nidDisplay}
                                    dir="ltr"
                                    mono
                                    maxLength={10}
                                    missing={missingNid}
                                    placeholder={missingNid ? 'ناقص (10 أرقام)' : 'اختياري'}
                                    onCommit={(nextVal) =>
                                      commitRowPatch(row.id, { nationalId: nextVal })
                                    }
                                  />
                                </td>

                                {/* Phone */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  <SyncCellInput
                                    value={row.phone || ''}
                                    dir="ltr"
                                    mono
                                    missing={missingPhone}
                                    placeholder={missingPhone ? 'ناقص 05...' : '05...'}
                                    onCommit={(nextVal) =>
                                      commitRowPatch(row.id, { phone: nextVal })
                                    }
                                  />
                                </td>

                                {/* Mosque Cell + Inline Add Mosque */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  {isComplexWide ? (
                                    <span className="px-2 text-label-sm text-light-on-surface-variant">
                                      جميع مساجد المجمع
                                    </span>
                                  ) : (
                                    <div className="flex flex-col gap-1">
                                      <div className="flex items-center gap-1">
                                        <select
                                          value={rowMosqueId}
                                          onChange={(e) =>
                                            void commitRowPatch(row.id, {
                                              mosqueId: e.target.value || null,
                                            })
                                          }
                                          className={`flex-1 min-w-0 h-8 px-1.5 rounded-[3px] border text-body-sm outline-none ${
                                            missingMosque
                                              ? 'bg-warning-container/25 border-amber-400/80 text-light-on-surface'
                                              : 'bg-transparent border-transparent hover:border-light-outline-variant focus:border-light-primary focus:bg-light-surface-container-lowest text-light-on-surface'
                                          }`}
                                        >
                                          <option value="">
                                            {missingMosque ? 'ناقص — اختر مسجداً' : 'بدون مسجد'}
                                          </option>
                                          {visibleMosques.map((m) => (
                                            <option key={m.id} value={m.id}>
                                              {m.name}
                                            </option>
                                          ))}
                                        </select>
                                        {canCreateMosque && (
                                          <button
                                            type="button"
                                            title="إضافة مسجد جديد من هنا"
                                            onClick={() =>
                                              setInlineMosqueTarget((prev) =>
                                                prev?.rowId === row.id
                                                  ? null
                                                  : { rowId: row.id, name: '', location: '' }
                                              )
                                            }
                                            className="w-7 h-7 shrink-0 rounded-[3px] border border-light-outline-variant/80 bg-light-surface-container-low hover:border-light-primary hover:text-light-primary flex items-center justify-center"
                                          >
                                            <span className="material-symbols-outlined text-[16px]">
                                              add
                                            </span>
                                          </button>
                                        )}
                                      </div>

                                      {inlineMosqueTarget?.rowId === row.id && (
                                        <form
                                          onSubmit={handleInlineCreateMosqueAndAssign}
                                          className="p-2 rounded-sm border border-light-primary/60 bg-light-surface-container-lowest shadow-sm flex flex-col gap-1.5"
                                        >
                                          <input
                                            type="text"
                                            autoFocus
                                            required
                                            value={inlineMosqueTarget.name}
                                            onChange={(e) =>
                                              setInlineMosqueTarget({
                                                ...inlineMosqueTarget,
                                                name: e.target.value,
                                              })
                                            }
                                            placeholder="اسم المسجد الجديد"
                                            className="h-7 px-2 rounded-sm border border-light-outline-variant text-label-sm"
                                          />
                                          <input
                                            type="text"
                                            value={inlineMosqueTarget.location}
                                            onChange={(e) =>
                                              setInlineMosqueTarget({
                                                ...inlineMosqueTarget,
                                                location: e.target.value,
                                              })
                                            }
                                            placeholder="الموقع (اختياري)"
                                            className="h-7 px-2 rounded-sm border border-light-outline-variant text-label-sm"
                                          />
                                          <div className="flex items-center gap-1 justify-end">
                                            <button
                                              type="button"
                                              onClick={() => setInlineMosqueTarget(null)}
                                              className="px-2 py-0.5 text-[11px] text-light-on-surface-variant"
                                            >
                                              إلغاء
                                            </button>
                                            <button
                                              type="submit"
                                              disabled={creatingStructure}
                                              className="px-2.5 py-0.5 rounded-sm bg-light-primary text-light-on-primary text-[11px] font-label"
                                            >
                                              حفظ وربط
                                            </button>
                                          </div>
                                        </form>
                                      )}
                                    </div>
                                  )}
                                </td>

                                {/* Halqa Cell + Grayed Occupied Halaqat for Teachers + Inline Add Halqa */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  {isTeacher || isStudent ? (
                                    <div className="flex flex-col gap-1">
                                      <div className="flex items-center gap-1">
                                        <select
                                          value={effectiveHalqaId}
                                          onChange={(e) =>
                                            void commitRowPatch(row.id, {
                                              halqaId: e.target.value || null,
                                            })
                                          }
                                          className={`flex-1 min-w-0 h-8 px-1.5 rounded-[3px] border text-body-sm outline-none ${
                                            missingHalqa
                                              ? 'bg-warning-container/25 border-amber-400/80 text-light-on-surface'
                                              : 'bg-transparent border-transparent hover:border-light-outline-variant focus:border-light-primary focus:bg-light-surface-container-lowest text-light-on-surface'
                                          }`}
                                        >
                                          <option value="">
                                            {missingHalqa ? 'ناقص — اختر حلقة' : 'بدون حلقة'}
                                          </option>
                                          {mosqueHalaqat.map((h) => {
                                            const occTeacher = h.teacherId
                                              ? memberById.get(h.teacherId)
                                              : undefined;
                                            const isOccupiedByOther =
                                              isTeacher &&
                                              Boolean(h.teacherId) &&
                                              h.teacherId !== row.id;
                                            const mPrefix = !rowMosqueId
                                              ? `${mosqueMap.get(h.mosqueId)?.name || ''} — `
                                              : '';
                                            return (
                                              <option
                                                key={h.id}
                                                value={h.id}
                                                disabled={isOccupiedByOther}
                                                className={
                                                  isOccupiedByOther
                                                    ? 'text-neutral-400 bg-neutral-100'
                                                    : ''
                                                }
                                              >
                                                {mPrefix}
                                                {h.name}
                                                {occTeacher
                                                  ? isOccupiedByOther
                                                    ? ` (مشغولة — المعلم: ${occTeacher.name})`
                                                    : ` (المعلم: ${occTeacher.name})`
                                                  : ''}
                                              </option>
                                            );
                                          })}
                                        </select>

                                        {canCreateHalqa && (
                                          <button
                                            type="button"
                                            title="إضافة حلقة جديدة من هنا"
                                            onClick={() =>
                                              setInlineHalqaTarget((prev) =>
                                                prev?.rowId === row.id
                                                  ? null
                                                  : {
                                                      rowId: row.id,
                                                      role: row.role,
                                                      mosqueId:
                                                        rowMosqueId || visibleMosques[0]?.id || '',
                                                      name: '',
                                                    }
                                              )
                                            }
                                            className="w-7 h-7 shrink-0 rounded-[3px] border border-light-outline-variant/80 bg-light-surface-container-low hover:border-light-primary hover:text-light-primary flex items-center justify-center"
                                          >
                                            <span className="material-symbols-outlined text-[16px]">
                                              add
                                            </span>
                                          </button>
                                        )}
                                      </div>

                                      {isTeacher && teacherAssignedHalaqat.length > 1 && (
                                        <span className="text-[11px] text-light-on-surface-variant px-1 truncate">
                                          حلقات إضافية:{' '}
                                          {teacherAssignedHalaqat.map((h) => h.name).join('، ')}
                                        </span>
                                      )}

                                      {inlineHalqaTarget?.rowId === row.id && (
                                        <form
                                          onSubmit={handleInlineCreateHalqaAndAssign}
                                          className="p-2 rounded-sm border border-light-primary/60 bg-light-surface-container-lowest shadow-sm flex flex-col gap-1.5"
                                        >
                                          {!rowMosqueId && (
                                            <select
                                              required
                                              value={inlineHalqaTarget.mosqueId}
                                              onChange={(e) =>
                                                setInlineHalqaTarget({
                                                  ...inlineHalqaTarget,
                                                  mosqueId: e.target.value,
                                                })
                                              }
                                              className="h-7 px-1.5 rounded-sm border border-light-outline-variant text-label-sm"
                                            >
                                              <option value="">-- اختر المسجد --</option>
                                              {visibleMosques.map((m) => (
                                                <option key={m.id} value={m.id}>
                                                  {m.name}
                                                </option>
                                              ))}
                                            </select>
                                          )}
                                          <input
                                            type="text"
                                            autoFocus
                                            required
                                            value={inlineHalqaTarget.name}
                                            onChange={(e) =>
                                              setInlineHalqaTarget({
                                                ...inlineHalqaTarget,
                                                name: e.target.value,
                                              })
                                            }
                                            placeholder="اسم الحلقة الجديدة..."
                                            className="h-7 px-2 rounded-sm border border-light-outline-variant text-label-sm"
                                          />
                                          <div className="flex items-center gap-1 justify-end">
                                            <button
                                              type="button"
                                              onClick={() => setInlineHalqaTarget(null)}
                                              className="px-2 py-0.5 text-[11px] text-light-on-surface-variant"
                                            >
                                              إلغاء
                                            </button>
                                            <button
                                              type="submit"
                                              disabled={creatingStructure}
                                              className="px-2.5 py-0.5 rounded-sm bg-light-primary text-light-on-primary text-[11px] font-label"
                                            >
                                              إضافة وربط
                                            </button>
                                          </div>
                                        </form>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="px-2 text-label-sm text-light-on-surface-variant">
                                      {row.mosqueIds && row.mosqueIds.length > 1
                                        ? `${row.mosqueIds.length} مساجد`
                                        : '—'}
                                    </span>
                                  )}
                                </td>

                                {/* Age */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  {isStudent ? (
                                    <SyncCellInput
                                      type="number"
                                      dir="ltr"
                                      mono
                                      value={row.age ? String(row.age) : ''}
                                      missing={missingAge}
                                      placeholder={missingAge ? 'ناقص' : ''}
                                      onCommit={(nextVal) =>
                                        commitRowPatch(row.id, {
                                          age: nextVal.trim() ? Number(nextVal.trim()) : null,
                                        })
                                      }
                                    />
                                  ) : (
                                    <span className="px-2 text-label-sm text-light-on-surface-variant">
                                      —
                                    </span>
                                  )}
                                </td>

                                {/* Parent Phone */}
                                <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                  {isStudent ? (
                                    <SyncCellInput
                                      value={row.parentPhone || ''}
                                      dir="ltr"
                                      mono
                                      missing={missingParentPhone}
                                      placeholder={missingParentPhone ? 'ناقص 05...' : '05...'}
                                      onCommit={(nextVal) =>
                                        commitRowPatch(row.id, { parentPhone: nextVal })
                                      }
                                    />
                                  ) : (
                                    <span className="px-2 text-label-sm text-light-on-surface-variant">
                                      —
                                    </span>
                                  )}
                                </td>

                                {/* Track */}
                                <td className="px-1.5 py-1">
                                  {isStudent ? (
                                    <select
                                      value={row.track || '5 أجزاء'}
                                      onChange={(e) =>
                                        void commitRowPatch(row.id, { track: e.target.value })
                                      }
                                      className="w-full h-8 px-1.5 rounded-[3px] border border-transparent hover:border-light-outline-variant focus:border-light-primary bg-transparent focus:bg-light-surface-container-lowest text-body-sm outline-none"
                                    >
                                      {!TRACK_OPTIONS.includes(row.track || '5 أجزاء') && row.track && (
                                        <option value={row.track}>{row.track}</option>
                                      )}
                                      {TRACK_OPTIONS.map((t) => (
                                        <option key={t} value={t}>
                                          {t}
                                        </option>
                                      ))}
                                    </select>
                                  ) : (
                                    <span className="px-2 text-label-sm text-light-on-surface-variant">
                                      —
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        /* Tab 2: Flexible JSON Paste + Upload */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Schema & Copy Side */}
          <section className="lg:col-span-5 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  صيغة JSON المرنة للمجمع
                </h3>
                <p className="text-body-sm text-light-on-surface-variant mt-0.5">
                  يكفي الاسم والتصنيف (والمسجد) حتى لو بقية البيانات ناقصة — تُستكمل لاحقاً في الجدول.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyJsonSchema}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 shrink-0"
              >
                <span className="material-symbols-outlined text-[17px]">
                  {copiedSchema ? 'check' : 'content_copy'}
                </span>
                <span>{copiedSchema ? 'تم النسخ' : 'نسخ صيغة JSON'}</span>
              </button>
            </div>

            <ul className="space-y-1.5 text-body-sm text-light-on-surface-variant bg-light-surface-container-low/70 p-3 rounded-sm border border-light-outline-variant/60">
              {FLEXIBLE_JSON_GUIDE_NOTES.map((note, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-light-primary font-bold">•</span>
                  <span>{note}</span>
                </li>
              ))}
            </ul>

            <pre
              dir="ltr"
              className="p-3 rounded-sm bg-light-surface-container border border-light-outline-variant text-[12px] font-mono overflow-x-auto max-h-72 text-light-on-surface leading-relaxed"
            >
              {FLEXIBLE_JSON_TEMPLATE}
            </pre>
          </section>

          {/* Paste + Upload Execution Side */}
          <section className="lg:col-span-7 bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-headline text-title-md text-light-on-surface">
                  لصق أو رفع بيانات JSON
                </h3>
                <p className="text-body-sm text-light-on-surface-variant">
                  الصق النص هنا مباشرة أو اختر ملف JSON وسيتم تصنيفهم وحذف التكرارات تلقائياً.
                </p>
              </div>
              <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low hover:bg-light-surface-container cursor-pointer font-label text-label-md">
                <span className="material-symbols-outlined text-[18px]">attach_file</span>
                <span>اختيار ملف .json</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleJsonFilePick}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              dir="ltr"
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
              placeholder='الصق نص JSON هنا... مثال: [{"name": "أحمد محمد", "role": "طالب", "mosque": "جامع الراجحي"}]'
              rows={13}
              className="w-full p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-low/40 font-mono text-[13px] outline-none focus:border-light-primary resize-y"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setJsonText('');
                  setImportReport(null);
                }}
                className="px-3 py-2 rounded-sm border border-light-outline-variant text-light-on-surface-variant font-label text-label-md hover:bg-light-surface-container-low"
              >
                مسح النص
              </button>

              <button
                type="button"
                disabled={importingJson || !jsonText.trim()}
                onClick={handleImportPastedJson}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-lg hover:bg-light-primary-container disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[20px]">cloud_upload</span>
                <span>{importingJson ? 'جارٍ الفحص والرفع...' : 'رفع واستيراد البيانات للجدول'}</span>
              </button>
            </div>

            {importReport && (
              <div className="mt-2 p-4 rounded-sm border border-emerald-500/40 bg-success-container/25 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <strong className="font-headline text-title-sm text-light-on-surface">
                    نتيجة الرفع المباشر
                  </strong>
                  <button
                    type="button"
                    onClick={() => setActiveTab('sheet')}
                    className="inline-flex items-center gap-1 px-3 py-1 rounded-sm bg-light-primary text-light-on-primary font-label text-label-sm"
                  >
                    <span>الانتقال إلى الجدول</span>
                    <span className="material-symbols-outlined text-[16px]">arrow_back</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-body-sm">
                  <div className="p-2 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant/70">
                    <span className="text-light-on-surface-variant block text-label-sm">
                      تم استيرادهم:
                    </span>
                    <strong className="font-mono text-title-md tabular-nums">
                      {importReport.totalImported}
                    </strong>
                  </div>
                  <div className="p-2 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant/70">
                    <span className="text-light-on-surface-variant block text-label-sm">
                      تكرارات متطابقة حُذفت:
                    </span>
                    <strong className="font-mono text-title-md tabular-nums">
                      {importReport.exactDuplicatesRemoved}
                    </strong>
                  </div>
                  <div className="p-2 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant/70">
                    <span className="text-light-on-surface-variant block text-label-sm">
                      أسماء مكررة حُذفت:
                    </span>
                    <strong className="font-mono text-title-md tabular-nums">
                      {importReport.duplicateNamesRemoved}
                    </strong>
                  </div>
                </div>

                {(importReport.autoCreatedMosques > 0 || importReport.autoCreatedHalaqat > 0) && (
                  <p className="text-body-sm text-light-on-surface">
                    تم إنشاء <strong>{importReport.autoCreatedMosques}</strong> مسجد و{' '}
                    <strong>{importReport.autoCreatedHalaqat}</strong> حلقة تلقائياً لعدم توفرها مسبقاً.
                  </p>
                )}

                {importReport.warnings.length > 0 && (
                  <div className="p-2.5 rounded-sm bg-warning-container/40 border border-amber-400/60 text-body-sm space-y-1 max-h-40 overflow-y-auto">
                    <strong className="text-label-md block">تنبيهات ({importReport.warnings.length}):</strong>
                    {importReport.warnings.map((w, i) => (
                      <div key={i}>• {w}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Ranked Shareable Spreadsheet Links Modal */}
      {shareModalOpen && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-light-outline-variant flex items-center justify-between gap-3">
              <div>
                <h2 className="font-headline text-headline-sm text-light-on-surface">
                  مشاركة الجدول بالصلاحيات (من الأعلى للأقل)
                </h2>
                <p className="text-body-sm text-light-on-surface-variant">
                  اختر الرتبة المشرفة، حدد المساجد للمنسق/الإداري، وحدد صلاحية الرابط أو اجعله مفتوحاً مع إمكانية إغلاقه في أي وقت.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="p-1.5 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex flex-col gap-5">
              {/* Create Share Link Form */}
              <form
                onSubmit={handleCreateShareLink}
                className="p-4 rounded-md border border-light-outline-variant bg-light-surface-container-low/60 flex flex-col gap-3.5"
              >
                <div>
                  <label className="block font-label text-label-md text-light-on-surface mb-2">
                    1. اختر الرتبة التي تريد مشاركة الجدول معها (مرتبة من الأعلى إلى الأقل):
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {SHAREABLE_SUPERVISORY_ROLES.map((meta, idx) => {
                      const active = shareRole === meta.role;
                      return (
                        <button
                          key={meta.role}
                          type="button"
                          onClick={() => {
                            setShareRole(meta.role);
                            if (!meta.needsMosqueScope) setShareMosqueIds([]);
                          }}
                          className={`text-right p-2.5 rounded-sm border transition-colors ${
                            active
                              ? 'bg-light-primary text-light-on-primary border-light-primary'
                              : 'bg-light-surface-container-lowest border-light-outline-variant hover:border-light-primary text-light-on-surface'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <strong className="font-headline text-title-sm">{meta.label}</strong>
                            <span className="text-[11px] font-mono opacity-75">#{idx + 1}</span>
                          </div>
                          <span
                            className={`text-[11px] block mt-1 leading-snug ${
                              active ? 'text-white/90' : 'text-light-on-surface-variant'
                            }`}
                          >
                            {meta.scopeSummary}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedShareMeta?.needsMosqueScope && (
                  <div>
                    <label className="block font-label text-label-md text-light-on-surface mb-1.5">
                      2. اختر المسجد أو المساجد المسموح بها لهذه الرتبة: *
                    </label>
                    {mosques.length === 0 ? (
                      <p className="text-body-sm text-amber-700">
                        أضف مسجداً واحداً على الأقل في المجمع قبل إنشاء رابط المنسق أو الإداري.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {mosques.map((m) => {
                          const checked = shareMosqueIds.includes(m.id);
                          return (
                            <label
                              key={m.id}
                              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border cursor-pointer text-body-sm ${
                                checked
                                  ? 'bg-info-container text-on-info-container border-light-primary'
                                  : 'bg-light-surface-container-lowest border-light-outline-variant text-light-on-surface'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setShareMosqueIds((prev) => [...prev, m.id]);
                                  } else {
                                    setShareMosqueIds((prev) => prev.filter((id) => id !== m.id));
                                  }
                                }}
                              />
                              <span>{m.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-label text-label-sm text-light-on-surface mb-1">
                      مدة صلاحية الرابط
                    </label>
                    <select
                      value={sharePreset}
                      onChange={(e) => setSharePreset(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                    >
                      {EXPIRY_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {sharePreset === 'custom' ? (
                    <div>
                      <label className="block font-label text-label-sm text-light-on-surface mb-1">
                        ينتهي في تاريخ ووقت:
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={shareCustomExpiresAt}
                        onChange={(e) => setShareCustomExpiresAt(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block font-label text-label-sm text-light-on-surface mb-1">
                        وصف الرابط (اختياري)
                      </label>
                      <input
                        type="text"
                        value={shareLabel}
                        onChange={(e) => setShareLabel(e.target.value)}
                        placeholder={`مثال: جدول تعبئة ${selectedShareMeta?.label || ''}`}
                        className="w-full h-9 px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={creatingLink}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                  >
                    <span className="material-symbols-outlined text-[18px]">add_link</span>
                    <span>{creatingLink ? 'جارٍ الإنشاء...' : 'إنشاء ونسخ رابط المشاركة'}</span>
                  </button>
                </div>
              </form>

              {/* Existing Links Management List */}
              <div className="flex flex-col gap-2">
                <h3 className="font-headline text-title-sm text-light-on-surface">
                  الروابط المنشأة حالياً ({shareLinks.length})
                </h3>

                {loadingLinks ? (
                  <p className="text-body-sm text-light-on-surface-variant py-3">
                    جارٍ تحميل الروابط...
                  </p>
                ) : shareLinks.length === 0 ? (
                  <p className="text-body-sm text-light-on-surface-variant py-3">
                    لم يتم إنشاء أي روابط مشاركة لهذا المجمع بعد.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {shareLinks.map((lnk) => {
                      const isExpired =
                        Boolean(lnk.expiresAt) &&
                        new Date(lnk.expiresAt as string).getTime() <= Date.now();
                      const scopedMosqueNames = lnk.mosqueIds
                        .map((id) => mosqueMap.get(id)?.name)
                        .filter(Boolean)
                        .join('، ');

                      return (
                        <div
                          key={lnk.token}
                          className="p-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <strong className="font-headline text-title-sm text-light-on-surface">
                                {lnk.label}
                              </strong>
                              <span
                                className={`px-2 py-0.5 rounded-sm text-[11px] font-label ${
                                  !lnk.isActive
                                    ? 'bg-light-error-container text-light-error'
                                    : isExpired
                                    ? 'bg-warning-container text-on-warning-container'
                                    : 'bg-success-container text-on-success-container'
                                }`}
                              >
                                {!lnk.isActive ? 'مغلق' : isExpired ? 'منتهي الصلاحية' : 'نشط'}
                              </span>
                            </div>
                            <div className="text-label-sm text-light-on-surface-variant mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                              <span>الرتبة: {ROLE_TO_LABEL[lnk.targetRole] || lnk.targetRole}</span>
                              <span>
                                النطاق: {scopedMosqueNames || 'جميع مساجد المجمع'}
                              </span>
                              <span>
                                الصلاحية:{' '}
                                {lnk.expiresAt
                                  ? `حتى ${new Date(lnk.expiresAt).toLocaleString('ar-SA')}`
                                  : 'مفتوح بدون انتهاء'}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void copyShareUrl(lnk.token)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-sm bg-info-container text-on-info-container font-label text-label-sm"
                            >
                              <span className="material-symbols-outlined text-[15px]">
                                {copiedLinkToken === lnk.token ? 'check' : 'content_copy'}
                              </span>
                              <span>{copiedLinkToken === lnk.token ? 'نُسخ' : 'نسخ'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleToggleShareLink(lnk)}
                              className={`px-2.5 py-1.5 rounded-sm border font-label text-label-sm ${
                                lnk.isActive
                                  ? 'border-amber-400 text-amber-800 hover:bg-warning-container/40'
                                  : 'border-emerald-500 text-emerald-700 hover:bg-success-container/40'
                              }`}
                            >
                              {lnk.isActive ? 'إغلاق الرابط' : 'إعادة فتح'}
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleDeleteShareLink(lnk)}
                              className="p-1.5 rounded-sm text-light-error hover:bg-light-error-container/40"
                              title="حذف الرابط"
                            >
                              <span className="material-symbols-outlined text-[18px]">delete</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Row Modal */}
      {confirmDeleteUser && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-sm w-full p-5 flex flex-col gap-4 shadow-xl">
            <h3 className="font-headline text-title-md text-light-on-surface">
              تأكيد حذف السجل
            </h3>
            <p className="text-body-sm text-light-on-surface-variant">
              هل أنت متأكد من حذف حساب <strong>«{confirmDeleteUser.name}»</strong> نهائياً من جدول المجمع؟
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteUser(null)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeleteRow()}
                className="px-4 py-2 rounded-sm bg-light-error text-white font-label text-label-md"
              >
                نعم، حذف
              </button>
            </div>
          </div>
        </div>
      )}

      <AlertAcknowledgeModal
        toast={
          errorDialog
            ? {
                type: 'error',
                text: `${errorDialog.title}: ${errorDialog.message}`,
              }
            : null
        }
        onDismiss={() => setErrorDialog(null)}
      />
    </div>
  );
};
