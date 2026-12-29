import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  attachExistingDraftToRoleAndMosque,
  attachExistingUserToRoleAndMosque,
  buildSpreadsheetShareUrl,
  buildWhatsAppLink,
  createHalqaWithMembers,
  createMosque,
  createSpreadsheetAccountRow,
  createSpreadsheetShareLink,
  deleteSpreadsheetAccountRow,
  deleteSpreadsheetAccountRowsBulk,
  deleteSpreadsheetShareLink,
  ExistingAccountMatch,
  fetchComplexSpreadsheetLinks,
  findExistingAccountByNationalId,
  findSpreadsheetDraftByNationalId,
  FlexibleJsonImportReport,
  getOrCreateProfileCompletionLink,
  importFlexibleComplexJson,
  isSpreadsheetDraftId,
  toggleSpreadsheetShareLink,
  updateSpreadsheetAccountRow,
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
  getRoleSheetFieldSpec,
  getRoleShortLabel,
  isAccountDataIncomplete,
  isMosqueRequiredForAccountRole,
  isPlaceholderNationalId,
  SHAREABLE_SUPERVISORY_ROLES,
} from '../utils/spreadsheetHelpers';
import { getUserMosqueIds } from '../utils/mosqueHelpers';
import { AlertAcknowledgeModal } from './AlertFeedback';
import { ToastMessage } from './AdminLayout';
import { AppSelect, AppSelectOption } from './AppSelect';
import { ExistingAccountLinkModal, RoleContextBadges } from './ExistingAccountLinkModal';
import { NoTeacherBadge, NotNeededCell } from './NoTeacherBadge';

