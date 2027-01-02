import React, { useEffect, useMemo, useState } from 'react';
import {
  circlesAvailableForScope,
  circlesForMosque,
  fetchPersonActionUrl,
  knownCreatorScope,
  mosquesForComplex,
  preselectSingleScopeOptions,
  registrationScopeDialogReady,
  fetchScopedRegistrationUrl,
  findMotherPersonId,
  getMotherSyncConfig,
  mergeCreatorScope,
  registrationRolesForSection,
  registrationScopeDialogFields,
  registrationScopeFields,
  requiredRegistrationScopeFields,
  scopedRegisterUrl,
  validateRegistrationScope,
  type FixedRoleInviteScope,
  type MotherInviteCreator,
  type RegistrationFixedRole,
  type RegistrationLinkSection,
  type RegistrationScopeField,
} from '../lib/motherSync';
import { MOTHER_CREATOR_STORAGE_KEY, useMotherSyncState } from '../hooks/useMotherSync';
import {
  fetchMotherScopeList,
  mergeScopeLists,
  syncedStructureLists,
  type MotherStructureLists,
} from '../lib/motherStructure';
import { useRobustCopy } from './ManualCopyDialog';

/**
 * «القاعدة الأساسية» person buttons — the ONLY way people are registered /
 * identity-edited / disabled from Yawm.
 *
 *  - RegistrationLinksPanel: SECTION-ONLY direct links — students
 *    section only the student link, teachers only the teacher link,
 *    staff/supervisors only staff links; the full all-links panel only
 *    on the accounts page for the platform manager. Always intersected
 *    with the creator's caps. Pressing فتح/نسخ when the mosque (or
 *    complex/circle) must be specified opens a themed in-platform
 *    dialog («حدد المسجد للذين سيسجلون من هذا الرابط») with themed
 *    custom dropdowns — never a native browser select — then
 *    copies/opens the link scoped to the chosen place.
 *  - Create («تسجيل طالب»/«إضافة حساب»): same scoped invite, optionally
 *    fixed to one role; opens the register page (no role choice there
 *    when fixed).
 *  - NO silent generic fallback: if scoped invite creation fails, the
 *    REAL error is shown (inline alert + onError/onNotice) and nothing
 *    is copied or opened — never the generic register page.
 *  - Edit/disable: request a SIGNED token URL from القاعدة الأساسية
 *    (POST person-action) and open it directly — no mother login. If
 *    token creation fails the REAL error is shown and nothing opens
 *    (never the login page silently); a person who is not in
 *    القاعدة الأساسية gets a clear message saying so.
 * Creator identity comes from the session snapshot App stores after login
 * (name/mobile/nationalId/role/complex/mosque/circle — sent in full for
 * every account type); scope props only fill fields the creator lacks.
 * returnUrl is always the full current URL incl. ?tab=… state, and
 * registration links open the mother /register directly with no
 * creator-attribution text (never shown).
 */

export interface MotherScopeProps {
  complexId?: string | null;
  complexName?: string | null;
  mosqueId?: string | null;
  mosqueName?: string | null;
  circleId?: string | null;
  circleName?: string | null;
}

export interface RegistrationScopeLists {
  /** Local lists for the scope dialog (cascading complex→mosque→circle). */
  complexes?: RegistrationScopeOption[];
  mosques?: RegistrationScopeOption[];
  circles?: RegistrationScopeOption[];
  onComplexChange?: (complexId: string) => void;
}

interface MotherLinkButtonsProps extends MotherScopeProps, RegistrationScopeLists {
  personId?: string | null;
  nationalId?: string | null;
  phone?: string | null;
  personName?: string | null;
  baseUrl?: string;
  hideCreate?: boolean;
  createLabel?: string;
  editLabel?: string;
  disableLabel?: string;
  showPersonActions?: boolean;
  /** Fix the create link to this single role (no choice on register). */
  fixedRole?: RegistrationFixedRole | null;
  /** Real invite-creation error (also shown inline); no generic fallback. */
  onError?: (message: string) => void;
  className?: string;
}

const baseBtn =
  'inline-flex min-h-[40px] max-w-full max-sm:flex-1 items-center justify-center gap-1.5 px-3 sm:px-4 py-2 rounded-sm font-label text-label-md leading-snug text-center transition-colors touch-manipulation';
const primaryBtn = `${baseBtn} bg-light-primary text-light-on-primary hover:bg-light-primary-container`;
const ghostBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface hover:bg-light-surface-container-low`;
const dangerBtn = `${baseBtn} border border-light-error/40 text-light-error hover:bg-light-error/10`;
const disabledBtn = `${baseBtn} border border-light-outline-variant text-light-on-surface-variant cursor-not-allowed opacity-60`;

/** «بانتظار الاعتماد» only — active people carry no source badge. */
export const MotherStatusBadge: React.FC<{
  motherStatus?: 'pending' | 'active' | 'disabled' | null;
  fromMother?: boolean;
  className?: string;
}> = ({ motherStatus, className = '' }) => {
  if (motherStatus !== 'pending') return null;
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full bg-warning-container px-2 py-0.5 text-label-sm font-label text-on-warning-container ${className}`}>
      بانتظار الاعتماد
    </span>
  );
};

/**
 * Logged-in creator snapshot (session) completed with the screen scope —
 * shared by the registration links and «تعطيل المحدد» so both send the
 * same full creator payload to القاعدة الأساسية.
 */
export function readMotherCreator(scope: MotherScopeProps): MotherInviteCreator {
  let stored: MotherInviteCreator = {};
  try {
    const raw = window.sessionStorage.getItem(MOTHER_CREATOR_STORAGE_KEY);
    if (raw) stored = JSON.parse(raw) as MotherInviteCreator;
  } catch {
    stored = {};
  }
  // Creator payload sends complex/mosque/circle name+id pairs together
  // for server auto-resolution: the screen/dialog scope completes an
  // incomplete creator pair (e.g. mosque id without its name) without
  // ever pairing one place's id with another place's name.
  return mergeCreatorScope(
    { ...stored, mobile: stored.mobile ?? stored.phone ?? null },
    scope,
  );
}

// Scope-list (real complexes->mosques->circles from القاعدة الأساسية)
// is cached briefly per session; every registration dialog shares it.
let scopeListCache: { at: number; lists: MotherStructureLists } | null = null;
let scopeListInFlight: Promise<MotherStructureLists> | null = null;

function loadMotherScopeList(): Promise<MotherStructureLists> {
  if (scopeListCache && Date.now() - scopeListCache.at < 60_000) {
    return Promise.resolve(scopeListCache.lists);
  }
  if (!scopeListInFlight) {
    scopeListInFlight = fetchMotherScopeList(readMotherCreator({}))
      .then((lists) => {
        scopeListCache = { at: Date.now(), lists };
        return lists;
      })
      .finally(() => {
        scopeListInFlight = null;
      });
  }
  return scopeListInFlight;
}

/**
 * Effective scope-dialog lists: the REAL structure of القاعدة
 * الأساسية (structure-action scope-list) first — so the admin dialog
 * lists the mosques of the chosen complex as they are in the mother —
 * with synced structure.* events + the screen's local lists as
 * fallback/filler when the scope-list call fails or is incomplete.
 * Disabled places never appear; duplicates collapse.
 */
function useEffectiveScopeLists(
  local: RegistrationScopeLists,
  enabled: boolean,
): RegistrationScopeLists {
  const syncState = useMotherSyncState();
  const [motherLists, setMotherLists] = useState<MotherStructureLists | null>(
    scopeListCache?.lists ?? null,
  );
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    loadMotherScopeList()
      .then((lists) => {
        if (!cancelled && (lists.complexes.length || lists.mosques.length)) {
          setMotherLists(lists);
        }
      })
      .catch(() => {
        // Fallback below (synced structure events + local) stays live.
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);
  const synced = syncedStructureLists(syncState);
  const fallback = mergeScopeLists(synced, {
    complexes: local.complexes ?? [],
    mosques: local.mosques ?? [],
    circles: local.circles ?? [],
  });
  const effective = motherLists ? mergeScopeLists(motherLists, fallback) : fallback;
  return {
    complexes: effective.complexes,
    mosques: effective.mosques,
    circles: effective.circles,
    onComplexChange: local.onComplexChange,
  };
}

function inviteScopeOf(
  scope: MotherScopeProps,
  fixedRole?: RegistrationFixedRole | null,
): FixedRoleInviteScope {
  return {
    fixedRole: fixedRole ?? null,
    scopeComplexId:
      !fixedRole || registrationScopeFields(fixedRole).includes('complex')
        ? scope.complexId ?? null
        : null,
    scopeComplexName:
      !fixedRole || registrationScopeFields(fixedRole).includes('complex')
        ? scope.complexName ?? null
        : null,
    scopeMosqueId:
      !fixedRole || registrationScopeFields(fixedRole).includes('mosque')
        ? scope.mosqueId ?? null
        : null,
    scopeMosqueName:
      !fixedRole || registrationScopeFields(fixedRole).includes('mosque')
        ? scope.mosqueName ?? null
        : null,
    // Smart scope per target role (admin: no circle; parent: mosque only;
    // complex manager: complex only; platform manager: no scope…).
    scopeCircleId:
      !fixedRole || registrationScopeFields(fixedRole).includes('circle')
        ? scope.circleId ?? null
        : null,
    scopeCircleName:
      !fixedRole || registrationScopeFields(fixedRole).includes('circle')
        ? scope.circleName ?? null
        : null,
  };
}

// Scoped links are cached per creator+role+scope for the session (10 minutes).
const inviteCache = new Map<string, { url: string; at: number }>();

/** Throws the real error on failure — callers must show it, never fall back. */
export async function getScopedInviteUrl(
  scope: MotherScopeProps,
  fixedRole?: RegistrationFixedRole | null,
): Promise<string> {
  const creator = readMotherCreator(scope);
  // Exact return screen + direct mother /register (no intermediate page,
  // no attribution): normalize whatever invite URL comes back.
  const returnUrl = typeof window !== 'undefined' ? window.location.href : '';
  const invite = { ...inviteScopeOf(scope, fixedRole), returnUrl };
  const key = JSON.stringify({ creator, invite });
  const cached = inviteCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.url;
  const raw = await fetchScopedRegistrationUrl(creator, { invite });
  const url = scopedRegisterUrl(raw, getMotherSyncConfig().baseUrl, returnUrl);
  inviteCache.set(key, { url, at: Date.now() });
  return url;
}

const errorText = (e: unknown): string =>
  e instanceof Error && e.message
    ? e.message
    : 'تعذّر إنشاء رابط التسجيل من القاعدة الأساسية.';

const ErrorAlert: React.FC<{ text: string | null }> = ({ text }) =>
  text ? (
    <span
      role="alert"
      className="block w-full rounded-sm border border-light-error/40 bg-light-error/10 px-3 py-2 text-body-sm text-light-error"
    >
      {text}
    </span>
  ) : null;

export const MotherLinkButtons: React.FC<MotherLinkButtonsProps> = ({
  personId = null,
  nationalId = null,
  phone = null,
  personName = null,
  baseUrl,
  hideCreate = false,
  createLabel = 'تسجيل طالب',
  editLabel = 'تعديل',
  disableLabel = 'تعطيل',
  showPersonActions = false,
  fixedRole = null,
  onError,
  className = '',
  complexId,
  complexName,
  mosqueId,
  mosqueName,
  circleId,
  circleName,
  complexes,
  mosques,
  circles,
  onComplexChange,
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const configured = Boolean(base);
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';
  const [, setResolveTick] = useState(0);
  useEffect(() => {
    if (personId) return;
    const bump = () => setResolveTick((t) => t + 1);
    const timers = [setTimeout(bump, 2500), setTimeout(bump, 7000)];
    window.addEventListener('storage', bump);
    window.addEventListener('mother-sync-updated', bump);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener('storage', bump);
      window.removeEventListener('mother-sync-updated', bump);
    };
  }, [personId, nationalId, phone, personName]);
  const resolvedId =
    personId || findMotherPersonId({ nationalId, phone, name: personName });
  // No role gate on edit/disable: a legacy/cancelled-role account
  // (viewer/display/judge/mosque_admin) keeps its «تعطيل» button and is
  // disabled in القاعدة الأساسية like everyone else.
  const showActions =
    showPersonActions || Boolean(resolvedId) || Boolean(nationalId || phone || personName);
  const who = personName ? `«${personName}»` : 'هذا الشخص';
  const editTitle = `تعديل بيانات ${who} في القاعدة الأساسية`;
  const disableTitle = `تعطيل ${who} في القاعدة الأساسية`;
  const [actionBusy, setActionBusy] = useState<'edit' | 'disable' | null>(null);

  const [inviteError, setInviteError] = useState<string | null>(null);
  const [scopeDialog, setScopeDialog] = useState<ScopeDialogState | null>(null);
  const effectiveLists = useEffectiveScopeLists(
    { complexes, mosques, circles, onComplexChange },
    !hideCreate,
  );
  const executeOpenRegister = async (linkScope: MotherScopeProps) => {
    // Open synchronously so popup blockers allow it, then navigate ONLY
    // to the scoped invite. On failure: close the blank tab and show
    // the real error — the generic register page is never opened.
    const win = window.open('', '_blank');
    setInviteError(null);
    try {
      const invite = await getScopedInviteUrl(linkScope, fixedRole);
      const target = scopedRegisterUrl(invite, base, currentUrl);
      if (win) {
        win.opener = null;
        win.location.href = target;
      } else {
        window.open(target, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      win?.close();
      const message = errorText(e);
      setInviteError(message);
      onError?.(message);
    }
  };
  const openRegister = () => {
    // Same scope flow as the panel: known scope (screen or the
    // creator's own unique complex/mosque/circle) is locked and never
    // asked; unknown scope is chosen in the themed dialog BEFORE the
    // link is generated (e.g. platform manager adding a complex
    // manager chooses the complex; an admin registering a student
    // chooses the circle when his mosque has circles).
    const creator = readMotherCreator({});
    const scope = knownScopeFor(
      { complexId, complexName, mosqueId, mosqueName, circleId, circleName },
      creator,
    );
    const lists: RegistrationScopeLists = {
      ...effectiveLists,
      mosques: restrictMosquesForCreator(creator, effectiveLists.mosques),
    };
    if (fixedRole) {
      const planned = planScopeDialog('open', fixedRole, createLabel, scope, lists);
      if (planned) {
        if (planned.draft.complexId) onComplexChange?.(planned.draft.complexId);
        setScopeDialog(planned);
        return;
      }
      const scopeError = validateRegistrationScope(fixedRole, scope, {
        circlesAvailable: circlesAvailableForScope(fixedRole, scope, effectiveLists.circles),
      });
      if (scopeError) {
        setInviteError(scopeError);
        onError?.(scopeError);
        return;
      }
    }
    void executeOpenRegister(scope);
  };

  const openPersonAction = async (forAction: 'edit' | 'disable') => {
    if (actionBusy) return;
    // Open synchronously so popup blockers allow it, then navigate ONLY
    // to the signed URL. On failure: close the blank tab and show the
    // real error — the mother login page is never opened silently.
    const win = window.open('', '_blank');
    setActionBusy(forAction);
    setInviteError(null);
    try {
      const url = await fetchPersonActionUrl({
        personId: resolvedId,
        nationalId,
        mobile: phone,
        name: personName,
        forAction,
        returnUrl: window.location.href,
      });
      if (win) {
        win.opener = null;
        win.location.href = url;
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      win?.close();
      const message = errorText(e);
      setInviteError(message);
      onError?.(message);
    } finally {
      setActionBusy(null);
    }
  };

  const link = (href: string, label: string, cls: string, icon?: string, title?: string) =>
    configured ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls} title={title}>
        {icon && <span className="material-symbols-outlined text-[18px] shrink-0">{icon}</span>}
        <span className="min-w-0">{label}</span>
      </a>
    ) : (
      <span className={disabledBtn} title="لم يُضبط رابط القاعدة الأساسية بعد">
        {icon && <span className="material-symbols-outlined text-[18px] shrink-0">{icon}</span>}
        <span className="min-w-0">{label}</span>
      </span>
    );

  return (
    <span
      className={`flex max-w-full min-w-0 flex-wrap items-center gap-2 max-sm:flex-1 ${className}`}
      dir="rtl"
    >
      {!hideCreate &&
        (configured ? (
          <button type="button" onClick={openRegister} className={primaryBtn}>
            <span className="material-symbols-outlined text-[18px] shrink-0">person_add</span>
            <span className="min-w-0">{createLabel}</span>
          </button>
        ) : (
          link('', createLabel, primaryBtn, 'person_add')
        ))}
      {showActions && (
        <button
          type="button"
          disabled={Boolean(actionBusy)}
          onClick={() => void openPersonAction('edit')}
          className={`${ghostBtn} ${actionBusy ? 'opacity-60 cursor-not-allowed' : ''}`}
          title={editTitle}
        >
          <span className="min-w-0">{actionBusy === 'edit' ? 'جارٍ الفتح…' : editLabel}</span>
        </button>
      )}
      {showActions && (
        <button
          type="button"
          disabled={Boolean(actionBusy)}
          onClick={() => void openPersonAction('disable')}
          className={`${dangerBtn} ${actionBusy ? 'opacity-60 cursor-not-allowed' : ''}`}
          title={disableTitle}
        >
          <span className="min-w-0">{actionBusy === 'disable' ? 'جارٍ الفتح…' : disableLabel}</span>
        </button>
      )}
      <ErrorAlert text={inviteError} />
      {scopeDialog && (
        <RegistrationScopeDialog
          dialog={scopeDialog}
          lists={{
            ...effectiveLists,
            mosques: restrictMosquesForCreator(readMotherCreator({}), effectiveLists.mosques),
          }}
          busy={false}
          onDraft={(draft) => setScopeDialog((d) => (d ? { ...d, draft } : d))}
          onConfirm={() => {
            const draft = scopeDialog.draft;
            setScopeDialog(null);
            void executeOpenRegister(draft);
          }}
          onCancel={() => setScopeDialog(null)}
        />
      )}
    </span>
  );
};

/**
 * «رابط التسجيل»: copies the logged-in user's SCOPED registration link.
 * On failure nothing is copied and the real error is shown/reported —
 * never the generic open link.
 */
export const MotherRegistrationLinkButton: React.FC<
  MotherScopeProps & RegistrationScopeLists & {
    baseUrl?: string;
    label?: string;
    className?: string;
    fixedRole?: RegistrationFixedRole | null;
    onCopied?: (scoped: boolean) => void;
    onError?: (message: string) => void;
  }
> = ({ baseUrl, label = 'رابط التسجيل', className = '', fixedRole = null, onCopied, onError, complexId, complexName, mosqueId, mosqueName, circleId, circleName, complexes, mosques, circles, onComplexChange }) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const { copy: copyRobust, manualCopyDialog } = useRobustCopy();
  const [scopeDialog, setScopeDialog] = useState<ScopeDialogState | null>(null);
  const effectiveLists = useEffectiveScopeLists(
    { complexes, mosques, circles, onComplexChange },
    true,
  );
  const executeCopy = async (linkScope: MotherScopeProps) => {
    setBusy(true);
    setInviteError(null);
    try {
      const url = await getScopedInviteUrl(linkScope, fixedRole);
      // Clipboard -> execCommand -> themed «انسخ يدويًا» dialog; the
      // manual dialog is the feedback, not an error.
      if (await copyRobust(url, label)) {
        setCopied(true);
        onCopied?.(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (e) {
      const message = errorText(e);
      setInviteError(message);
      onError?.(message);
    } finally {
      setBusy(false);
    }
  };
  const copy = () => {
    if (busy) return;
    if (!base) {
      const message = 'لم يُضبط رابط القاعدة الأساسية بعد، فلا يمكن إنشاء رابط التسجيل.';
      setInviteError(message);
      onError?.(message);
      return;
    }
    // Known scope locked/never asked; unknown scope chosen in the
    // themed dialog before the link is generated.
    const creator = readMotherCreator({});
    const scope = knownScopeFor(
      { complexId, complexName, mosqueId, mosqueName, circleId, circleName },
      creator,
    );
    if (fixedRole) {
      const planned = planScopeDialog('copy', fixedRole, label, scope, {
        ...effectiveLists,
        mosques: restrictMosquesForCreator(creator, effectiveLists.mosques),
      });
      if (planned) {
        if (planned.draft.complexId) onComplexChange?.(planned.draft.complexId);
        setScopeDialog(planned);
        return;
      }
      const scopeError = validateRegistrationScope(fixedRole, scope, {
        circlesAvailable: circlesAvailableForScope(fixedRole, scope, effectiveLists.circles),
      });
      if (scopeError) {
        setInviteError(scopeError);
        onError?.(scopeError);
        return;
      }
    }
    void executeCopy(scope);
  };
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={copy}
        disabled={!base || busy}
        title={base ? 'نسخ رابط التسجيل' : 'لم يُضبط رابط القاعدة الأساسية بعد'}
        className={`${ghostBtn} ${!base || busy ? 'opacity-60 cursor-not-allowed' : ''} ${className}`}
      >
        <span className="material-symbols-outlined text-[18px] shrink-0">{copied ? 'check' : 'link'}</span>
        <span className="min-w-0">{copied ? 'تم النسخ' : label}</span>
      </button>
      <ErrorAlert text={inviteError} />
      {manualCopyDialog}
      {scopeDialog && (
        <RegistrationScopeDialog
          dialog={scopeDialog}
          lists={{
            ...effectiveLists,
            mosques: restrictMosquesForCreator(readMotherCreator({}), effectiveLists.mosques),
          }}
          busy={busy}
          onDraft={(draft) => setScopeDialog((d) => (d ? { ...d, draft } : d))}
          onConfirm={() => {
            const draft = scopeDialog.draft;
            setScopeDialog(null);
            void executeCopy(draft);
          }}
          onCancel={() => setScopeDialog(null)}
        />
      )}
    </span>
  );
};

/* ------------------------------------------------------------------ */
/* روابط التسجيل حسب القسم — section-only links + scope dialog        */
/* ------------------------------------------------------------------ */

export interface RegistrationScopeOption {
  id: string;
  name: string;
  complexId?: string | null;
  mosqueId?: string | null;
}

export interface RegistrationLinksPanelProps extends MotherScopeProps {
  baseUrl?: string;
  /**
   * Screen section this panel belongs to — decides WHICH links show:
   * students only the student link, teachers only the teacher link,
   * staff only staff links (supervisors edu/admin + coordinators +
   * admins), accounts the full panel (platform manager only).
   * Defaults to 'accounts' so an unsectioned panel never leaks the
   * all-links list to a non-platform-manager.
   */
  section?: RegistrationLinkSection;
  /** Local lists for the scope dialog (platform/complex manager). */
  complexes?: RegistrationScopeOption[];
  mosques?: RegistrationScopeOption[];
  circles?: RegistrationScopeOption[];
  /** Further restrict to these roles (still intersected with section + caps). */
  roles?: RegistrationFixedRole[];
  /** Called with the picked complex (e.g. to lazy-load its mosques). */
  onComplexChange?: (complexId: string) => void;
  onCopied?: (scoped: boolean, linkLabel: string) => void;
  onNotice?: (text: string) => void;
  onError?: (message: string) => void;
  className?: string;
}

const SECTION_TITLES: Record<RegistrationLinkSection, string> = {
  students: 'رابط تسجيل الطلاب',
  teachers: 'رابط تسجيل المعلمين',
  staff: 'روابط تسجيل المشرفين والمنسقين والإداريين',
  accounts: 'روابط التسجيل',
};

const FIELD_LABELS: Record<RegistrationScopeField, string> = {
  complex: 'المجمع',
  mosque: 'المسجد',
  circle: 'الحلقة',
};

/**
 * Themed custom dropdown (قائمة بثيم المنصة) — a button + listbox in
 * the platform colours, NEVER a native browser <select>.
 */
const ThemedScopeSelect: React.FC<{
  label: string;
  value: string;
  options: RegistrationScopeOption[];
  placeholder: string;
  optionalLabel?: string;
  disabled?: boolean;
  onChange: (id: string) => void;
}> = ({ label, value, options, placeholder, optionalLabel, disabled, onChange }) => {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.id === value) ?? null;
  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="font-label text-label-md text-light-on-surface-variant">{label}</span>
      <div className="relative min-w-0">
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={label}
          onClick={() => setOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false);
          }}
          className={`flex min-h-[48px] w-full min-w-0 items-center justify-between gap-2 rounded-sm border px-3 py-2 text-right font-label text-label-md transition-colors touch-manipulation ${
            open
              ? 'border-light-primary bg-light-primary/10 text-light-on-surface'
              : 'border-light-outline-variant bg-light-surface-container-lowest text-light-on-surface hover:border-light-primary'
          } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
        >
          <span className={`min-w-0 truncate ${selected ? '' : 'text-light-on-surface-variant'}`}>
            {selected ? selected.name : value === '' && optionalLabel ? optionalLabel : placeholder}
          </span>
          <span className="material-symbols-outlined shrink-0 text-[20px] text-light-primary">
            {open ? 'expand_less' : 'expand_more'}
          </span>
        </button>
        {open && !disabled && (
          <ul
            role="listbox"
            aria-label={label}
            className="absolute inset-x-0 top-full z-20 mt-1 max-h-60 overflow-y-auto rounded-sm border border-light-outline-variant bg-light-surface-container-lowest py-1 shadow-lg"
          >
            {optionalLabel && (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === ''}
                  onClick={() => choose('')}
                  className={`flex min-h-[44px] w-full items-center px-3 py-2 text-right font-label text-label-md touch-manipulation ${
                    value === ''
                      ? 'bg-light-primary text-light-on-primary'
                      : 'text-light-on-surface-variant hover:bg-light-primary/10'
                  }`}
                >
                  {optionalLabel}
                </button>
              </li>
            )}
            {options.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={value === option.id}
                  onClick={() => choose(option.id)}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-right font-label text-label-md touch-manipulation ${
                    value === option.id
                      ? 'bg-light-primary text-light-on-primary'
                      : 'text-light-on-surface hover:bg-light-primary/10'
                  }`}
                >
                  <span className="min-w-0 truncate">{option.name}</span>
                  {value === option.id && (
                    <span className="material-symbols-outlined shrink-0 text-[18px]">check</span>
                  )}
                </button>
              </li>
            ))}
            {!options.length && !optionalLabel && (
              <li className="px-3 py-3 text-body-sm text-light-on-surface-variant">
                لا توجد خيارات متاحة بعد
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
};

interface ScopeDialogState {
  action: 'copy' | 'open';
  fixedRole: RegistrationFixedRole;
  linkLabel: string;
  fields: RegistrationScopeField[];
  draft: MotherScopeProps;
}


/**
 * Mosque options restricted to the creator's own mosques when he is
 * mosque-scoped (supervisor/coordinator/admin/teacher with assigned
 * mosques): he chooses among HIS mosques, never another's. Platform /
 * complex managers keep the full list of the chosen complex.
 */
function restrictMosquesForCreator(
  creator: MotherInviteCreator,
  mosques?: RegistrationScopeOption[],
): RegistrationScopeOption[] | undefined {
  const role = String(creator.role ?? creator.primaryRole ?? '').trim().toLowerCase();
  const scoped = ['edu_supervisor', 'edu_admin', 'admin_supervisor', 'supervisor',
    'edu_coordinator', 'coordinator', 'admin_staff', 'admin', 'teacher'].includes(role);
  const ids = [...new Set((creator.mosqueIds ?? []).filter(Boolean))];
  if (!scoped || !ids.length || !mosques) return mosques;
  // Creator mosque ids are LOCAL ids; the scope-list carries mother
  // ids for the same mosques — match by id OR by the creator's mosque
  // name. If neither matches (id spaces fully disjoint), keep the
  // real list rather than an empty/wrong one: القاعدة الأساسية caps
  // the link to the creator's scope server-side either way.
  const creatorMosqueName = String(creator.mosqueName ?? '').trim();
  const restricted = mosques.filter(
    (m) => ids.includes(m.id) || (creatorMosqueName && m.name === creatorMosqueName),
  );
  return restricted.length ? restricted : mosques;
}

/**
 * Decide the scope dialog for one link press: scope already known
 * (screen-locked or the creator's own unique complex/mosque/circle)
 * is auto-filled and never asked; unknown required scope opens the
 * themed dialog BEFORE the link is generated, with single options
 * preselected (still shown). Null = generate immediately.
 */
function planScopeDialog(
  action: 'copy' | 'open',
  fixedRole: RegistrationFixedRole,
  linkLabel: string,
  scope: MotherScopeProps,
  lists: RegistrationScopeLists,
): ScopeDialogState | null {
  const circlesAvailable = circlesAvailableForScope(fixedRole, scope, lists.circles);
  const fields = registrationScopeDialogFields(fixedRole, scope, { circlesAvailable });
  if (!fields.length) return null;
  const draft = preselectSingleScopeOptions(
    {
      complexId: scope.complexId ?? null,
      complexName: scope.complexName ?? null,
      mosqueId: scope.mosqueId ?? null,
      mosqueName: scope.mosqueName ?? null,
      circleId: scope.circleId ?? null,
      circleName: scope.circleName ?? null,
    },
    fields,
    lists,
  );
  return { action, fixedRole, linkLabel, fields, draft };
}

/** Known scope = screen props first, then the creator's own account. */
function knownScopeFor(
  props: MotherScopeProps,
  creator: MotherInviteCreator,
): MotherScopeProps {
  const known = knownCreatorScope(creator);
  return {
    complexId: props.complexId ?? known.complexId,
    complexName: props.complexName ?? known.complexName,
    mosqueId: props.mosqueId ?? known.mosqueId,
    mosqueName: props.mosqueName ?? known.mosqueName,
    circleId: props.circleId ?? known.circleId,
    circleName: props.circleName ?? known.circleName,
  };
}

/**
 * Themed in-platform scope dialog («حدد المجمع/المسجد/الحلقة للذين
 * سيسجلون من هذا الرابط»): cascading custom dropdowns — mosques of
 * the chosen complex, circles of the chosen mosque; a mosque with no
 * circles skips the circle step; known scope is shown locked, never
 * asked; a single option is preselected and shown.
 */
function RegistrationScopeDialog({
  dialog,
  lists,
  busy,
  onDraft,
  onConfirm,
  onCancel,
}: {
  dialog: ScopeDialogState;
  lists: RegistrationScopeLists;
  busy: boolean;
  onDraft: (draft: MotherScopeProps) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { complexes, circles, onComplexChange } = lists;
  const mosques = lists.mosques;
  const required = requiredRegistrationScopeFields(dialog.fixedRole);
  const dialogMosques = mosquesForComplex(mosques, dialog.draft.complexId);
  const dialogCircles = circlesForMosque(circles, dialog.draft.mosqueId, dialog.draft.complexId);
  const ready = registrationScopeDialogReady(dialog.fixedRole, dialog.draft, dialog.fields, circles);
  const title = dialog.fields.includes('mosque')
    ? 'حدد المسجد للذين سيسجلون من هذا الرابط'
    : dialog.fields.includes('complex')
      ? 'حدد المجمع للذين سيسجلون من هذا الرابط'
      : 'حدد الحلقة للذين سيسجلون من هذا الرابط';
  // Lists may lazy-load after the dialog opens (platform manager):
  // preselect a single option as soon as it becomes the only one.
  // Known scope may carry LOCAL ids while the scope-list carries
  // mother ids for the same places: remap by unique name so the
  // cascading lists (mosques of the chosen complex, circles of the
  // chosen mosque) are the real ones and the invite sends mother ids.
  useEffect(() => {
    const remap = (
      draft: MotherScopeProps,
      field: 'complex' | 'mosque' | 'circle',
      options: RegistrationScopeOption[] | undefined,
    ): MotherScopeProps => {
      const id = draft[`${field}Id`];
      const name = draft[`${field}Name`];
      if (!id || !name || !options?.length) return draft;
      if (options.some((o) => o.id === id)) return draft;
      const matches = options.filter((o) => o.name === name);
      return matches.length === 1 ? { ...draft, [`${field}Id`]: matches[0].id } : draft;
    };
    let draft = dialog.draft;
    draft = remap(draft, 'complex', complexes);
    draft = remap(draft, 'mosque', mosques);
    draft = remap(draft, 'circle', circles);
    const next = preselectSingleScopeOptions(draft, dialog.fields, lists);
    if (JSON.stringify(next) !== JSON.stringify(dialog.draft)) onDraft(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complexes, mosques, circles]);
  const lockedParts = registrationScopeFields(dialog.fixedRole)
    .filter((f) => !dialog.fields.includes(f))
    .map((f) => {
      const value = f === 'complex' ? dialog.draft.complexName
        : f === 'mosque' ? dialog.draft.mosqueName : dialog.draft.circleName;
      return value ? `${FIELD_LABELS[f]}: ${value}` : null;
    })
    .filter(Boolean) as string[];
  const setDraft = (patch: Partial<MotherScopeProps>) => {
    const merged = { ...dialog.draft, ...patch };
    onDraft(preselectSingleScopeOptions(merged, dialog.fields, lists));
  };
  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-3 sm:items-center"
      dir="rtl"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="flex max-h-[90vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-md border border-light-outline-variant bg-light-surface-container-lowest p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-headline text-headline-sm text-light-on-surface">{title}</h3>
            <p className="mt-1 text-body-sm text-light-on-surface-variant">
              {dialog.linkLabel} — سيُربط الرابط بالمكان الذي تختاره هنا.
            </p>
            {lockedParts.length > 0 && (
              <p className="mt-1 text-body-sm font-label text-light-primary">
                {lockedParts.join(' — ')} (محدد مسبقًا)
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="إغلاق"
            onClick={onCancel}
            className="inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-sm text-light-on-surface-variant hover:bg-light-surface-container-low touch-manipulation"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        {dialog.fields.includes('complex') && (
          <ThemedScopeSelect
            label={required.includes('complex') ? 'المجمع (إلزامي)' : 'المجمع (اختياري)'}
            value={dialog.draft.complexId ?? ''}
            options={complexes ?? []}
            placeholder="اختر المجمع"
            optionalLabel={required.includes('complex') ? undefined : 'بدون مجمع محدد'}
            onChange={(id) => {
              const found = (complexes ?? []).find((c) => c.id === id);
              setDraft({
                complexId: id || null,
                complexName: found?.name ?? null,
                mosqueId: null,
                mosqueName: null,
                circleId: null,
                circleName: null,
              });
              if (id) onComplexChange?.(id);
            }}
          />
        )}
        {dialog.fields.includes('mosque') && (
          <ThemedScopeSelect
            label={required.includes('mosque') ? 'المسجد (إلزامي)' : 'المسجد (اختياري)'}
            value={dialog.draft.mosqueId ?? ''}
            options={dialogMosques}
            placeholder={
              dialog.fields.includes('complex') && !dialog.draft.complexId
                ? 'اختر المجمع أولًا'
                : dialogMosques.length
                  ? 'اختر المسجد'
                  : 'جارٍ تحميل المساجد…'
            }
            optionalLabel={required.includes('mosque') ? undefined : 'بدون مسجد محدد'}
            disabled={dialog.fields.includes('complex') && !dialog.draft.complexId}
            onChange={(id) => {
              const found = dialogMosques.find((m) => m.id === id);
              setDraft({
                mosqueId: id || null,
                mosqueName: found?.name ?? null,
                circleId: null,
                circleName: null,
              });
            }}
          />
        )}
        {dialog.fields.includes('circle') &&
          // Mosque chosen and it has NO circles: the circle step is
          // skipped entirely (nothing garbled/empty shown).
          !(dialog.draft.mosqueId && dialogCircles.length === 0) && (
            <ThemedScopeSelect
              label="الحلقة (إلزامي)"
              value={dialog.draft.circleId ?? ''}
              options={dialogCircles}
              placeholder={
                dialog.fields.includes('mosque') && !dialog.draft.mosqueId
                  ? 'اختر المسجد أولًا'
                  : 'اختر الحلقة'
              }
              disabled={dialog.fields.includes('mosque') && !dialog.draft.mosqueId}
              onChange={(id) => {
                const found = dialogCircles.find((c) => c.id === id);
                setDraft({ circleId: id || null, circleName: found?.name ?? null });
              }}
            />
          )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!ready || busy}
            onClick={onConfirm}
            className={`${primaryBtn} flex-1 ${!ready || busy ? 'opacity-60 cursor-not-allowed' : ''}`}
          >
            <span className="material-symbols-outlined text-[18px] shrink-0">
              {dialog.action === 'copy' ? 'link' : 'open_in_new'}
            </span>
            <span>{dialog.action === 'copy' ? 'نسخ الرابط' : 'فتح الرابط'}</span>
          </button>
          <button type="button" onClick={onCancel} className={`${ghostBtn} flex-1`}>
            <span>إلغاء</span>
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Section-only registration links. Copy/open request a fixed-role
 * invite from القاعدة الأساسية (return = full current URL incl. the
 * exact tab); when the mosque/complex/circle must be specified and is
 * not yet, a themed dialog asks first and the link is then
 * copied/opened scoped to the chosen place (name+id). Failure shows
 * the REAL error and copies/opens nothing — no generic fallback.
 */
export const RegistrationLinksPanel: React.FC<RegistrationLinksPanelProps> = ({
  baseUrl,
  section = 'accounts',
  complexes,
  mosques,
  circles,
  roles,
  onComplexChange,
  onCopied,
  onNotice,
  onError,
  className = '',
  complexId: lockedComplexId,
  complexName: lockedComplexName,
  mosqueId: lockedMosqueId,
  mosqueName: lockedMosqueName,
  circleId: lockedCircleId,
  circleName: lockedCircleName,
}) => {
  const base = (baseUrl ?? getMotherSyncConfig().baseUrl).trim();
  const creator = useMemo(() => readMotherCreator({}), []);
  const options = useMemo(
    () => registrationRolesForSection(creator.role ?? creator.primaryRole, section, roles),
    [creator, section, roles],
  );

  // Scope chosen in the dialog (remembered for the next press) or
  // locked by the screen. Locked screen scope always wins.
  const [picked, setPicked] = useState<MotherScopeProps>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedRole, setCopiedRole] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ScopeDialogState | null>(null);
  const { copy: copyRobust, manualCopyDialog } = useRobustCopy();

  const known = knownCreatorScope(creator);
  const effectiveLists = useEffectiveScopeLists(
    { complexes, mosques, circles, onComplexChange },
    true,
  );
  const lists: RegistrationScopeLists = {
    ...effectiveLists,
    mosques: restrictMosquesForCreator(creator, effectiveLists.mosques),
  };
  const effectiveScope = (): MotherScopeProps => ({
    // Known scope is auto-filled and locked, never asked: screen
    // scope first, then a scope picked earlier in the dialog, then
    // the creator's own account (his complex; his mosque only when
    // unique — a multi-mosque creator chooses among his mosques;
    // his circle when he is a teacher).
    complexId: lockedComplexId ?? picked.complexId ?? known.complexId,
    complexName: lockedComplexName ?? picked.complexName ?? known.complexName,
    mosqueId: lockedMosqueId ?? picked.mosqueId ?? known.mosqueId,
    mosqueName: lockedMosqueName ?? picked.mosqueName ?? known.mosqueName,
    circleId: lockedCircleId ?? picked.circleId ?? known.circleId,
    circleName: lockedCircleName ?? picked.circleName ?? known.circleName,
  });

  if (!options.length) return null;
  const scope = effectiveScope();

  const reportError = (linkLabel: string, e: unknown) => {
    const message = `تعذّر إنشاء «${linkLabel}»: ${errorText(e)}`;
    setInviteError(message);
    if (onNotice) onNotice(message);
    else onError?.(message);
  };

  const executeCopy = async (
    fixedRole: RegistrationFixedRole,
    linkLabel: string,
    linkScope: MotherScopeProps,
  ) => {
    setBusyKey(`copy:${fixedRole}`);
    setInviteError(null);
    try {
      const url = await getScopedInviteUrl(linkScope, fixedRole);
      // Clipboard -> execCommand -> themed «انسخ يدويًا» dialog; only a
      // real copy reports success, the manual dialog is not an error.
      if (await copyRobust(url, linkLabel)) {
        setCopiedRole(fixedRole);
        onCopied?.(true, linkLabel);
        setTimeout(() => setCopiedRole(null), 2000);
      }
    } catch (e) {
      reportError(linkLabel, e);
    } finally {
      setBusyKey(null);
    }
  };

  const executeOpen = async (
    fixedRole: RegistrationFixedRole,
    linkLabel: string,
    linkScope: MotherScopeProps,
  ) => {
    // Synchronous blank tab inside the click gesture (popup blockers),
    // navigated ONLY to the scoped invite; closed on failure.
    const win = window.open('', '_blank');
    setBusyKey(`open:${fixedRole}`);
    setInviteError(null);
    try {
      const url = await getScopedInviteUrl(linkScope, fixedRole);
      const targetUrl = scopedRegisterUrl(url, base, window.location.href);
      if (win) {
        win.opener = null;
        win.location.href = targetUrl;
      } else {
        window.open(targetUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (e) {
      win?.close();
      reportError(linkLabel, e);
    } finally {
      setBusyKey(null);
    }
  };

  const press = (
    action: 'copy' | 'open',
    fixedRole: RegistrationFixedRole,
    linkLabel: string,
  ) => {
    if (busyKey) return;
    if (!base) {
      reportError(linkLabel, new Error('لم يُضبط رابط القاعدة الأساسية بعد.'));
      return;
    }
    // Unknown scope (platform manager: complex→mosque→circle; complex
    // manager: mosque→circle; admin with known complex+mosque: circle
    // only; supervisor/coordinator per known scope) is chosen BEFORE
    // the link is generated, in the themed dialog. Known scope never
    // opens it. A mosque with no circles skips the circle step.
    const planned = planScopeDialog(action, fixedRole, linkLabel, scope, lists);
    if (planned) {
      if (planned.draft.complexId) onComplexChange?.(planned.draft.complexId);
      setDialog(planned);
      return;
    }
    const scopeError = validateRegistrationScope(fixedRole, scope, {
      circlesAvailable: circlesAvailableForScope(fixedRole, scope, lists.circles),
    });
    if (scopeError) {
      reportError(linkLabel, new Error(scopeError));
      return;
    }
    if (action === 'copy') void executeCopy(fixedRole, linkLabel, scope);
    else void executeOpen(fixedRole, linkLabel, scope);
  };

  const confirmDialog = () => {
    if (!dialog) return;
    const { action, fixedRole, linkLabel, draft } = dialog;
    const scopeError = validateRegistrationScope(fixedRole, draft, {
      circlesAvailable: circlesAvailableForScope(fixedRole, draft, lists.circles),
    });
    if (scopeError) {
      reportError(linkLabel, new Error(scopeError));
      return;
    }
    setPicked(draft);
    setDialog(null);
    if (action === 'copy') void executeCopy(fixedRole, linkLabel, draft);
    else void executeOpen(fixedRole, linkLabel, draft);
  };

  const scopeSummary = (fixedRole: RegistrationFixedRole) => {
    const fields = registrationScopeFields(fixedRole);
    const required = requiredRegistrationScopeFields(fixedRole);
    const valueOf = (field: RegistrationScopeField) =>
      field === 'complex' ? scope.complexName : field === 'mosque' ? scope.mosqueName : scope.circleName;
    const parts = fields.map((field) => {
      const value = valueOf(field);
      if (value) return `${FIELD_LABELS[field]}: ${value}`;
      return required.includes(field)
        ? `${FIELD_LABELS[field]} يُحدد عند الضغط`
        : `بدون ${FIELD_LABELS[field]} محدد`;
    });
    return parts.length ? parts.join(' — ') : 'بدون نطاق (عام)';
  };

  return (
    <section
      dir="rtl"
      className={`flex flex-col gap-3 rounded-md border border-light-outline-variant bg-light-surface-container-lowest/95 p-4 sm:p-5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-headline text-headline-sm text-light-on-surface">
          {SECTION_TITLES[section]}
        </h2>
        {(picked.mosqueId && !lockedMosqueId && picked.mosqueId !== known.mosqueId) ||
        (picked.complexId && !lockedComplexId && picked.complexId !== known.complexId) ||
        (picked.circleId && !lockedCircleId && picked.circleId !== known.circleId) ? (
          <button
            type="button"
            onClick={() => setPicked({})}
            className="inline-flex min-h-[40px] items-center gap-1 px-2 font-label text-label-md text-light-primary hover:underline touch-manipulation"
          >
            <span className="material-symbols-outlined text-[18px]">swap_horiz</span>
            <span>
              {picked.circleId && !lockedCircleId && picked.circleId !== known.circleId &&
              !(picked.mosqueId && !lockedMosqueId && picked.mosqueId !== known.mosqueId)
                ? 'تغيير الحلقة'
                : picked.mosqueId && !lockedMosqueId && picked.mosqueId !== known.mosqueId
                  ? 'تغيير المسجد'
                  : 'تغيير المجمع'}
            </span>
          </button>
        ) : null}
      </div>
      <ErrorAlert text={inviteError} />
      {manualCopyDialog}

      <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {options.map((option) => (
          <li
            key={option.fixedRole}
            className="flex min-w-0 flex-wrap items-center gap-2 rounded-sm border border-light-outline-variant/70 px-3 py-2"
          >
            <span className="min-w-0 flex-1 basis-[160px]">
              <span className="block font-label text-label-md text-light-on-surface">{option.linkLabel}</span>
              <span className="block text-body-sm text-light-on-surface-variant">{scopeSummary(option.fixedRole)}</span>
            </span>
            <button
              type="button"
              disabled={!base || Boolean(busyKey)}
              onClick={() => press('copy', option.fixedRole, option.linkLabel)}
              className={`${ghostBtn} max-sm:flex-none ${!base || busyKey ? 'opacity-60 cursor-not-allowed' : ''}`}
              title={base ? `نسخ ${option.linkLabel}` : 'لم يُضبط رابط القاعدة الأساسية بعد'}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">
                {copiedRole === option.fixedRole ? 'check' : 'link'}
              </span>
              <span>{copiedRole === option.fixedRole ? 'تم النسخ' : 'نسخ'}</span>
            </button>
            <button
              type="button"
              disabled={!base || Boolean(busyKey)}
              onClick={() => press('open', option.fixedRole, option.linkLabel)}
              className={`${primaryBtn} max-sm:flex-none ${!base || busyKey ? 'opacity-60 cursor-not-allowed' : ''}`}
              title={base ? `فتح ${option.linkLabel}` : 'لم يُضبط رابط القاعدة الأساسية بعد'}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0">open_in_new</span>
              <span>فتح</span>
            </button>
          </li>
        ))}
      </ul>

      {dialog && (
        <RegistrationScopeDialog
          dialog={dialog}
          lists={lists}
          busy={Boolean(busyKey)}
          onDraft={(draft) => setDialog((d) => (d ? { ...d, draft } : d))}
          onConfirm={confirmDialog}
          onCancel={() => setDialog(null)}
        />
      )}
    </section>
  );
};

export default MotherLinkButtons;