interface ComplexSpreadsheetWorkspaceProps {
  complex: ComplexRecord;
  mosques: MosqueRecord[];
  halaqat: HalqaRecord[];
  members: UserProfile[];
  drafts?: UserProfile[];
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
          ? 'bg-light-error-container/35 border-light-error/70 text-light-on-surface placeholder:text-light-error/85 focus:border-light-error focus:bg-light-surface-container-lowest'
          : 'bg-transparent border-transparent hover:border-light-outline-variant focus:border-light-primary focus:bg-light-surface-container-lowest text-light-on-surface'
      }`}
    />
  );
};

interface SelectCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  ariaLabel: string;
  onChange: (checked: boolean) => void;
  className?: string;
}

const SelectCheckbox: React.FC<SelectCheckboxProps> = ({
  checked,
  indeterminate = false,
  ariaLabel,
  onChange,
  className = '',
}) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) {
      ref.current.indeterminate = indeterminate && !checked;
    }
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.checked)}
      className={`w-4 h-4 rounded-[3px] border-light-outline-variant accent-light-primary cursor-pointer align-middle shrink-0 ${className}`}
    />
  );
};

const WhatsAppIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413" />
  </svg>
);

function buildParentCompletionWhatsAppMessage(params: {
  studentName: string;
  complexName: string;
  missingFields: string[];
  completionUrl?: string;
}): string {
  const safeName = params.studentName.trim() || 'الطالب';
  const safeComplex = params.complexName.trim() || 'المنصة';
  if (params.missingFields.length > 0 && params.completionUrl) {
    return [
      'السلام عليكم ورحمة الله وبركاته',
      `ولي أمر الطالب: ${safeName}`,
      `حياكم الله، نأمل منكم التكرم باستكمال البيانات الناقصة للطالب في «${safeComplex}».`,
      `البيانات المطلوبة: ${params.missingFields.join('، ')}`,
      '',
      'يمكنكم الدخول وتعبئتها مباشرة عبر الرابط التالي:',
      params.completionUrl,
      '',
      'شاكرين ومقدرين تعاونكم، وجزاكم الله خيراً.',
    ].join('\n');
  }
  return [
    'السلام عليكم ورحمة الله وبركاته',
    `ولي أمر الطالب: ${safeName}`,
    `حياكم الله، نتواصل معكم من «${safeComplex}» بخصوص بيانات الطالب.`,
    '',
    'وجزاكم الله خيراً.',
  ].join('\n');
}

interface WhatsAppModalTarget {
  row: UserProfile;
  phone: string;
  missingFields: string[];
  completionUrl: string;
  defaultMessage: string;
}

export const ComplexSpreadsheetWorkspace: React.FC<ComplexSpreadsheetWorkspaceProps> = ({
  complex,
  mosques,
  halaqat,
  members,
  drafts = [],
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

  // Row status + green completion sweep animation + blocking error modal
  const [savingRowIds, setSavingRowIds] = useState<Record<string, boolean>>({});
  const [savedRowIds, setSavedRowIds] = useState<Record<string, boolean>>({});
  const [justCompletedIds, setJustCompletedIds] = useState<Record<string, boolean>>({});
  const [copyingLinkRowIds, setCopyingLinkRowIds] = useState<Record<string, boolean>>({});
  const [copiedLinkRowIds, setCopiedLinkRowIds] = useState<Record<string, boolean>>({});
  const [errorDialog, setErrorDialog] = useState<{ title: string; message: string } | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<UserProfile | null>(null);
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(() => new Set());
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [openingWhatsAppRowIds, setOpeningWhatsAppRowIds] = useState<Record<string, boolean>>({});
  const [completionUrlCache, setCompletionUrlCache] = useState<Record<string, string>>({});
  const [whatsAppModal, setWhatsAppModal] = useState<WhatsAppModalTarget | null>(null);
  const [whatsAppDraftMessage, setWhatsAppDraftMessage] = useState('');
  const [whatsAppCopiedType, setWhatsAppCopiedType] = useState<'message' | 'link' | null>(null);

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
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkContext, setLinkContext] = useState<{
    match: ExistingAccountMatch;
    isDraftTarget: boolean;
    sourceRowId?: string;
    fromAddRow?: boolean;
    targetRole: UserRole;
    mosqueIds: string[];
    halqaIds: string[];
    halqaByMosque?: Record<string, string>;
    pendingName: string;
    pendingPhone: string;
  } | null>(null);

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

  const allRows = useMemo(() => [...members, ...drafts], [members, drafts]);
  const mosqueMap = useMemo(() => new Map(mosques.map((m) => [m.id, m])), [mosques]);
  const memberById = useMemo(() => new Map(allRows.map((u) => [u.id, u])), [allRows]);
  const draftTeacherByHalqaId = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const d of drafts) {
      if (d.role === 'teacher' && d.halqaId && !map.has(d.halqaId)) {
        map.set(d.halqaId, d);
      }
    }
    return map;
  }, [drafts]);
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

  // Scope visible rows (active members + staged incomplete drafts) to viewer's rank + allowed mosques
  const scopedSortedMembers = useMemo(() => {
    const viewerRank = getRoleHierarchyRank(viewerRole);
    const allowedRoleSet = new Set(manageableRoles);
    const isMosqueScoped =
      viewerRole === 'edu_coordinator' ||
      viewerRole === 'coordinator' ||
      viewerRole === 'admin_staff';
    const mSet = new Set(visibleMosques.map((m) => m.id));

    const filtered = allRows.filter((u) => {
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
  }, [allRows, viewerRole, manageableRoles, visibleMosques, mosqueMap]);

  const incompleteCount = useMemo(
    () => scopedSortedMembers.filter((u) => isAccountDataIncomplete(u)).length,
    [scopedSortedMembers]
  );

  const displayedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedSortedMembers.filter((u) => {
      if (
        completionFilter === 'incomplete' &&
        !isAccountDataIncomplete(u) &&
        !justCompletedIds[u.id]
      ) {
        return false;
      }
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
  }, [
    scopedSortedMembers,
    completionFilter,
    justCompletedIds,
    roleFilter,
    mosqueFilter,
    searchQuery,
    mosqueMap,
  ]);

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

  // Drop stale IDs whenever rows are removed or promoted
  useEffect(() => {
    setSelectedRowIds((prev) => {
      if (prev.size === 0) return prev;
      const validIds = new Set(scopedSortedMembers.map((r) => r.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [scopedSortedMembers]);

  const selectedVisibleRows = useMemo(
    () => displayedRows.filter((row) => selectedRowIds.has(row.id)),
    [displayedRows, selectedRowIds]
  );

  const selectedDraftCount = useMemo(
    () =>
      selectedVisibleRows.filter((row) => row.isDraft || isSpreadsheetDraftId(row.id)).length,
    [selectedVisibleRows]
  );
  const selectedActiveCount = selectedVisibleRows.length - selectedDraftCount;

  const allDisplayedSelected =
    displayedRows.length > 0 && selectedVisibleRows.length === displayedRows.length;
  const someDisplayedSelected =
    selectedVisibleRows.length > 0 && selectedVisibleRows.length < displayedRows.length;

  const toggleRowSelection = useCallback((rowId: string, checked: boolean) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(rowId);
      } else {
        next.delete(rowId);
      }
      return next;
    });
  }, []);

  const toggleRowsSelection = useCallback((rowIds: string[], checked: boolean) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      for (const id of rowIds) {
        if (checked) {
          next.add(id);
        } else {
          next.delete(id);
        }
      }
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedRowIds(new Set());
  }, []);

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

  const triggerRowGreenSweep = (rowId: string) => {
    setJustCompletedIds((prev) => ({ ...prev, [rowId]: true }));
    window.setTimeout(() => {
      setJustCompletedIds((prev) => {
        if (!prev[rowId]) return prev;
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }, 1500);
  };

  const isLinkableRole = (role: UserRole): boolean =>
    role !== 'student' && role !== 'parent';

  const normalizeTenDigitNid = (raw?: string): string => {
    if (!raw) return '';
    const map: Record<string, string> = {
      '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
      '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
    };
    const digits = raw
      .replace(/[٠-٩]/g, (ch) => map[ch] || ch)
      .replace(/\D/g, '')
      .trim();
    return /^\d{10}$/.test(digits) ? digits : '';
  };

  const tryOpenExistingLinkModal = async (params: {
    nationalId: string;
    targetRole: UserRole;
    mosqueIds: string[];
    halqaIds: string[];
    halqaByMosque?: Record<string, string>;
    pendingName: string;
    pendingPhone: string;
    sourceRowId?: string;
    fromAddRow?: boolean;
  }): Promise<boolean> => {
    const cleanNid = normalizeTenDigitNid(params.nationalId);
    if (!cleanNid || !isLinkableRole(params.targetRole)) return false;

    // 1. Check live platform_users first
    const liveRes = await findExistingAccountByNationalId(cleanNid, complex.id);
    if (liveRes.data && isLinkableRole(liveRes.data.user.role)) {
      if (params.sourceRowId && liveRes.data.user.id === params.sourceRowId) {
        return false;
      }
      setLinkContext({
        match: liveRes.data,
        isDraftTarget: false,
        sourceRowId: params.sourceRowId,
        fromAddRow: params.fromAddRow,
        targetRole: params.targetRole,
        mosqueIds: params.mosqueIds,
        halqaIds: params.halqaIds,
        halqaByMosque: params.halqaByMosque,
        pendingName: params.pendingName,
        pendingPhone: params.pendingPhone,
      });
      return true;
    }

    // 2. Check spreadsheet draft rows (e.g., incomplete member already listed in table)
    const draftRes = await findSpreadsheetDraftByNationalId(
      cleanNid,
      complex.id,
      params.sourceRowId || null
    );
    if (draftRes.data && isLinkableRole(draftRes.data.role)) {
      const draftMatch: ExistingAccountMatch = {
        user: draftRes.data,
        mosques,
        halaqat,
        sameComplex: true,
        complexName: complex.name,
      };
      setLinkContext({
        match: draftMatch,
        isDraftTarget: true,
        sourceRowId: params.sourceRowId,
        fromAddRow: params.fromAddRow,
        targetRole: params.targetRole,
        mosqueIds: params.mosqueIds,
        halqaIds: params.halqaIds,
        halqaByMosque: params.halqaByMosque,
        pendingName: params.pendingName,
        pendingPhone: params.pendingPhone,
      });
      return true;
    }

    return false;
  };

  const handleConfirmLinkExisting = async ({
    syncSharedProfile,
  }: {
    syncSharedProfile: boolean;
  }) => {
    if (!linkContext) return;
    setLinkBusy(true);

    if (linkContext.isDraftTarget) {
      const res = await attachExistingDraftToRoleAndMosque({
        existingDraftId: linkContext.match.user.id,
        sourceDraftId:
          linkContext.sourceRowId && isSpreadsheetDraftId(linkContext.sourceRowId)
            ? linkContext.sourceRowId
            : undefined,
        complexId: complex.id,
        role: linkContext.targetRole,
        mosqueIds: linkContext.mosqueIds,
        halqaIds: linkContext.halqaIds,
        halqaByMosque: linkContext.halqaByMosque,
        syncSharedProfile,
        name: linkContext.pendingName,
        phone: linkContext.pendingPhone,
      });
      setLinkBusy(false);
      if (res.error || !res.data) {
        notifyError('تعذر ربط الحساب', res.error || 'حدث خطأ أثناء ربط الصف.');
        return;
      }
      if (res.data.promoted) {
        triggerRowGreenSweep(res.data.user.id);
        notifySuccess(
          `تم ربط «${res.data.user.name}» بنفس الحساب الموحد وتفعيله بالمنصة بنجاح.`
        );
      } else {
        notifySuccess(
          `تم ربط «${res.data.user.name}» بنفس الصف الموحد في الجدول (سيُفعّل فور اكتمال بياناته).`
        );
      }
    } else {
      const res = await attachExistingUserToRoleAndMosque({
        existingUserId: linkContext.match.user.id,
        complexId: complex.id,
        role: linkContext.targetRole,
        mosqueIds: linkContext.mosqueIds,
        halqaIds: linkContext.halqaIds,
        halqaByMosque: linkContext.halqaByMosque,
        syncSharedProfile,
        name: linkContext.pendingName,
        phone: linkContext.pendingPhone,
        removeDraftId:
          linkContext.sourceRowId && isSpreadsheetDraftId(linkContext.sourceRowId)
            ? linkContext.sourceRowId
            : undefined,
      });
      setLinkBusy(false);
      if (res.error || !res.data) {
        notifyError('تعذر ربط الحساب', res.error || 'حدث خطأ أثناء ربط الحساب.');
        return;
      }
      triggerRowGreenSweep(res.data.id);
      notifySuccess(`تم ربط «${res.data.name}» بنفس الحساب الموحد بنجاح.`);
    }

    if (linkContext.fromAddRow) {
      setNewName('');
      setNewNid('');
      setNewPhone('');
      setNewParentPhone('');
      setNewAge('');
      setNewHalqaId('');
      setAddRowOpen(false);
    }
    setLinkContext(null);
    await onRefresh();
  };

  const commitRowPatch = async (
    rowId: string,
    patch: Parameters<typeof updateSpreadsheetAccountRow>[0]['patch']
  ): Promise<boolean> => {
    // Intercept duplicate nationalId on inline edit to offer single-account linking
    if (patch.nationalId !== undefined) {
      const row = memberById.get(rowId);
      const targetRole = patch.role ?? row?.role;
      const cleanNextNid = normalizeTenDigitNid(patch.nationalId);
      if (
        row &&
        targetRole &&
        isLinkableRole(targetRole) &&
        cleanNextNid &&
        cleanNextNid !== normalizeTenDigitNid(row.nationalId)
      ) {
        setSavingRowIds((prev) => ({ ...prev, [rowId]: true }));
        const targetMosqueId =
          patch.mosqueId !== undefined ? patch.mosqueId || '' : row.mosqueId || '';
        const targetMosqueIds =
          patch.mosqueIds !== undefined
            ? patch.mosqueIds
            : targetMosqueId
              ? [targetMosqueId]
              : getUserMosqueIds(row, halaqat);
        const targetHalqaId =
          patch.halqaId !== undefined ? patch.halqaId || '' : row.halqaId || '';
        const opened = await tryOpenExistingLinkModal({
          nationalId: cleanNextNid,
          targetRole,
          mosqueIds: isMosqueRequiredForAccountRole(targetRole) ? targetMosqueIds : [],
          halqaIds: targetRole === 'teacher' && targetHalqaId ? [targetHalqaId] : [],
          halqaByMosque:
            targetRole === 'teacher' && targetHalqaId && targetMosqueId
              ? { [targetMosqueId]: targetHalqaId }
              : undefined,
          pendingName: (patch.name ?? row.name ?? '').trim(),
          pendingPhone: (patch.phone ?? row.phone ?? '').trim(),
          sourceRowId: rowId,
          fromAddRow: false,
        });
        setSavingRowIds((prev) => {
          const next = { ...prev };
          delete next[rowId];
          return next;
        });
        if (opened) {
          return false;
        }
      }
    }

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

    if (res.error || !res.data) {
      notifyError('تعذر حفظ التعديل', res.error || 'حدث خطأ غير متوقع.');
      return false;
    }

    const result = res.data;
    if (result.promoted) {
      triggerRowGreenSweep(result.user.id);
      markRowSaved(result.user.id);
      notifySuccess(
        `تم إكمال بيانات «${result.user.name}» وإنشاء حسابه وظهوره في المنصة للجميع.`
      );
    } else {
      markRowSaved(result.user.id);
    }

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
    const targetMosqueIds =
      isMosqueRequiredForAccountRole(newRole) && newMosqueId ? [newMosqueId] : [];
    const targetHalqaIds =
      newRole === 'teacher' && newHalqaId ? [newHalqaId] : [];

    // Intercept duplicate national ID (live account OR draft row) to show confirmation modal
    if (newNid.trim() && isLinkableRole(newRole)) {
      const opened = await tryOpenExistingLinkModal({
        nationalId: newNid.trim(),
        targetRole: newRole,
        mosqueIds: targetMosqueIds,
        halqaIds: targetHalqaIds,
        halqaByMosque:
          newRole === 'teacher' && newHalqaId && newMosqueId
            ? { [newMosqueId]: newHalqaId }
            : undefined,
        pendingName: newName.trim(),
        pendingPhone: newPhone.trim(),
        fromAddRow: true,
      });
      if (opened) {
        setAddingRow(false);
        return;
      }
    }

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
    const createdResult = res.data;
    setNewName('');
    setNewNid('');
    setNewPhone('');
    setNewParentPhone('');
    setNewAge('');
    setNewHalqaId('');
    setAddRowOpen(false);
    if (createdResult.promoted) {
      triggerRowGreenSweep(createdResult.user.id);
      notifySuccess(
        `تمت إضافة «${createdResult.user.name}» وإنشاء حسابه وظهوره في المنصة للجميع.`
      );
    } else {
      notifySuccess(
        `تمت إضافة «${createdResult.user.name}» في الجدول (صف أبيض) لحين استكمال بياناته وتفعيله بالمنصة.`
      );
    }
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
    const activeAdded = res.data.activatedAccountsCount ?? 0;
    const draftsAdded = res.data.stagedDraftsCount ?? 0;
    notifySuccess(
      `تم استيراد ${res.data.totalImported} سجل (${activeAdded} مكتمل ومفعّل بالمنصة، ${draftsAdded} ناقص في الجدول).`
    );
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

  const handleCopyRowCompletionLink = async (row: UserProfile) => {
    setCopyingLinkRowIds((prev) => ({ ...prev, [row.id]: true }));
    const res = await getOrCreateProfileCompletionLink({
      complexId: complex.id,
      complexName: complex.name,
      targetId: row.id,
      targetName: row.name || '',
      targetRole: row.role,
      isDraft: Boolean(row.isDraft || isSpreadsheetDraftId(row.id)),
    });
    setCopyingLinkRowIds((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });

    if (res.error || !res.data) {
      notifyError('تعذر إنشاء الرابط', res.error || 'حدث خطأ غير متوقع.');
      return;
    }

    const url = res.data.url;
    const isStu = row.role === 'student';
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLinkRowIds((prev) => ({ ...prev, [row.id]: true }));
      notifySuccess(
        isStu
          ? `تم نسخ رابط إكمال بيانات «${row.name}» — أرسله لولي الأمر لإكمال البيانات الناقصة.`
          : `تم نسخ رابط إكمال بيانات «${row.name}» لإرساله له وإكمال بياناته الناقصة.`
      );
      window.setTimeout(() => {
        setCopiedLinkRowIds((prev) => {
          if (!prev[row.id]) return prev;
          const next = { ...prev };
          delete next[row.id];
          return next;
        });
      }, 2400);
    } catch {
      notifyError(
        isStu ? 'رابط إكمال البيانات لولي الأمر' : 'رابط إكمال البيانات',
        url
      );
    }
  };

  useEffect(() => {
    if (!whatsAppModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setWhatsAppModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [whatsAppModal]);

  const handleOpenParentWhatsApp = async (row: UserProfile, missingFields: string[]) => {
    const phone = (row.parentPhone || '').trim();
    const baseWa = buildWhatsAppLink(phone);
    if (!baseWa) {
      notifyError(
        'رقم ولي الأمر غير مكتمل',
        'يرجى إدخال رقم جوال صحيح لولي الأمر أولاً للتواصل عبر واتساب.'
      );
      return;
    }

    let completionUrl = completionUrlCache[row.id] || '';
    if (missingFields.length > 0 && !completionUrl) {
      setOpeningWhatsAppRowIds((prev) => ({ ...prev, [row.id]: true }));
      const res = await getOrCreateProfileCompletionLink({
        complexId: complex.id,
        complexName: complex.name,
        targetId: row.id,
        targetName: row.name || '',
        targetRole: row.role,
        isDraft: Boolean(row.isDraft || isSpreadsheetDraftId(row.id)),
      });
      setOpeningWhatsAppRowIds((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });

      if (res.error || !res.data) {
        notifyError(
          'تعذر تجهيز رابط إكمال البيانات',
          res.error || 'حدث خطأ غير متوقع، حاول مرة أخرى.'
        );
        return;
      }

      completionUrl = res.data.url;
      setCompletionUrlCache((prev) => ({ ...prev, [row.id]: completionUrl }));
    }

    const defaultMessage = buildParentCompletionWhatsAppMessage({
      studentName: row.name || '',
      complexName: complex.name,
      missingFields,
      completionUrl: completionUrl || undefined,
    });

    setWhatsAppCopiedType(null);
    setWhatsAppDraftMessage(defaultMessage);
    setWhatsAppModal({
      row,
      phone,
      missingFields,
      completionUrl,
      defaultMessage,
    });
  };

  const handleCopyWhatsAppContent = async (type: 'message' | 'link') => {
    if (!whatsAppModal) return;
    const text = type === 'link' ? whatsAppModal.completionUrl : whatsAppDraftMessage;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setWhatsAppCopiedType(type);
      notifySuccess(
        type === 'link' ? 'تم نسخ رابط إكمال البيانات.' : 'تم نسخ رسالة الواتساب كاملة.'
      );
      window.setTimeout(() => setWhatsAppCopiedType(null), 2000);
    } catch {
      notifyError('تعذر النسخ التلقائي', text);
    }
  };

  const handleConfirmDeleteRow = async () => {
    if (!confirmDeleteUser) return;
    const target = confirmDeleteUser;
    setConfirmDeleteUser(null);
    const res = await deleteSpreadsheetAccountRow(target.id, complex.id);
    if (res.error) {
      notifyError('تعذر حذف السجل', res.error);
      return;
    }
    setSelectedRowIds((prev) => {
      if (!prev.has(target.id)) return prev;
      const next = new Set(prev);
      next.delete(target.id);
      return next;
    });
    notifySuccess(
      isSpreadsheetDraftId(target.id) || target.isDraft
        ? `تم حذف الصف غير المكتمل «${target.name}» من الجدول.`
        : `تم حذف حساب «${target.name}» من المجمع.`
    );
    await onRefresh();
  };

  const handleConfirmBulkDelete = async () => {
    if (selectedVisibleRows.length === 0) {
      setConfirmBulkDeleteOpen(false);
      return;
    }
    const idsToDelete = selectedVisibleRows.map((row) => row.id);
    setBulkDeleting(true);
    const res = await deleteSpreadsheetAccountRowsBulk(idsToDelete, complex.id, viewerId);
    setBulkDeleting(false);
    if (res.error || !res.data) {
      notifyError('تعذر حذف السجلات المحددة', res.error || 'حدث خطأ غير متوقع.');
      return;
    }
    setConfirmBulkDeleteOpen(false);
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      for (const id of idsToDelete) next.delete(id);
      return next;
    });
    notifySuccess(`تم حذف ${res.data.totalDeleted} سجل بنجاح.`);
    await onRefresh();
  };

  const selectedShareMeta = SHAREABLE_SUPERVISORY_ROLES.find((r) => r.role === shareRole);
  const newRowMosqueHalaqat = visibleHalaqat.filter((h) => !newMosqueId || h.mosqueId === newMosqueId);
  const newRoleFieldSpec = getRoleSheetFieldSpec(newRole);

  const mosqueTypeOptions: AppSelectOption[] = [
    { value: 'مسجد رئيسي', label: 'مسجد رئيسي' },
    { value: 'تابع للمسجد الرئيسي', label: 'تابع للمسجد الرئيسي' },
  ];

  const mosqueSelectOptions: AppSelectOption[] = visibleMosques.map((m) => ({
    value: m.id,
    label: m.name,
    subLabel: m.location || undefined,
  }));

  const roleFilterOptions: AppSelectOption[] = [
    { value: 'all', label: 'كل الرتب' },
    ...manageableRoles.map((r) => ({ value: r, label: ROLE_TO_LABEL[r] || r })),
  ];

  const mosqueFilterOptions: AppSelectOption[] = [
    { value: 'all', label: 'كل المساجد' },
    ...visibleMosques.map((m) => ({ value: m.id, label: m.name })),
  ];

  const newRoleOptions: AppSelectOption[] = manageableRoles.map((r) => ({
    value: r,
    label: ROLE_TO_LABEL[r] || r,
  }));

  const newRowHalqaOptions: AppSelectOption[] = [
    { value: '', label: 'بدون حلقة حالياً' },
    ...newRowMosqueHalaqat.map((h) => {
      const occTeacher = h.teacherId ? memberById.get(h.teacherId) : undefined;
      const draftTeacher = !occTeacher ? draftTeacherByHalqaId.get(h.id) : undefined;
      const holder = occTeacher || draftTeacher;
      const blockedForTeacher = newRole === 'teacher' && Boolean(holder);
      return {
        value: h.id,
        label: h.name,
        disabled: blockedForTeacher,
        subLabel: blockedForTeacher
          ? occTeacher
            ? `مشغولة — المعلم: ${occTeacher.name}`
            : `محجوزة — المسودة: ${draftTeacher?.name || 'آخر'}`
          : occTeacher
            ? `المعلم: ${occTeacher.name}`
            : undefined,
        badge: !occTeacher ? { text: 'لا تحتوي على معلم', tone: 'error' as const } : undefined,
      };
    }),
  ];

  const trackSelectOptions = (currentTrack?: string | null): AppSelectOption[] => {
    const base = TRACK_OPTIONS.map((t) => ({ value: t, label: t }));
    if (currentTrack && !TRACK_OPTIONS.includes(currentTrack)) {
      return [{ value: currentTrack, label: currentTrack }, ...base];
    }
    return base;
  };

  return (
    <div className="flex flex-col gap-3.5 sm:gap-4">
      {/* Top Workspace Header: Mode Tabs + Share Action */}
      <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2.5 sm:gap-3">
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('sheet')}
            className={`flex-1 sm:flex-initial inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 sm:px-4 py-2 min-h-[40px] rounded-sm font-label text-label-md sm:text-label-lg transition-colors whitespace-nowrap ${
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
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center sm:justify-start gap-2 px-3.5 sm:px-4 py-2 min-h-[40px] rounded-sm font-label text-label-md sm:text-label-lg transition-colors whitespace-nowrap ${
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

        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
          <span className="inline-flex items-center gap-1.5 text-label-sm text-light-on-surface-variant px-2.5 py-1.5 rounded-sm bg-light-surface-container-low border border-light-outline-variant/60">
            <span className="material-symbols-outlined text-[15px] text-success">cloud_done</span>
            <span>الحفظ تلقائي ومباشر</span>
          </span>

          {allowShareLinks && viewerRole === 'system_admin' && (
            <button
              type="button"
              onClick={handleOpenShareModal}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-sm bg-info-container text-on-info-container font-label text-label-md hover:opacity-90 transition-opacity whitespace-nowrap"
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
            <div className="px-3 sm:px-4 py-2.5 bg-light-surface-container-low/70 border-b border-light-outline-variant/70 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTopStructureExpanded((p) => !p)}
                className="inline-flex items-center gap-2 text-light-on-surface font-headline text-title-sm text-right min-w-0"
              >
                <span className="material-symbols-outlined text-[19px] text-light-primary shrink-0">
                  mosque
                </span>
                <span className="truncate">
                  المساجد ({visibleMosques.length}) والحلقات ({visibleHalaqat.length})
                </span>
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant shrink-0">
                  {topStructureExpanded ? 'expand_less' : 'expand_more'}
                </span>
              </button>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                {canCreateMosque && (
                  <button
                    type="button"
                    onClick={() => {
                      setTopAddMosqueOpen((p) => !p);
                      setTopAddHalqaOpen(false);
                    }}
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[36px] rounded-sm bg-light-surface-container border border-light-outline-variant text-light-on-surface hover:border-light-primary font-label text-label-sm whitespace-nowrap"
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
                    className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[36px] rounded-sm bg-light-primary text-light-on-primary hover:bg-light-primary-container font-label text-label-sm whitespace-nowrap"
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
                className="p-3 bg-light-surface-container-low/50 border-b border-light-outline-variant grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-end gap-2.5"
              >
                <div className="lg:flex-1 lg:min-w-[180px]">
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
                <div className="lg:flex-1 lg:min-w-[160px]">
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
                <div className="lg:min-w-[185px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    التصنيف
                  </label>
                  <AppSelect
                    size="sm"
                    searchable={false}
                    value={topMosqueType}
                    onChange={(val) => setTopMosqueType(val as MosqueType)}
                    options={mosqueTypeOptions}
                  />
                </div>
                <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-1 justify-end">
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
                className="p-3 bg-light-surface-container-low/50 border-b border-light-outline-variant grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-end gap-2.5"
              >
                <div className="lg:flex-1 lg:min-w-[190px]">
                  <label className="block text-label-sm text-light-on-surface-variant mb-1">
                    اختر المسجد *
                  </label>
                  <AppSelect
                    size="sm"
                    value={topHalqaMosqueId}
                    onChange={setTopHalqaMosqueId}
                    placeholder="-- اختر المسجد --"
                    options={mosqueSelectOptions}
                  />
                </div>
                <div className="lg:flex-1 lg:min-w-[200px]">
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
                <div className="flex items-center gap-1.5 sm:col-span-2 lg:col-span-1 justify-end">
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
              <div className="px-3 sm:px-4 py-2.5 grid grid-cols-1 lg:grid-cols-2 gap-3 text-body-sm">
                <div>
                  <div className="text-label-sm text-light-on-surface-variant mb-1.5">
                    المساجد المسجلة (اضغط لتصفية الجدول):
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
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {visibleHalaqat.map((h) => {
                        const mName = mosqueMap.get(h.mosqueId)?.name || '';
                        const teacherName = h.teacherId
                          ? memberById.get(h.teacherId)?.name
                          : undefined;
                        return (
                          <span
                            key={h.id}
                            className={`inline-flex flex-wrap items-center gap-1.5 px-2 py-1 rounded-sm border text-label-sm ${
                              teacherName
                                ? 'bg-light-surface-container border-light-outline-variant/70 text-light-on-surface-variant'
                                : 'bg-light-surface-container-lowest border-light-error/30 text-light-on-surface'
                            }`}
                          >
                            <span>
                              {h.name}
                              {mName ? ` · ${mName}` : ''}
                              {teacherName ? ` (المعلم: ${teacherName})` : ''}
                            </span>
                            {!teacherName && <NoTeacherBadge compact />}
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
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-3 flex flex-col gap-2.5">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-3">
            {/* Completion Filter Toggle (All vs Incomplete Only) */}
            <div className="grid grid-cols-2 sm:inline-flex rounded-sm border border-light-outline-variant bg-light-surface-container-low p-0.5 w-full lg:w-auto shrink-0">
              <button
                type="button"
                onClick={() => setCompletionFilter('all')}
                className={`px-3 py-1.5 min-h-[36px] rounded-[3px] font-label text-label-sm sm:text-label-md transition-colors whitespace-nowrap ${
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
                className={`inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-[3px] font-label text-label-sm sm:text-label-md transition-colors whitespace-nowrap ${
                  completionFilter === 'incomplete'
                    ? 'bg-light-error text-white shadow-sm'
                    : 'text-light-on-surface hover:bg-light-surface-container'
                }`}
              >
                <span>الناقصين فقط</span>
                <span
                  className={`font-mono tabular-nums px-1.5 py-0.5 rounded-sm text-[11px] ${
                    completionFilter === 'incomplete'
                      ? 'bg-black/20 text-white'
                      : incompleteCount > 0
                        ? 'bg-light-error-container text-light-error'
                        : 'bg-light-surface-container text-light-on-surface-variant'
                  }`}
                >
                  {incompleteCount}
                </span>
              </button>
            </div>

            {/* Search, Role Filter, Mosque Filter & Add Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2 flex-1 lg:justify-end">
              <div className="relative sm:col-span-2 lg:min-w-[210px] lg:flex-1 lg:max-w-[280px]">
                <span className="material-symbols-outlined text-[18px] text-light-on-surface-variant absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                  search
                </span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث بالاسم أو الهوية أو الجوال..."
                  className="w-full h-[38px] pr-9 pl-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm outline-none focus:border-light-primary"
                />
              </div>

              <div className="w-full lg:w-[175px]">
                <AppSelect
                  size="sm"
                  searchable={false}
                  aria-label="تصفية حسب الرتبة"
                  value={roleFilter}
                  onChange={setRoleFilter}
                  options={roleFilterOptions}
                />
              </div>

              {visibleMosques.length > 1 && (
                <div className="w-full lg:w-[195px]">
                  <AppSelect
                    size="sm"
                    aria-label="تصفية حسب المسجد"
                    value={mosqueFilter}
                    onChange={setMosqueFilter}
                    options={mosqueFilterOptions}
                  />
                </div>
              )}

              <button
                type="button"
                onClick={() => setAddRowOpen((p) => !p)}
                className="sm:col-span-2 lg:col-span-1 inline-flex items-center justify-center gap-1.5 h-[38px] px-3.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container whitespace-nowrap shrink-0"
              >
                <span className="material-symbols-outlined text-[18px]">person_add</span>
                <span>إضافة صف جديد</span>
              </button>
            </div>
            </div>

            {/* Row Status Color Legend */}
            <div className="pt-2 border-t border-light-outline-variant/60 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] sm:text-label-sm text-light-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-success-container border border-success/50 shrink-0" />
                <span>
                  <strong className="text-on-success-container">صف أخضر:</strong> مكتمل البيانات ومفعّل حسابه في المنصة للجميع
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-[3px] bg-light-surface-container-lowest border border-light-error/50 shrink-0" />
                <span>
                  <strong className="text-light-error">صف أبيض + خانات حمراء:</strong> بيانات ناقصة داخل الجدول فقط ولا يُنشأ حسابه حتى يكتمل
                </span>
              </span>
            </div>
          </section>

          {/* Inline Add New Row Drawer */}
          {addRowOpen && (
            <form
              onSubmit={handleCreateNewRow}
              className="bg-light-surface-container-lowest border border-light-primary/40 rounded-md p-3.5 sm:p-4 flex flex-col gap-3"
            >
              <div className="flex items-start sm:items-center justify-between gap-2">
                <strong className="font-headline text-title-sm text-light-on-surface">
                  إضافة سجل جديد مباشرة إلى الجدول (يمكن ترك البيانات الناقصة وإكمالها لاحقاً)
                </strong>
                <button
                  type="button"
                  onClick={() => setAddRowOpen(false)}
                  className="p-1 text-light-on-surface-variant hover:text-light-on-surface shrink-0"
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
                  className="h-[38px] px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm"
                />
                <AppSelect
                  size="sm"
                  searchable={false}
                  aria-label="اختيار الرتبة"
                  value={newRole}
                  onChange={(val) => {
                    const nextR = val as UserRole;
                    setNewRole(nextR);
                    setNewHalqaId('');
                  }}
                  options={newRoleOptions}
                />
                {newRoleFieldSpec.needsNationalId && (
                  <input
                    type="text"
                    dir="ltr"
                    maxLength={10}
                    value={newNid}
                    onChange={(e) => setNewNid(e.target.value.replace(/\D/g, ''))}
                    placeholder="رقم الهوية (اختياري الآن)"
                    className="h-[38px] px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                  />
                )}
                {newRoleFieldSpec.phoneMode !== 'not_needed' && (
                  <input
                    type="text"
                    dir="ltr"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="الجوال (اختياري الآن)"
                    className="h-[38px] px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                  />
                )}
                {newRoleFieldSpec.mosqueMode === 'select' && (
                  <AppSelect
                    size="sm"
                    value={newMosqueId}
                    onChange={(val) => {
                      setNewMosqueId(val);
                      setNewHalqaId('');
                    }}
                    placeholder="-- اختر المسجد --"
                    options={[{ value: '', label: 'بدون مسجد' }, ...mosqueSelectOptions]}
                  />
                )}
                {newRoleFieldSpec.needsHalqa && (
                  <AppSelect
                    size="sm"
                    value={newHalqaId}
                    onChange={setNewHalqaId}
                    placeholder="-- بدون حلقة حالياً --"
                    options={newRowHalqaOptions}
                  />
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
                      className="h-[38px] px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                    />
                    <input
                      type="text"
                      dir="ltr"
                      value={newParentPhone}
                      onChange={(e) => setNewParentPhone(e.target.value)}
                      placeholder="جوال ولي الأمر"
                      className="h-[38px] px-3 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-body-sm font-mono tabular-nums"
                    />
                    <AppSelect
                      size="sm"
                      searchable={false}
                      value={newTrack}
                      onChange={setNewTrack}
                      options={trackSelectOptions(newTrack)}
                    />
                  </>
                )}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="submit"
                  disabled={addingRow}
                  className="h-[38px] px-4 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md hover:bg-light-primary-container disabled:opacity-60"
                >
                  {addingRow ? 'جارٍ الحفظ...' : 'إضافة وحفظ في الجدول'}
                </button>
              </div>
            </form>
          )}

          {/* Responsive Data View: Mobile/Tablet Cards (< lg) + Desktop Excel-like Spreadsheet (>= lg) */}
          <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden shadow-xs">
            {/* Bulk Selection Action Bar */}
            {selectedVisibleRows.length > 0 && (
              <div className="sticky top-0 z-30 px-3 sm:px-4 py-2.5 bg-light-error-container/60 border-b border-light-error/35 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 text-body-sm">
                  <span className="inline-flex items-center gap-1.5 font-label font-semibold text-light-error">
                    <span className="material-symbols-outlined text-[18px]">check_box</span>
                    <span>تم تحديد {selectedVisibleRows.length} سجل</span>
                  </span>
                  {selectedDraftCount > 0 && selectedActiveCount > 0 && (
                    <span className="text-[11px] sm:text-label-sm text-light-on-surface-variant">
                      ({selectedDraftCount} ناقص في الجدول · {selectedActiveCount} حساب مفعّل)
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
                  {!allDisplayedSelected && displayedRows.length > 1 && (
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() =>
                        toggleRowsSelection(
                          displayedRows.map((r) => r.id),
                          true
                        )
                      }
                      className="px-3 py-1.5 min-h-[34px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm whitespace-nowrap disabled:opacity-50"
                    >
                      تحديد كل المعروض ({displayedRows.length})
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={clearSelection}
                    className="px-3 py-1.5 min-h-[34px] rounded-sm border border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low text-light-on-surface font-label text-label-sm whitespace-nowrap disabled:opacity-50"
                  >
                    إلغاء التحديد
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setConfirmBulkDeleteOpen(true)}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 min-h-[34px] rounded-sm bg-light-error text-white hover:opacity-90 font-label text-label-sm whitespace-nowrap disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[17px]">delete_sweep</span>
                    <span>حذف المحدد ({selectedVisibleRows.length})</span>
                  </button>
                </div>
              </div>
            )}

            {displayedRows.length === 0 ? (
              <div className="p-8 sm:p-10 text-center flex flex-col items-center gap-2">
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
              <>
                {/* Mobile & Tablet Card View (< lg) */}
                <div className="lg:hidden p-3 flex flex-col gap-4">
                  {(() => {
                    let mobileIdx = 0;
                    return groupedSections.map((group) => {
                      const groupRowIds = group.rows.map((r) => r.id);
                      const groupSelectedCount = groupRowIds.filter((id) =>
                        selectedRowIds.has(id)
                      ).length;
                      const groupAllSelected =
                        groupRowIds.length > 0 && groupSelectedCount === groupRowIds.length;
                      const groupSomeSelected =
                        groupSelectedCount > 0 && groupSelectedCount < groupRowIds.length;

                      return (
                      <div key={`m-${group.role}`} className="flex flex-col gap-2.5">
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-sm bg-light-surface-container-low border border-light-outline-variant/80">
                          <div className="flex items-center gap-2">
                            <SelectCheckbox
                              checked={groupAllSelected}
                              indeterminate={groupSomeSelected}
                              ariaLabel={`تحديد جميع ${group.label}`}
                              onChange={(checked) => toggleRowsSelection(groupRowIds, checked)}
                            />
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
                          {groupSelectedCount > 0 && (
                            <span className="text-[11px] font-label text-light-primary">
                              محدد: {groupSelectedCount}
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          {group.rows.map((row) => {
                            mobileIdx += 1;
                            const spec = getRoleSheetFieldSpec(row.role);
                            const missingFields = getAccountMissingFields(row);
                            const isIncomplete = missingFields.length > 0;
                            const isSaving = Boolean(savingRowIds[row.id]);
                            const isSaved = Boolean(savedRowIds[row.id]);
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
                              spec.needsNationalId &&
                              isPlaceholderNationalId(row.nationalId, row.role);
                            const missingPhone =
                              spec.phoneMode === 'required' &&
                              (!row.phone || row.phone.replace(/\D/g, '').length < 9);
                            const missingMosque = spec.mosqueMode === 'select' && !rowMosqueId;
                            const missingHalqa = spec.needsHalqa && !effectiveHalqaId;
                            const missingAge =
                              spec.needsAge && (!row.age || row.age < 4 || row.age > 80);
                            const missingParentPhone =
                              spec.needsParentPhone &&
                              (!row.parentPhone || row.parentPhone.replace(/\D/g, '').length < 9);

                            const rowRoleOptions: AppSelectOption[] = [
                              ...(!manageableRoles.includes(row.role)
                                ? [{ value: row.role, label: getRoleShortLabel(row.role) }]
                                : []),
                              ...manageableRoles.map((r) => ({
                                value: r,
                                label: ROLE_TO_LABEL[r] || r,
                              })),
                            ];

                            const rowMosqueOptions: AppSelectOption[] = [
                              {
                                value: '',
                                label: missingMosque ? 'ناقص — اختر مسجداً' : 'بدون مسجد',
                              },
                              ...mosqueSelectOptions,
                            ];

                            const isJustCompleted = Boolean(justCompletedIds[row.id]);
                            const isRowDraft = Boolean(row.isDraft || isSpreadsheetDraftId(row.id));

                            const rowHalqaOptions: AppSelectOption[] = [
                              {
                                value: '',
                                label: missingHalqa ? 'ناقص — اختر حلقة' : 'بدون حلقة',
                              },
                              ...mosqueHalaqat.map((h) => {
                                const occTeacher = h.teacherId
                                  ? memberById.get(h.teacherId)
                                  : undefined;
                                const draftTeacher = !occTeacher
                                  ? draftTeacherByHalqaId.get(h.id)
                                  : undefined;
                                const isOccupiedByOther =
                                  isTeacher &&
                                  ((Boolean(h.teacherId) && h.teacherId !== row.id) ||
                                    (Boolean(draftTeacher) && draftTeacher?.id !== row.id));
                                const mPrefix = !rowMosqueId
                                  ? `${mosqueMap.get(h.mosqueId)?.name || ''} — `
                                  : '';
                                return {
                                  value: h.id,
                                  label: `${mPrefix}${h.name}`,
                                  disabled: isOccupiedByOther,
                                  subLabel: occTeacher
                                    ? isOccupiedByOther
                                      ? `مشغولة — المعلم: ${occTeacher.name}`
                                      : `المعلم: ${occTeacher.name}`
                                    : draftTeacher && draftTeacher.id !== row.id
                                      ? `محجوزة — المسودة: ${draftTeacher.name}`
                                      : undefined,
                                  badge: !occTeacher
                                    ? { text: 'لا تحتوي على معلم', tone: 'error' as const }
                                    : undefined,
                                };
                              }),
                            ];

                            const isSelected = selectedRowIds.has(row.id);
                            return (
                              <article
                                key={`card-${row.id}`}
                                className={`rounded-md border p-3 flex flex-col gap-2.5 transition-all duration-300 ${
                                  isJustCompleted
                                    ? 'animate-row-green-sweep border-success/55'
                                    : isSelected
                                      ? 'border-light-error/65 ring-1 ring-light-error/30 bg-light-error-container/15'
                                      : isIncomplete
                                        ? 'border-light-outline-variant bg-light-surface-container-lowest'
                                        : 'border-success/45 bg-success-container/35'
                                }`}
                              >
                                {/* Card Top Header: Checkbox, Index, Status, Name, Delete */}
                                <div className="flex items-center gap-2 border-b border-light-outline-variant/60 pb-2">
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <SelectCheckbox
                                      checked={isSelected}
                                      ariaLabel={`تحديد ${row.name || 'سجل'}`}
                                      onChange={(checked) => toggleRowSelection(row.id, checked)}
                                    />
                                    <span
                                      className={`w-6 h-6 rounded-sm font-mono text-label-sm tabular-nums flex items-center justify-center ${
                                        !isIncomplete
                                          ? 'bg-success/15 text-on-success-container font-bold'
                                          : 'bg-light-surface-container text-light-on-surface'
                                      }`}
                                    >
                                      {mobileIdx}
                                    </span>
                                    {isSaving ? (
                                      <span
                                        className="w-3.5 h-3.5 border-2 border-light-primary border-t-transparent rounded-full animate-spin"
                                        title="جارٍ الحفظ..."
                                      />
                                    ) : isIncomplete ? (
                                      <span
                                        className="material-symbols-outlined text-[17px] text-light-error"
                                        title={`ناقص: ${missingFields.join('، ')}`}
                                      >
                                        error
                                      </span>
                                    ) : (
                                      <span
                                        className="material-symbols-outlined text-[17px] text-success"
                                        title={
                                          isSaved
                                            ? 'تم إكمال البيانات والحفظ في المنصة'
                                            : 'مكتمل البيانات ومفعّل في المنصة'
                                        }
                                      >
                                        check_circle
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex-1 min-w-0">
                                    <SyncCellInput
                                      value={row.name}
                                      missing={!row.name?.trim()}
                                      placeholder="الاسم الكامل..."
                                      onCommit={(nextVal) =>
                                        commitRowPatch(row.id, { name: nextVal })
                                      }
                                    />
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUser(row)}
                                    title="حذف هذا السجل"
                                    className="w-9 h-9 shrink-0 rounded-sm border border-light-outline-variant/70 text-light-on-surface-variant hover:text-light-error hover:border-light-error/40 flex items-center justify-center transition-colors"
                                  >
                                    <span className="material-symbols-outlined text-[18px]">
                                      delete
                                    </span>
                                  </button>
                                </div>

                                {isLinkableRole(row.role) && (
                                  <RoleContextBadges
                                    user={row}
                                    excludeRole={row.role}
                                    halaqat={halaqat}
                                  />
                                )}

                                {isIncomplete ? (
                                  <div className="flex flex-col gap-2">
                                    <div className="text-[11px] font-label text-light-error bg-light-error-container/50 border border-light-error/35 rounded-sm px-2.5 py-1 flex flex-wrap items-center gap-1.5">
                                      <span>ناقص: {missingFields.join('، ')}</span>
                                      {isRowDraft && (
                                        <span className="text-[10px] opacity-85">
                                          (في الجدول فقط حتى يكتمل)
                                        </span>
                                      )}
                                    </div>
                                    <button
                                      type="button"
                                      disabled={Boolean(copyingLinkRowIds[row.id])}
                                      onClick={() => void handleCopyRowCompletionLink(row)}
                                      className={`w-full min-h-[38px] px-3 py-1.5 rounded-sm border font-label text-label-sm inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 ${
                                        copiedLinkRowIds[row.id]
                                          ? 'bg-success-container text-on-success-container border-success/45'
                                          : 'bg-info-container/70 text-on-info-container border-light-primary/30 hover:bg-info-container'
                                      }`}
                                    >
                                      <span className="material-symbols-outlined text-[16px]">
                                        {copyingLinkRowIds[row.id]
                                          ? 'progress_activity'
                                          : copiedLinkRowIds[row.id]
                                            ? 'check'
                                            : 'link'}
                                      </span>
                                      <span>
                                        {copiedLinkRowIds[row.id]
                                          ? 'تم نسخ الرابط'
                                          : isStudent
                                            ? 'نسخ رابط لولي الأمر لإكمال البيانات'
                                            : 'نسخ رابط إكمال البيانات'}
                                      </span>
                                    </button>
                                  </div>
                                ) : (
                                  <div className="text-[11px] font-label text-on-success-container bg-success-container/60 border border-success/30 rounded-sm px-2.5 py-1 flex items-center gap-1.5">
                                    <span className="material-symbols-outlined text-[14px] text-success">
                                      verified
                                    </span>
                                    <span>بيانات مكتملة ومفعّل بالمنصة</span>
                                  </div>
                                )}

                                {/* Card Fields Grid */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-body-sm">
                                  {/* Role */}
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      الرتبة
                                    </span>
                                    <AppSelect
                                      size="sm"
                                      searchable={false}
                                      value={row.role}
                                      onChange={(val) =>
                                        void commitRowPatch(row.id, { role: val as UserRole })
                                      }
                                      options={rowRoleOptions}
                                    />
                                  </div>

                                  {/* National ID */}
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      رقم الهوية
                                    </span>
                                    {spec.needsNationalId ? (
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
                                    ) : (
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </div>

                                  {/* Phone */}
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      رقم الجوال
                                    </span>
                                    {spec.phoneMode !== 'not_needed' ? (
                                      <SyncCellInput
                                        value={row.phone || ''}
                                        dir="ltr"
                                        mono
                                        missing={missingPhone}
                                        placeholder={
                                          missingPhone
                                            ? 'ناقص 05...'
                                            : spec.phoneMode === 'optional'
                                              ? 'اختياري'
                                              : '05...'
                                        }
                                        onCommit={(nextVal) =>
                                          commitRowPatch(row.id, { phone: nextVal })
                                        }
                                      />
                                    ) : (
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </div>

                                  {/* Mosque */}
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      المسجد
                                    </span>
                                    {spec.mosqueMode === 'complex_wide' ? (
                                      <div className="h-8 flex items-center">
                                        <span className="text-label-sm text-light-primary font-label">
                                          جميع مساجد المجمع
                                        </span>
                                      </div>
                                    ) : spec.mosqueMode === 'not_needed' ? (
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    ) : (
                                      <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-1">
                                          <div className="flex-1 min-w-0">
                                            <AppSelect
                                              size="sm"
                                              variant={missingMosque ? 'error' : 'default'}
                                              value={rowMosqueId}
                                              onChange={(val) =>
                                                void commitRowPatch(row.id, {
                                                  mosqueId: val || null,
                                                })
                                              }
                                              options={rowMosqueOptions}
                                            />
                                          </div>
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
                                              className="w-9 h-[38px] shrink-0 rounded-sm border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary hover:text-light-primary flex items-center justify-center"
                                            >
                                              <span className="material-symbols-outlined text-[17px]">
                                                add
                                              </span>
                                            </button>
                                          )}
                                        </div>
                                        {row.mosqueIds && row.mosqueIds.length > 1 && (
                                          <span className="text-[11px] text-light-on-surface-variant">
                                            مربوط بـ {row.mosqueIds.length} مساجد
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {/* Halqa */}
                                  <div className="flex flex-col gap-1 sm:col-span-2">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      الحلقة
                                    </span>
                                    {spec.needsHalqa ? (
                                      <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-1">
                                          <div className="flex-1 min-w-0">
                                            <AppSelect
                                              size="sm"
                                              variant={missingHalqa ? 'error' : 'default'}
                                              value={effectiveHalqaId}
                                              onChange={(val) =>
                                                void commitRowPatch(row.id, {
                                                  halqaId: val || null,
                                                })
                                              }
                                              options={rowHalqaOptions}
                                            />
                                          </div>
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
                                                          rowMosqueId ||
                                                          visibleMosques[0]?.id ||
                                                          '',
                                                        name: '',
                                                      }
                                                )
                                              }
                                              className="w-9 h-[38px] shrink-0 rounded-sm border border-light-outline-variant bg-light-surface-container-low hover:border-light-primary hover:text-light-primary flex items-center justify-center"
                                            >
                                              <span className="material-symbols-outlined text-[17px]">
                                                add
                                              </span>
                                            </button>
                                          )}
                                        </div>
                                        {isTeacher && teacherAssignedHalaqat.length > 1 && (
                                          <span className="text-[11px] text-light-on-surface-variant truncate">
                                            حلقات إضافية:{' '}
                                            {teacherAssignedHalaqat.map((h) => h.name).join('، ')}
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </div>

                                  {/* Age */}
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      العمر
                                    </span>
                                    {spec.needsAge ? (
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
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </div>

                                  {/* Parent Phone + WhatsApp Action */}
                                  <div className="flex flex-col gap-1">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      جوال ولي الأمر
                                    </span>
                                    {spec.needsParentPhone ? (
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <div className="flex-1 min-w-0">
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
                                        </div>
                                        {(() => {
                                          const canWa = Boolean(buildWhatsAppLink(row.parentPhone));
                                          const isOpening = Boolean(openingWhatsAppRowIds[row.id]);
                                          return (
                                            <button
                                              type="button"
                                              disabled={!canWa || isOpening}
                                              onClick={() =>
                                                void handleOpenParentWhatsApp(row, missingFields)
                                              }
                                              title={
                                                canWa
                                                  ? isIncomplete
                                                    ? 'مراسلة ولي الأمر عبر واتساب برسالة جاهزة ورابط إكمال البيانات'
                                                    : 'مراسلة ولي الأمر عبر واتساب'
                                                  : 'أدخل رقم جوال ولي الأمر أولاً'
                                              }
                                              aria-label="مراسلة ولي الأمر عبر واتساب"
                                              className={`w-9 h-9 shrink-0 rounded-md border inline-flex items-center justify-center transition-all duration-200 ${
                                                canWa
                                                  ? 'bg-[#25D366]/15 border-[#25D366]/45 text-[#128C4A] hover:bg-[#1FA855] hover:border-[#1FA855] hover:text-white active:scale-95 shadow-2xs'
                                                  : 'bg-light-surface-container-low border-light-outline-variant/60 text-light-on-surface-variant/40 cursor-not-allowed'
                                              }`}
                                            >
                                              {isOpening ? (
                                                <span className="w-4 h-4 border-2 border-[#128C4A] border-t-transparent rounded-full animate-spin" />
                                              ) : (
                                                <WhatsAppIcon className="w-[18px] h-[18px]" />
                                              )}
                                            </button>
                                          );
                                        })()}
                                      </div>
                                    ) : (
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </div>

                                  {/* Track */}
                                  <div className="flex flex-col gap-1 sm:col-span-2">
                                    <span className="text-[11px] font-label text-light-on-surface-variant">
                                      المسار / الخطة
                                    </span>
                                    {spec.needsTrack ? (
                                      <AppSelect
                                        size="sm"
                                        searchable={false}
                                        value={row.track || '5 أجزاء'}
                                        onChange={(val) =>
                                          void commitRowPatch(row.id, { track: val })
                                        }
                                        options={trackSelectOptions(row.track)}
                                      />
                                    ) : (
                                      <div className="h-8 flex items-center">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </div>
                                </div>

                                {/* Inline Mosque/Halqa Popovers inside Mobile Card */}
                                {inlineMosqueTarget?.rowId === row.id && (
                                  <form
                                    onSubmit={handleInlineCreateMosqueAndAssign}
                                    className="p-2.5 rounded-sm border border-light-primary/60 bg-light-surface-container-low flex flex-col gap-2"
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
                                      className="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-label-sm"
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
                                      className="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-label-sm"
                                    />
                                    <div className="flex items-center gap-1.5 justify-end">
                                      <button
                                        type="button"
                                        onClick={() => setInlineMosqueTarget(null)}
                                        className="px-2.5 py-1 text-label-sm text-light-on-surface-variant"
                                      >
                                        إلغاء
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={creatingStructure}
                                        className="px-3 py-1 rounded-sm bg-light-primary text-light-on-primary text-label-sm font-label"
                                      >
                                        حفظ وربط
                                      </button>
                                    </div>
                                  </form>
                                )}

                                {inlineHalqaTarget?.rowId === row.id && (
                                  <form
                                    onSubmit={handleInlineCreateHalqaAndAssign}
                                    className="p-2.5 rounded-sm border border-light-primary/60 bg-light-surface-container-low flex flex-col gap-2"
                                  >
                                    {!rowMosqueId && (
                                      <AppSelect
                                        size="sm"
                                        value={inlineHalqaTarget.mosqueId}
                                        onChange={(val) =>
                                          setInlineHalqaTarget({
                                            ...inlineHalqaTarget,
                                            mosqueId: val,
                                          })
                                        }
                                        placeholder="-- اختر المسجد --"
                                        options={mosqueSelectOptions}
                                      />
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
                                      className="h-8 px-2.5 rounded-sm border border-light-outline-variant bg-light-surface-container-lowest text-label-sm"
                                    />
                                    <div className="flex items-center gap-1.5 justify-end">
                                      <button
                                        type="button"
                                        onClick={() => setInlineHalqaTarget(null)}
                                        className="px-2.5 py-1 text-label-sm text-light-on-surface-variant"
                                      >
                                        إلغاء
                                      </button>
                                      <button
                                        type="submit"
                                        disabled={creatingStructure}
                                        className="px-3 py-1 rounded-sm bg-light-primary text-light-on-primary text-label-sm font-label"
                                      >
                                        إضافة وربط
                                      </button>
                                    </div>
                                  </form>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </div>
                      );
                    });
                  })()}
                </div>

                {/* Desktop Excel-like Spreadsheet Table (>= lg) */}
                <div className="hidden lg:block overflow-x-auto max-h-[68vh]">
                  <table className="w-full border-collapse text-right min-w-[1220px]">
                    <thead className="sticky top-0 z-20 bg-light-surface-container text-light-on-surface border-b border-light-outline-variant">
                      <tr className="text-label-sm font-label h-10">
                        <th className="w-10 px-2 text-center border-l border-light-outline-variant/60">
                          <SelectCheckbox
                            checked={allDisplayedSelected}
                            indeterminate={someDisplayedSelected}
                            ariaLabel="تحديد جميع السجلات المعروضة"
                            onChange={(checked) =>
                              toggleRowsSelection(
                                displayedRows.map((r) => r.id),
                                checked
                              )
                            }
                          />
                        </th>
                        <th className="w-16 px-2.5 text-center border-l border-light-outline-variant/60">
                          #
                        </th>
                        <th className="min-w-[245px] px-2.5 border-l border-light-outline-variant/60">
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
                        <th className="min-w-[230px] px-2.5 border-l border-light-outline-variant/60">
                          الحلقة
                        </th>
                        <th className="w-24 px-2.5 border-l border-light-outline-variant/60">
                          العمر
                        </th>
                        <th className="w-48 px-2.5 border-l border-light-outline-variant/60">
                          جوال ولي الأمر
                        </th>
                        <th className="w-40 px-2.5">المسار / الخطة</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        let globalRowIdx = 0;
                        return groupedSections.map((group) => {
                          const groupRowIds = group.rows.map((r) => r.id);
                          const groupSelectedCount = groupRowIds.filter((id) =>
                            selectedRowIds.has(id)
                          ).length;
                          const groupAllSelected =
                            groupRowIds.length > 0 && groupSelectedCount === groupRowIds.length;
                          const groupSomeSelected =
                            groupSelectedCount > 0 && groupSelectedCount < groupRowIds.length;

                          return (
                          <React.Fragment key={group.role}>
                            <tr className="bg-light-surface-container-low/95 border-y border-light-outline-variant/80">
                              <td colSpan={11} className="px-3 py-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <SelectCheckbox
                                      checked={groupAllSelected}
                                      indeterminate={groupSomeSelected}
                                      ariaLabel={`تحديد جميع ${group.label}`}
                                      onChange={(checked) =>
                                        toggleRowsSelection(groupRowIds, checked)
                                      }
                                    />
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
                                  {groupSelectedCount > 0 && (
                                    <span className="text-[11px] font-label text-light-primary">
                                      محدد من {group.label}: {groupSelectedCount}
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>

                            {group.rows.map((row) => {
                              globalRowIdx += 1;
                              const spec = getRoleSheetFieldSpec(row.role);
                              const missingFields = getAccountMissingFields(row);
                              const isIncomplete = missingFields.length > 0;
                              const isSaving = Boolean(savingRowIds[row.id]);
                              const isSaved = Boolean(savedRowIds[row.id]);

                              const isTeacher = row.role === 'teacher';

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
                                spec.needsNationalId &&
                                isPlaceholderNationalId(row.nationalId, row.role);
                              const missingPhone =
                                spec.phoneMode === 'required' &&
                                (!row.phone || row.phone.replace(/\D/g, '').length < 9);

                              const missingMosque = spec.mosqueMode === 'select' && !rowMosqueId;
                              const missingHalqa = spec.needsHalqa && !effectiveHalqaId;
                              const missingAge =
                                spec.needsAge && (!row.age || row.age < 4 || row.age > 80);
                              const missingParentPhone =
                                spec.needsParentPhone &&
                                (!row.parentPhone || row.parentPhone.replace(/\D/g, '').length < 9);

                              const rowRoleOptions: AppSelectOption[] = [
                                ...(!manageableRoles.includes(row.role)
                                  ? [{ value: row.role, label: getRoleShortLabel(row.role) }]
                                  : []),
                                ...manageableRoles.map((r) => ({
                                  value: r,
                                  label: ROLE_TO_LABEL[r] || r,
                                })),
                              ];

                              const rowMosqueOptions: AppSelectOption[] = [
                                {
                                  value: '',
                                  label: missingMosque ? 'ناقص — اختر مسجداً' : 'بدون مسجد',
                                },
                                ...mosqueSelectOptions,
                              ];

                              const isJustCompleted = Boolean(justCompletedIds[row.id]);
                              const isRowDraft = Boolean(
                                row.isDraft || isSpreadsheetDraftId(row.id)
                              );

                              const rowHalqaOptions: AppSelectOption[] = [
                                {
                                  value: '',
                                  label: missingHalqa ? 'ناقص — اختر حلقة' : 'بدون حلقة',
                                },
                                ...mosqueHalaqat.map((h) => {
                                  const occTeacher = h.teacherId
                                    ? memberById.get(h.teacherId)
                                    : undefined;
                                  const draftTeacher = !occTeacher
                                    ? draftTeacherByHalqaId.get(h.id)
                                    : undefined;
                                  const isOccupiedByOther =
                                    isTeacher &&
                                    ((Boolean(h.teacherId) && h.teacherId !== row.id) ||
                                      (Boolean(draftTeacher) && draftTeacher?.id !== row.id));
                                  const mPrefix = !rowMosqueId
                                    ? `${mosqueMap.get(h.mosqueId)?.name || ''} — `
                                    : '';
                                  return {
                                    value: h.id,
                                    label: `${mPrefix}${h.name}`,
                                    disabled: isOccupiedByOther,
                                    subLabel: occTeacher
                                      ? isOccupiedByOther
                                        ? `مشغولة — المعلم: ${occTeacher.name}`
                                        : `المعلم: ${occTeacher.name}`
                                      : draftTeacher && draftTeacher.id !== row.id
                                        ? `محجوزة — المسودة: ${draftTeacher.name}`
                                        : undefined,
                                    badge: !occTeacher
                                      ? { text: 'لا تحتوي على معلم', tone: 'error' as const }
                                      : undefined,
                                  };
                                }),
                              ];

                              const isSelected = selectedRowIds.has(row.id);
                              return (
                                <tr
                                  key={row.id}
                                  className={`transition-colors group ${
                                    isJustCompleted
                                      ? 'animate-row-green-sweep border-b border-success/45'
                                      : isSelected
                                        ? 'border-b border-light-error/40 bg-light-error-container/20 hover:bg-light-error-container/30'
                                        : isIncomplete
                                          ? 'border-b border-light-outline-variant/60 bg-light-surface-container-lowest hover:bg-light-surface-container-low/35'
                                          : 'border-b border-success/25 bg-success-container/40 hover:bg-success-container/55'
                                  }`}
                                >
                                  {/* Selection Checkbox */}
                                  <td className="px-2 py-1 border-l border-light-outline-variant/50 text-center">
                                    <SelectCheckbox
                                      checked={isSelected}
                                      ariaLabel={`تحديد ${row.name || 'سجل'}`}
                                      onChange={(checked) => toggleRowSelection(row.id, checked)}
                                    />
                                  </td>

                                  {/* Row Number + Live Save Status + Delete */}
                                  <td className="px-2 py-1 border-l border-light-outline-variant/50 text-center">
                                    <div className="flex items-center justify-center gap-1">
                                      <span
                                        className={`font-mono text-label-sm tabular-nums ${
                                          !isIncomplete
                                            ? 'text-on-success-container font-semibold'
                                            : 'text-light-on-surface-variant'
                                        }`}
                                      >
                                        {globalRowIdx}
                                      </span>
                                      {isSaving ? (
                                        <span
                                          className="w-3 h-3 border-2 border-light-primary border-t-transparent rounded-full animate-spin"
                                          title="جارٍ الحفظ..."
                                        />
                                      ) : isIncomplete ? (
                                        <span
                                          className="w-2.5 h-2.5 rounded-full bg-light-error shrink-0"
                                          title={`ناقص: ${missingFields.join('، ')}${
                                            isRowDraft ? ' — بانتظار الإكمال للتفعيل بالمنصة' : ''
                                          }`}
                                        />
                                      ) : (
                                        <span
                                          className="material-symbols-outlined text-[15px] text-success"
                                          title={
                                            isSaved
                                              ? 'تم إكمال البيانات وتفعيل الحساب في المنصة'
                                              : 'مكتمل ومفعّل في المنصة'
                                          }
                                        >
                                          check_circle
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteUser(row)}
                                        title="حذف هذا السجل"
                                        className="opacity-50 group-hover:opacity-100 focus:opacity-100 text-light-on-surface-variant hover:text-light-error transition-opacity"
                                      >
                                        <span className="material-symbols-outlined text-[15px]">
                                          delete
                                        </span>
                                      </button>
                                    </div>
                                  </td>

                                  {/* Full Name + Copy Completion Link for Incomplete Rows */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    <div className="flex items-center gap-1.5">
                                      <div className="flex-1 min-w-0">
                                        <SyncCellInput
                                          value={row.name}
                                          missing={!row.name?.trim()}
                                          placeholder="الاسم الكامل..."
                                          onCommit={(nextVal) =>
                                            commitRowPatch(row.id, { name: nextVal })
                                          }
                                        />
                                      </div>
                                      {isIncomplete && (
                                        <button
                                          type="button"
                                          disabled={Boolean(copyingLinkRowIds[row.id])}
                                          onClick={() => void handleCopyRowCompletionLink(row)}
                                          title={
                                            row.role === 'student'
                                              ? 'انسخ هذا الرابط وأرسله لولي الأمر لإكمال بيانات الطالب الناقصة'
                                              : 'انسخ هذا الرابط وأرسله لصاحب الحساب لإكمال بياناته الناقصة'
                                          }
                                          className={`h-7 px-2 shrink-0 rounded-[3px] border text-[11px] font-label inline-flex items-center gap-1 whitespace-nowrap transition-colors disabled:opacity-60 ${
                                            copiedLinkRowIds[row.id]
                                              ? 'bg-success-container text-on-success-container border-success/45'
                                              : 'bg-info-container/75 text-on-info-container border-light-primary/30 hover:bg-info-container'
                                          }`}
                                        >
                                          <span className="material-symbols-outlined text-[14px]">
                                            {copiedLinkRowIds[row.id] ? 'check' : 'link'}
                                          </span>
                                          <span>
                                            {copiedLinkRowIds[row.id]
                                              ? 'تم النسخ'
                                              : row.role === 'student'
                                                ? 'رابط ولي الأمر'
                                                : 'رابط إكمال'}
                                          </span>
                                        </button>
                                      )}
                                    </div>
                                    {isLinkableRole(row.role) && (
                                      <RoleContextBadges
                                        user={row}
                                        excludeRole={row.role}
                                        halaqat={halaqat}
                                        className="mt-1"
                                      />
                                    )}
                                  </td>

                                  {/* Role */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    <AppSelect
                                      size="xs"
                                      variant="cell"
                                      searchable={false}
                                      value={row.role}
                                      onChange={(val) =>
                                        void commitRowPatch(row.id, {
                                          role: val as UserRole,
                                        })
                                      }
                                      options={rowRoleOptions}
                                    />
                                  </td>

                                  {/* National ID */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    {spec.needsNationalId ? (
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
                                    ) : (
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </td>

                                  {/* Phone */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    {spec.phoneMode !== 'not_needed' ? (
                                      <SyncCellInput
                                        value={row.phone || ''}
                                        dir="ltr"
                                        mono
                                        missing={missingPhone}
                                        placeholder={
                                          missingPhone
                                            ? 'ناقص 05...'
                                            : spec.phoneMode === 'optional'
                                              ? 'اختياري'
                                              : '05...'
                                        }
                                        onCommit={(nextVal) =>
                                          commitRowPatch(row.id, { phone: nextVal })
                                        }
                                      />
                                    ) : (
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </td>

                                  {/* Mosque Cell + Inline Add Mosque */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    {spec.mosqueMode === 'complex_wide' ? (
                                      <span className="px-2 text-label-sm text-light-on-surface-variant">
                                        جميع مساجد المجمع
                                      </span>
                                    ) : spec.mosqueMode === 'not_needed' ? (
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    ) : (
                                      <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-1">
                                          <div className="flex-1 min-w-0">
                                            <AppSelect
                                              size="xs"
                                              variant={missingMosque ? 'error' : 'cell'}
                                              value={rowMosqueId}
                                              onChange={(val) =>
                                                void commitRowPatch(row.id, {
                                                  mosqueId: val || null,
                                                })
                                              }
                                              options={rowMosqueOptions}
                                            />
                                          </div>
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

                                        {row.mosqueIds && row.mosqueIds.length > 1 && (
                                          <span className="text-[11px] text-light-on-surface-variant px-1 truncate">
                                            مربوط بـ {row.mosqueIds.length} مساجد
                                          </span>
                                        )}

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
                                    {spec.needsHalqa ? (
                                      <div className="flex flex-col gap-1">
                                        <div className="flex items-center gap-1">
                                          <div className="flex-1 min-w-0">
                                            <AppSelect
                                              size="xs"
                                              variant={missingHalqa ? 'error' : 'cell'}
                                              value={effectiveHalqaId}
                                              onChange={(val) =>
                                                void commitRowPatch(row.id, {
                                                  halqaId: val || null,
                                                })
                                              }
                                              options={rowHalqaOptions}
                                            />
                                          </div>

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
                                                          rowMosqueId ||
                                                          visibleMosques[0]?.id ||
                                                          '',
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
                                              <AppSelect
                                                size="sm"
                                                value={inlineHalqaTarget.mosqueId}
                                                onChange={(val) =>
                                                  setInlineHalqaTarget({
                                                    ...inlineHalqaTarget,
                                                    mosqueId: val,
                                                  })
                                                }
                                                placeholder="-- اختر المسجد --"
                                                options={mosqueSelectOptions}
                                              />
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
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </td>

                                  {/* Age */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    {spec.needsAge ? (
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
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </td>

                                  {/* Parent Phone + WhatsApp Action */}
                                  <td className="px-1.5 py-1 border-l border-light-outline-variant/50">
                                    {spec.needsParentPhone ? (
                                      <div className="flex items-center gap-1 min-w-0">
                                        <div className="flex-1 min-w-0">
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
                                        </div>
                                        {(() => {
                                          const canWa = Boolean(buildWhatsAppLink(row.parentPhone));
                                          const isOpening = Boolean(openingWhatsAppRowIds[row.id]);
                                          return (
                                            <button
                                              type="button"
                                              disabled={!canWa || isOpening}
                                              onClick={() =>
                                                void handleOpenParentWhatsApp(row, missingFields)
                                              }
                                              title={
                                                canWa
                                                  ? isIncomplete
                                                    ? 'مراسلة ولي الأمر عبر واتساب برسالة جاهزة ورابط إكمال البيانات'
                                                    : 'مراسلة ولي الأمر عبر واتساب'
                                                  : 'أدخل رقم جوال ولي الأمر أولاً'
                                              }
                                              aria-label="مراسلة ولي الأمر عبر واتساب"
                                              className={`w-8 h-8 shrink-0 rounded-[5px] border inline-flex items-center justify-center transition-all duration-200 ${
                                                canWa
                                                  ? 'bg-[#25D366]/15 border-[#25D366]/45 text-[#128C4A] hover:bg-[#1FA855] hover:border-[#1FA855] hover:text-white active:scale-95'
                                                  : 'bg-transparent border-transparent text-light-on-surface-variant/30 cursor-not-allowed'
                                              }`}
                                            >
                                              {isOpening ? (
                                                <span className="w-3.5 h-3.5 border-2 border-[#128C4A] border-t-transparent rounded-full animate-spin" />
                                              ) : (
                                                <WhatsAppIcon className="w-4 h-4" />
                                              )}
                                            </button>
                                          );
                                        })()}
                                      </div>
                                    ) : (
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </td>

                                  {/* Track */}
                                  <td className="px-1.5 py-1">
                                    {spec.needsTrack ? (
                                      <AppSelect
                                        size="xs"
                                        variant="cell"
                                        searchable={false}
                                        value={row.track || '5 أجزاء'}
                                        onChange={(val) =>
                                          void commitRowPatch(row.id, { track: val })
                                        }
                                        options={trackSelectOptions(row.track)}
                                      />
                                    ) : (
                                      <div className="px-1.5">
                                        <NotNeededCell />
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </React.Fragment>
                          );
                        });
                      })()}
                    </tbody>
                  </table>
                </div>
              </>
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
              placeholder='الصق نص JSON هنا... مثال: [{"name": "أحمد محمد", "role": "طالب", "nationalId": "1012345678", "mosque": "جامع الراجحي"}]'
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

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-body-sm">
                  <div className="p-2 rounded-sm bg-success-container/40 border border-success/30">
                    <span className="text-on-success-container block text-label-sm">
                      مكتمل ومفعّل بالمنصة:
                    </span>
                    <strong className="font-mono text-title-md tabular-nums text-success">
                      {importReport.activatedAccountsCount ?? 0}
                    </strong>
                  </div>
                  <div className="p-2 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant/70">
                    <span className="text-light-on-surface-variant block text-label-sm">
                      صفوف ناقصة (بانتظار الإكمال):
                    </span>
                    <strong className="font-mono text-title-md tabular-nums">
                      {importReport.stagedDraftsCount ?? 0}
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
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-light-outline-variant flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-headline text-title-md sm:text-headline-sm text-light-on-surface">
                  مشاركة الجدول بالصلاحيات (من الأعلى للأقل)
                </h2>
                <p className="text-body-sm text-light-on-surface-variant mt-0.5">
                  اختر الرتبة المشرفة، حدد المساجد للمنسق/الإداري، وحدد صلاحية الرابط أو اجعله مفتوحاً مع إمكانية إغلاقه في أي وقت.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareModalOpen(false)}
                className="p-1.5 rounded-sm text-light-on-surface-variant hover:bg-light-surface-container shrink-0"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            </div>

            <div className="p-3.5 sm:p-5 overflow-y-auto flex flex-col gap-4 sm:gap-5">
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
                    <AppSelect
                      size="sm"
                      searchable={false}
                      value={sharePreset}
                      onChange={setSharePreset}
                      options={EXPIRY_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                    />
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

                          <div className="flex flex-wrap items-center justify-end gap-1.5 w-full sm:w-auto">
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

      {/* Confirm Bulk Delete Modal */}
      {confirmBulkDeleteOpen && selectedVisibleRows.length > 0 && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
        >
          <div className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md max-w-md w-full p-5 flex flex-col gap-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 shrink-0 rounded-full bg-light-error-container text-light-error flex items-center justify-center">
                <span className="material-symbols-outlined text-[22px]">delete_sweep</span>
              </div>
              <div className="min-w-0">
                <h3 className="font-headline text-title-md text-light-on-surface">
                  تأكيد حذف السجلات المحددة
                </h3>
                <p className="text-body-sm text-light-on-surface-variant mt-1">
                  هل أنت متأكد من حذف{' '}
                  <strong>{selectedVisibleRows.length}</strong> سجل دفعة واحدة بشكل نهائي؟
                  {selectedDraftCount > 0 && selectedActiveCount > 0 && (
                    <span className="block mt-1 text-label-sm">
                      ({selectedDraftCount} صف غير مكتمل في الجدول · {selectedActiveCount} حساب مفعّل في المنصة)
                    </span>
                  )}
                </p>
              </div>
            </div>

            <div className="max-h-36 overflow-y-auto rounded-sm border border-light-outline-variant/70 bg-light-surface-container-low/60 p-2.5 flex flex-wrap gap-1.5">
              {selectedVisibleRows.slice(0, 12).map((r) => (
                <span
                  key={r.id}
                  className="px-2 py-0.5 rounded-sm bg-light-surface-container-lowest border border-light-outline-variant text-[12px] text-light-on-surface"
                >
                  {r.name || 'بدون اسم'}
                </span>
              ))}
              {selectedVisibleRows.length > 12 && (
                <span className="px-2 py-0.5 text-[12px] text-light-on-surface-variant font-label">
                  و {selectedVisibleRows.length - 12} آخرين...
                </span>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => setConfirmBulkDeleteOpen(false)}
                className="px-4 py-2 rounded-sm border border-light-outline-variant text-light-on-surface font-label text-label-md disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={bulkDeleting}
                onClick={() => void handleConfirmBulkDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-light-error text-white font-label text-label-md hover:opacity-90 disabled:opacity-60"
              >
                {bulkDeleting && (
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>
                  {bulkDeleting
                    ? 'جارٍ الحذف...'
                    : `نعم، حذف المحدد (${selectedVisibleRows.length})`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Responsive WhatsApp Quick-Send Sheet (Bottom Sheet on Mobile, Centered Modal on Web) */}
      {whatsAppModal && (() => {
        const waBase = buildWhatsAppLink(whatsAppModal.phone);
        const waHref = waBase
          ? `${waBase}?text=${encodeURIComponent(whatsAppDraftMessage)}`
          : '';
        return (
          <div
            dir="rtl"
            role="dialog"
            aria-modal="true"
            aria-label="إرسال رسالة واتساب لولي الأمر"
            onClick={(e) => {
              if (e.target === e.currentTarget) setWhatsAppModal(null);
            }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          >
            <div className="bg-light-surface-container-lowest w-full sm:max-w-lg rounded-t-2xl sm:rounded-xl border border-light-outline-variant overflow-hidden shadow-2xl max-h-[92dvh] flex flex-col">
              {/* Mobile drag indicator */}
              <div className="sm:hidden bg-[#0F7A53] pt-2.5 flex justify-center">
                <span className="w-10 h-1 rounded-full bg-white/35" />
              </div>

              {/* Authentic WhatsApp-inspired Header */}
              <div className="bg-[#0F7A53] text-white px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#25D366] text-white flex items-center justify-center shrink-0 shadow-sm">
                    <WhatsAppIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-headline text-title-sm sm:text-title-md font-bold truncate">
                      مراسلة ولي أمر «{whatsAppModal.row.name || 'الطالب'}»
                    </h3>
                    <p
                      dir="ltr"
                      className="text-[12px] sm:text-label-sm font-mono tabular-nums text-white/90 text-right truncate"
                    >
                      {whatsAppModal.phone}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setWhatsAppModal(null)}
                  aria-label="إغلاق"
                  className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center shrink-0 transition-colors"
                >
                  <span className="material-symbols-outlined text-[19px]">close</span>
                </button>
              </div>

              {/* Body */}
              <div className="p-4 sm:p-5 overflow-y-auto flex flex-col gap-3.5 pb-[max(1rem,env(safe-area-inset-bottom))]">
                {whatsAppModal.missingFields.length > 0 && (
                  <div className="rounded-lg bg-light-error-container/40 border border-light-error/30 px-3 py-2 flex flex-wrap items-center gap-1.5 text-[12px] font-label text-light-error">
                    <span className="material-symbols-outlined text-[16px] shrink-0">
                      edit_note
                    </span>
                    <span>البيانات الناقصة المذكورة في الرسالة:</span>
                    <strong className="font-bold">
                      {whatsAppModal.missingFields.join('، ')}
                    </strong>
                  </div>
                )}

                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="wa-parent-message"
                      className="text-label-sm font-label text-light-on-surface-variant"
                    >
                      نص الرسالة الجاهزة (يمكنك تعديلها قبل الإرسال)
                    </label>
                    {whatsAppDraftMessage !== whatsAppModal.defaultMessage && (
                      <button
                        type="button"
                        onClick={() => setWhatsAppDraftMessage(whatsAppModal.defaultMessage)}
                        className="text-[11px] font-label text-light-primary hover:underline whitespace-nowrap"
                      >
                        استعادة النص الأصلي
                      </button>
                    )}
                  </div>
                  <div className="rounded-xl border border-[#25D366]/35 bg-[#E9F8EE]/60 p-2.5 shadow-inner">
                    <textarea
                      id="wa-parent-message"
                      rows={8}
                      value={whatsAppDraftMessage}
                      onChange={(e) => setWhatsAppDraftMessage(e.target.value)}
                      className="w-full bg-transparent text-body-sm text-light-on-surface leading-relaxed outline-none resize-none"
                    />
                  </div>
                </div>

                {/* Primary Send Action (Real <a> link for seamless Mobile App & WhatsApp Web) */}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-[#1FA855] hover:bg-[#198f48] active:scale-[0.99] text-white font-headline text-base font-bold inline-flex items-center justify-center gap-2.5 shadow-md transition-all"
                  >
                    <WhatsAppIcon className="w-5 h-5" />
                    <span>فتح واتساب وإرسال الرسالة</span>
                  </a>
                )}

                {/* Secondary Copy Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyWhatsAppContent('message')}
                    className={`min-h-[42px] px-3.5 py-2 rounded-lg border font-label text-label-sm inline-flex items-center justify-center gap-1.5 transition-colors ${
                      whatsAppCopiedType === 'message'
                        ? 'bg-success-container text-on-success-container border-success/45'
                        : 'bg-light-surface-container-low hover:bg-light-surface-container border-light-outline-variant text-light-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-[17px]">
                      {whatsAppCopiedType === 'message' ? 'check' : 'content_copy'}
                    </span>
                    <span>
                      {whatsAppCopiedType === 'message' ? 'تم نسخ الرسالة' : 'نسخ الرسالة كاملة'}
                    </span>
                  </button>

                  {whatsAppModal.completionUrl && (
                    <button
                      type="button"
                      onClick={() => void handleCopyWhatsAppContent('link')}
                      className={`min-h-[42px] px-3.5 py-2 rounded-lg border font-label text-label-sm inline-flex items-center justify-center gap-1.5 transition-colors ${
                        whatsAppCopiedType === 'link'
                          ? 'bg-success-container text-on-success-container border-success/45'
                          : 'bg-info-container/60 hover:bg-info-container border-light-primary/25 text-on-info-container'
                      }`}
                    >
                      <span className="material-symbols-outlined text-[17px]">
                        {whatsAppCopiedType === 'link' ? 'check' : 'link'}
                      </span>
                      <span>
                        {whatsAppCopiedType === 'link' ? 'تم نسخ الرابط' : 'نسخ رابط الإكمال فقط'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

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

      <ExistingAccountLinkModal
        open={Boolean(linkContext)}
        match={linkContext?.match || null}
        targetRole={linkContext?.targetRole || 'teacher'}
        targetMosqueNames={
          linkContext
            ? linkContext.mosqueIds
                .map((mid) => mosqueMap.get(mid)?.name || '')
                .filter(Boolean)
            : []
        }
        pendingName={linkContext?.pendingName || ''}
        pendingPhone={linkContext?.pendingPhone || ''}
        isBusy={linkBusy}
        onCancel={() => setLinkContext(null)}
        onConfirm={handleConfirmLinkExisting}
      />
    </div>
  );
};
